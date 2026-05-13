import type { KosConnectionResponse, KosCpuMenuRow } from "../api";

export type SetupReadinessInput = {
  providerHasApiKey: boolean;
  executorSupportsTools: boolean;
  executorSupportsToolChoice: boolean;
  kosHostWarning: string | null;
  trustedNetworkConfirmed: boolean;
  selectedCpuPick: number | null;
};

export type SetupReadiness =
  | { ready: true; blocker?: undefined }
  | {
      ready: false;
      blocker:
        | "provider_api_key_required"
        | "executor_tools_required"
        | "executor_tool_choice_required"
        | "trusted_network_confirmation_required"
        | "cpu_selection_required";
    };

export function summarizeSetupReadiness(
  input: SetupReadinessInput,
): SetupReadiness {
  if (!input.providerHasApiKey) {
    return { ready: false, blocker: "provider_api_key_required" };
  }
  if (!input.executorSupportsTools) {
    return { ready: false, blocker: "executor_tools_required" };
  }
  if (!input.executorSupportsToolChoice) {
    return { ready: false, blocker: "executor_tool_choice_required" };
  }
  if (input.kosHostWarning && !input.trustedNetworkConfirmed) {
    return {
      ready: false,
      blocker: "trusted_network_confirmation_required",
    };
  }
  if (input.selectedCpuPick === null) {
    return { ready: false, blocker: "cpu_selection_required" };
  }
  return { ready: true };
}

export type ProviderSetupState = {
  provider: "openrouter" | "custom";
  baseUrl: string;
  apiKey: string;
  plannerModel: string;
  executorModel: string;
  twoModelMode: boolean;
  hasApiKey: boolean;
  executorSupportsTools: boolean;
  executorSupportsToolChoice: boolean;
  capabilityLabel: string;
};

export type KosSetupState = {
  host: string;
  port: number;
  shipsScriptPath: string;
  trustedNetworkConfirmed: boolean;
  cpus: readonly KosCpuMenuRow[];
  selectedCpuPick: number | null;
  connection: KosConnectionResponse | null;
};

export function SetupScreen(props: {
  connectionError: string | null;
  isConnectingKos: boolean;
  isProviderBusy: boolean;
  isTestingKos: boolean;
  kos: KosSetupState;
  onConnect: () => void;
  onKosChange: (patch: Partial<KosSetupState>) => void;
  onProviderChange: (patch: Partial<ProviderSetupState>) => void;
  onTestKos: () => void;
  onTestProvider: () => void;
  provider: ProviderSetupState;
}) {
  const readiness = summarizeSetupReadiness({
    providerHasApiKey: props.provider.hasApiKey || props.provider.apiKey.length > 0,
    executorSupportsTools: props.provider.executorSupportsTools,
    executorSupportsToolChoice: props.provider.executorSupportsToolChoice,
    kosHostWarning: props.kos.connection?.warning ?? null,
    trustedNetworkConfirmed: props.kos.trustedNetworkConfirmed,
    selectedCpuPick: props.kos.selectedCpuPick,
  });

  return (
    <main className="setupShell">
      <section className="setupIntro">
        <span className="sectionLabel">kOS Mission Control</span>
        <h1>Setup / Connection</h1>
        <p>
          Configure a local model lane and attach to the active kOS CPU before
          opening the mission control workspace.
        </p>
      </section>

      <section className="setupGrid" aria-label="Setup panels">
        <form className="setupPanel" onSubmit={(event) => event.preventDefault()}>
          <div className="panelHeader">
            <span className="sectionLabel">kOS telnet</span>
            <strong>CPU connection</strong>
          </div>
          <div className="fieldGrid two">
            <label>
              <span>Host</span>
              <input
                value={props.kos.host}
                onChange={(event) =>
                  props.onKosChange({ host: event.target.value })
                }
              />
            </label>
            <label>
              <span>CONFIG:TPORT</span>
              <input
                inputMode="numeric"
                value={Number.isFinite(props.kos.port) ? props.kos.port : ""}
                onChange={(event) =>
                  props.onKosChange({ port: Number(event.target.value) })
                }
              />
            </label>
          </div>
          <label>
            <span>Ships/Script path</span>
            <input
              placeholder="/path/to/KSP/Ships/Script"
              value={props.kos.shipsScriptPath}
              onChange={(event) =>
                props.onKosChange({ shipsScriptPath: event.target.value })
              }
            />
          </label>
          <div className="setupActions">
            <button
              disabled={props.isTestingKos || props.kos.host.trim().length === 0}
              onClick={props.onTestKos}
              type="button"
            >
              Test kOS
            </button>
          </div>
          <div className="cpuList" aria-label="CPU welcome menu">
            {props.kos.cpus.length === 0 ? (
              <p>No CPUs loaded.</p>
            ) : (
              props.kos.cpus.map((cpu) => (
                <label className="cpuRow" key={cpu.pick}>
                  <input
                    checked={props.kos.selectedCpuPick === cpu.pick}
                    name="cpu"
                    onChange={() =>
                      props.onKosChange({ selectedCpuPick: cpu.pick })
                    }
                    type="radio"
                  />
                  <span>{cpu.pick}</span>
                  <strong>{cpu.vesselName}</strong>
                  <small>
                    {cpu.openTelnets} open telnet
                    {cpu.openTelnets === 1 ? "" : "s"}
                  </small>
                </label>
              ))
            )}
          </div>
          {props.kos.connection?.warning ? (
            <label className="trustCheck">
              <input
                checked={props.kos.trustedNetworkConfirmed}
                onChange={(event) =>
                  props.onKosChange({
                    trustedNetworkConfirmed: event.target.checked,
                  })
                }
                type="checkbox"
              />
              <span>{props.kos.connection.warning}</span>
            </label>
          ) : null}
        </form>

        <form className="setupPanel" onSubmit={(event) => event.preventDefault()}>
          <div className="panelHeader">
            <span className="sectionLabel">Model provider</span>
            <strong>Planner / executor lanes</strong>
          </div>
          <div className="fieldGrid two">
            <label>
              <span>Provider</span>
              <select
                value={props.provider.provider}
                onChange={(event) =>
                  props.onProviderChange({
                    provider: event.target.value === "custom" ? "custom" : "openrouter",
                  })
                }
              >
                <option value="openrouter">OpenRouter</option>
                <option value="custom">Custom compatible</option>
              </select>
            </label>
            <label>
              <span>Base URL</span>
              <input
                value={props.provider.baseUrl}
                onChange={(event) =>
                  props.onProviderChange({ baseUrl: event.target.value })
                }
              />
            </label>
          </div>
          <label>
            <span>API key</span>
            <input
              autoComplete="off"
              placeholder={props.provider.hasApiKey ? "Saved locally" : "replace-with-local-key"}
              type="password"
              value={props.provider.apiKey}
              onChange={(event) =>
                props.onProviderChange({ apiKey: event.target.value })
              }
            />
          </label>
          <div className="fieldGrid two">
            <label>
              <span>Planner model</span>
              <input
                value={props.provider.plannerModel}
                onChange={(event) =>
                  props.onProviderChange({ plannerModel: event.target.value })
                }
              />
            </label>
            <label>
              <span>Executor model</span>
              <input
                value={props.provider.executorModel}
                onChange={(event) =>
                  props.onProviderChange({ executorModel: event.target.value })
                }
              />
            </label>
          </div>
          <label className="trustCheck">
            <input
              checked={props.provider.twoModelMode}
              onChange={(event) =>
                props.onProviderChange({ twoModelMode: event.target.checked })
              }
              type="checkbox"
            />
            <span>Use separate planner and executor lanes</span>
          </label>
          <div className="capabilityRow">
            <span className="capabilityPill">{props.provider.capabilityLabel}</span>
            <button
              disabled={props.isProviderBusy}
              onClick={props.onTestProvider}
              type="button"
            >
              Test provider
            </button>
          </div>
        </form>
      </section>

      {props.connectionError ? (
        <div className="setupError" role="alert">
          {props.connectionError}
        </div>
      ) : null}

      <footer className="setupFooter">
        <span>{readiness.ready ? "Ready" : readiness.blocker}</span>
        <button
          className="primaryButton"
          disabled={!readiness.ready || props.isConnectingKos}
          onClick={props.onConnect}
          type="button"
        >
          Open mission control
        </button>
      </footer>
    </main>
  );
}
