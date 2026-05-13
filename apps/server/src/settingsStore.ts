import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export type ProviderSettingsInput = {
  provider: "openrouter" | "custom";
  baseUrl: string;
  apiKey: string;
  plannerModel: string;
  executorModel: string;
  twoModelMode: boolean;
};

export type PublicProviderSettings = Omit<ProviderSettingsInput, "apiKey"> & {
  hasApiKey: boolean;
};

export type ResolvedProviderSettings = ProviderSettingsInput;

export type KosProfile = {
  host: string;
  port: number;
  cpuPick: number | null;
  shipsScriptPath: string | null;
  trustedNetworkConfirmed: boolean;
};

type SettingsFile = {
  provider?: Omit<ProviderSettingsInput, "apiKey">;
  kos?: KosProfile;
};

type SecretsFile = {
  providerApiKey?: string;
};

export type SettingsStoreOptions = {
  rootDir?: string;
};

const defaultProviderSettings = {
  provider: "openrouter",
  baseUrl: process.env.OPENROUTER_BASE_URL ?? "https://openrouter.ai/api/v1",
  plannerModel: "",
  executorModel: "",
  twoModelMode: true,
} satisfies Omit<ProviderSettingsInput, "apiKey">;

const defaultKosProfile = {
  host: "127.0.0.1",
  port: 5410,
  cpuPick: null,
  shipsScriptPath: null,
  trustedNetworkConfirmed: false,
} satisfies KosProfile;

export function createSettingsStore(options: SettingsStoreOptions = {}) {
  const rootDir = options.rootDir ?? process.env.KOSMC_SETTINGS_DIR ?? ".kosmc";
  const settingsPath = join(rootDir, "settings.json");
  const secretsPath = join(rootDir, "secrets.json");

  async function readSettingsFile(): Promise<SettingsFile> {
    return readJsonFile<SettingsFile>(settingsPath, {});
  }

  async function readSecretsFile(): Promise<SecretsFile> {
    return readJsonFile<SecretsFile>(secretsPath, {});
  }

  async function writeSettingsFile(settings: SettingsFile): Promise<void> {
    await writeJsonAtomic(settingsPath, settings);
  }

  async function writeSecretsFile(secrets: SecretsFile): Promise<void> {
    await writeJsonAtomic(secretsPath, secrets);
  }

  return {
    rootDir,

    async readProviderSettings(): Promise<PublicProviderSettings> {
      const [settings, secrets] = await Promise.all([
        readSettingsFile(),
        readSecretsFile(),
      ]);
      const provider = normalizeProviderSettings(settings.provider);
      const fallbackKey = process.env.OPENROUTER_API_KEY;
      return {
        ...provider,
        hasApiKey: Boolean(secrets.providerApiKey ?? fallbackKey),
      };
    },

    async readResolvedProviderSettings(): Promise<ResolvedProviderSettings | null> {
      const [settings, secrets] = await Promise.all([
        readSettingsFile(),
        readSecretsFile(),
      ]);
      const provider = normalizeProviderSettings(settings.provider);
      const apiKey = secrets.providerApiKey ?? process.env.OPENROUTER_API_KEY;
      if (!apiKey) return null;
      return { ...provider, apiKey };
    },

    async saveProviderSettings(input: ProviderSettingsInput): Promise<PublicProviderSettings> {
      const settings = await readSettingsFile();
      const provider = validateProviderSettings(input);
      settings.provider = {
        provider: provider.provider,
        baseUrl: provider.baseUrl,
        plannerModel: provider.plannerModel,
        executorModel: provider.executorModel,
        twoModelMode: provider.twoModelMode,
      };
      await writeSettingsFile(settings);

      const secrets = await readSecretsFile();
      secrets.providerApiKey = provider.apiKey;
      await writeSecretsFile(secrets);

      return this.readProviderSettings();
    },

    async readKosProfile(): Promise<KosProfile> {
      const settings = await readSettingsFile();
      return normalizeKosProfile(settings.kos);
    },

    async saveKosProfile(input: KosProfile): Promise<KosProfile> {
      const settings = await readSettingsFile();
      settings.kos = validateKosProfile(input);
      await writeSettingsFile(settings);
      return this.readKosProfile();
    },
  };
}

async function readJsonFile<T>(path: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as T;
  } catch (error) {
    if (isMissingFileError(error)) return fallback;
    throw error;
  }
}

async function writeJsonAtomic(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const tempPath = `${path}.tmp`;
  await writeFile(tempPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  await rename(tempPath, path);
}

function isMissingFileError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "ENOENT"
  );
}

function normalizeProviderSettings(
  value: SettingsFile["provider"],
): Omit<ProviderSettingsInput, "apiKey"> {
  if (!value) return { ...defaultProviderSettings };
  return {
    provider: value.provider === "custom" ? "custom" : "openrouter",
    baseUrl: validUrl(value.baseUrl) ? value.baseUrl : defaultProviderSettings.baseUrl,
    plannerModel:
      typeof value.plannerModel === "string" ? value.plannerModel : "",
    executorModel:
      typeof value.executorModel === "string" ? value.executorModel : "",
    twoModelMode: Boolean(value.twoModelMode),
  };
}

function validateProviderSettings(input: ProviderSettingsInput): ProviderSettingsInput {
  if (input.provider !== "openrouter" && input.provider !== "custom") {
    throw new Error("provider must be openrouter or custom");
  }
  if (!validUrl(input.baseUrl)) {
    throw new Error("baseUrl must be a URL");
  }
  if (input.apiKey.trim().length === 0) {
    throw new Error("apiKey is required");
  }
  if (input.plannerModel.trim().length === 0) {
    throw new Error("plannerModel is required");
  }
  if (input.executorModel.trim().length === 0) {
    throw new Error("executorModel is required");
  }
  return {
    provider: input.provider,
    baseUrl: input.baseUrl.replace(/\/+$/, ""),
    apiKey: input.apiKey,
    plannerModel: input.plannerModel,
    executorModel: input.executorModel,
    twoModelMode: input.twoModelMode,
  };
}

function normalizeKosProfile(value: SettingsFile["kos"]): KosProfile {
  if (!value) return { ...defaultKosProfile };
  return {
    host: typeof value.host === "string" ? value.host : defaultKosProfile.host,
    port: normalizePort(value.port),
    cpuPick: normalizeCpuPick(value.cpuPick),
    shipsScriptPath:
      typeof value.shipsScriptPath === "string" && value.shipsScriptPath.length > 0
        ? value.shipsScriptPath
        : null,
    trustedNetworkConfirmed: Boolean(value.trustedNetworkConfirmed),
  };
}

function validateKosProfile(input: KosProfile): KosProfile {
  if (input.host.trim().length === 0) {
    throw new Error("host is required");
  }
  return {
    host: input.host.trim(),
    port: normalizePort(input.port),
    cpuPick: normalizeCpuPick(input.cpuPick),
    shipsScriptPath:
      input.shipsScriptPath && input.shipsScriptPath.trim().length > 0
        ? input.shipsScriptPath.trim()
        : null,
    trustedNetworkConfirmed: input.trustedNetworkConfirmed,
  };
}

function normalizePort(value: unknown): number {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > 65535
  ) {
    return defaultKosProfile.port;
  }
  return value;
}

function normalizeCpuPick(value: unknown): number | null {
  if (
    value === null ||
    value === undefined ||
    (typeof value === "number" && Number.isInteger(value) && value >= 1)
  ) {
    return value ?? null;
  }
  throw new Error("cpuPick must be null or a positive integer");
}

function validUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    new URL(value);
    return true;
  } catch {
    return false;
  }
}
