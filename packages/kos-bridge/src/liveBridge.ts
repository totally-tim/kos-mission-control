import {
  KOS_DEFAULT_HOST,
  KOS_DEFAULT_PORT,
  type TelemetrySnapshot,
} from "@kosmc/core";
import {
  buildActionGroupSummaryCommand,
  buildStageSnapshotCommand,
  CRAFT_INTROSPECTION_MARKER,
  classifyCraftCapabilities as classifyCraftCapabilitiesFromSnapshot,
  parseActionGroupSummary,
  parseStageSnapshot,
  type ActionGroupSummary,
  type CraftCapabilitySummary,
  type PartsSummary,
  type StageSnapshot,
} from "./craftIntrospection";
import {
  buildLiveTelemetrySnapshot,
  extractTelemetryValue,
  LIVE_TELEMETRY_EXPRESSIONS,
  type LiveTelemetryKey,
  type LiveTelemetryValues,
} from "./liveTelemetry";
import {
  runLiveOrbitAscent,
} from "./liveOrbitAscent";
import { runLivePlaneReturn } from "./livePlaneReturn";
import type {
  OrbitAscentCallbacks,
  OrbitAscentOptions,
  OrbitAscentProgressEvent,
} from "./orbitAscent";
import type {
  PlaneReturnCallbacks,
  PlaneReturnOptions,
  PlaneReturnProgressEvent,
} from "./planeReturn";
import { KosTelnetTerminal } from "./telnetTerminal";
import type { KosCpuMenuRow } from "./welcomeMenu";

export type LiveKosBridgeOptions = {
  host?: string;
  port?: number;
  cpuPick?: number;
  timeoutMs?: number;
  clock?: () => string;
};

export type LiveKosConnectionResult = {
  ok: true;
  host: string;
  port: number;
  warning: string | null;
  cpus: KosCpuMenuRow[];
};

export type LiveKosBridge = {
  testConnection: () => Promise<LiveKosConnectionResult>;
  listCpus: () => Promise<KosCpuMenuRow[]>;
  getVesselSnapshot: () => Promise<TelemetrySnapshot>;
  getStageSnapshot: () => Promise<StageSnapshot>;
  getPartsSummary: () => Promise<PartsSummary>;
  getActionGroupSummary: () => Promise<ActionGroupSummary>;
  classifyCraftCapabilities: () => Promise<CraftCapabilitySummary>;
  runOrbitAscent: (
    options?: OrbitAscentOptions,
    callbacks?: OrbitAscentCallbacks,
  ) => Promise<LiveOrbitAscentResult>;
  runPlaneReturn: (
    options?: PlaneReturnOptions,
    callbacks?: PlaneReturnCallbacks,
  ) => Promise<LivePlaneReturnResult>;
  hold: () => Promise<{ ok: true }>;
  abort: () => Promise<{ ok: true }>;
};

export type LiveOrbitAscentResult = {
  ok: true;
  finalTelemetry: TelemetrySnapshot;
  events: OrbitAscentProgressEvent[];
};

export type LivePlaneReturnResult = {
  ok: true;
  finalTelemetry: TelemetrySnapshot;
  events: PlaneReturnProgressEvent[];
};

export function createLiveKosBridge(
  options: LiveKosBridgeOptions = {},
): LiveKosBridge {
  const host = options.host ?? KOS_DEFAULT_HOST;
  const port = options.port ?? KOS_DEFAULT_PORT;
  const timeoutMs = options.timeoutMs ?? 12000;
  const clock = options.clock ?? (() => new Date().toISOString());

  async function withTerminal<T>(
    callback: (terminal: KosTelnetTerminal) => Promise<T>,
  ): Promise<T> {
    const terminal = new KosTelnetTerminal({ host, port, timeoutMs });
    try {
      await terminal.connect();
      return await callback(terminal);
    } finally {
      terminal.close();
    }
  }

  async function withAttachedTerminal<T>(
    callback: (terminal: KosTelnetTerminal) => Promise<T>,
  ): Promise<T> {
    return withTerminal(async (terminal) => {
      await terminal.readWelcomeMenu();
      await terminal.attachCpu(requireCpuPick(options.cpuPick));
      try {
        return await callback(terminal);
      } finally {
        await terminal.detach().catch(() => undefined);
      }
    });
  }

  return {
    async testConnection() {
      const cpus = await this.listCpus();
      return {
        ok: true,
        host,
        port,
        warning: isLoopbackHost(host)
          ? null
          : "kOS telnet is unauthenticated and unencrypted; use only on a trusted private network.",
        cpus,
      };
    },

    async listCpus() {
      return withTerminal(async (terminal) => {
        const menu = await terminal.readWelcomeMenu();
        return menu.cpus;
      });
    },

    async getVesselSnapshot() {
      return withAttachedTerminal(async (terminal) => {
        return readLiveSnapshot(terminal);
      });
    },

    async getStageSnapshot() {
      return withAttachedTerminal(async (terminal) => {
        return readStageSnapshot(terminal);
      });
    },

    async getPartsSummary() {
      const snapshot = await this.getStageSnapshot();
      return {
        engines: snapshot.engines,
        resources: snapshot.resources,
        rcsThrusterCount: snapshot.rcsThrusterCount,
        unknowns: snapshot.unknowns,
      };
    },

    async getActionGroupSummary() {
      return withAttachedTerminal(async (terminal) => {
        const output = await terminal.executeCommand(
          buildActionGroupSummaryCommand(),
          { marker: `${CRAFT_INTROSPECTION_MARKER}done|` },
        );
        return parseActionGroupSummary(output);
      });
    },

    async classifyCraftCapabilities() {
      const [telemetry, stage, actionGroups] = await Promise.all([
        this.getVesselSnapshot(),
        this.getStageSnapshot(),
        this.getActionGroupSummary().catch(
          (): ActionGroupSummary => ({
            actionGroups: [],
            unknowns: [
              {
                field: "action_groups",
                reason: "kOS action group summary was unavailable",
              },
            ],
          }),
        ),
      ]);
      const status =
        typeof telemetry.vessel.status === "string"
          ? telemetry.vessel.status
          : telemetry.vessel.status.status;
      const summary = classifyCraftCapabilitiesFromSnapshot({
        vesselStatus: status,
        engines: stage.engines,
        rcsThrusterCount: stage.rcsThrusterCount,
        actionGroups: actionGroups.actionGroups,
        resources: stage.resources,
      });
      return {
        ...summary,
        unknowns: [...summary.unknowns, ...stage.unknowns, ...actionGroups.unknowns],
      };
    },

    async runOrbitAscent(ascentOptions = {}, callbacks = {}) {
      return withAttachedTerminal(async (terminal) => {
        const result = await runLiveOrbitAscent(
          terminal,
          ascentOptions,
          callbacks,
        );
        const finalTelemetry = await readLiveSnapshot(terminal);
        return {
          ok: true,
          finalTelemetry,
          events: result.events,
        };
      });
    },

    async runPlaneReturn(planeOptions = {}, callbacks = {}) {
      return withAttachedTerminal(async (terminal) => {
        const result = await runLivePlaneReturn(
          terminal,
          planeOptions,
          callbacks,
        );
        const finalTelemetry = await readLiveSnapshot(terminal);
        return {
          ok: true,
          finalTelemetry,
          events: result.events,
        };
      });
    },

    async hold() {
      return withAttachedTerminal(async (terminal) => {
        await terminal.interrupt();
        await Bun.sleep(250);
        return { ok: true };
      });
    },

    async abort() {
      return withAttachedTerminal(async (terminal) => {
        await terminal.interrupt();
        await Bun.sleep(250);
        terminal.sendLine("UNLOCK STEERING.");
        terminal.sendLine("UNLOCK THROTTLE.");
        terminal.sendLine("SET SHIP:CONTROL:NEUTRALIZE TO TRUE.");
        await Bun.sleep(250);
        return { ok: true };
      });
    },
  };

  async function readLiveSnapshot(
    terminal: KosTelnetTerminal,
  ): Promise<TelemetrySnapshot> {
    const values: LiveTelemetryValues = {};

    for (const [key, expression] of Object.entries(
      LIVE_TELEMETRY_EXPRESSIONS,
    ) as [LiveTelemetryKey, string][]) {
      const marker = `__KOSMC__${key}|`;
      const output = await terminal.executeCommand(
        `PRINT "__KOSMC__" + "${key}|" + ${expression}.`,
        {
          marker,
          markerOccurrences: 1,
        },
      );
      values[key] = extractTelemetryValue(output, marker);
    }

    return buildLiveTelemetrySnapshot({
      bridgeSessionId: bridgeSessionId(host, port, options.cpuPick),
      timestamp: clock(),
      values,
    });
  }

  async function readStageSnapshot(
    terminal: KosTelnetTerminal,
  ): Promise<StageSnapshot> {
    const output = await terminal.executeCommand(buildStageSnapshotCommand(), {
      marker: `${CRAFT_INTROSPECTION_MARKER}done|`,
    });
    return parseStageSnapshot(output);
  }
}

function requireCpuPick(cpuPick: number | undefined): number {
  if (typeof cpuPick !== "number" || !Number.isInteger(cpuPick) || cpuPick < 1) {
    throw new Error("A live kOS CPU pick is required");
  }
  return cpuPick;
}

function isLoopbackHost(host: string): boolean {
  return host === "127.0.0.1" || host === "localhost" || host === "::1";
}

function bridgeSessionId(
  host: string,
  port: number,
  cpuPick: number | undefined,
): string {
  return `bridge-live-${host}-${port}-${cpuPick ?? "unselected"}`;
}
