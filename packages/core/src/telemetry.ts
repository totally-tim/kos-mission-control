import { z } from "zod";
import { KOS_STATUS_VALUES, type KosStatus } from "./kos";

export const AuthorityStateSchema = z.enum(["held", "released", "unknown"]);
export type AuthorityState = z.infer<typeof AuthorityStateSchema>;

export const KosStatusSchema = z.enum(KOS_STATUS_VALUES);
export const UnknownKosStatusSchema = z.object({
  status: z.literal("UNKNOWN"),
  unknownStatus: z.string().min(1),
  reason: z.string().min(1),
});
export const KnownNormalizedKosStatusSchema = z.object({
  status: KosStatusSchema,
});
export const TelemetryKosStatusSchema = z.union([
  KosStatusSchema,
  KnownNormalizedKosStatusSchema,
  UnknownKosStatusSchema,
]);

export type NormalizedKosStatus =
  | { status: KosStatus }
  | { status: "UNKNOWN"; unknownStatus: string; reason: string };

export const ObjectiveActiveBoundSchema = z.object({
  min: z.number().optional(),
  max: z.number().optional(),
  unit: z.string().optional(),
});
export type ObjectiveActiveBound = z.infer<typeof ObjectiveActiveBoundSchema>;

export function normalizeKosStatus(value: string): NormalizedKosStatus {
  if ((KOS_STATUS_VALUES as readonly string[]).includes(value)) {
    return { status: value as KosStatus };
  }
  return {
    status: "UNKNOWN",
    unknownStatus: value,
    reason: "kOS returned a vessel status not in the documented status set",
  };
}

export const TelemetrySnapshotSchema = z.object({
  missionId: z.string().min(1),
  objectiveId: z.string().min(1),
  bridgeSessionId: z.string().min(1),
  scriptVersion: z.string().min(1),
  scriptHash: z.string().min(1),
  timestamp: z.string().datetime(),
  vessel: z.object({
    name: z.string().min(1),
    status: TelemetryKosStatusSchema,
    body: z.string().min(1),
    latitudeDeg: z.number(),
    longitudeDeg: z.number(),
    altitudeM: z.number(),
    radarAltitudeM: z.number(),
    verticalSpeedMps: z.number(),
    surfaceSpeedMps: z.number(),
    orbitalSpeedMps: z.number(),
    headingDeg: z.number(),
    pitchDeg: z.number(),
    rollDeg: z.number(),
    apoapsisM: z.number(),
    periapsisM: z.number(),
    timeToApoapsisS: z.number(),
    timeToPeriapsisS: z.number(),
    orbitalPeriodS: z.number(),
    inclinationDeg: z.number(),
    eccentricity: z.number(),
    massT: z.number(),
    availableThrustKn: z.number(),
    throttle: z.number().min(0).max(1),
    stageNumber: z.number().int().min(0),
  }),
  resources: z.array(
    z.object({
      name: z.string().min(1),
      amount: z.number(),
      capacity: z.number(),
    }),
  ),
  authority: z.object({
    steering: AuthorityStateSchema,
    throttle: AuthorityStateSchema,
    rawPitch: AuthorityStateSchema,
    rawRoll: AuthorityStateSchema,
    rawYaw: AuthorityStateSchema,
    wheelThrottle: AuthorityStateSchema,
    wheelSteering: AuthorityStateSchema,
    brakes: AuthorityStateSchema,
    gear: AuthorityStateSchema,
    sas: AuthorityStateSchema,
    rcs: AuthorityStateSchema,
    staging: AuthorityStateSchema,
  }),
  objective: z.object({
    phase: z.string().min(1),
    progress: z.number().min(0).max(1),
    watchdogDeadline: z.string().datetime(),
    stopCondition: z.string().min(1),
    abortCondition: z.string().min(1),
    activeBounds: z.record(z.string(), ObjectiveActiveBoundSchema),
  }),
  units: z.record(z.string(), z.string()),
});

export type TelemetrySnapshot = z.infer<typeof TelemetrySnapshotSchema>;
