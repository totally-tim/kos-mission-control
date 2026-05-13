import { describe, expect, test } from "bun:test";
import {
  createOrbitAscentState,
  planAscentControl,
  planSpaceBurnControl,
  resolveOrbitAscentOptions,
  type OrbitAscentFlightTelemetry,
} from "./orbitAscent";

const baseTelemetry: OrbitAscentFlightTelemetry = {
  status: "FLYING",
  altitudeM: 20_000,
  verticalSpeedMps: 700,
  apoapsisM: 50_000,
  periapsisM: -585_000,
  etaApoapsisS: 85,
  availableThrustKn: 2_400,
  stage: 3,
  eccentricity: 0.95,
  orbitalSpeedMps: 1_600,
};

describe("orbit ascent controller", () => {
  test("defaults to a lower ascent cutoff so circularization has apoapsis margin", () => {
    const options = resolveOrbitAscentOptions({
      targetApoapsisM: 100_000,
    });

    expect(options.ascentCutoffApoapsisM).toBe(90_000);
    expect(options.circularizationLeadTimeS).toBe(25);
  });

  test("plans strap-on booster separation when thrust drops after SRB burnout", () => {
    const state = createOrbitAscentState({ nowMs: 0 });
    state.peakAscentThrustKn = 2_435;
    state.lastStageAtMs = 0;

    const decision = planAscentControl(
      state,
      {
        ...baseTelemetry,
        altitudeM: 21_000,
        availableThrustKn: 1_100,
        stage: 3,
      },
      {
        nowMs: 31_000,
        targetApoapsisM: 100_000,
      },
    );

    expect(decision.stage).toEqual({ reason: "strap_on_burnout" });
  });

  test("does not plan strap-on separation before a real burnout signature", () => {
    const state = createOrbitAscentState({ nowMs: 0 });
    state.peakAscentThrustKn = 2_435;
    state.lastStageAtMs = 0;

    const decision = planAscentControl(
      state,
      {
        ...baseTelemetry,
        altitudeM: 12_000,
        availableThrustKn: 2_100,
        stage: 3,
      },
      {
        nowMs: 20_000,
        targetApoapsisM: 100_000,
      },
    );

    expect(decision.stage).toBeNull();
  });

  test("keeps ascent throttle above zero until the cutoff apoapsis is reached", () => {
    const state = createOrbitAscentState({ nowMs: 0 });

    const decision = planAscentControl(
      state,
      {
        ...baseTelemetry,
        apoapsisM: 99_200,
      },
      {
        nowMs: 80_000,
        targetApoapsisM: 100_000,
      },
    );

    expect(decision.throttle).toBeGreaterThan(0);
  });

  test("uses RCS and waits for alignment before a space burn", () => {
    const waiting = planSpaceBurnControl(
      {
        ...baseTelemetry,
        status: "ORBITING",
        apoapsisM: 110_000,
        periapsisM: 89_000,
      },
      {
        burn: "prograde",
        elapsedSinceSteeringLockMs: 1_000,
        targetPeriapsisM: 99_000,
        targetApoapsisM: 100_000,
        rcsSettleMs: 3_000,
      },
    );

    expect(waiting).toMatchObject({
      rcs: true,
      steering: "prograde",
      throttle: 0,
      waitForAlignment: true,
    });

    const aligned = planSpaceBurnControl(
      {
        ...baseTelemetry,
        status: "ORBITING",
        apoapsisM: 110_000,
        periapsisM: 89_000,
      },
      {
        burn: "prograde",
        elapsedSinceSteeringLockMs: 3_500,
        targetPeriapsisM: 99_000,
        targetApoapsisM: 100_000,
        rcsSettleMs: 3_000,
      },
    );

    expect(aligned.rcs).toBe(true);
    expect(aligned.throttle).toBeGreaterThan(0);
    expect(aligned.waitForAlignment).toBe(false);
  });

  test("uses high circularization throttle while periapsis is far below target", () => {
    const decision = planSpaceBurnControl(
      {
        ...baseTelemetry,
        status: "SUB_ORBITAL",
        apoapsisM: 100_000,
        periapsisM: -100_000,
      },
      {
        burn: "prograde",
        elapsedSinceSteeringLockMs: 5_000,
        targetPeriapsisM: 99_000,
        targetApoapsisM: 100_000,
        rcsSettleMs: 3_000,
      },
    );

    expect(decision.throttle).toBe(1);
  });
});
