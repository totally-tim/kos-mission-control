import {
  type Lease,
  LeaseSchema,
  ReviewTaskSchema,
  type ReviewTask,
  type TelemetrySnapshot,
} from "@kosmc/core";

const MISSION_MODE_VALUES = [
  "observe",
  "gated_operator",
  "bounded_autopilot",
] as const;

export type MissionMode = (typeof MISSION_MODE_VALUES)[number];

export const MissionModeSchema = {
  parse(value: unknown): MissionMode {
    if (
      typeof value === "string" &&
      (MISSION_MODE_VALUES as readonly string[]).includes(value)
    ) {
      return value as MissionMode;
    }
    throw new Error(`Invalid mission mode: ${String(value)}`);
  },
};

export type MissionEvent = Readonly<{
  id: string;
  type:
    | "telemetry"
    | "review_task_created"
    | "review_task_decided"
    | "approval_lease_created"
    | "approval_lease_consumed"
    | "orbit_ascent_started"
    | "orbit_ascent_progress"
    | "orbit_ascent_completed"
    | "orbit_ascent_failed"
    | "orbit_ascent_canceled"
    | "runway_return_started"
    | "runway_return_progress"
    | "runway_return_completed"
    | "runway_return_failed"
    | "runway_return_canceled";
  timestamp: string;
  payload: unknown;
}>;

export type MissionState = Readonly<{
  id: string;
  mode: MissionMode;
  createdAt: string;
  telemetry: readonly TelemetrySnapshot[];
  reviewTasks: readonly ReviewTask[];
  leases: readonly Lease[];
  events: readonly MissionEvent[];
}>;

type StoredMissionEvent = {
  id: string;
  type: MissionEvent["type"];
  timestamp: string;
  payload: unknown;
};

type StoredMissionState = {
  id: string;
  mode: MissionMode;
  createdAt: string;
  telemetry: TelemetrySnapshot[];
  reviewTasks: ReviewTask[];
  leases: Lease[];
  events: StoredMissionEvent[];
};

export type ReviewTaskDraft = Omit<
  ReviewTask,
  "id" | "leaseId" | "createdAt"
> & {
  scriptHash: string;
};

export type LeaseDraft = Omit<Lease, "leaseId" | "uses" | "revoked"> & {
  leaseId?: string;
  uses?: number;
  revoked?: boolean;
};

function deterministicTimestamp(sequence: number): string {
  return new Date(Date.UTC(2026, 4, 13, 12, 0, sequence)).toISOString();
}

function cloneValue<T>(value: T): T {
  return structuredClone(value);
}

function cloneArray<T>(items: T[]): readonly T[] {
  return Object.freeze(items.map((item) => cloneValue(item)));
}

function cloneEvent(event: StoredMissionEvent): MissionEvent {
  return Object.freeze({
    ...event,
    payload: cloneValue(event.payload),
  });
}

function toMissionSnapshot(mission: StoredMissionState): MissionState {
  return Object.freeze({
    id: mission.id,
    mode: mission.mode,
    createdAt: mission.createdAt,
    telemetry: cloneArray(mission.telemetry),
    reviewTasks: cloneArray(mission.reviewTasks),
    leases: cloneArray(mission.leases),
    events: Object.freeze(mission.events.map((event) => cloneEvent(event))),
  });
}

export type MissionEventListener = (
  missionId: string,
  event: MissionEvent,
) => void;

export type MissionStoreOptions = {
  clock?: () => string;
  onEvent?: MissionEventListener;
};

export function createMissionStore(options: MissionStoreOptions = {}) {
  const missions = new Map<string, StoredMissionState>();
  let missionCounter = 0;
  let reviewCounter = 0;
  let leaseCounter = 0;
  let timestampCounter = 0;

  function nextTimestamp(): string {
    if (options.clock) {
      return options.clock();
    }
    timestampCounter += 1;
    return deterministicTimestamp(timestampCounter);
  }

  function getExistingMission(missionId: string): StoredMissionState {
    const mission = missions.get(missionId);
    if (!mission) {
      throw new Error(`Mission not found: ${missionId}`);
    }
    return mission;
  }

  function appendEvent(
    mission: StoredMissionState,
    type: MissionEvent["type"],
    payload: unknown,
  ): MissionEvent {
    const event: StoredMissionEvent = {
      id: `event-${mission.events.length + 1}`,
      type,
      timestamp: nextTimestamp(),
      payload: cloneValue(payload),
    };
    mission.events.push(event);
    const snapshot = cloneEvent(event);
    options.onEvent?.(mission.id, snapshot);
    return snapshot;
  }

  return {
    createMission(input: { mode: unknown }): MissionState {
      const mode = MissionModeSchema.parse(input.mode);
      missionCounter += 1;
      const mission: StoredMissionState = {
        id: `mission-${missionCounter}`,
        mode,
        createdAt: nextTimestamp(),
        telemetry: [],
        reviewTasks: [],
        leases: [],
        events: [],
      };
      missions.set(mission.id, mission);
      return toMissionSnapshot(mission);
    },

    getMission(id: string): MissionState | undefined {
      const mission = missions.get(id);
      return mission ? toMissionSnapshot(mission) : undefined;
    },

    assertMissionExists(missionId: string): void {
      getExistingMission(missionId);
    },

    addTelemetry(missionId: string, telemetry: TelemetrySnapshot): TelemetrySnapshot {
      const mission = getExistingMission(missionId);
      const storedTelemetry = cloneValue(telemetry);
      mission.telemetry.push(storedTelemetry);
      appendEvent(mission, "telemetry", storedTelemetry);
      return cloneValue(storedTelemetry);
    },

    addReviewTask(missionId: string, draft: ReviewTaskDraft): ReviewTask {
      const mission = getExistingMission(missionId);
      reviewCounter += 1;
      const task = ReviewTaskSchema.parse({
        ...draft,
        id: `review-${reviewCounter}`,
        createdAt: nextTimestamp(),
      });
      mission.reviewTasks.push(cloneValue(task));
      appendEvent(mission, "review_task_created", task);
      return cloneValue(task);
    },

    getReviewTask(taskId: string): ReviewTask | undefined {
      for (const mission of missions.values()) {
        const task = mission.reviewTasks.find((candidate) => candidate.id === taskId);
        if (task) return cloneValue(task);
      }
      return undefined;
    },

    updateReviewTask(
      missionId: string,
      taskId: string,
      patch: Partial<ReviewTask>,
    ): ReviewTask {
      const mission = getExistingMission(missionId);
      const index = mission.reviewTasks.findIndex((task) => task.id === taskId);
      if (index === -1) {
        throw new Error(`Review task not found: ${taskId}`);
      }
      const task = ReviewTaskSchema.parse({
        ...mission.reviewTasks[index],
        ...patch,
      });
      mission.reviewTasks[index] = cloneValue(task);
      appendEvent(mission, "review_task_decided", task);
      return cloneValue(task);
    },

    addLease(missionId: string, lease: LeaseDraft): Lease {
      const mission = getExistingMission(missionId);
      leaseCounter += 1;
      const storedLease = LeaseSchema.parse({
        ...lease,
        leaseId: lease.leaseId ?? `lease-${leaseCounter}`,
      });
      mission.leases.push(cloneValue(storedLease));
      appendEvent(mission, "approval_lease_created", storedLease);
      return cloneValue(storedLease);
    },

    findLease(input: {
      missionId: string;
      objectiveId: string;
      capability: Lease["capability"];
      scriptHash: string;
    }): Lease | undefined {
      const mission = getExistingMission(input.missionId);
      const lease = mission.leases.find(
        (candidate) =>
          candidate.objectiveId === input.objectiveId &&
          candidate.capability === input.capability &&
          candidate.scriptHash === input.scriptHash &&
          !candidate.revoked,
      );
      return lease ? cloneValue(lease) : undefined;
    },

    consumeLease(missionId: string, leaseId: string): Lease {
      const mission = getExistingMission(missionId);
      const index = mission.leases.findIndex((lease) => lease.leaseId === leaseId);
      if (index === -1) {
        throw new Error(`Lease not found: ${leaseId}`);
      }
      const existingLease = mission.leases[index];
      if (!existingLease) {
        throw new Error(`Lease not found: ${leaseId}`);
      }
      const lease: Lease = {
        ...existingLease,
        uses: existingLease.uses + 1,
      };
      mission.leases[index] = lease;
      appendEvent(mission, "approval_lease_consumed", lease);
      return cloneValue(lease);
    },

    addEvent(
      missionId: string,
      type: MissionEvent["type"],
      payload: unknown,
    ): MissionEvent {
      const mission = getExistingMission(missionId);
      return appendEvent(mission, type, payload);
    },
  };
}

export type MissionStore = ReturnType<typeof createMissionStore>;
