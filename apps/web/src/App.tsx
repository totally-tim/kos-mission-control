import type { ReviewTask, TelemetrySnapshot } from "@kosmc/core";
import {
  AlertTriangle,
  Pause,
  Plane,
  PlugZap,
  Radio,
  RefreshCw,
  Rocket,
  Send,
  Square,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  abortMission,
  connectKosCpu,
  createMission,
  decideReviewTask,
  getMissionOperation,
  holdMission,
  refreshMissionTelemetry,
  runOrbitAscent,
  runRunwayReturn,
  sendMissionMessage,
  testKosConnection,
  type KosConnectionResponse,
  type KosCpuMenuRow,
  type MissionEvent,
  type MissionOperation,
  type MissionState,
  type ReviewTaskAction,
} from "./api";
import { ReviewTaskCard } from "./components/ReviewTaskCard";
import {
  SetupScreen,
  type KosSetupState,
  type ProviderSetupState,
} from "./components/SetupScreen";
import { summarizeReviewTasksForChat } from "./reviewTaskView";
import {
  getSettings,
  saveKosSettings,
  saveProviderSettings,
  testProviderCapabilities,
} from "./settingsApi";

const defaultMissionMessage = "Launch to a stable 100 km orbit";
const defaultKosHost = import.meta.env.VITE_KOS_HOST ?? "127.0.0.1";
const defaultKosPort = Number(import.meta.env.VITE_KOS_PORT ?? 5410);
const distanceFormatter = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 0,
});
const compactFormatter = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 2,
});

export function App() {
  const [mission, setMission] = useState<MissionState | null>(null);
  const [message, setMessage] = useState(defaultMissionMessage);
  const [sentMessages, setSentMessages] = useState<string[]>([]);
  const [kosHost, setKosHost] = useState(defaultKosHost);
  const [kosPort, setKosPort] = useState(defaultKosPort);
  const [shipsScriptPath, setShipsScriptPath] = useState("");
  const [trustedNetworkConfirmed, setTrustedNetworkConfirmed] = useState(false);
  const [kosCpus, setKosCpus] = useState<readonly KosCpuMenuRow[]>([]);
  const [selectedCpuPick, setSelectedCpuPick] = useState<number | null>(null);
  const [connection, setConnection] = useState<KosConnectionResponse | null>(null);
  const [providerSetup, setProviderSetup] = useState<ProviderSetupState>({
    provider: "openrouter",
    baseUrl: "https://openrouter.ai/api/v1",
    apiKey: "",
    plannerModel: "",
    executorModel: "",
    twoModelMode: true,
    hasApiKey: false,
    executorSupportsTools: false,
    executorSupportsToolChoice: false,
    capabilityLabel: "Not tested",
  });
  const [isLiveConnected, setIsLiveConnected] = useState(false);
  const [activeOperation, setActiveOperation] =
    useState<MissionOperation | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [isTestingKos, setIsTestingKos] = useState(false);
  const [isConnectingKos, setIsConnectingKos] = useState(false);
  const [isProviderBusy, setIsProviderBusy] = useState(false);
  const [isRefreshingTelemetry, setIsRefreshingTelemetry] = useState(false);
  const [isLaunchingOrbit, setIsLaunchingOrbit] = useState(false);
  const [isStartingRunwayReturn, setIsStartingRunwayReturn] = useState(false);
  const [isHolding, setIsHolding] = useState(false);
  const [isAborting, setIsAborting] = useState(false);
  const [reviewActionInFlight, setReviewActionInFlight] = useState<string | null>(
    null,
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);

  const latestTelemetry = mission?.telemetry.at(-1);
  const reviewDisplay = useMemo(() => {
    return new Map(
      summarizeReviewTasksForChat(mission?.reviewTasks ?? []).map((summary) => [
        summary.id,
        summary.display,
      ]),
    );
  }, [mission?.reviewTasks]);

  const canSubmit =
    Boolean(mission) && message.trim().length > 0 && !isSending;
  const canConnect =
    kosHost.trim().length > 0 &&
    Number.isInteger(kosPort) &&
    kosPort > 0 &&
    kosPort <= 65535 &&
    selectedCpuPick !== null &&
    !isConnectingKos;
  const controlsEnabled = Boolean(mission) && isLiveConnected;
  const operationIsRunning = activeOperation?.status === "running";

  useEffect(() => {
    let canceled = false;
    void (async () => {
      try {
        const settings = await getSettings();
        if (canceled) return;
        setProviderSetup((current) => ({
          ...current,
          provider: settings.provider.provider,
          baseUrl: settings.provider.baseUrl,
          plannerModel: settings.provider.plannerModel,
          executorModel: settings.provider.executorModel,
          twoModelMode: settings.provider.twoModelMode,
          hasApiKey: settings.provider.hasApiKey,
        }));
        setKosHost(settings.kos.host);
        setKosPort(settings.kos.port);
        setSelectedCpuPick(settings.kos.cpuPick);
        setShipsScriptPath(settings.kos.shipsScriptPath ?? "");
        setTrustedNetworkConfirmed(settings.kos.trustedNetworkConfirmed);
      } catch (error: unknown) {
        if (!canceled) setLoadError(readableError(error));
      }
    })();
    return () => {
      canceled = true;
    };
  }, []);

  useEffect(() => {
    if (!mission || !activeOperation || activeOperation.status !== "running") {
      return;
    }

    let canceled = false;
    const pollOperation = async () => {
      try {
        const response = await getMissionOperation({
          missionId: mission.id,
          operationId: activeOperation.id,
        });
        if (canceled) return;
        setActiveOperation(response.operation);
        setMission(response.mission);
        if (response.operation.status !== "running") {
          setIsLaunchingOrbit(false);
        }
      } catch (error: unknown) {
        if (canceled) return;
        setConnectionError(readableError(error));
      }
    };

    const interval = window.setInterval(() => void pollOperation(), 2_000);
    void pollOperation();
    return () => {
      canceled = true;
      window.clearInterval(interval);
    };
  }, [activeOperation, mission]);

  async function submitMessage() {
    const trimmedMessage = message.trim();
    if (!mission || trimmedMessage.length === 0) return;

    setIsSending(true);
    setSendError(null);

    try {
      const response = await sendMissionMessage(mission.id, trimmedMessage);
      setSentMessages((currentMessages) => [
        ...currentMessages,
        trimmedMessage,
      ]);
      setMission(response.mission);
    } catch (error: unknown) {
      setSendError(readableError(error));
    } finally {
      setIsSending(false);
    }
  }

  async function testConnection() {
    setIsTestingKos(true);
    setConnectionError(null);
    setIsLiveConnected(false);

    try {
      const response = await testKosConnection({
        host: kosHost.trim(),
        port: kosPort,
      });
      setConnection(response);
      setKosCpus(response.cpus);
      setSelectedCpuPick(response.cpus[0]?.pick ?? null);
    } catch (error: unknown) {
      setConnectionError(readableError(error));
    } finally {
      setIsTestingKos(false);
    }
  }

  async function connectSelectedCpu() {
    if (selectedCpuPick === null) return;

    setIsConnectingKos(true);
    setConnectionError(null);

    try {
      await saveKosSettings({
        host: kosHost.trim(),
        port: kosPort,
        cpuPick: selectedCpuPick,
        shipsScriptPath: shipsScriptPath.trim() || null,
        trustedNetworkConfirmed,
      });
      const response = await connectKosCpu({
        host: kosHost.trim(),
        port: kosPort,
        cpuPick: selectedCpuPick,
      });
      setConnection(response);
      setKosCpus(response.cpus);
      setIsLiveConnected(true);
      if (!mission) {
        const createdMission = await createMission();
        setMission(createdMission);
      } else {
        await refreshTelemetry(mission.id);
      }
    } catch (error: unknown) {
      setIsLiveConnected(false);
      setConnectionError(readableError(error));
    } finally {
      setIsConnectingKos(false);
    }
  }

  async function refreshTelemetry(missionId: string) {
    setIsRefreshingTelemetry(true);
    setConnectionError(null);

    try {
      const response = await refreshMissionTelemetry(missionId);
      setMission(response.mission);
    } catch (error: unknown) {
      setConnectionError(readableError(error));
    } finally {
      setIsRefreshingTelemetry(false);
    }
  }

  async function holdActiveMission() {
    if (!mission || !controlsEnabled) return;
    setIsHolding(true);
    setConnectionError(null);

    try {
      await holdMission(mission.id);
    } catch (error: unknown) {
      setConnectionError(readableError(error));
    } finally {
      setIsHolding(false);
    }
  }

  async function abortActiveMission() {
    if (!mission || !controlsEnabled) return;
    setIsAborting(true);
    setConnectionError(null);

    try {
      await abortMission(mission.id);
      if (activeOperation?.status === "running") {
        const response = await getMissionOperation({
          missionId: mission.id,
          operationId: activeOperation.id,
        });
        setActiveOperation(response.operation);
        setMission(response.mission);
        setIsLaunchingOrbit(false);
        setIsStartingRunwayReturn(false);
      }
    } catch (error: unknown) {
      setConnectionError(readableError(error));
    } finally {
      setIsAborting(false);
    }
  }

  async function launchOrbitMission() {
    if (!mission || !controlsEnabled) return;
    setIsLaunchingOrbit(true);
    setConnectionError(null);

    try {
      const response = await runOrbitAscent({
        missionId: mission.id,
        targetApoapsisM: 100_000,
        targetPeriapsisM: 99_000,
      });
      setActiveOperation(response.operation);
      setMission(response.mission);
    } catch (error: unknown) {
      setConnectionError(readableError(error));
      setIsLaunchingOrbit(false);
    }
  }

  async function startRunwayReturnMission() {
    if (!mission || !controlsEnabled) return;
    setIsStartingRunwayReturn(true);
    setConnectionError(null);

    try {
      const response = await runRunwayReturn({
        missionId: mission.id,
        climbAltitudeM: 500,
        outboundDistanceM: 5_000,
        runwayLatitudeDeg: -0.0486,
        runwayLongitudeDeg: -74.7245,
      });
      setActiveOperation(response.operation);
      setMission(response.mission);
    } catch (error: unknown) {
      setConnectionError(readableError(error));
      setIsStartingRunwayReturn(false);
    }
  }

  async function testProviderSetup() {
    setIsProviderBusy(true);
    setConnectionError(null);
    try {
      await saveProviderSettings({
        provider: providerSetup.provider,
        baseUrl: providerSetup.baseUrl.trim(),
        apiKey: providerSetup.apiKey,
        plannerModel: providerSetup.plannerModel.trim(),
        executorModel: providerSetup.executorModel.trim(),
        twoModelMode: providerSetup.twoModelMode,
      });
      const capability = await testProviderCapabilities();
      setProviderSetup((current) => ({
        ...current,
        apiKey: "",
        hasApiKey: true,
        executorSupportsTools: capability.executor.supportsTools,
        executorSupportsToolChoice: capability.executor.supportsToolChoice,
        capabilityLabel:
          capability.craftControl.craftControl === "enabled"
            ? "Tools OK"
            : capability.craftControl.craftControl === "gated_operator_only"
              ? "Gated only"
              : "Read-only",
      }));
    } catch (error: unknown) {
      setConnectionError(readableError(error));
    } finally {
      setIsProviderBusy(false);
    }
  }

  async function decideInlineReviewTask(
    task: ReviewTask,
    action: ReviewTaskAction,
  ) {
    if (!mission || task.state !== "pending") return;

    setReviewActionInFlight(task.id);
    setSendError(null);
    try {
      const response = await decideReviewTask({
        missionId: mission.id,
        taskId: task.id,
        action,
      });
      setMission(response.mission);
    } catch (error: unknown) {
      setSendError(readableError(error));
    } finally {
      setReviewActionInFlight(null);
    }
  }

  const kosSetup: KosSetupState = {
    host: kosHost,
    port: kosPort,
    shipsScriptPath,
    trustedNetworkConfirmed,
    cpus: kosCpus,
    selectedCpuPick,
    connection,
  };

  if (!isLiveConnected) {
    return (
      <SetupScreen
        connectionError={connectionError ?? loadError}
        isConnectingKos={isConnectingKos}
        isProviderBusy={isProviderBusy}
        isTestingKos={isTestingKos}
        kos={kosSetup}
        onConnect={() => void connectSelectedCpu()}
        onKosChange={(patch) => {
          if (patch.host !== undefined) setKosHost(patch.host);
          if (patch.port !== undefined) setKosPort(patch.port);
          if (patch.shipsScriptPath !== undefined) {
            setShipsScriptPath(patch.shipsScriptPath);
          }
          if (patch.trustedNetworkConfirmed !== undefined) {
            setTrustedNetworkConfirmed(patch.trustedNetworkConfirmed);
          }
          if (patch.selectedCpuPick !== undefined) {
            setSelectedCpuPick(patch.selectedCpuPick);
          }
          setIsLiveConnected(false);
        }}
        onProviderChange={(patch) =>
          setProviderSetup((current) => ({ ...current, ...patch }))
        }
        onTestKos={() => void testConnection()}
        onTestProvider={() => void testProviderSetup()}
        provider={providerSetup}
      />
    );
  }

  return (
    <main className="shell">
      <header className="topbar">
        <div className="brandCluster">
          <strong>kOS Mission Control</strong>
          <span>{mission?.id ?? "No active mission"}</span>
        </div>
        <nav className="headerActions" aria-label="Mission controls">
          <button
            aria-disabled={true}
            className="modeButton active"
            disabled
            type="button"
          >
            <Radio size={16} aria-hidden="true" />
            Gated Operator
          </button>
          <button
            className="headerButton primaryButton"
            disabled={!controlsEnabled || isLaunchingOrbit || operationIsRunning}
            onClick={() => void launchOrbitMission()}
            type="button"
          >
            <Rocket size={16} aria-hidden="true" />
            {isLaunchingOrbit ? "Ascent" : "100 km"}
          </button>
          <button
            className="headerButton"
            disabled={
              !controlsEnabled || isStartingRunwayReturn || operationIsRunning
            }
            onClick={() => void startRunwayReturnMission()}
            type="button"
          >
            <Plane size={16} aria-hidden="true" />
            {isStartingRunwayReturn ? "Runway" : "5 km"}
          </button>
          <button
            className="headerButton"
            disabled={!controlsEnabled || isHolding}
            onClick={() => void holdActiveMission()}
            type="button"
          >
            <Pause size={16} aria-hidden="true" />
            Hold
          </button>
          <button
            className="headerButton danger"
            disabled={!controlsEnabled || isAborting}
            onClick={() => void abortActiveMission()}
            type="button"
          >
            <Square size={16} aria-hidden="true" />
            Abort
          </button>
        </nav>
      </header>

      <section className="workspace">
        <aside className="chat" aria-label="Mission chat">
          <div className="chatLog">
            {!mission ? (
              <div className="systemNotice" role="status">
                Connect a live kOS CPU to start a mission session.
              </div>
            ) : null}

            {loadError ? (
              <div className="errorNotice" role="alert">
                Mission server unavailable: {loadError}
              </div>
            ) : null}

            {sendError ? (
              <div className="errorNotice" role="alert">
                Message failed: {sendError}
              </div>
            ) : null}

            {connectionError ? (
              <div className="errorNotice" role="alert">
                kOS bridge: {connectionError}
              </div>
            ) : null}

            {activeOperation ? (
              <div
                className={`systemNotice operation ${activeOperation.status}`}
                role="status"
              >
                Orbit ascent {activeOperation.status}
                {activeOperation.error ? `: ${activeOperation.error}` : ""}
              </div>
            ) : null}

            <article className="bubble assistant">
              <span className="bubbleLabel">Mission Control</span>
              <p>
                Local bridge session is ready for a gated operator request once
                telemetry is available.
              </p>
            </article>

            {sentMessages.map((sentMessage, index) => (
              <article className="bubble user" key={`${sentMessage}-${index}`}>
                <span className="bubbleLabel">Operator</span>
                <p>{sentMessage}</p>
              </article>
            ))}

            {mission?.reviewTasks.map((task) => (
              <ReviewTaskCard
                display={reviewDisplay.get(task.id) ?? "collapsed"}
                isBusy={reviewActionInFlight === task.id}
                key={task.id}
                onAction={(reviewTask, action) =>
                  void decideInlineReviewTask(reviewTask, action)
                }
                task={task}
              />
            ))}

            {mission ? <MissionEventFeed events={mission.events} /> : null}
          </div>

          <form
            className="composer"
            onSubmit={(event) => {
              event.preventDefault();
              void submitMessage();
            }}
          >
            <input
              aria-label="Mission message"
              disabled={!mission || isSending}
              onChange={(event) => setMessage(event.target.value)}
              value={message}
            />
            <button
              aria-label="Send mission message"
              disabled={!canSubmit}
              type="submit"
            >
              <Send size={16} aria-hidden="true" />
            </button>
          </form>
        </aside>

        <section className="visuals" aria-label="Mission telemetry">
          <div className="statusStrip">
            <StatusPill icon={<Radio size={16} aria-hidden="true" />}>
              127.0.0.1:8787
            </StatusPill>
            <StatusPill
              icon={<AlertTriangle size={16} aria-hidden="true" />}
              tone={isLiveConnected ? undefined : "warn"}
            >
              {isLiveConnected ? "Live kOS telemetry" : "Disconnected"}
            </StatusPill>
            <StatusPill>Authority: {formatAuthority(latestTelemetry)}</StatusPill>
            <StatusPill tone={operationIsRunning ? "warn" : undefined}>
              {activeOperation
                ? `${operationKindLabel(activeOperation.kind)}: ${activeOperation.status}`
                : "Objective: idle"}
            </StatusPill>
          </div>

          <section className="connectionPanel" aria-label="kOS connection">
            <div className="connectionFields">
              <label>
                <span>Host</span>
                <input
                  onChange={(event) => {
                    setKosHost(event.target.value);
                    setIsLiveConnected(false);
                  }}
                  value={kosHost}
                />
              </label>
              <label className="portField">
                <span>Port</span>
                <input
                  inputMode="numeric"
                  onChange={(event) => {
                    setKosPort(Number(event.target.value));
                    setIsLiveConnected(false);
                  }}
                  value={Number.isFinite(kosPort) ? kosPort : ""}
                />
              </label>
              <label>
                <span>CPU</span>
                <select
                  disabled={kosCpus.length === 0}
                  onChange={(event) => setSelectedCpuPick(Number(event.target.value))}
                  value={selectedCpuPick ?? ""}
                >
                  {kosCpus.length === 0 ? (
                    <option value="">No CPUs loaded</option>
                  ) : null}
                  {kosCpus.map((cpu) => (
                    <option key={cpu.pick} value={cpu.pick}>
                      {cpu.pick}: {cpu.vesselName} {cpu.cpuTag}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="connectionActions">
              <button
                disabled={
                  isTestingKos || operationIsRunning || kosHost.trim().length === 0
                }
                onClick={() => void testConnection()}
                type="button"
              >
                <Radio size={15} aria-hidden="true" />
                Test
              </button>
              <button
                className="primaryButton"
                disabled={!canConnect || operationIsRunning}
                onClick={() => void connectSelectedCpu()}
                type="button"
              >
                <PlugZap size={15} aria-hidden="true" />
                Connect
              </button>
              <button
                disabled={
                  !mission ||
                  !isLiveConnected ||
                  isRefreshingTelemetry ||
                  operationIsRunning
                }
                onClick={() => {
                  if (mission) void refreshTelemetry(mission.id);
                }}
                type="button"
              >
                <RefreshCw size={15} aria-hidden="true" />
                Refresh
              </button>
            </div>
            <div className="connectionMeta">
              <span>
                {connection
                  ? `${connection.host}:${connection.port}`
                  : "No live bridge tested"}
              </span>
              {connection?.warning ? <strong>{connection.warning}</strong> : null}
            </div>
          </section>

          <section className="vesselPanel">
            <div className="vesselSummary">
              <span className="sectionLabel">Active Vessel</span>
              <h1>{latestTelemetry?.vessel.name ?? "Awaiting telemetry"}</h1>
              <p>{formatKosStatus(latestTelemetry?.vessel.status)}</p>
              <dl className="quickStats">
                <div>
                  <dt>Body</dt>
                  <dd>{latestTelemetry?.vessel.body ?? "Kerbin"}</dd>
                </div>
                <div>
                  <dt>Objective</dt>
                  <dd>{latestTelemetry?.objective.phase ?? "Initializing"}</dd>
                </div>
              </dl>
            </div>
            <div className="orbitPlot" aria-hidden="true">
              <div className="orbitTrack" />
              <div className="planet" />
              <div className="vesselMarker" />
            </div>
          </section>

          <section className="telemetryGrid" aria-label="Telemetry metrics">
            <Metric
              label="Altitude"
              value={formatMeters(latestTelemetry?.vessel.altitudeM)}
            />
            <Metric
              label="Apoapsis"
              value={formatMeters(latestTelemetry?.vessel.apoapsisM)}
            />
            <Metric
              label="Periapsis"
              value={formatMeters(latestTelemetry?.vessel.periapsisM)}
            />
            <Metric
              label="Eccentricity"
              value={formatNumber(latestTelemetry?.vessel.eccentricity)}
            />
            <Metric
              label="Stage"
              value={formatStage(latestTelemetry?.vessel.stageNumber)}
            />
            <Metric
              label="Throttle"
              value={formatPercent(latestTelemetry?.vessel.throttle)}
            />
          </section>
        </section>
      </section>
    </main>
  );
}

function MissionEventFeed(props: { events: readonly MissionEvent[] }) {
  const events = props.events
    .filter(
      (event) =>
        event.type.startsWith("orbit_ascent") ||
        event.type.startsWith("runway_return"),
    )
    .slice(-12)
    .reverse();

  if (events.length === 0) return null;

  return (
    <section className="eventFeed" aria-label="Ascent event log">
      <span className="bubbleLabel">Ascent Events</span>
      {events.map((event) => (
        <article className={`eventRow ${eventTone(event)}`} key={event.id}>
          <strong>{eventLabel(event)}</strong>
          <span>{missionEventSummary(event)}</span>
        </article>
      ))}
    </section>
  );
}

function Metric(props: { label: string; value: string }) {
  return (
    <div className="metric">
      <span>{props.label}</span>
      <strong>{props.value}</strong>
    </div>
  );
}

function eventLabel(event: MissionEvent): string {
  switch (event.type) {
    case "orbit_ascent_started":
    case "runway_return_started":
      return "Started";
    case "orbit_ascent_progress":
    case "runway_return_progress":
      return "Progress";
    case "orbit_ascent_completed":
    case "runway_return_completed":
      return "Complete";
    case "orbit_ascent_failed":
    case "runway_return_failed":
      return "Failed";
    case "orbit_ascent_canceled":
    case "runway_return_canceled":
      return "Canceled";
    default:
      return "Event";
  }
}

function eventTone(event: MissionEvent): string {
  if (
    event.type === "orbit_ascent_completed" ||
    event.type === "runway_return_completed"
  ) {
    return "good";
  }
  if (
    event.type === "orbit_ascent_failed" ||
    event.type === "orbit_ascent_canceled" ||
    event.type === "runway_return_failed" ||
    event.type === "runway_return_canceled"
  ) {
    return "bad";
  }
  return "";
}

function operationKindLabel(kind: MissionOperation["kind"]): string {
  return kind === "orbit_ascent" ? "Ascent" : "Runway";
}

function missionEventSummary(event: MissionEvent): string {
  if (
    event.type === "orbit_ascent_progress" ||
    event.type === "runway_return_progress"
  ) {
    const progress = readObject(event.payload);
    const objectiveEvent = readObject(progress.event);
    const telemetry = readObject(objectiveEvent.telemetry);
    const phase =
      typeof objectiveEvent.phase === "string" ? objectiveEvent.phase : "objective";
    const message =
      typeof objectiveEvent.message === "string"
        ? objectiveEvent.message
        : "update";
    if (event.type === "runway_return_progress") {
      return `${phase}: ${message}, runway ${formatMeters(readNumber(objectiveEvent.distanceToRunwayM))}, speed ${formatSpeed(readNumber(objectiveEvent.surfaceSpeedMps))}`;
    }
    return `${phase}: ${message}, Ap ${formatMeters(readNumber(telemetry.apoapsisM))}, Pe ${formatMeters(readNumber(telemetry.periapsisM))}`;
  }

  const payload = readObject(event.payload);
  const operation = readObject(payload.operation ?? event.payload);
  const error =
    typeof operation.error === "string"
      ? operation.error
      : typeof payload.error === "string"
        ? payload.error
        : "";
  if (error) return error;
  if (event.type === "orbit_ascent_started") return "kOS onboard ascent started";
  if (event.type === "runway_return_started") return "kOS runway return started";
  if (event.type === "orbit_ascent_completed") return "stable orbit reported";
  if (event.type === "runway_return_completed") return "landing complete";
  return event.type;
}

function StatusPill(props: {
  children: React.ReactNode;
  icon?: React.ReactNode;
  tone?: "warn" | undefined;
}) {
  return (
    <div className={`statusPill ${props.tone ?? ""}`}>
      {props.icon}
      <span>{props.children}</span>
    </div>
  );
}

function readObject(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function readNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function readableError(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown error";
}

function formatMeters(value: number | undefined): string {
  return typeof value === "number"
    ? `${distanceFormatter.format(value)} m`
    : "Awaiting";
}

function formatNumber(value: number | undefined): string {
  return typeof value === "number" ? compactFormatter.format(value) : "Awaiting";
}

function formatPercent(value: number | undefined): string {
  return typeof value === "number"
    ? `${compactFormatter.format(value * 100)}%`
    : "Awaiting";
}

function formatSpeed(value: number | undefined): string {
  return typeof value === "number" ? `${compactFormatter.format(value)} m/s` : "Awaiting";
}

function formatStage(value: number | undefined): string {
  return typeof value === "number" ? `Stage ${value}` : "Awaiting";
}

function formatAuthority(snapshot: TelemetrySnapshot | undefined): string {
  return snapshot?.authority.throttle ?? "unknown";
}

function formatKosStatus(
  status: TelemetrySnapshot["vessel"]["status"] | undefined,
): string {
  if (!status) return "No telemetry yet";
  if (typeof status === "string") return status;
  if (status.status === "UNKNOWN") {
    return `UNKNOWN: ${status.unknownStatus}`;
  }
  return status.status;
}
