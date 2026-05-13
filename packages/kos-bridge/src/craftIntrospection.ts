import { stripTerminalEscapes } from "./welcomeMenu";

export const CRAFT_INTROSPECTION_MARKER = "__KOSMC_STAGE__";

export type StageEngine = {
  stageNumber: number;
  name: string;
  ignition: string;
  availableThrustKn: number;
};

export type StageResource = {
  name: string;
  amount: number;
  capacity: number;
};

export type IntrospectionUnknown = {
  field: string;
  reason: string;
};

export type StageSnapshot = {
  stageNumber: number;
  stageConvention: "ksp-countdown";
  engines: StageEngine[];
  resources: StageResource[];
  rcsThrusterCount: number;
  unknowns: IntrospectionUnknown[];
};

export type ActionGroupSummary = {
  actionGroups: {
    group: string;
    partCount: number;
  }[];
  unknowns: IntrospectionUnknown[];
};

export type PartsSummary = {
  engines: StageEngine[];
  resources: StageResource[];
  rcsThrusterCount: number;
  unknowns: IntrospectionUnknown[];
};

export type CraftCapabilitySummary = {
  canAttemptRocketAscent: boolean;
  canAttemptRunwayReturn: boolean;
  canUseRcsForSpaceAlignment: boolean;
  blockers: string[];
  unknowns: IntrospectionUnknown[];
};

export function parseStageSnapshot(output: string): StageSnapshot {
  const snapshot: StageSnapshot = {
    stageNumber: 0,
    stageConvention: "ksp-countdown",
    engines: [],
    resources: [],
    rcsThrusterCount: 0,
    unknowns: [],
  };

  for (const rawLine of stripTerminalEscapes(output).split(/\r?\n/)) {
    const markerIndex = rawLine.indexOf(CRAFT_INTROSPECTION_MARKER);
    if (markerIndex === -1) continue;
    const payload = rawLine.slice(markerIndex + CRAFT_INTROSPECTION_MARKER.length);
    const [kind, ...fields] = payload.split("|");
    switch (kind) {
      case "stage":
        snapshot.stageNumber = integerField(fields[0]);
        break;
      case "engine":
        snapshot.engines.push({
          stageNumber: integerField(fields[0]),
          name: fields[1] || "Unknown Engine",
          ignition: fields[2] || "unknown",
          availableThrustKn: numberField(fields[3]),
        });
        break;
      case "resource":
        snapshot.resources.push({
          name: fields[0] || "UnknownResource",
          amount: numberField(fields[1]),
          capacity: numberField(fields[2]),
        });
        break;
      case "rcs":
        snapshot.rcsThrusterCount = integerField(fields[0]);
        break;
      case "unknown":
        snapshot.unknowns.push({
          field: fields[0] || "unknown",
          reason: fields[1] || "kOS did not return this field",
        });
        break;
    }
  }

  return snapshot;
}

export function parseActionGroupSummary(output: string): ActionGroupSummary {
  const summary: ActionGroupSummary = {
    actionGroups: [],
    unknowns: [],
  };
  for (const rawLine of stripTerminalEscapes(output).split(/\r?\n/)) {
    const markerIndex = rawLine.indexOf(CRAFT_INTROSPECTION_MARKER);
    if (markerIndex === -1) continue;
    const payload = rawLine.slice(markerIndex + CRAFT_INTROSPECTION_MARKER.length);
    const [kind, group, count, reason] = payload.split("|");
    if (kind === "group" && group) {
      summary.actionGroups.push({
        group,
        partCount: integerField(count),
      });
    }
    if (kind === "unknown" && group) {
      summary.unknowns.push({
        field: group,
        reason: reason || "kOS did not return this action group",
      });
    }
  }
  return summary;
}

export function classifyCraftCapabilities(input: {
  vesselStatus: string;
  engines: readonly StageEngine[];
  rcsThrusterCount: number;
  actionGroups: readonly unknown[];
  resources: readonly StageResource[];
}): CraftCapabilitySummary {
  const blockers: string[] = [];
  const unknowns: IntrospectionUnknown[] = [
    {
      field: "reaction_wheels",
      reason:
        "kOS does not expose a simple vessel-level reaction wheel authority boolean",
    },
    {
      field: "raw_pitch_roll_yaw_authority",
      reason:
        "kOS exposes raw control setters but not a simple vessel-level aerodynamic authority boolean",
    },
    {
      field: "wheel_brakes",
      reason:
        "brake and landing gear semantics require part or action-group inspection",
    },
  ];

  if (input.engines.length === 0) blockers.push("no_engines_detected");
  if (input.vesselStatus !== "PRELAUNCH" && input.vesselStatus !== "LANDED") {
    blockers.push("vessel_not_launch_ready");
  }
  if (!input.resources.some((resource) => resource.capacity > 0)) {
    unknowns.push({
      field: "propellant_stage_mapping",
      reason:
        "resource totals are available but exact stage ownership requires part-level iteration",
    });
  }

  return {
    canAttemptRocketAscent: blockers.length === 0,
    canAttemptRunwayReturn:
      input.engines.length > 0 &&
      input.resources.some((resource) => resource.amount > 0) &&
      (input.vesselStatus === "PRELAUNCH" ||
        input.vesselStatus === "LANDED" ||
        input.vesselStatus === "FLYING"),
    canUseRcsForSpaceAlignment: input.rcsThrusterCount > 0,
    blockers,
    unknowns,
  };
}

export function buildStageSnapshotCommand(): string {
  return [
    `PRINT "${CRAFT_INTROSPECTION_MARKER}stage|" + SHIP:STAGENUM.`,
    `FOR ENG IN SHIP:ENGINES { PRINT "${CRAFT_INTROSPECTION_MARKER}engine|" + SHIP:STAGENUM + "|" + ENG:NAME + "|" + ENG:IGNITION + "|" + ENG:AVAILABLETHRUST. }`,
    `FOR R IN SHIP:RESOURCES { PRINT "${CRAFT_INTROSPECTION_MARKER}resource|" + R:NAME + "|" + R:AMOUNT + "|" + R:CAPACITY. }`,
    `PRINT "${CRAFT_INTROSPECTION_MARKER}rcs|" + SHIP:RCS:LENGTH.`,
    `PRINT "${CRAFT_INTROSPECTION_MARKER}done|1".`,
  ].join(" ");
}

export function buildActionGroupSummaryCommand(): string {
  const groups = [
    "AG1",
    "AG2",
    "AG3",
    "AG4",
    "AG5",
    "AG6",
    "AG7",
    "AG8",
    "AG9",
    "AG10",
    "GEAR",
    "BRAKES",
    "LIGHTS",
    "RCS",
    "SAS",
  ];
  return [
    ...groups.map(
      (group) =>
        `PRINT "${CRAFT_INTROSPECTION_MARKER}group|${group}|" + SHIP:PARTSINGROUP("${group}"):LENGTH.`,
    ),
    `PRINT "${CRAFT_INTROSPECTION_MARKER}done|1".`,
  ].join(" ");
}

function numberField(value: string | undefined): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function integerField(value: string | undefined): number {
  return Math.trunc(numberField(value));
}
