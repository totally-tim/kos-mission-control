import { describe, expect, test } from "bun:test";
import { buildRocketAscentController } from "./rocketAscentController";
import { validateKerboscriptTemplate } from "./validateKerboscript";

describe("rocket ascent controller", () => {
  test("stages strap-on boosters before main engine cutoff", () => {
    const source = buildRocketAscentController({
      targetApoapsisM: 100000,
      targetPeriapsisM: 99000,
      stagingPlan: {
        allowAutoStaging: true,
        strapOnStageNumbers: [3],
        orbitalInsertionStage: 2,
      },
    });

    expect(source).toContain("strap_on_burnout");
    expect(source).toContain("SolidFuel");
    expect(source).toContain("STAGE.");
    expect(source.indexOf("strap_on_burnout")).toBeLessThan(
      source.indexOf("ascent_cutoff"),
    );
  });

  test("uses RCS during coast and circularization alignment", () => {
    const source = buildRocketAscentController({
      targetApoapsisM: 100000,
      targetPeriapsisM: 99000,
      stagingPlan: {
        allowAutoStaging: true,
        strapOnStageNumbers: [3],
        orbitalInsertionStage: 2,
      },
    });

    expect(source).toContain("RCS ON.");
    expect(source).toContain("LOCK STEERING TO PROGRADE.");
    expect(source).toContain("KOSMC_RCS_SETTLE");
    expect(validateKerboscriptTemplate(source)).toEqual([]);
  });
});
