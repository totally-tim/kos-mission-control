import {
  resolveOrbitAscentOptions,
  type OrbitAscentFlightTelemetry,
  type OrbitAscentCallbacks,
  type OrbitAscentOptions,
  type OrbitAscentRunResult,
  type ResolvedOrbitAscentOptions,
} from "./orbitAscent";
import { validateKerboscriptTemplate } from "@kosmc/script-library";
import {
  buildOrbitAscentProgram,
  kerboscriptStringLiteral,
  ORBIT_ASCENT_PROGRAM_PREFIX,
  ORBIT_ASCENT_TEMP_PROGRAM_PREFIX,
  parseOrbitAscentProgramOutput,
} from "./orbitAscentProgram";
import { buildRemoteUploadPlan } from "./scriptDeployment";
import { KosTelnetTerminal } from "./telnetTerminal";

export async function runLiveOrbitAscent(
  terminal: KosTelnetTerminal,
  optionsInput: OrbitAscentOptions = {},
  callbacks: OrbitAscentCallbacks = {},
): Promise<OrbitAscentRunResult> {
  const options = resolveOrbitAscentOptions(optionsInput);
  const preflight = await readOrbitAscentTelemetry(terminal);
  if (preflight.status !== "PRELAUNCH" && preflight.status !== "LANDED") {
    throw new Error(`Refusing launch from vessel status ${preflight.status}`);
  }

  const programPath = await deployOrbitAscentProgram(
    terminal,
    buildOrbitAscentProgram(options),
  );
  return runDeployedOrbitAscentProgram(terminal, options, programPath, callbacks);
}

async function deployOrbitAscentProgram(
  terminal: KosTelnetTerminal,
  source: string,
): Promise<string> {
  const validationErrors = validateKerboscriptTemplate(source);
  if (validationErrors.length > 0) {
    throw new Error(`Generated orbit ascent script failed validation: ${validationErrors.join(", ")}`);
  }

  const paths = uniqueProgramPaths();
  const finalPath = kerboscriptStringLiteral(paths.finalPath);
  const plan = buildRemoteUploadPlan({
    source,
    finalPath: paths.finalPath,
  });

  for (const command of plan.commands) {
    await sendSilentCommand(terminal, command, 75);
  }

  const marker = "__KOSMC_DEPLOY_OK|";
  const output = await terminal.executeCommand(
    'PRINT "__KOSMC_DEPLOY_OK" + "|" + EXISTS(' + finalPath + ").",
    { marker },
  );
  if (!output.includes(`${marker}True`)) {
    throw new Error(`kOS did not confirm deployed program at ${paths.finalPath}`);
  }

  return paths.finalPath;
}

async function sendSilentCommand(
  terminal: KosTelnetTerminal,
  line: string,
  settleMs: number,
): Promise<void> {
  terminal.sendLine(line);
  await Bun.sleep(settleMs);
}

function uniqueProgramPaths(): { tempPath: string; finalPath: string } {
  const suffix = `${Date.now().toString(36)}_${Math.floor(Math.random() * 1_000_000).toString(36)}`;
  return {
    tempPath: `${ORBIT_ASCENT_TEMP_PROGRAM_PREFIX}${suffix}.tmp`,
    finalPath: `${ORBIT_ASCENT_PROGRAM_PREFIX}${suffix}.ks`,
  };
}

async function runDeployedOrbitAscentProgram(
  terminal: KosTelnetTerminal,
  options: ResolvedOrbitAscentOptions,
  programPath: string,
  callbacks: OrbitAscentCallbacks,
): Promise<OrbitAscentRunResult> {
  const outputStart = terminal.getOutputLength();
  const startedAt = Date.now();
  let emittedEvents = 0;
  const timeoutMs =
    options.ascentTimeoutMs +
    options.coastTimeoutMs +
    options.burnTimeoutMs +
    60_000;

  terminal.sendLine(
    `RUNPATH(${kerboscriptStringLiteral(programPath)}).`,
  );

  while (Date.now() - startedAt < timeoutMs) {
    const parsed = parseOrbitAscentProgramOutput(
      terminal.readOutputSince(outputStart),
    );
    for (const event of parsed.events.slice(emittedEvents)) {
      await callbacks.onEvent?.(event);
    }
    emittedEvents = parsed.events.length;
    if (parsed.error) {
      throw new Error(`kOS orbit ascent failed: ${parsed.error}`);
    }
    if (parsed.complete) {
      return { ok: true, events: parsed.events };
    }

    await Bun.sleep(500);
  }

  const parsed = parseOrbitAscentProgramOutput(
    terminal.readOutputSince(outputStart),
  );
  const lastEvent = parsed.events.at(-1);
  const suffix = lastEvent
    ? ` after ${lastEvent.phase}/${lastEvent.message} at apoapsis ${lastEvent.telemetry.apoapsisM.toFixed(0)} m, periapsis ${lastEvent.telemetry.periapsisM.toFixed(0)} m`
    : "";
  throw new Error(`Timed out waiting for kOS orbit ascent completion${suffix}`);
}

async function readOrbitAscentTelemetry(
  terminal: KosTelnetTerminal,
): Promise<OrbitAscentFlightTelemetry> {
  const marker = "__KOSMC_ASCENT__telemetry|";
  const output = await terminal.executeCommand(
    'PRINT "__KOSMC_ASCENT__" + "telemetry|" + SHIP:STATUS + "|" + SHIP:ALTITUDE + "|" + SHIP:VERTICALSPEED + "|" + SHIP:APOAPSIS + "|" + SHIP:PERIAPSIS + "|" + ETA:APOAPSIS + "|" + SHIP:AVAILABLETHRUST + "|" + SHIP:STAGENUM + "|" + SHIP:OBT:ECCENTRICITY + "|" + SHIP:VELOCITY:ORBIT:MAG.',
    { marker, markerOccurrences: 1 },
  );
  const line =
    output.slice(output.lastIndexOf(marker) + marker.length).split(/\r?\n/)[0] ??
    "";
  const [
    status,
    altitudeM,
    verticalSpeedMps,
    apoapsisM,
    periapsisM,
    etaApoapsisS,
    availableThrustKn,
    stage,
    eccentricity,
    orbitalSpeedMps,
  ] = line.split("|");

  return {
    status: required(status, "status"),
    altitudeM: numberField(altitudeM, "altitudeM"),
    verticalSpeedMps: numberField(verticalSpeedMps, "verticalSpeedMps"),
    apoapsisM: numberField(apoapsisM, "apoapsisM"),
    periapsisM: numberField(periapsisM, "periapsisM"),
    etaApoapsisS: numberField(etaApoapsisS, "etaApoapsisS"),
    availableThrustKn: numberField(availableThrustKn, "availableThrustKn"),
    stage: Math.trunc(numberField(stage, "stage")),
    eccentricity: numberField(eccentricity, "eccentricity"),
    orbitalSpeedMps: numberField(orbitalSpeedMps, "orbitalSpeedMps"),
  };
}

function numberField(value: string | undefined, field: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid ascent telemetry field ${field}: ${value ?? "<missing>"}`);
  }
  return parsed;
}

function required(value: string | undefined, field: string): string {
  if (value === undefined || value.length === 0) {
    throw new Error(`Missing ascent telemetry field ${field}`);
  }
  return value;
}
