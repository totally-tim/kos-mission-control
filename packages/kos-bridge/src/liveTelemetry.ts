import { normalizeKosStatus, type TelemetrySnapshot } from "@kosmc/core";

export const LIVE_TELEMETRY_EXPRESSIONS = {
  name: "SHIP:NAME",
  status: "SHIP:STATUS",
  body: "SHIP:BODY:NAME",
  latitudeDeg: "SHIP:LATITUDE",
  longitudeDeg: "SHIP:LONGITUDE",
  altitudeM: "SHIP:ALTITUDE",
  terrainHeightM: "SHIP:GEOPOSITION:TERRAINHEIGHT",
  verticalSpeedMps: "SHIP:VERTICALSPEED",
  surfaceSpeedMps: "SHIP:VELOCITY:SURFACE:MAG",
  airSpeedMps: "SHIP:AIRSPEED",
  orbitalSpeedMps: "SHIP:VELOCITY:ORBIT:MAG",
  apoapsisM: "SHIP:OBT:APOAPSIS",
  periapsisM: "SHIP:OBT:PERIAPSIS",
  timeToApoapsisS: "SHIP:OBT:ETA:APOAPSIS",
  timeToPeriapsisS: "SHIP:OBT:ETA:PERIAPSIS",
  orbitalPeriodS: "SHIP:OBT:PERIOD",
  inclinationDeg: "SHIP:OBT:INCLINATION",
  eccentricity: "SHIP:OBT:ECCENTRICITY",
  pitchDeg: "SHIP:FACING:PITCH",
  headingDeg: "SHIP:FACING:YAW",
  rollDeg: "SHIP:FACING:ROLL",
  massT: "SHIP:MASS",
  availableThrustKn: "SHIP:AVAILABLETHRUST",
  throttle: "SHIP:CONTROL:MAINTHROTTLE",
  stageNumber: "SHIP:STAGENUM",
} as const;

export type LiveTelemetryKey = keyof typeof LIVE_TELEMETRY_EXPRESSIONS;
export type LiveTelemetryValues = Partial<Record<LiveTelemetryKey, string>>;

export function extractTelemetryValue(output: string, marker: string): string {
  const markerIndex = output.lastIndexOf(marker);
  if (markerIndex === -1) {
    throw new Error(`Missing telemetry marker: ${marker}`);
  }

  const start = markerIndex + marker.length;
  const lineEnd = output.slice(start).search(/[\r\n]/);
  const rawValue =
    lineEnd === -1 ? output.slice(start) : output.slice(start, start + lineEnd);
  return rawValue.replace(/[\x00-\x1f\x7f]/g, "").trim();
}

export function buildLiveTelemetrySnapshot(input: {
  bridgeSessionId: string;
  values: LiveTelemetryValues;
  timestamp?: string;
}): TelemetrySnapshot {
  const altitudeM = numberValue(input.values, "altitudeM");
  const terrainHeightM = numberValue(input.values, "terrainHeightM");
  const radarAltitudeM = Math.max(0, altitudeM - terrainHeightM);
  const timestamp = input.timestamp ?? new Date().toISOString();

  return {
    missionId: "mission-live",
    objectiveId: "objective-live-observe",
    bridgeSessionId: input.bridgeSessionId,
    scriptVersion: "live-readonly-1",
    scriptHash: "sha256:live-readonly",
    timestamp,
    vessel: {
      name: stringValue(input.values, "name", "Unknown Vessel"),
      status: normalizeKosStatus(stringValue(input.values, "status", "UNKNOWN")),
      body: stringValue(input.values, "body", "Unknown Body"),
      latitudeDeg: numberValue(input.values, "latitudeDeg"),
      longitudeDeg: numberValue(input.values, "longitudeDeg"),
      altitudeM,
      radarAltitudeM,
      verticalSpeedMps: numberValue(input.values, "verticalSpeedMps"),
      surfaceSpeedMps: numberValue(input.values, "surfaceSpeedMps"),
      orbitalSpeedMps: numberValue(input.values, "orbitalSpeedMps"),
      headingDeg: numberValue(input.values, "headingDeg"),
      pitchDeg: numberValue(input.values, "pitchDeg"),
      rollDeg: numberValue(input.values, "rollDeg"),
      apoapsisM: numberValue(input.values, "apoapsisM"),
      periapsisM: numberValue(input.values, "periapsisM"),
      timeToApoapsisS: numberValue(input.values, "timeToApoapsisS"),
      timeToPeriapsisS: numberValue(input.values, "timeToPeriapsisS"),
      orbitalPeriodS: numberValue(input.values, "orbitalPeriodS"),
      inclinationDeg: numberValue(input.values, "inclinationDeg"),
      eccentricity: numberValue(input.values, "eccentricity"),
      massT: numberValue(input.values, "massT"),
      availableThrustKn: numberValue(input.values, "availableThrustKn"),
      throttle: clamp(numberValue(input.values, "throttle"), 0, 1),
      stageNumber: Math.max(0, Math.trunc(numberValue(input.values, "stageNumber"))),
    },
    resources: [],
    authority: {
      steering: "unknown",
      throttle: "unknown",
      rawPitch: "unknown",
      rawRoll: "unknown",
      rawYaw: "unknown",
      wheelThrottle: "unknown",
      wheelSteering: "unknown",
      brakes: "unknown",
      gear: "unknown",
      sas: "unknown",
      rcs: "unknown",
      staging: "released",
    },
    objective: {
      phase: "live_observe",
      progress: 0,
      watchdogDeadline: new Date(Date.parse(timestamp) + 2000).toISOString(),
      stopCondition: "operator",
      abortCondition: "clear",
      activeBounds: {},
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

function stringValue(
  values: LiveTelemetryValues,
  key: LiveTelemetryKey,
  fallback: string,
): string {
  const value = values[key]?.trim();
  return value && value.length > 0 ? value : fallback;
}

function numberValue(values: LiveTelemetryValues, key: LiveTelemetryKey): number {
  const value = Number(values[key]);
  return Number.isFinite(value) ? value : 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
