import type { KosConnectionResponse } from "./api";

const API_BASE = import.meta.env.VITE_API_BASE ?? "http://127.0.0.1:8787";

export type ProviderSettingsInput = {
  provider: "openrouter" | "custom";
  baseUrl: string;
  apiKey: string;
  plannerModel: string;
  executorModel: string;
  twoModelMode: boolean;
};

export type KosSettingsInput = {
  host: string;
  port: number;
  cpuPick: number | null;
  shipsScriptPath: string | null;
  trustedNetworkConfirmed: boolean;
};

export type ProviderCapabilityResponse = {
  executor: {
    supportsTools: boolean;
    supportsToolChoice: boolean;
  };
  craftControl: {
    craftControl: "enabled" | "gated_operator_only" | "read_only";
    reason?: string;
  };
};

export type PublicSettings = {
  provider: Omit<ProviderSettingsInput, "apiKey"> & { hasApiKey: boolean };
  kos: KosSettingsInput;
};

async function fetchJson<T>(path: string, init: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, init);
  if (!response.ok) {
    throw new Error(`${response.status} ${response.statusText}`.trim());
  }
  return (await response.json()) as T;
}

export async function getSettings(): Promise<PublicSettings> {
  return fetchJson<PublicSettings>("/api/settings", { method: "GET" });
}

export async function saveProviderSettings(
  input: ProviderSettingsInput,
): Promise<PublicSettings> {
  return fetchJson<PublicSettings>("/api/settings/provider", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function saveKosSettings(
  input: KosSettingsInput,
): Promise<PublicSettings> {
  return fetchJson<PublicSettings>("/api/settings/kos", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function testProviderCapabilities(): Promise<ProviderCapabilityResponse> {
  return fetchJson<ProviderCapabilityResponse>("/api/provider/test", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({}),
  });
}

export function kosWarningFromConnection(
  connection: KosConnectionResponse | null,
): string | null {
  return connection?.warning ?? null;
}
