import { validateKerboscriptTemplate } from "@kosmc/script-library";
import {
  resolvePlaneReturnOptions,
  type PlaneReturnCallbacks,
  type PlaneReturnOptions,
  type PlaneReturnRunResult,
  type ResolvedPlaneReturnOptions,
} from "./planeReturn";
import {
  buildPlaneReturnProgram,
  parsePlaneReturnProgramOutput,
  PLANE_RETURN_PROGRAM_PREFIX,
} from "./planeReturnProgram";
import { kerboscriptStringLiteral } from "./orbitAscentProgram";
import { buildRemoteUploadPlan } from "./scriptDeployment";
import { KosTelnetTerminal } from "./telnetTerminal";

export async function runLivePlaneReturn(
  terminal: KosTelnetTerminal,
  optionsInput: PlaneReturnOptions = {},
  callbacks: PlaneReturnCallbacks = {},
): Promise<PlaneReturnRunResult> {
  const options = resolvePlaneReturnOptions(optionsInput);
  const status = await readVesselStatus(terminal);
  if (status !== "PRELAUNCH" && status !== "LANDED") {
    throw new Error(`Refusing runway return from vessel status ${status}`);
  }

  const programPath = await deployPlaneReturnProgram(
    terminal,
    buildPlaneReturnProgram(options),
  );
  return runDeployedPlaneReturnProgram(terminal, options, programPath, callbacks);
}

async function deployPlaneReturnProgram(
  terminal: KosTelnetTerminal,
  source: string,
): Promise<string> {
  const validationErrors = validateKerboscriptTemplate(source);
  if (validationErrors.length > 0) {
    throw new Error(
      `Generated runway return script failed validation: ${validationErrors.join(", ")}`,
    );
  }

  const programPath = uniqueProgramPath();
  const plan = buildRemoteUploadPlan({
    source,
    finalPath: programPath,
  });

  for (const command of plan.commands) {
    terminal.sendLine(command);
    await Bun.sleep(75);
  }

  const marker = "__KOSMC_PLANE_DEPLOY_OK|";
  const output = await terminal.executeCommand(
    'PRINT "__KOSMC_PLANE_DEPLOY_OK" + "|" + EXISTS(' +
      kerboscriptStringLiteral(programPath) +
      ").",
    { marker },
  );
  if (!output.includes(`${marker}True`)) {
    throw new Error(`kOS did not confirm deployed program at ${programPath}`);
  }

  return programPath;
}

async function runDeployedPlaneReturnProgram(
  terminal: KosTelnetTerminal,
  options: ResolvedPlaneReturnOptions,
  programPath: string,
  callbacks: PlaneReturnCallbacks,
): Promise<PlaneReturnRunResult> {
  const outputStart = terminal.getOutputLength();
  const startedAt = Date.now();
  let emittedEvents = 0;

  terminal.sendLine(`RUNPATH(${kerboscriptStringLiteral(programPath)}).`);

  while (Date.now() - startedAt < options.timeoutMs) {
    const parsed = parsePlaneReturnProgramOutput(
      terminal.readOutputSince(outputStart),
    );
    for (const event of parsed.events.slice(emittedEvents)) {
      await callbacks.onEvent?.(event);
    }
    emittedEvents = parsed.events.length;
    if (parsed.error) {
      throw new Error(`kOS runway return failed: ${parsed.error}`);
    }
    if (parsed.complete) {
      return { ok: true, events: parsed.events };
    }

    await Bun.sleep(500);
  }

  const parsed = parsePlaneReturnProgramOutput(
    terminal.readOutputSince(outputStart),
  );
  const lastEvent = parsed.events.at(-1);
  const suffix = lastEvent
    ? ` after ${lastEvent.phase}/${lastEvent.message} at ${lastEvent.distanceToRunwayM.toFixed(0)} m from runway and ${lastEvent.surfaceSpeedMps.toFixed(1)} m/s`
    : "";
  throw new Error(`Timed out waiting for kOS runway return completion${suffix}`);
}

async function readVesselStatus(terminal: KosTelnetTerminal): Promise<string> {
  const marker = "__KOSMC_PLANE__status|";
  const output = await terminal.executeCommand(
    'PRINT "__KOSMC_PLANE__" + "status|" + SHIP:STATUS.',
    { marker, markerOccurrences: 1 },
  );
  return output.slice(output.lastIndexOf(marker) + marker.length).split(/\r?\n/)[0] ?? "";
}

function uniqueProgramPath(): string {
  const suffix = `${Date.now().toString(36)}_${Math.floor(Math.random() * 1_000_000).toString(36)}`;
  return `${PLANE_RETURN_PROGRAM_PREFIX}${suffix}.ks`;
}
