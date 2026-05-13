import { describe, expect, test } from "bun:test";
import { summarizeSetupReadiness } from "./components/SetupScreen";

describe("setup readiness", () => {
  test("requires provider key, tool-capable executor, trusted non-loopback confirmation, and CPU selection", () => {
    expect(
      summarizeSetupReadiness({
        providerHasApiKey: true,
        executorSupportsTools: true,
        executorSupportsToolChoice: true,
        kosHostWarning: "trusted network required",
        trustedNetworkConfirmed: false,
        selectedCpuPick: 1,
      }),
    ).toMatchObject({
      ready: false,
      blocker: "trusted_network_confirmation_required",
    });

    expect(
      summarizeSetupReadiness({
        providerHasApiKey: true,
        executorSupportsTools: true,
        executorSupportsToolChoice: true,
        kosHostWarning: null,
        trustedNetworkConfirmed: true,
        selectedCpuPick: 1,
      }),
    ).toMatchObject({ ready: true });
  });
});
