import { KOS_DEFAULT_HOST, KOS_DEFAULT_PORT } from "@kosmc/core";

export type KosConnectionSettings = {
  host: string;
  port: number;
  warning: string | null;
};

export type KosConnectSettings = KosConnectionSettings & {
  cpuPick: number;
};

export const NON_LOOPBACK_TELNET_WARNING =
  "kOS telnet is unauthenticated and unencrypted; use only on a trusted private network.";

export function parseKosConnectionRequest(input: Record<string, unknown>): KosConnectionSettings {
  const host = parseHost(input.host);
  const port = parsePort(input.port);

  return {
    host,
    port,
    warning: isLoopbackHost(host) ? null : NON_LOOPBACK_TELNET_WARNING,
  };
}

export function parseKosConnectRequest(input: Record<string, unknown>): KosConnectSettings {
  const settings = parseKosConnectionRequest(input);
  const cpuPick = input.cpuPick;
  if (!Number.isInteger(cpuPick) || (cpuPick as number) < 1) {
    throw new Error("A live kOS CPU pick is required");
  }

  return {
    ...settings,
    cpuPick: cpuPick as number,
  };
}

function parseHost(value: unknown): string {
  if (value === undefined) return KOS_DEFAULT_HOST;
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error("Invalid kOS telnet host");
  }
  return value.trim();
}

function parsePort(value: unknown): number {
  if (value === undefined) return KOS_DEFAULT_PORT;
  if (!Number.isInteger(value) || (value as number) < 1 || (value as number) > 65535) {
    throw new Error("Invalid kOS telnet port");
  }
  return value as number;
}

function isLoopbackHost(host: string): boolean {
  return host === "127.0.0.1" || host === "localhost" || host === "::1";
}
