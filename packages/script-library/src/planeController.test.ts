import { describe, expect, test } from "bun:test";
import { buildPlaneReturnLandingController } from "./planeController";
import { validateKerboscriptTemplate } from "./validateKerboscript";

describe("plane controller", () => {
  test("uses raw controls and releases every raw authority on abort", () => {
    const source = buildPlaneReturnLandingController({
      climbAltitudeM: 1000,
      outboundDistanceM: 5000,
      runwayLatitudeDeg: -0.0486,
      runwayLongitudeDeg: -74.7245,
    });

    expect(source).toContain("SET SHIP:CONTROL:PITCH");
    expect(source).toContain("SET SHIP:CONTROL:ROLL");
    expect(source).toContain("SET SHIP:CONTROL:YAW");
    expect(source).toContain("SET SHIP:CONTROL:NEUTRALIZE TO TRUE.");
    expect(source).toContain("BRAKES ON.");
    expect(validateKerboscriptTemplate(source)).toEqual([]);
  });

  test("contains takeoff, outbound, return, approach, flare, rollout phases", () => {
    const source = buildPlaneReturnLandingController({
      climbAltitudeM: 1000,
      outboundDistanceM: 5000,
      runwayLatitudeDeg: -0.0486,
      runwayLongitudeDeg: -74.7245,
    });

    for (const phase of [
      "takeoff",
      "outbound",
      "return",
      "approach",
      "flare",
      "rollout",
    ]) {
      expect(source).toContain(phase);
    }
  });
});
