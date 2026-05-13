export type RocketStagingPlan = {
  allowAutoStaging: boolean;
  strapOnStageNumbers: number[];
  orbitalInsertionStage: number;
  maxStageEvents?: number;
  stageCooldownS?: number;
};

export type RocketAscentControllerInput = {
  targetApoapsisM: number;
  targetPeriapsisM: number;
  ascentCutoffApoapsisM?: number;
  maxApoapsisM?: number;
  minPeriapsisM?: number;
  circularizationLeadTimeS?: number;
  rcsSettleS?: number;
  ascentTimeoutS?: number;
  coastTimeoutS?: number;
  burnTimeoutS?: number;
  outputMarker?: string;
  stagingPlan: RocketStagingPlan;
};

export function buildRocketAscentController(
  input: RocketAscentControllerInput,
): string {
  const targetApoapsisM = input.targetApoapsisM;
  const targetPeriapsisM = input.targetPeriapsisM;
  const ascentCutoffApoapsisM =
    input.ascentCutoffApoapsisM ?? Math.max(80_000, targetApoapsisM - 10_000);
  const maxApoapsisM = input.maxApoapsisM ?? targetApoapsisM + 12_000;
  const minPeriapsisM = input.minPeriapsisM ?? targetPeriapsisM - 4_000;
  const marker = input.outputMarker ?? "__KOSMC_ASCENT__";
  const strapStages = input.stagingPlan.strapOnStageNumbers.join(", ");

  const lines = [
    `SET KOSMC_TARGET_AP TO ${ksNumber(targetApoapsisM)}.`,
    `SET KOSMC_ASCENT_AP TO ${ksNumber(ascentCutoffApoapsisM)}.`,
    `SET KOSMC_TARGET_PE TO ${ksNumber(targetPeriapsisM)}.`,
    `SET KOSMC_MAX_AP TO ${ksNumber(maxApoapsisM)}.`,
    `SET KOSMC_MIN_PE TO ${ksNumber(minPeriapsisM)}.`,
    `SET KOSMC_LEAD_TIME TO ${ksNumber(input.circularizationLeadTimeS ?? 25)}.`,
    `SET KOSMC_RCS_SETTLE TO ${ksNumber(input.rcsSettleS ?? 3)}.`,
    `SET KOSMC_ASCENT_TIMEOUT TO ${ksNumber(input.ascentTimeoutS ?? 240)}.`,
    `SET KOSMC_COAST_TIMEOUT TO ${ksNumber(input.coastTimeoutS ?? 420)}.`,
    `SET KOSMC_BURN_TIMEOUT TO ${ksNumber(input.burnTimeoutS ?? 240)}.`,
    `SET KOSMC_ALLOW_STAGING TO ${input.stagingPlan.allowAutoStaging ? "TRUE" : "FALSE"}.`,
    `SET KOSMC_ORBIT_STAGE TO ${ksNumber(input.stagingPlan.orbitalInsertionStage)}.`,
    `SET KOSMC_MAX_STAGE_EVENTS TO ${ksNumber(input.stagingPlan.maxStageEvents ?? 4)}.`,
    `SET KOSMC_STAGE_COOLDOWN TO ${ksNumber(input.stagingPlan.stageCooldownS ?? 4)}.`,
    `SET KOSMC_STRAP_STAGE_NUMBERS TO LIST(${strapStages}).`,
    "SET KOSMC_THROTTLE TO 0.",
    "SET KOSMC_PITCH TO 90.",
    "SET KOSMC_ABORTED TO FALSE.",
    "SET KOSMC_STRAP_STAGED TO FALSE.",
    "SET KOSMC_PEAK_THRUST TO 0.",
    "SET KOSMC_STAGE_EVENTS TO 0.",
    "SET KOSMC_LAST_STAGE TO TIME:SECONDS.",
    "SET KOSMC_LAST_REPORT TO TIME:SECONDS - 10.",
    "",
    "FUNCTION KOSMC_FIELDS {",
    "  PARAMETER KOSMC_PHASE.",
    "  PARAMETER KOSMC_MESSAGE.",
    `  RETURN KOSMC_PHASE + "|" + KOSMC_MESSAGE + "|" + SHIP:STATUS + "|" + SHIP:ALTITUDE + "|" + SHIP:VERTICALSPEED + "|" + SHIP:APOAPSIS + "|" + SHIP:PERIAPSIS + "|" + ETA:APOAPSIS + "|" + SHIP:AVAILABLETHRUST + "|" + SHIP:STAGENUM + "|" + SHIP:OBT:ECCENTRICITY + "|" + SHIP:VELOCITY:ORBIT:MAG.`,
    "}.",
    "",
    "FUNCTION KOSMC_TELEMETRY {",
    "  PARAMETER KOSMC_PHASE.",
    "  PARAMETER KOSMC_MESSAGE.",
    `  PRINT "${marker}telemetry|" + KOSMC_FIELDS(KOSMC_PHASE, KOSMC_MESSAGE).`,
    "}.",
    "",
    "FUNCTION KOSMC_COMPLETE {",
    "  PARAMETER KOSMC_PHASE.",
    "  PARAMETER KOSMC_MESSAGE.",
    `  PRINT "${marker}complete|" + KOSMC_FIELDS(KOSMC_PHASE, KOSMC_MESSAGE).`,
    "}.",
    "",
    "FUNCTION KOSMC_RELEASE {",
    "  SET KOSMC_THROTTLE TO 0.",
    "  RCS OFF.",
    "  UNLOCK THROTTLE.",
    "  UNLOCK STEERING.",
    `  PRINT "${marker}authority|released_cooked_steering_throttle_rcs".`,
    "}.",
    "",
    "FUNCTION KOSMC_FAIL {",
    "  PARAMETER KOSMC_REASON.",
    "  IF NOT KOSMC_ABORTED {",
    "    SET KOSMC_ABORTED TO TRUE.",
    "    KOSMC_TELEMETRY(\"error\", KOSMC_REASON).",
    "    KOSMC_RELEASE().",
    `    PRINT "${marker}error|" + KOSMC_REASON.`,
    "  }.",
    "}.",
    "",
    "FUNCTION KOSMC_REPORT_EVERY {",
    "  PARAMETER KOSMC_PHASE.",
    "  PARAMETER KOSMC_MESSAGE.",
    "  IF TIME:SECONDS - KOSMC_LAST_REPORT >= 2 {",
    "    KOSMC_TELEMETRY(KOSMC_PHASE, KOSMC_MESSAGE).",
    "    SET KOSMC_LAST_REPORT TO TIME:SECONDS.",
    "  }.",
    "}.",
    "",
    "FUNCTION KOSMC_STAGE_EVENT {",
    "  PARAMETER KOSMC_REASON.",
    "  STAGE.",
    "  SET KOSMC_STAGE_EVENTS TO KOSMC_STAGE_EVENTS + 1.",
    "  SET KOSMC_LAST_STAGE TO TIME:SECONDS.",
    "  IF KOSMC_REASON = \"strap_on_burnout\" { SET KOSMC_STRAP_STAGED TO TRUE. }.",
    "  KOSMC_TELEMETRY(\"ascent\", \"staged_\" + KOSMC_REASON).",
    "  WAIT 1.",
    "}.",
    "",
    "FUNCTION KOSMC_SOLIDFUEL_LEFT {",
    "  SET KOSMC_SOLID_LEFT TO 0.",
    "  FOR R IN SHIP:RESOURCES {",
    "    IF R:NAME = \"SolidFuel\" { SET KOSMC_SOLID_LEFT TO KOSMC_SOLID_LEFT + R:AMOUNT. }.",
    "  }.",
    "  RETURN KOSMC_SOLID_LEFT.",
    "}.",
    "",
    "FUNCTION KOSMC_IS_STRAP_STAGE {",
    "  FOR KOSMC_STAGE IN KOSMC_STRAP_STAGE_NUMBERS {",
    "    IF SHIP:STAGENUM = KOSMC_STAGE { RETURN TRUE. }.",
    "  }.",
    "  RETURN FALSE.",
    "}.",
    "",
    "FUNCTION KOSMC_STAGE_IF_NEEDED {",
    "  IF NOT KOSMC_ALLOW_STAGING { RETURN. }.",
    "  IF SHIP:STAGENUM <= 0 { RETURN. }.",
    "  IF KOSMC_STAGE_EVENTS >= KOSMC_MAX_STAGE_EVENTS { RETURN. }.",
    "  IF TIME:SECONDS - KOSMC_LAST_STAGE < KOSMC_STAGE_COOLDOWN { RETURN. }.",
    "  IF KOSMC_IS_STRAP_STAGE() AND NOT KOSMC_STRAP_STAGED {",
    "    IF KOSMC_SOLIDFUEL_LEFT() < 1 { KOSMC_STAGE_EVENT(\"strap_on_burnout\"). RETURN. }.",
    "    IF KOSMC_PEAK_THRUST > 1500 AND SHIP:AVAILABLETHRUST > 100 AND SHIP:AVAILABLETHRUST / KOSMC_PEAK_THRUST < 0.6 { KOSMC_STAGE_EVENT(\"strap_on_burnout\"). RETURN. }.",
    "  }.",
    "  IF KOSMC_THROTTLE > 0.1 AND SHIP:AVAILABLETHRUST < 1 { KOSMC_STAGE_EVENT(\"engine_out\"). }.",
    "}.",
    "",
    "FUNCTION KOSMC_ASCENT_CONTROL {",
    "  IF SHIP:AVAILABLETHRUST > KOSMC_PEAK_THRUST { SET KOSMC_PEAK_THRUST TO SHIP:AVAILABLETHRUST. }.",
    "  SET KOSMC_TURN TO (SHIP:ALTITUDE - 500) / 44500.",
    "  IF KOSMC_TURN < 0 { SET KOSMC_TURN TO 0. }.",
    "  IF KOSMC_TURN > 1 { SET KOSMC_TURN TO 1. }.",
    "  SET KOSMC_PITCH TO 90 - (85 * KOSMC_TURN).",
    "  IF KOSMC_PITCH < 5 { SET KOSMC_PITCH TO 5. }.",
    "  SET KOSMC_AP_ERR TO KOSMC_ASCENT_AP - SHIP:APOAPSIS.",
    "  IF KOSMC_AP_ERR <= 0 { SET KOSMC_THROTTLE TO 0. } ELSE IF KOSMC_AP_ERR < 1000 { SET KOSMC_THROTTLE TO 0.08. } ELSE IF KOSMC_AP_ERR < 5000 { SET KOSMC_THROTTLE TO 0.2. } ELSE IF KOSMC_AP_ERR < 15000 { SET KOSMC_THROTTLE TO 0.45. } ELSE { SET KOSMC_THROTTLE TO 1. }.",
    "}.",
    "",
    "FUNCTION KOSMC_SPACE_BURN_CONTROL {",
    "  SET KOSMC_PE_ERR TO KOSMC_TARGET_PE - SHIP:PERIAPSIS.",
    "  IF KOSMC_PE_ERR <= 0 { SET KOSMC_THROTTLE TO 0. } ELSE IF KOSMC_PE_ERR < 1000 { SET KOSMC_THROTTLE TO 0.05. } ELSE IF KOSMC_PE_ERR < 4000 { SET KOSMC_THROTTLE TO 0.12. } ELSE IF KOSMC_PE_ERR < 10000 { SET KOSMC_THROTTLE TO 0.35. } ELSE IF KOSMC_PE_ERR < 40000 { SET KOSMC_THROTTLE TO 0.7. } ELSE { SET KOSMC_THROTTLE TO 1. }.",
    "}.",
    "",
    "WHEN CONFIG:SUPPRESSAUTOPILOT THEN { KOSMC_FAIL(\"manual_takeover\"). PRESERVE. }.",
    "",
    "SAS OFF.",
    "RCS OFF.",
    "LOCK THROTTLE TO KOSMC_THROTTLE.",
    "LOCK STEERING TO HEADING(90, KOSMC_PITCH).",
    "SET KOSMC_THROTTLE TO 1.",
    "KOSMC_TELEMETRY(\"ascent\", \"launch_staging\").",
    "STAGE.",
    "SET KOSMC_LAST_STAGE TO TIME:SECONDS.",
    "SET KOSMC_ASCENT_START TO TIME:SECONDS.",
    "",
    "UNTIL SHIP:APOAPSIS >= KOSMC_ASCENT_AP OR KOSMC_ABORTED {",
    "  IF TIME:SECONDS - KOSMC_ASCENT_START > KOSMC_ASCENT_TIMEOUT { KOSMC_FAIL(\"ascent_timeout\"). BREAK. }.",
    "  KOSMC_ASCENT_CONTROL().",
    "  KOSMC_STAGE_IF_NEEDED().",
    "  IF SHIP:ALTITUDE > 2000 AND SHIP:VERTICALSPEED < -50 { KOSMC_FAIL(\"negative_vertical_speed\"). BREAK. }.",
    "  KOSMC_REPORT_EVERY(\"ascent\", \"powered_ascent\").",
    "  WAIT 0.1.",
    "}.",
    "",
    "IF NOT KOSMC_ABORTED {",
    "  SET KOSMC_THROTTLE TO 0.",
    "  KOSMC_TELEMETRY(\"coast\", \"ascent_cutoff\").",
    "  RCS ON.",
    "  LOCK STEERING TO PROGRADE.",
    "  WAIT KOSMC_RCS_SETTLE.",
    "  SET KOSMC_COAST_START TO TIME:SECONDS.",
    "  UNTIL ETA:APOAPSIS <= KOSMC_LEAD_TIME OR KOSMC_ABORTED {",
    "    IF TIME:SECONDS - KOSMC_COAST_START > KOSMC_COAST_TIMEOUT { KOSMC_FAIL(\"coast_timeout\"). BREAK. }.",
    "    KOSMC_REPORT_EVERY(\"coast\", \"coasting_to_apoapsis\").",
    "    WAIT 0.5.",
    "  }.",
    "}.",
    "",
    "IF NOT KOSMC_ABORTED {",
    "  KOSMC_TELEMETRY(\"circularize\", \"burn_window\").",
    "  SET KOSMC_BURN_START TO TIME:SECONDS.",
    "  UNTIL KOSMC_ABORTED {",
    "    IF TIME:SECONDS - KOSMC_BURN_START > KOSMC_BURN_TIMEOUT { KOSMC_FAIL(\"burn_timeout\"). BREAK. }.",
    "    RCS ON.",
    "    LOCK STEERING TO PROGRADE.",
    "    KOSMC_SPACE_BURN_CONTROL().",
    "    KOSMC_STAGE_IF_NEEDED().",
    "    IF SHIP:APOAPSIS > KOSMC_MAX_AP AND SHIP:PERIAPSIS < KOSMC_MIN_PE { KOSMC_FAIL(\"apoapsis_overshoot\"). BREAK. }.",
    "    KOSMC_REPORT_EVERY(\"circularize\", \"burning_prograde\").",
    "    IF SHIP:PERIAPSIS >= KOSMC_TARGET_PE AND SHIP:APOAPSIS <= KOSMC_MAX_AP { BREAK. }.",
    "    IF SHIP:PERIAPSIS >= KOSMC_MIN_PE AND SHIP:APOAPSIS <= KOSMC_MAX_AP AND SHIP:STATUS = \"ORBITING\" { BREAK. }.",
    "    WAIT 0.1.",
    "  }.",
    "}.",
    "",
    "IF NOT KOSMC_ABORTED {",
    "  SET KOSMC_THROTTLE TO 0.",
    "  IF SHIP:PERIAPSIS < KOSMC_MIN_PE OR SHIP:APOAPSIS > KOSMC_MAX_AP { KOSMC_FAIL(\"orbit_bounds_missed\"). } ELSE { KOSMC_RELEASE(). KOSMC_COMPLETE(\"complete\", \"orbit_ascent_complete\"). }.",
    "}.",
  ];

  return `${lines.join("\n")}\n`;
}

function ksNumber(value: number): string {
  if (!Number.isFinite(value)) {
    throw new Error(`Invalid numeric rocket controller option: ${value}`);
  }
  return Number.isInteger(value) ? value.toString() : value.toFixed(3);
}
