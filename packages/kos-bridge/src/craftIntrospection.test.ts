import { describe, expect, test } from "bun:test";
import {
  classifyCraftCapabilities,
  parseStageSnapshot,
} from "./craftIntrospection";

describe("craft introspection", () => {
  test("parses staged resources, engines, RCS and stage countdown convention", () => {
    const snapshot = parseStageSnapshot(
      [
        "__KOSMC_STAGE__stage|3",
        "__KOSMC_STAGE__engine|2|Mainsail|active|1379.5",
        "__KOSMC_STAGE__engine|2|Kickback SRB|active|670.0",
        "__KOSMC_STAGE__resource|SolidFuel|1200|1200",
        "__KOSMC_STAGE__resource|LiquidFuel|900|900",
        "__KOSMC_STAGE__rcs|4",
      ].join("\n"),
    );

    expect(snapshot.stageNumber).toBe(3);
    expect(snapshot.stageConvention).toBe("ksp-countdown");
    expect(snapshot.engines).toHaveLength(2);
    expect(snapshot.rcsThrusterCount).toBe(4);
  });

  test("classifies unknown control capabilities explicitly", () => {
    const result = classifyCraftCapabilities({
      vesselStatus: "PRELAUNCH",
      engines: [],
      rcsThrusterCount: 0,
      actionGroups: [],
      resources: [],
    });

    expect(result.blockers).toContain("no_engines_detected");
    expect(result.unknowns).toContainEqual({
      field: "reaction_wheels",
      reason:
        "kOS does not expose a simple vessel-level reaction wheel authority boolean",
    });
  });
});
