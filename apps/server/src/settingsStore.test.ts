import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSettingsStore } from "./settingsStore";

describe("settings store", () => {
  test("persists provider settings without leaking API key in public settings", async () => {
    const root = mkdtempSync(join(tmpdir(), "kosmc-settings-"));
    const store = createSettingsStore({ rootDir: root });

    await store.saveProviderSettings({
      provider: "openrouter",
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: "test-provider-key",
      plannerModel: "anthropic/claude-sonnet-4.6",
      executorModel: "anthropic/claude-haiku-4.5",
      twoModelMode: true,
    });

    expect(await store.readProviderSettings()).toMatchObject({
      provider: "openrouter",
      baseUrl: "https://openrouter.ai/api/v1",
      plannerModel: "anthropic/claude-sonnet-4.6",
      executorModel: "anthropic/claude-haiku-4.5",
      hasApiKey: true,
    });
    expect(readFileSync(join(root, "settings.json"), "utf8")).not.toContain(
      "test-provider-key",
    );
    expect(readFileSync(join(root, "secrets.json"), "utf8")).toContain(
      "test-provider-key",
    );
  });

  test("persists kOS connection profile and script archive path", async () => {
    const root = mkdtempSync(join(tmpdir(), "kosmc-settings-"));
    const store = createSettingsStore({ rootDir: root });

    await store.saveKosProfile({
      host: "ksp-host.tailnet.example",
      port: 5410,
      cpuPick: 1,
      shipsScriptPath: "/path/to/KSP/Ships/Script",
      trustedNetworkConfirmed: true,
    });

    expect(await store.readKosProfile()).toMatchObject({
      host: "ksp-host.tailnet.example",
      port: 5410,
      cpuPick: 1,
      trustedNetworkConfirmed: true,
    });
  });
});
