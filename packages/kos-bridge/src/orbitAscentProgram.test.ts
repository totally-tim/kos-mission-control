import { describe, expect, test } from "bun:test";
import {
  buildOrbitAscentProgram,
  kerboscriptStringLiteral,
  parseOrbitAscentProgramOutput,
} from "./orbitAscentProgram";

describe("orbit ascent kOS program", () => {
  test("generates an onboard controller with SRB staging and RCS circularization", () => {
    const program = buildOrbitAscentProgram();

    expect(program).toContain("SET KOSMC_ASCENT_AP TO 90000.");
    expect(program).toContain("KOSMC_STAGE_EVENT(\"strap_on_burnout\")");
    expect(program).toContain("RCS ON.");
    expect(program).toContain("LOCK STEERING TO PROGRADE.");
    expect(program).toContain("KOSMC_FAIL(\"apoapsis_overshoot\")");
    expect(program).toContain("SET KOSMC_THROTTLE TO 1.");
    expect(program).toContain("LOCK THROTTLE TO KOSMC_THROTTLE.");
    expect(program).toContain("UNLOCK THROTTLE.");
    expect(program).toContain("UNLOCK STEERING.");
    expect(program).not.toContain(":CLEAR");
    expect(program).not.toContain(":WRITE");
    expect(program).not.toContain(":WRITELN");
    expect(program).not.toContain("OPEN(");
  });

  test("escapes source lines for LOG-based telnet deployment", () => {
    expect(kerboscriptStringLiteral('PRINT "quoted".')).toBe(
      '"PRINT ""quoted""."',
    );
  });

  test("parses telemetry and completion records from kOS output", () => {
    const parsed = parseOrbitAscentProgramOutput(`
RUNPATH("0:/kosmc_orbit_ascent.ks").
__KOSMC_ASCENT__telemetry|ascent|staged_strap_on_burnout|FLYING|21000|700|50000|-550000|80|1100|3|0.9|1600
__KOSMC_ASCENT__complete|complete|orbit_ascent_complete|ORBITING|100100|0|100500|99050|10|0|1|0.01|2240
>`);

    expect(parsed.error).toBeNull();
    expect(parsed.complete).toBe(true);
    expect(parsed.events).toHaveLength(2);
    expect(parsed.events[0]).toMatchObject({
      phase: "ascent",
      message: "staged_strap_on_burnout",
      telemetry: {
        status: "FLYING",
        altitudeM: 21000,
        apoapsisM: 50000,
        stage: 3,
      },
    });
    expect(parsed.events[1]).toMatchObject({
      phase: "complete",
      message: "orbit_ascent_complete",
      telemetry: {
        status: "ORBITING",
        apoapsisM: 100500,
        periapsisM: 99050,
      },
    });
  });

  test("parses kOS-side failure records", () => {
    const parsed = parseOrbitAscentProgramOutput(
      "__KOSMC_ASCENT__error|orbit_bounds_missed\r\n>",
    );

    expect(parsed).toMatchObject({
      complete: false,
      error: "orbit_bounds_missed",
    });
  });
});
