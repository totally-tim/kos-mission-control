import { describe, expect, test } from "bun:test";
import type { TelemetrySnapshot } from "@kosmc/core";
import { createMissionStore } from "./missionStore";
import { createToolExecutor } from "./toolExecutor";

describe("tool executor", () => {
  test("allows read-only vessel snapshots in observe mode", async () => {
    const store = createMissionStore({
      clock: () => "2026-05-13T12:00:00.000Z",
    });
    const mission = store.createMission({ mode: "observe" });
    const executor = createToolExecutor({
      store,
      bridge: fakeBridge(),
      reviewWorkflow: fakeReviewWorkflow(),
    });

    const result = await executor.execute({
      missionId: mission.id,
      mode: "observe",
      toolName: "get_vessel_snapshot",
      argumentsJson: "{}",
    });

    expect(result.status).toBe("executed");
    if (result.status !== "executed") {
      throw new Error("Expected tool execution");
    }
    expect(result.output).toHaveProperty("vessel");
  });

  test("turns high-risk launch into an approval task instead of executing", async () => {
    const store = createMissionStore({
      clock: () => "2026-05-13T12:00:00.000Z",
    });
    const mission = store.createMission({ mode: "gated_operator" });
    const executor = createToolExecutor({
      store,
      bridge: fakeBridge(),
      reviewWorkflow: fakeReviewWorkflow(),
    });

    const result = await executor.execute({
      missionId: mission.id,
      mode: "gated_operator",
      toolName: "start_objective",
      argumentsJson: JSON.stringify({
        objectiveType: "orbit_ascent",
        targetApoapsisM: 100000,
      }),
    });

    expect(result.status).toBe("approval_required");
    if (result.status !== "approval_required") {
      throw new Error("Expected approval requirement");
    }
    expect(result.reviewTask.title).toContain("Orbit ascent");
  });

  test("executes stage snapshot as a read-only craft introspection tool", async () => {
    const store = createMissionStore({
      clock: () => "2026-05-13T12:00:00.000Z",
    });
    const mission = store.createMission({ mode: "observe" });
    const executor = createToolExecutor({
      store,
      bridge: fakeBridge(),
      reviewWorkflow: fakeReviewWorkflow(),
    });

    const result = await executor.execute({
      missionId: mission.id,
      mode: "observe",
      toolName: "get_stage_snapshot",
      argumentsJson: "{}",
    });

    expect(result.status).toBe("executed");
    if (result.status !== "executed") {
      throw new Error("Expected stage snapshot execution");
    }
    expect(result.output).toMatchObject({
      stageNumber: 4,
      stageConvention: "ksp-countdown",
    });
  });
});

function fakeReviewWorkflow() {
  return {
    createApprovalTask(missionId: string, input: { title: string }) {
      return {
        id: "review-tool-1",
        missionId,
        kind: "approval" as const,
        state: "pending" as const,
        title: input.title,
        proposedAction: "Start orbit ascent",
        riskLevel: "high" as const,
        scriptHash: "sha256:live-orbit-ascent",
        createdAt: "2026-05-13T12:00:00.000Z",
        body: "Approve bounded orbit ascent.",
        actions: ["approve" as const, "reject" as const, "revise" as const],
        facts: [],
      };
    },
  };
}

function fakeBridge() {
  return {
    async getVesselSnapshot() {
      return fakeTelemetry();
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
  };
}

function fakeTelemetry(): TelemetrySnapshot {
  return {
    missionId: "mission-test",
    objectiveId: "objective-test",
    bridgeSessionId: "bridge-test",
    scriptVersion: "test",
    scriptHash: "sha256:test",
    timestamp: "2026-05-13T12:00:00.000Z",
    vessel: {
      name: "Ariane 5",
      status: { status: "PRELAUNCH" },
      body: "Kerbin",
      latitudeDeg: 0,
      longitudeDeg: 0,
      altitudeM: 0,
      radarAltitudeM: 0,
      verticalSpeedMps: 0,
      surfaceSpeedMps: 0,
      orbitalSpeedMps: 0,
      headingDeg: 90,
      pitchDeg: 90,
      rollDeg: 0,
      apoapsisM: 0,
      periapsisM: 0,
      timeToApoapsisS: 0,
      timeToPeriapsisS: 0,
      orbitalPeriodS: 0,
      inclinationDeg: 0,
      eccentricity: 0,
      massT: 100,
      availableThrustKn: 1000,
      throttle: 0,
      stageNumber: 4,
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
      phase: "preflight",
      progress: 0,
      watchdogDeadline: "2026-05-13T12:00:02.000Z",
      stopCondition: "operator",
      abortCondition: "clear",
      activeBounds: {},
    },
    units: {},
  };
}
