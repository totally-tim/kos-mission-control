import { describe, expect, test } from "bun:test";
import type { ReviewTask, TelemetrySnapshot } from "@kosmc/core";
import { createMissionStore, type MissionEvent } from "./missionStore";
import { createOrchestrator } from "./orchestrator";
import { createReviewWorkflow } from "./reviewWorkflow";
import { createToolExecutor } from "./toolExecutor";

describe("mission orchestrator vertical slice", () => {
  test("creates mission, records telemetry, and creates inline launch review task", async () => {
    const store = createMissionStore();
    const orchestrator = createOrchestrator({
      store,
      bridge: createFakeBridge(),
    });

    const mission = await orchestrator.createMission({ mode: "gated_operator" });
    await orchestrator.refreshTelemetry(mission.id);
    const reviewTask = await orchestrator.requestLaunchPlan(
      mission.id,
      "Launch to a stable 80 km orbit",
    );

    const state = store.getMission(mission.id);
    expect(mission.id).toBe("mission-1");
    expect(state?.telemetry.at(-1)?.missionId).toBe(mission.id);
    expect(state?.telemetry.at(-1)?.vessel.status).toEqual({
      status: "PRELAUNCH",
    });
    expect(state?.telemetry.at(-1)?.objective.activeBounds).toEqual({
      altitudeM: { min: 0, max: 100, unit: "m" },
    });
    expect(reviewTask.id).toBe("review-1");
    expect(reviewTask.kind).toBe("approval");
    expect(reviewTask.state).toBe("pending");
    expect(reviewTask.proposedAction).toContain("Launch");
    expect(reviewTask.scriptHash).toBe("sha256:live-orbit-ascent");
    expect(reviewTask.leaseId).toBeUndefined();
    expect(reviewTask.leaseScope?.capability).toBe("launch");
  });

  test("provider-backed chat executes typed tool calls into inline review tasks", async () => {
    const store = createMissionStore();
    const bridge = createFakeBridge();
    const orchestrator = createOrchestrator({ store, bridge });
    const reviewWorkflow = createReviewWorkflow({ store });
    const toolExecutor = createToolExecutor({
      store,
      bridge,
      reviewWorkflow,
    });
    const mission = await orchestrator.createMission({ mode: "gated_operator" });
    await orchestrator.refreshTelemetry(mission.id);

    const result = await orchestrator.handleChatMessage(
      mission.id,
      "Launch to a stable 100 km orbit",
      {
        model: "planner-tools",
        provider: {
          async chat() {
            return {
              role: "assistant",
              content: "Approval required before launch.",
              toolCalls: [
                {
                  id: "call-1",
                  name: "start_objective",
                  argumentsJson: JSON.stringify({
                    objectiveType: "orbit_ascent",
                    targetApoapsisM: 100000,
                    targetPeriapsisM: 99000,
                  }),
                },
              ],
            };
          },
        },
        toolExecutor,
      },
    );

    expect(result.toolResults[0]).toMatchObject({
      status: "approval_required",
    });
    expect(result.reviewTasks[0]).toMatchObject({
      title: "Orbit ascent approval",
      state: "pending",
      leaseScope: { capability: "launch" },
    });
    expect(result.mission?.reviewTasks).toHaveLength(1);
  });

  test("returned mission snapshots cannot mutate stored telemetry, review tasks, or events", async () => {
    const store = createMissionStore();
    const orchestrator = createOrchestrator({
      store,
      bridge: createFakeBridge(),
    });

    const mission = await orchestrator.createMission({ mode: "gated_operator" });
    await orchestrator.refreshTelemetry(mission.id);
    const reviewTask = await orchestrator.requestLaunchPlan(
      mission.id,
      "Launch to a stable 80 km orbit",
    );

    const snapshot = store.getMission(mission.id);
    expect(snapshot).toBeDefined();
    if (!snapshot) {
      throw new Error("Expected stored mission snapshot");
    }

    try {
      (snapshot.telemetry as TelemetrySnapshot[]).push({
        ...snapshot.telemetry[0],
        missionId: "mutated-mission",
      } as TelemetrySnapshot);
    } catch {
      // Frozen snapshots are also acceptable; stored state must remain unchanged.
    }
    try {
      (snapshot.reviewTasks as ReviewTask[]).push({
        ...reviewTask,
        id: "review-mutated",
      });
    } catch {
      // Frozen snapshots are also acceptable; stored state must remain unchanged.
    }
    try {
      (snapshot.events as MissionEvent[]).push({
        id: "event-mutated",
        type: "telemetry",
        timestamp: "2026-05-13T12:00:00.000Z",
        payload: { mutated: true },
      });
    } catch {
      // Frozen snapshots are also acceptable; stored state must remain unchanged.
    }

    const stored = store.getMission(mission.id);
    expect(stored?.telemetry).toHaveLength(1);
    expect(stored?.reviewTasks).toHaveLength(1);
    expect(stored?.events).toHaveLength(2);
    expect(stored?.events.map((event) => event.type)).toEqual([
      "telemetry",
      "review_task_created",
    ]);
  });

  test("rejects invalid mission modes before persisting missions", async () => {
    const store = createMissionStore();
    const orchestrator = createOrchestrator({
      store,
      bridge: createFakeBridge(),
    });

    await expect(
      orchestrator.createMission({ mode: "manual_control" as never }),
    ).rejects.toThrow();
    expect(store.getMission("mission-1")).toBeUndefined();

    const mission = await orchestrator.createMission({ mode: "observe" });
    expect(mission.id).toBe("mission-1");
  });

  test("uses monotonic timestamps across mission creation and events", async () => {
    const store = createMissionStore();
    const orchestrator = createOrchestrator({
      store,
      bridge: createFakeBridge(),
    });

    const firstMission = await orchestrator.createMission({ mode: "observe" });
    await orchestrator.refreshTelemetry(firstMission.id);
    const firstReviewTask = await orchestrator.requestLaunchPlan(
      firstMission.id,
      "Launch to a stable 80 km orbit",
    );
    const secondMission = await orchestrator.createMission({
      mode: "gated_operator",
    });
    await orchestrator.refreshTelemetry(secondMission.id);
    const secondReviewTask = await orchestrator.requestLaunchPlan(
      secondMission.id,
      "Launch to a stable 100 km orbit",
    );

    const firstState = store.getMission(firstMission.id);
    const secondState = store.getMission(secondMission.id);
    if (!firstState || !secondState) {
      throw new Error("Expected both mission snapshots");
    }

    const timestamps = [
      firstMission.createdAt,
      firstState.events[0]?.timestamp,
      firstReviewTask.createdAt,
      firstState.events[1]?.timestamp,
      secondMission.createdAt,
      secondState.events[0]?.timestamp,
      secondReviewTask.createdAt,
      secondState.events[1]?.timestamp,
    ];

    for (let index = 1; index < timestamps.length; index += 1) {
      expect(Date.parse(timestamps[index] ?? "")).toBeGreaterThan(
        Date.parse(timestamps[index - 1] ?? ""),
      );
    }
  });

  test("missing mission refresh does not call bridge", async () => {
    let bridgeCalls = 0;
    const fakeBridge = createFakeBridge();
    const store = createMissionStore();
    const orchestrator = createOrchestrator({
      store,
      bridge: {
        async getVesselSnapshot() {
          bridgeCalls += 1;
          return fakeBridge.getVesselSnapshot();
        },
        runOrbitAscent: (options) => fakeBridge.runOrbitAscent(options),
        hold: () => fakeBridge.hold(),
        abort: () => fakeBridge.abort(),
      },
    });

    await expect(orchestrator.refreshTelemetry("missing")).rejects.toThrow(
      "Mission not found: missing",
    );
    expect(bridgeCalls).toBe(0);
  });

  test("missing mission launch plan does not consume review IDs", async () => {
    const store = createMissionStore();
    const orchestrator = createOrchestrator({
      store,
      bridge: createFakeBridge(),
    });

    await expect(
      orchestrator.requestLaunchPlan("missing", "Launch to a stable 80 km orbit"),
    ).rejects.toThrow("Mission not found: missing");

    const mission = await orchestrator.createMission({ mode: "gated_operator" });
    const reviewTask = await orchestrator.requestLaunchPlan(
      mission.id,
      "Launch to a stable 80 km orbit",
    );
    expect(reviewTask.id).toBe("review-1");
    expect(reviewTask.leaseId).toBeUndefined();
  });

  test("orbit ascent records returned live final telemetry", async () => {
    const store = createMissionStore();
    const orchestrator = createOrchestrator({
      store,
      bridge: createFakeBridge(),
    });
    const mission = await orchestrator.createMission({ mode: "bounded_autopilot" });

    const result = await orchestrator.runOrbitAscent(mission.id, {
      targetApoapsisM: 100_000,
      targetPeriapsisM: 99_000,
    });

    expect(result.ok).toBe(true);
    expect(result.finalTelemetry.missionId).toBe(mission.id);
    expect(result.finalTelemetry.vessel.status).toEqual({ status: "ORBITING" });
    expect(store.getMission(mission.id)?.telemetry).toHaveLength(1);
  });
});

function createFakeBridge() {
  return {
    async getVesselSnapshot() {
      return fakeTelemetry("PRELAUNCH");
    },
    async getStageSnapshot() {
      return {
        stageNumber: 4,
        stageConvention: "ksp-countdown" as const,
        engines: [],
        resources: [],
        rcsThrusterCount: 0,
        unknowns: [],
      };
    },
    async getPartsSummary() {
      return {
        engines: [],
        resources: [],
        rcsThrusterCount: 0,
        unknowns: [],
      };
    },
    async getActionGroupSummary() {
      return {
        actionGroups: [],
        unknowns: [],
      };
    },
    async classifyCraftCapabilities() {
      return {
        canAttemptRocketAscent: false,
        canAttemptRunwayReturn: false,
        canUseRcsForSpaceAlignment: false,
        blockers: ["no_engines_detected"],
        unknowns: [],
      };
    },
    async runOrbitAscent(_options?: unknown) {
      return {
        ok: true as const,
        events: [],
        finalTelemetry: fakeTelemetry("ORBITING"),
      };
    },
    async hold() {
      return { ok: true as const };
    },
    async abort() {
      return { ok: true as const };
    },
  };
}

function fakeTelemetry(status: "PRELAUNCH" | "ORBITING"): TelemetrySnapshot {
  return {
    missionId: "mission-live-test",
    objectiveId: "objective-live-test",
    bridgeSessionId: "bridge-live-test",
    scriptVersion: "live-test-1",
    scriptHash: "sha256:live-test",
    timestamp: "2026-05-13T12:00:00.000Z",
    vessel: {
      name: "Ariane 5",
      status: { status },
      body: "Kerbin",
      latitudeDeg: -0.0972,
      longitudeDeg: -74.5577,
      altitudeM: status === "ORBITING" ? 100_000 : 95,
      radarAltitudeM: status === "ORBITING" ? 100_000 : 22,
      verticalSpeedMps: 0,
      surfaceSpeedMps: status === "ORBITING" ? 2_240 : 0,
      orbitalSpeedMps: status === "ORBITING" ? 2_240 : 175,
      headingDeg: 90,
      pitchDeg: 0,
      rollDeg: 0,
      apoapsisM: status === "ORBITING" ? 101_000 : 85,
      periapsisM: status === "ORBITING" ? 99_000 : -598_000,
      timeToApoapsisS: status === "ORBITING" ? 800 : 0,
      timeToPeriapsisS: status === "ORBITING" ? 800 : 275,
      orbitalPeriodS: status === "ORBITING" ? 1_800 : 551,
      inclinationDeg: 0.1,
      eccentricity: status === "ORBITING" ? 0.002 : 0.994,
      massT: status === "ORBITING" ? 12 : 132,
      availableThrustKn: status === "ORBITING" ? 250 : 0,
      throttle: 0,
      stageNumber: status === "ORBITING" ? 0 : 4,
    },
    resources: [],
    authority: {
      steering: "released",
      throttle: "released",
      rawPitch: "released",
      rawRoll: "released",
      rawYaw: "released",
      wheelThrottle: "released",
      wheelSteering: "released",
      brakes: "unknown",
      gear: "unknown",
      sas: "unknown",
      rcs: "unknown",
      staging: "released",
    },
    objective: {
      phase: status === "ORBITING" ? "complete" : "preflight",
      progress: status === "ORBITING" ? 1 : 0,
      watchdogDeadline: "2026-05-13T12:00:02.000Z",
      stopCondition: "operator",
      abortCondition: "clear",
      activeBounds: status === "PRELAUNCH"
        ? {
            altitudeM: { min: 0, max: 100, unit: "m" },
          }
        : {},
    },
    units: {
      altitudeM: "m",
      radarAltitudeM: "m",
      verticalSpeedMps: "m/s",
      surfaceSpeedMps: "m/s",
      orbitalSpeedMps: "m/s",
      apoapsisM: "m",
      periapsisM: "m",
      orbitalPeriodS: "s",
      inclinationDeg: "deg",
      eccentricity: "dimensionless",
      stageNumber: "ksp-countdown",
    },
  };
}
