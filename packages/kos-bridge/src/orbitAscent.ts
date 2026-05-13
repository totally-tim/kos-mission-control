export type OrbitAscentFlightTelemetry = {
  status: string;
  altitudeM: number;
  verticalSpeedMps: number;
  apoapsisM: number;
  periapsisM: number;
  etaApoapsisS: number;
  availableThrustKn: number;
  stage: number;
  eccentricity: number;
  orbitalSpeedMps: number;
};

export type OrbitAscentState = {
  peakAscentThrustKn: number;
  lastStageAtMs: number;
  strapOnBurnoutStaged: boolean;
};

export type OrbitAscentOptions = {
  targetApoapsisM?: number;
  ascentCutoffApoapsisM?: number;
  targetPeriapsisM?: number;
  maxApoapsisM?: number;
  minPeriapsisM?: number;
  circularizationLeadTimeS?: number;
  rcsSettleMs?: number;
  ascentTimeoutMs?: number;
  coastTimeoutMs?: number;
  burnTimeoutMs?: number;
};

export type ResolvedOrbitAscentOptions = Required<OrbitAscentOptions>;

export type OrbitAscentProgressEvent = {
  phase: "ascent" | "coast" | "circularize" | "trim" | "complete";
  message: string;
  telemetry: OrbitAscentFlightTelemetry;
};

export type OrbitAscentRunResult = {
  ok: true;
  events: OrbitAscentProgressEvent[];
};

export type OrbitAscentCallbacks = {
  onEvent?: (event: OrbitAscentProgressEvent) => void | Promise<void>;
};

export type OrbitAscentControlDecision = {
  pitchDeg: number;
  throttle: number;
  stage: { reason: "engine_out" | "strap_on_burnout" } | null;
};

export type SpaceBurnControlDecision = {
  rcs: true;
  steering: "prograde" | "retrograde";
  throttle: number;
  waitForAlignment: boolean;
};

export type OrbitAscentControlInput = {
  nowMs: number;
  targetApoapsisM: number;
};

export type SpaceBurnControlInput = {
  burn: "prograde" | "retrograde";
  elapsedSinceSteeringLockMs: number;
  targetPeriapsisM: number;
  targetApoapsisM: number;
  rcsSettleMs: number;
};

export function resolveOrbitAscentOptions(
  input: OrbitAscentOptions = {},
): ResolvedOrbitAscentOptions {
  const targetApoapsisM = input.targetApoapsisM ?? 100_000;
  return {
    targetApoapsisM,
    ascentCutoffApoapsisM:
      input.ascentCutoffApoapsisM ?? Math.max(80_000, targetApoapsisM - 10_000),
    targetPeriapsisM: input.targetPeriapsisM ?? 99_000,
    maxApoapsisM: input.maxApoapsisM ?? 112_000,
    minPeriapsisM: input.minPeriapsisM ?? 95_000,
    circularizationLeadTimeS: input.circularizationLeadTimeS ?? 25,
    rcsSettleMs: input.rcsSettleMs ?? 3_000,
    ascentTimeoutMs: input.ascentTimeoutMs ?? 600_000,
    coastTimeoutMs: input.coastTimeoutMs ?? 900_000,
    burnTimeoutMs: input.burnTimeoutMs ?? 600_000,
  };
}

export function createOrbitAscentState(input: { nowMs: number }): OrbitAscentState {
  return {
    peakAscentThrustKn: 0,
    lastStageAtMs: input.nowMs,
    strapOnBurnoutStaged: false,
  };
}

export function planAscentControl(
  state: OrbitAscentState,
  telemetry: OrbitAscentFlightTelemetry,
  input: OrbitAscentControlInput,
): OrbitAscentControlDecision {
  state.peakAscentThrustKn = Math.max(
    state.peakAscentThrustKn,
    telemetry.availableThrustKn,
  );

  return {
    pitchDeg: gravityTurnPitch(telemetry.altitudeM),
    throttle: ascentThrottle(telemetry.apoapsisM, input.targetApoapsisM),
    stage: ascentStageDecision(state, telemetry, input.nowMs),
  };
}

export function planSpaceBurnControl(
  telemetry: OrbitAscentFlightTelemetry,
  input: SpaceBurnControlInput,
): SpaceBurnControlDecision {
  const waitForAlignment = input.elapsedSinceSteeringLockMs < input.rcsSettleMs;
  return {
    rcs: true,
    steering: input.burn,
    throttle: waitForAlignment ? 0 : spaceBurnThrottle(telemetry, input),
    waitForAlignment,
  };
}

export function gravityTurnPitch(altitudeM: number): number {
  const turnStartM = 500;
  const turnEndM = 45_000;
  const fraction = clamp((altitudeM - turnStartM) / (turnEndM - turnStartM), 0, 1);
  return Math.max(5, 90 - 85 * fraction);
}

function ascentThrottle(apoapsisM: number, targetApoapsisM: number): number {
  const apoapsisError = targetApoapsisM - apoapsisM;
  if (apoapsisError <= 0) return 0;
  if (apoapsisError < 1_000) return 0.08;
  if (apoapsisError < 5_000) return 0.2;
  if (apoapsisError < 15_000) return 0.45;
  return 1;
}

function ascentStageDecision(
  state: OrbitAscentState,
  telemetry: OrbitAscentFlightTelemetry,
  nowMs: number,
): OrbitAscentControlDecision["stage"] {
  if (telemetry.stage <= 0 || nowMs - state.lastStageAtMs < 4_000) {
    return null;
  }

  if (telemetry.availableThrustKn < 1) {
    return { reason: "engine_out" };
  }

  const thrustDropRatio =
    state.peakAscentThrustKn <= 0
      ? 0
      : telemetry.availableThrustKn / state.peakAscentThrustKn;
  if (
    !state.strapOnBurnoutStaged &&
    telemetry.altitudeM > 15_000 &&
    state.peakAscentThrustKn > 1_500 &&
    telemetry.availableThrustKn > 100 &&
    thrustDropRatio < 0.6
  ) {
    return { reason: "strap_on_burnout" };
  }

  return null;
}

function spaceBurnThrottle(
  telemetry: OrbitAscentFlightTelemetry,
  input: SpaceBurnControlInput,
): number {
  if (input.burn === "retrograde") {
    const apoapsisError = telemetry.apoapsisM - input.targetApoapsisM;
    if (apoapsisError <= 0) return 0;
    if (apoapsisError < 1_500) return 0.025;
    if (apoapsisError < 5_000) return 0.05;
    return 0.1;
  }

  const periapsisError = input.targetPeriapsisM - telemetry.periapsisM;
  if (periapsisError <= 0) return 0;
  if (periapsisError < 1_000) return 0.05;
  if (periapsisError < 4_000) return 0.12;
  if (periapsisError < 10_000) return 0.35;
  if (periapsisError < 40_000) return 0.7;
  return 1;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
