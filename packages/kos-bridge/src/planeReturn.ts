export type PlaneReturnOptions = {
  climbAltitudeM?: number;
  outboundDistanceM?: number;
  runwayLatitudeDeg?: number;
  runwayLongitudeDeg?: number;
  timeoutMs?: number;
};

export type ResolvedPlaneReturnOptions = {
  climbAltitudeM: number;
  outboundDistanceM: number;
  runwayLatitudeDeg: number;
  runwayLongitudeDeg: number;
  timeoutMs: number;
};

export type PlaneReturnProgressEvent = {
  phase: string;
  message: string;
  altitudeM: number;
  distanceToRunwayM: number;
  surfaceSpeedMps: number;
};

export type PlaneReturnCallbacks = {
  onEvent?: (event: PlaneReturnProgressEvent) => void | Promise<void>;
};

export type PlaneReturnRunResult = {
  ok: true;
  events: PlaneReturnProgressEvent[];
};

export function resolvePlaneReturnOptions(
  input: PlaneReturnOptions = {},
): ResolvedPlaneReturnOptions {
  return {
    climbAltitudeM: input.climbAltitudeM ?? 500,
    outboundDistanceM: input.outboundDistanceM ?? 5_000,
    runwayLatitudeDeg: input.runwayLatitudeDeg ?? -0.0486,
    runwayLongitudeDeg: input.runwayLongitudeDeg ?? -74.7245,
    timeoutMs: input.timeoutMs ?? 12 * 60 * 1000,
  };
}
