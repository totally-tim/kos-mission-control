import { describe, expect, test } from "bun:test";
import { validateKerboscriptTemplate } from "./validateKerboscript";
import { PLANE_RAW_RELEASE_TEMPLATE, ROCKET_HOLD_TEMPLATE } from "./templates";

describe("KerboScript template validation", () => {
  test("rocket cooked-control template has explicit unlock and no wait in locks", () => {
    expect(validateKerboscriptTemplate(ROCKET_HOLD_TEMPLATE)).toEqual([]);
  });

  test("plane raw-control release uses neutralize", () => {
    expect(validateKerboscriptTemplate(PLANE_RAW_RELEASE_TEMPLATE)).toEqual([]);
  });

  test("rejects wait inside non-control lock expressions", () => {
    expect(validateKerboscriptTemplate("LOCK ALTITUDE TO WAIT 1.")).toContain(
      "lock_expression_contains_wait",
    );
  });

  test("rejects wait inside lock expressions after decimal literals", () => {
    expect(validateKerboscriptTemplate("LOCK ALTITUDE TO 1.0 + WAIT 1.")).toContain(
      "lock_expression_contains_wait",
    );
  });

  test("rejects cooked control when unlocks only appear in strings", () => {
    const errors = validateKerboscriptTemplate(`
      LOCK THROTTLE TO 1.
      PRINT "UNLOCK THROTTLE UNLOCK STEERING".
    `);

    expect(errors).toContain("cooked_control_missing_unlock");
  });

  test("rejects raw control when neutralize only appears in strings", () => {
    const errors = validateKerboscriptTemplate(`
      SET SHIP:CONTROL:PITCH TO 0.
      PRINT "SHIP:CONTROL:NEUTRALIZE TO TRUE".
    `);

    expect(errors).toContain("raw_control_missing_neutralize");
  });

  test("rejects invented file APIs and wait inside lock expressions", () => {
    const errors = validateKerboscriptTemplate(`
      LOCK THROTTLE TO wait 1.
      SET f TO OPEN("x.ks").
      f:CLEAR().
      f:WRITE("bad").
      f:WRITELN("bad").
    `);

    expect(errors).toContain("lock_expression_contains_wait");
    expect(errors).toContain("uses_undocumented_volume_file_clear");
    expect(errors).toContain("uses_undocumented_volume_file_write");
  });
});
