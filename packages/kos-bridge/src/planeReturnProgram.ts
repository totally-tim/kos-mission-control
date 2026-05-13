import { buildPlaneReturnLandingController } from "@kosmc/script-library";
import { stripTerminalEscapes } from "./welcomeMenu";
import {
  resolvePlaneReturnOptions,
  type PlaneReturnOptions,
  type PlaneReturnProgressEvent,
} from "./planeReturn";

export const PLANE_RETURN_PROGRAM_PREFIX = "0:/kosmc_plane_return_";
export const PLANE_RETURN_OUTPUT_MARKER = "__KOSMC_PLANE__";

export type ParsedPlaneReturnOutput = {
  events: PlaneReturnProgressEvent[];
  complete: boolean;
  error: string | null;
};

export function buildPlaneReturnProgram(
  input: PlaneReturnOptions = {},
): string {
  const options = resolvePlaneReturnOptions(input);
  return buildPlaneReturnLandingController({
    climbAltitudeM: options.climbAltitudeM,
    outboundDistanceM: options.outboundDistanceM,
    runwayLatitudeDeg: options.runwayLatitudeDeg,
    runwayLongitudeDeg: options.runwayLongitudeDeg,
    outputMarker: PLANE_RETURN_OUTPUT_MARKER,
  });
}

export function parsePlaneReturnProgramOutput(
  output: string,
): ParsedPlaneReturnOutput {
  const events: PlaneReturnProgressEvent[] = [];
  let complete = false;
  let error: string | null = null;

  for (const rawLine of stripTerminalEscapes(output).split(/\r?\n/)) {
    const markerIndex = rawLine.indexOf(PLANE_RETURN_OUTPUT_MARKER);
    if (markerIndex === -1) continue;

    const payload = rawLine.slice(markerIndex + PLANE_RETURN_OUTPUT_MARKER.length);
    if (payload.startsWith("error|")) {
      error = payload.slice("error|".length).trim() || "unknown_error";
      continue;
    }

    if (payload.startsWith("complete|")) {
      complete = true;
      continue;
    }

    if (payload.startsWith("telemetry|")) {
      const event = parsePlaneTelemetry(payload.slice("telemetry|".length));
      if (event) events.push(event);
    }
  }

  return { events, complete, error };
}

function parsePlaneTelemetry(payload: string): PlaneReturnProgressEvent | null {
  const [phase, message, altitudeM, distanceToRunwayM, surfaceSpeedMps] =
    payload.split("|");

  if (!phase || !message) return null;

  return {
    phase,
    message,
    altitudeM: numberField(altitudeM),
    distanceToRunwayM: numberField(distanceToRunwayM),
    surfaceSpeedMps: numberField(surfaceSpeedMps),
  };
}

function numberField(value: string | undefined): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}
