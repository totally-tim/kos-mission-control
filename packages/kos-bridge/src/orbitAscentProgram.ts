import {
  resolveOrbitAscentOptions,
  type OrbitAscentFlightTelemetry,
  type OrbitAscentOptions,
  type OrbitAscentProgressEvent,
} from "./orbitAscent";
import { buildRocketAscentController } from "@kosmc/script-library";
import { stripTerminalEscapes } from "./welcomeMenu";

export const ORBIT_ASCENT_PROGRAM_PREFIX = "0:/kosmc_orbit_ascent_";
export const ORBIT_ASCENT_TEMP_PROGRAM_PREFIX = "0:/kosmc_orbit_ascent_";
export const ORBIT_ASCENT_OUTPUT_MARKER = "__KOSMC_ASCENT__";

export type ParsedOrbitAscentOutput = {
  events: OrbitAscentProgressEvent[];
  complete: boolean;
  error: string | null;
};

export function buildOrbitAscentProgram(
  input: OrbitAscentOptions = {},
): string {
  const options = resolveOrbitAscentOptions(input);
  return buildRocketAscentController({
    targetApoapsisM: options.targetApoapsisM,
    targetPeriapsisM: options.targetPeriapsisM,
    ascentCutoffApoapsisM: options.ascentCutoffApoapsisM,
    maxApoapsisM: options.maxApoapsisM,
    minPeriapsisM: options.minPeriapsisM,
    circularizationLeadTimeS: options.circularizationLeadTimeS,
    rcsSettleS: options.rcsSettleMs / 1000,
    ascentTimeoutS: options.ascentTimeoutMs / 1000,
    coastTimeoutS: options.coastTimeoutMs / 1000,
    burnTimeoutS: options.burnTimeoutMs / 1000,
    outputMarker: ORBIT_ASCENT_OUTPUT_MARKER,
    stagingPlan: {
      allowAutoStaging: true,
      strapOnStageNumbers: [3],
      orbitalInsertionStage: 2,
      maxStageEvents: 4,
      stageCooldownS: 4,
    },
  });
}

export function parseOrbitAscentProgramOutput(
  output: string,
): ParsedOrbitAscentOutput {
  const events: OrbitAscentProgressEvent[] = [];
  let complete = false;
  let error: string | null = null;

  for (const rawLine of stripTerminalEscapes(output).split(/\r?\n/)) {
    const markerIndex = rawLine.indexOf(ORBIT_ASCENT_OUTPUT_MARKER);
    if (markerIndex === -1) continue;

    const payload = rawLine.slice(markerIndex + ORBIT_ASCENT_OUTPUT_MARKER.length);
    if (payload.startsWith("error|")) {
      error = payload.slice("error|".length).trim() || "unknown_error";
      continue;
    }

    if (payload.startsWith("complete|")) {
      complete = true;
      const event = parseTelemetryEvent(payload.slice("complete|".length));
      if (event) events.push(event);
      continue;
    }

    if (payload.startsWith("telemetry|")) {
      const event = parseTelemetryEvent(payload.slice("telemetry|".length));
      if (event) events.push(event);
    }
  }

  return { events, complete, error };
}

export function kerboscriptStringLiteral(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

function parseTelemetryEvent(payload: string): OrbitAscentProgressEvent | null {
  const [
    phase,
    message,
    status,
    altitudeM,
    verticalSpeedMps,
    apoapsisM,
    periapsisM,
    etaApoapsisS,
    availableThrustKn,
    stage,
    eccentricity,
    orbitalSpeedMps,
  ] = payload.split("|");

  if (!phase || !message || !status) {
    return null;
  }

  return {
    phase: parsePhase(phase),
    message,
    telemetry: {
      status,
      altitudeM: numberField(altitudeM),
      verticalSpeedMps: numberField(verticalSpeedMps),
      apoapsisM: numberField(apoapsisM),
      periapsisM: numberField(periapsisM),
      etaApoapsisS: numberField(etaApoapsisS),
      availableThrustKn: numberField(availableThrustKn),
      stage: Math.trunc(numberField(stage)),
      eccentricity: numberField(eccentricity),
      orbitalSpeedMps: numberField(orbitalSpeedMps),
    },
  };
}

function parsePhase(phase: string): OrbitAscentProgressEvent["phase"] {
  if (
    phase === "ascent" ||
    phase === "coast" ||
    phase === "circularize" ||
    phase === "trim" ||
    phase === "complete"
  ) {
    return phase;
  }
  return "ascent";
}

function numberField(value: string | undefined): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}
