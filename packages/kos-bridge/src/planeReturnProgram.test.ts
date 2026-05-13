import { describe, expect, test } from "bun:test";
import {
  buildPlaneReturnProgram,
  parsePlaneReturnProgramOutput,
  PLANE_RETURN_OUTPUT_MARKER,
} from "./planeReturnProgram";

describe("runway return kOS program", () => {
  test("generates raw-control runway controller and parses progress", () => {
    const source = buildPlaneReturnProgram({
      climbAltitudeM: 500,
      outboundDistanceM: 5_000,
      runwayLatitudeDeg: -0.0486,
      runwayLongitudeDeg: -74.7245,
    });

    expect(source).toContain("SET SHIP:CONTROL:PITCH");
    expect(source).toContain("SET SHIP:CONTROL:NEUTRALIZE TO TRUE.");
    expect(source).toContain(`${PLANE_RETURN_OUTPUT_MARKER}complete|`);

    const parsed = parsePlaneReturnProgramOutput(
      [
        `${PLANE_RETURN_OUTPUT_MARKER}telemetry|approach|descending|120|800|72`,
        `${PLANE_RETURN_OUTPUT_MARKER}complete|runway_return_complete`,
      ].join("\n"),
    );

    expect(parsed.complete).toBe(true);
    expect(parsed.events[0]).toEqual({
      phase: "approach",
      message: "descending",
      altitudeM: 120,
      distanceToRunwayM: 800,
      surfaceSpeedMps: 72,
    });
  });
});
