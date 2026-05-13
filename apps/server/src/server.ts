import {
  createLiveKosBridge,
  type LiveOrbitAscentResult,
  type LivePlaneReturnResult,
  type LiveKosBridge,
  type OrbitAscentOptions,
  type OrbitAscentProgressEvent,
  type PlaneReturnOptions,
  type PlaneReturnProgressEvent,
} from "@kosmc/kos-bridge";
import {
  evaluateLease,
  type Lease,
  type LeaseCapability,
  type ProviderCapability,
  type ProviderModel,
} from "@kosmc/core";
import {
  createMissionStore,
  type MissionEvent,
  MissionModeSchema,
  type MissionMode,
} from "./missionStore";
import {
  parseKosConnectRequest,
  parseKosConnectionRequest,
  type KosConnectionSettings,
  type KosConnectSettings,
} from "./kosSettings";
import { createOrchestrator } from "./orchestrator";
import { createMissionLogStore, type MissionSummary } from "./missionLogStore";
import { createProviderClient } from "./providerClient";
import { evaluateProviderCapabilities } from "./providerCapabilities";
import { createReviewWorkflow } from "./reviewWorkflow";
import { createToolExecutor } from "./toolExecutor";
import {
  createSettingsStore,
  type KosProfile,
  type ProviderSettingsInput,
} from "./settingsStore";

const defaultWebOrigin = "http://127.0.0.1:5173";
const allowedWebOrigins = new Set([
  defaultWebOrigin,
  "http://localhost:5173",
]);

type JsonObject = Record<string, unknown>;
type AppKosBridge = LiveKosBridge;
type KosBridgeFactorySettings = KosConnectionSettings & { cpuPick?: number };
type ProviderFetch = (request: Request) => Promise<Response>;

type MissionOperationStatus =
  | "running"
  | "completed"
  | "failed"
  | "canceled";

type MissionOperation = Readonly<{
  id: string;
  missionId: string;
  kind: MissionOperationKind;
  status: MissionOperationStatus;
  startedAt: string;
  completedAt?: string;
  error?: string;
}>;

const orbitAscentObjectiveId = "objective-live-orbit-ascent";
const orbitAscentScriptHash = "sha256:live-orbit-ascent";
const runwayReturnObjectiveId = "objective-live-runway-return";
const runwayReturnScriptHash = "sha256:live-plane-return";

type MissionOperationKind = "orbit_ascent" | "runway_return";

type MutableMissionOperation = {
  id: string;
  missionId: string;
  kind: MissionOperationKind;
  status: MissionOperationStatus;
  startedAt: string;
  completedAt?: string;
  error?: string;
};

export type CreateAppOptions = {
  liveBridgeFactory?: (settings: KosBridgeFactorySettings) => AppKosBridge;
  initialBridge?: AppKosBridge;
  settingsRoot?: string;
  providerFetch?: ProviderFetch;
  missionLogRoot?: string;
};

class KosNotConnectedError extends Error {
  constructor() {
    super("Connect a live kOS CPU before creating or controlling a mission");
    this.name = "KosNotConnectedError";
  }
}

function corsOrigin(request: Request): string {
  const origin = request.headers.get("origin");
  if (origin && allowedWebOrigins.has(origin)) {
    return origin;
  }
  return defaultWebOrigin;
}

function corsHeaders(request: Request, headers?: HeadersInit): Headers {
  const responseHeaders = new Headers(headers);
  responseHeaders.set("access-control-allow-origin", corsOrigin(request));
  return responseHeaders;
}

function json(request: Request, data: unknown, init: ResponseInit = {}): Response {
  const headers = corsHeaders(request, init.headers);
  headers.set("content-type", "application/json");
  return new Response(JSON.stringify(data), {
    ...init,
    headers,
  });
}

function optionsResponse(request: Request): Response {
  return new Response(null, {
    status: 204,
    headers: corsHeaders(request, {
      "access-control-allow-methods": "GET,POST,PUT,OPTIONS",
      "access-control-allow-headers": "content-type",
    }),
  });
}

function pathSegments(request: Request): string[] | undefined {
  try {
    return new URL(request.url).pathname
      .split("/")
      .filter(Boolean)
      .map((segment) => decodeURIComponent(segment));
  } catch {
    return undefined;
  }
}

function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function readJsonObject(request: Request): Promise<JsonObject | undefined> {
  try {
    const body = await request.json();
    return isJsonObject(body) ? body : undefined;
  } catch {
    return undefined;
  }
}

function parseMissionMode(value: unknown): MissionMode | undefined {
  try {
    return MissionModeSchema.parse(value);
  } catch {
    return undefined;
  }
}

function missionNotFound(request: Request): Response {
  return json(request, { error: "mission_not_found" }, { status: 404 });
}

function bridgeError(request: Request, error: unknown): Response {
  if (error instanceof KosNotConnectedError) {
    return json(
      request,
      {
        error: "kos_not_connected",
        message: error.message,
      },
      { status: 409 },
    );
  }

  return json(
    request,
    {
      error: "kos_bridge_error",
      message: error instanceof Error ? error.message : "Unknown kOS bridge error",
    },
    { status: 502 },
  );
}

function parseOrbitAscentOptions(body: JsonObject): OrbitAscentOptions {
  return {
    ...optionalNumber(body, "targetApoapsisM"),
    ...optionalNumber(body, "ascentCutoffApoapsisM"),
    ...optionalNumber(body, "targetPeriapsisM"),
    ...optionalNumber(body, "maxApoapsisM"),
    ...optionalNumber(body, "minPeriapsisM"),
    ...optionalNumber(body, "circularizationLeadTimeS"),
    ...optionalNumber(body, "rcsSettleMs"),
    ...optionalNumber(body, "ascentTimeoutMs"),
    ...optionalNumber(body, "coastTimeoutMs"),
    ...optionalNumber(body, "burnTimeoutMs"),
  };
}

function parsePlaneReturnOptions(body: JsonObject): PlaneReturnOptions {
  return {
    ...optionalPlaneNumber(body, "climbAltitudeM"),
    ...optionalPlaneNumber(body, "outboundDistanceM"),
    ...optionalPlaneNumber(body, "runwayLatitudeDeg"),
    ...optionalPlaneNumber(body, "runwayLongitudeDeg"),
    ...optionalPlaneNumber(body, "timeoutMs"),
  };
}

function optionalNumber(
  body: JsonObject,
  key: keyof OrbitAscentOptions,
): Partial<OrbitAscentOptions> {
  if (!(key in body)) return {};
  const value = body[key];
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new Error(`${key} must be a positive number`);
  }
  return { [key]: value };
}

function optionalPlaneNumber(
  body: JsonObject,
  key: keyof PlaneReturnOptions,
): Partial<PlaneReturnOptions> {
  if (!(key in body)) return {};
  const value = body[key];
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`${key} must be a finite number`);
  }
  if (
    (key === "climbAltitudeM" ||
      key === "outboundDistanceM" ||
      key === "timeoutMs") &&
    value <= 0
  ) {
    throw new Error(`${key} must be a positive number`);
  }
  return { [key]: value };
}

function invalidKosSettings(request: Request, error: unknown): Response {
  return json(
    request,
    {
      error: "invalid_kos_settings",
      message: error instanceof Error ? error.message : "Invalid kOS settings",
    },
    { status: 400 },
  );
}

function invalidSettings(request: Request, error: unknown): Response {
  return json(
    request,
    {
      error: "invalid_settings",
      message: error instanceof Error ? error.message : "Invalid settings",
    },
    { status: 400 },
  );
}

function parseProviderSettings(body: JsonObject): ProviderSettingsInput {
  const provider = body.provider === "custom" ? "custom" : "openrouter";
  if (
    typeof body.baseUrl !== "string" ||
    typeof body.apiKey !== "string" ||
    typeof body.plannerModel !== "string" ||
    typeof body.executorModel !== "string" ||
    typeof body.twoModelMode !== "boolean"
  ) {
    throw new Error("provider settings require baseUrl, apiKey, plannerModel, executorModel, and twoModelMode");
  }
  return {
    provider,
    baseUrl: body.baseUrl,
    apiKey: body.apiKey,
    plannerModel: body.plannerModel,
    executorModel: body.executorModel,
    twoModelMode: body.twoModelMode,
  };
}

function parseKosProfile(body: JsonObject): KosProfile {
  if (
    typeof body.host !== "string" ||
    typeof body.port !== "number" ||
    !(
      body.cpuPick === null ||
      body.cpuPick === undefined ||
      typeof body.cpuPick === "number"
    ) ||
    !(
      body.shipsScriptPath === null ||
      body.shipsScriptPath === undefined ||
      typeof body.shipsScriptPath === "string"
    ) ||
    typeof body.trustedNetworkConfirmed !== "boolean"
  ) {
    throw new Error("kOS profile requires host, port, cpuPick, shipsScriptPath, and trustedNetworkConfirmed");
  }
  return {
    host: body.host,
    port: body.port,
    cpuPick: body.cpuPick ?? null,
    shipsScriptPath: body.shipsScriptPath ?? null,
    trustedNetworkConfirmed: body.trustedNetworkConfirmed,
  };
}

function providerNotConfigured(request: Request): Response {
  return json(
    request,
    {
      error: "provider_not_configured",
      message: "Configure a provider API key and model before using provider routes",
    },
    { status: 409 },
  );
}

function providerRouteError(request: Request, error: unknown): Response {
  return json(
    request,
    {
      error: "provider_error",
      message: error instanceof Error ? error.message : "Unknown provider error",
    },
    { status: 502 },
  );
}

function capabilityFromModel(input: {
  provider: string;
  baseUrl: string;
  model: ProviderModel;
}): ProviderCapability {
  return {
    provider: input.provider,
    baseUrl: input.baseUrl,
    modelId: input.model.id,
    contextLength: input.model.contextLength,
    maxOutputLength: input.model.maxOutputLength,
    supportsTools: input.model.supportsTools,
    supportsToolChoice: input.model.supportsToolChoice,
    supportsStreamingToolCalls: input.model.supportsStreamingToolCalls,
    supportsResponseFormat: input.model.supportsResponseFormat,
  };
}

function requireModel(
  models: readonly ProviderModel[],
  modelId: string,
): ProviderModel {
  const model = models.find((candidate) => candidate.id === modelId);
  if (!model) {
    throw new Error(`Configured model not returned by provider: ${modelId}`);
  }
  return model;
}

function parseReviewAction(body: JsonObject): {
  action: "approve" | "reject" | "revise";
  operatorNote?: string;
} {
  if (
    body.action !== "approve" &&
    body.action !== "reject" &&
    body.action !== "revise"
  ) {
    throw new Error("action must be approve, reject, or revise");
  }
  const action: "approve" | "reject" | "revise" = body.action;
  if (typeof body.operatorNote === "string" && body.operatorNote.length > 0) {
    return { action, operatorNote: body.operatorNote };
  }
  return { action };
}

function approvalTaskInput(input: {
  title: string;
  proposedAction: string;
  capability: LeaseCapability;
  body: string;
  bounds?: Record<string, { min?: number; max?: number; unit?: string }>;
}) {
  return {
    title: input.title,
    proposedAction: input.proposedAction,
    riskLevel: "high" as const,
    body: input.body,
    scriptHash: orbitAscentScriptHash,
    capability: input.capability,
    objectiveId: orbitAscentObjectiveId,
    leaseBounds: input.bounds ?? {},
    maxUses: 1,
  };
}

function formatSnapshotSse(events: readonly MissionEvent[]): string {
  return events
    .map(
      (event) =>
        `id: ${event.id}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`,
    )
    .join("");
}

export function createApp(appOptions: CreateAppOptions = {}) {
  const missionLogs = createMissionLogStore(
    appOptions.missionLogRoot ? { rootDir: appOptions.missionLogRoot } : {},
  );
  let missionLogWriteQueue: Promise<void> = Promise.resolve();
  function enqueueMissionLogWrite(write: () => Promise<void>): Promise<void> {
    missionLogWriteQueue = missionLogWriteQueue.catch(() => undefined).then(write);
    return missionLogWriteQueue;
  }

  function writeMissionSummary(
    missionId: string,
    summary: MissionSummary,
  ): Promise<void> {
    return enqueueMissionLogWrite(() => missionLogs.writeSummary(missionId, summary));
  }

  const store = createMissionStore({
    clock: () => new Date().toISOString(),
    onEvent(missionId, event) {
      void enqueueMissionLogWrite(() => missionLogs.append(missionId, event));
    },
  });
  const settingsStore = createSettingsStore(
    appOptions.settingsRoot ? { rootDir: appOptions.settingsRoot } : {},
  );
  const operations = new Map<string, MutableMissionOperation>();
  let operationCounter = 0;
  let activeBridge = appOptions.initialBridge;
  const liveBridgeFactory =
    appOptions.liveBridgeFactory ??
    ((settings: KosBridgeFactorySettings) =>
      createLiveKosBridge({
        host: settings.host,
        port: settings.port,
        ...(settings.cpuPick === undefined ? {} : { cpuPick: settings.cpuPick }),
      }));
  function requireActiveBridge(): AppKosBridge {
    if (!activeBridge) {
      throw new KosNotConnectedError();
    }
    return activeBridge;
  }

  async function createConfiguredProviderClient() {
    const provider = await settingsStore.readResolvedProviderSettings();
    if (!provider) return null;
    return {
      provider,
      client: createProviderClient({
        baseUrl: provider.baseUrl,
        apiKey: provider.apiKey,
        trustMissingSupportedParameters: provider.provider === "custom",
        ...(appOptions.providerFetch
          ? { fetchImpl: appOptions.providerFetch }
          : {}),
      }),
    };
  }

  const orchestrator = createOrchestrator({
    store,
    bridge: {
      getVesselSnapshot: () => requireActiveBridge().getVesselSnapshot(),
      runOrbitAscent: (options, callbacks) =>
        requireActiveBridge().runOrbitAscent(options, callbacks),
      hold: () => requireActiveBridge().hold(),
      abort: () => requireActiveBridge().abort(),
    },
  });
  const reviewWorkflow = createReviewWorkflow({ store });
  const toolExecutor = createToolExecutor({
    store,
    bridge: {
      getVesselSnapshot: () => requireActiveBridge().getVesselSnapshot(),
      getStageSnapshot: () => requireActiveBridge().getStageSnapshot(),
      getPartsSummary: () => requireActiveBridge().getPartsSummary(),
      getActionGroupSummary: () => requireActiveBridge().getActionGroupSummary(),
      classifyCraftCapabilities: () =>
        requireActiveBridge().classifyCraftCapabilities(),
    },
    reviewWorkflow,
  });

  function operationSnapshot(operation: MutableMissionOperation): MissionOperation {
    return Object.freeze({ ...operation });
  }

  function startedEventFor(kind: MissionOperationKind): MissionEvent["type"] {
    return kind === "orbit_ascent"
      ? "orbit_ascent_started"
      : "runway_return_started";
  }

  function progressEventFor(kind: MissionOperationKind): MissionEvent["type"] {
    return kind === "orbit_ascent"
      ? "orbit_ascent_progress"
      : "runway_return_progress";
  }

  function completedEventFor(kind: MissionOperationKind): MissionEvent["type"] {
    return kind === "orbit_ascent"
      ? "orbit_ascent_completed"
      : "runway_return_completed";
  }

  function failedEventFor(kind: MissionOperationKind): MissionEvent["type"] {
    return kind === "orbit_ascent"
      ? "orbit_ascent_failed"
      : "runway_return_failed";
  }

  function canceledEventFor(kind: MissionOperationKind): MissionEvent["type"] {
    return kind === "orbit_ascent"
      ? "orbit_ascent_canceled"
      : "runway_return_canceled";
  }

  function scriptHashFor(kind: MissionOperationKind): string {
    return kind === "orbit_ascent" ? orbitAscentScriptHash : runwayReturnScriptHash;
  }

  function createOperation(
    missionId: string,
    kind: MissionOperationKind,
  ): MutableMissionOperation {
    operationCounter += 1;
    const operation: MutableMissionOperation = {
      id: `operation-${operationCounter}`,
      missionId,
      kind,
      status: "running",
      startedAt: new Date().toISOString(),
    };
    operations.set(operation.id, operation);
    store.addEvent(missionId, startedEventFor(kind), operationSnapshot(operation));
    return operation;
  }

  function validLeaseFor(
    missionId: string,
    capability: LeaseCapability,
    objectiveId = orbitAscentObjectiveId,
    scriptHash = orbitAscentScriptHash,
  ): Lease | undefined {
    const lease = store.findLease({
      missionId,
      objectiveId,
      capability,
      scriptHash,
    });
    if (!lease) return undefined;
    const evaluation = evaluateLease(lease, {
      missionId,
      objectiveId,
      capability,
      now: new Date().toISOString(),
      scriptHash,
      telemetryFresh: true,
      holdOrAbortActive: false,
    });
    return evaluation.decision === "valid" ? lease : undefined;
  }

  function createMissingOrbitApproval(
    missionId: string,
    capability: "launch" | "staging",
    options: OrbitAscentOptions,
  ) {
    if (capability === "launch") {
      return reviewWorkflow.createApprovalTask(
        missionId,
        approvalTaskInput({
          title: "Launch approval",
          proposedAction: "Start 100 km orbit ascent",
          capability: "launch",
          body:
            "Authorize launch and throttle authority for the active vessel under the bounded orbit-ascent objective.",
          bounds: {
            targetApoapsisM: { min: 90_000, max: 120_000, unit: "m" },
            targetPeriapsisM: { min: 90_000, max: 120_000, unit: "m" },
          },
        }),
      );
    }

    return reviewWorkflow.createApprovalTask(
      missionId,
      approvalTaskInput({
        title: "Auto-staging approval",
        proposedAction: "Stage boosters and empty propulsion stages under guard",
        capability: "staging",
        body:
          "Authorize guarded staging during ascent, including SRB burnout separation and engine-out staging when kOS telemetry indicates the active stage is spent.",
        bounds: {
          targetApoapsisM: {
            min: Math.max(0, (options.targetApoapsisM ?? 100_000) - 20_000),
            max: (options.targetApoapsisM ?? 100_000) + 20_000,
            unit: "m",
          },
        },
      }),
    );
  }

  function createMissingRunwayReturnApproval(
    missionId: string,
    options: PlaneReturnOptions,
    facts: { label: string; value: string; tone?: "neutral" | "good" | "warn" | "bad" }[] = [],
  ) {
    return reviewWorkflow.createApprovalTask(
      missionId,
      {
        title: "Runway return approval",
        proposedAction: "Take raw aircraft control for runway return and landing",
        riskLevel: "high",
        body:
          "Authorize raw pitch, roll, yaw, wheel steering, throttle, gear, and brake authority for the bounded runway return objective.",
        scriptHash: runwayReturnScriptHash,
        capability: "landing_finalization",
        objectiveId: runwayReturnObjectiveId,
        leaseBounds: {
          outboundDistanceM: {
            min: Math.max(0, (options.outboundDistanceM ?? 5_000) - 1_000),
            max: (options.outboundDistanceM ?? 5_000) + 1_000,
            unit: "m",
          },
          climbAltitudeM: {
            min: Math.max(0, (options.climbAltitudeM ?? 500) - 200),
            max: (options.climbAltitudeM ?? 500) + 500,
            unit: "m",
          },
        },
        maxUses: 1,
        facts,
      },
    );
  }

  function runningOperationForMission(
    missionId: string,
  ): MutableMissionOperation | undefined {
    return Array.from(operations.values()).find(
      (operation) =>
        operation.missionId === missionId && operation.status === "running",
    );
  }

  function markOperationFailed(
    operation: MutableMissionOperation,
    error: string,
    canceled = false,
  ): void {
    if (operation.status !== "running") return;
    operation.status = canceled ? "canceled" : "failed";
    operation.error = error;
    operation.completedAt = new Date().toISOString();
    store.addEvent(
      operation.missionId,
      canceled ? canceledEventFor(operation.kind) : failedEventFor(operation.kind),
      operationSnapshot(operation),
    );
    void writeMissionSummary(operation.missionId, {
      status: operation.status,
      scriptHashes: [scriptHashFor(operation.kind)],
      controlRelease: canceled ? "operator_abort" : "failed",
    });
  }

  function runOrbitAscentOperation(
    operation: MutableMissionOperation,
    options: OrbitAscentOptions,
  ): void {
    void (async () => {
      try {
        const result = await orchestrator.runOrbitAscent(
          operation.missionId,
          options,
          {
            onEvent(event: OrbitAscentProgressEvent) {
              store.addEvent(operation.missionId, progressEventFor(operation.kind), {
                operationId: operation.id,
                event,
              });
            },
          },
        );
        if (operation.status !== "running") return;
        operation.status = "completed";
        operation.completedAt = new Date().toISOString();
        store.addEvent(operation.missionId, completedEventFor(operation.kind), {
          operation: operationSnapshot(operation),
          finalTelemetry: result.finalTelemetry,
          eventCount: result.events.length,
        } satisfies {
          operation: MissionOperation;
          finalTelemetry: LiveOrbitAscentResult["finalTelemetry"];
          eventCount: number;
        });
        const leaseIds = store
          .getMission(operation.missionId)
          ?.leases.map((lease) => lease.leaseId);
        await writeMissionSummary(operation.missionId, {
          status: "completed",
          finalApoapsisM: result.finalTelemetry.vessel.apoapsisM,
          finalPeriapsisM: result.finalTelemetry.vessel.periapsisM,
          eccentricity: result.finalTelemetry.vessel.eccentricity,
          stageNumber: result.finalTelemetry.vessel.stageNumber,
          scriptHashes: [orbitAscentScriptHash],
          stageEvents: result.events
            .filter((event) => event.message.startsWith("staged_"))
            .map((event) => event.message),
          controlRelease: "released_cooked_steering_throttle_rcs",
          ...(leaseIds ? { leaseIds } : {}),
        });
      } catch (error) {
        markOperationFailed(
          operation,
          error instanceof Error ? error.message : "Unknown kOS bridge error",
        );
      }
    })();
  }

  function runPlaneReturnOperation(
    operation: MutableMissionOperation,
    options: PlaneReturnOptions,
  ): void {
    void (async () => {
      try {
        const result = await requireActiveBridge().runPlaneReturn(options, {
          onEvent(event: PlaneReturnProgressEvent) {
            store.addEvent(operation.missionId, progressEventFor(operation.kind), {
              operationId: operation.id,
              event,
            });
          },
        });
        if (operation.status !== "running") return;
        operation.status = "completed";
        operation.completedAt = new Date().toISOString();
        store.addEvent(operation.missionId, completedEventFor(operation.kind), {
          operation: operationSnapshot(operation),
          finalTelemetry: result.finalTelemetry,
          eventCount: result.events.length,
        } satisfies {
          operation: MissionOperation;
          finalTelemetry: LivePlaneReturnResult["finalTelemetry"];
          eventCount: number;
        });
        const leaseIds = store
          .getMission(operation.missionId)
          ?.leases.map((lease) => lease.leaseId);
        const finalEvent = result.events.at(-1);
        const landingEvidence = finalEvent
          ? {
              landingDistanceFromTargetM: finalEvent.distanceToRunwayM,
              finalPlanePhase: finalEvent.phase,
            }
          : {};
        await writeMissionSummary(operation.missionId, {
          status: "completed",
          scriptHashes: [runwayReturnScriptHash],
          finalSurfaceSpeedMps: result.finalTelemetry.vessel.surfaceSpeedMps,
          ...landingEvidence,
          controlRelease: "released_raw_controls_brakes",
          ...(leaseIds ? { leaseIds } : {}),
        });
      } catch (error) {
        markOperationFailed(
          operation,
          error instanceof Error ? error.message : "Unknown kOS bridge error",
        );
      }
    })();
  }

  return {
    async fetch(request: Request): Promise<Response> {
      const segments = pathSegments(request);
      if (!segments) {
        return json(request, { error: "malformed_path" }, { status: 400 });
      }

      if (request.method === "OPTIONS") {
        return optionsResponse(request);
      }

      if (
        request.method === "GET" &&
        segments.length === 1 &&
        segments[0] === "healthz"
      ) {
        return json(request, { ok: true, service: "kos-mission-control" });
      }

      if (
        request.method === "GET" &&
        segments.length === 2 &&
        segments[0] === "api" &&
        segments[1] === "settings"
      ) {
        const [provider, kos] = await Promise.all([
          settingsStore.readProviderSettings(),
          settingsStore.readKosProfile(),
        ]);
        return json(request, { provider, kos });
      }

      if (
        request.method === "PUT" &&
        segments.length === 3 &&
        segments[0] === "api" &&
        segments[1] === "settings" &&
        segments[2] === "provider"
      ) {
        const body = await readJsonObject(request);
        if (!body) {
          return json(request, { error: "invalid_json_body" }, { status: 400 });
        }

        try {
          const provider = await settingsStore.saveProviderSettings(
            parseProviderSettings(body),
          );
          const kos = await settingsStore.readKosProfile();
          return json(request, { provider, kos });
        } catch (error) {
          return invalidSettings(request, error);
        }
      }

      if (
        request.method === "PUT" &&
        segments.length === 3 &&
        segments[0] === "api" &&
        segments[1] === "settings" &&
        segments[2] === "kos"
      ) {
        const body = await readJsonObject(request);
        if (!body) {
          return json(request, { error: "invalid_json_body" }, { status: 400 });
        }

        try {
          const kos = await settingsStore.saveKosProfile(parseKosProfile(body));
          const provider = await settingsStore.readProviderSettings();
          return json(request, { provider, kos });
        } catch (error) {
          return invalidSettings(request, error);
        }
      }

      if (
        request.method === "GET" &&
        segments.length === 3 &&
        segments[0] === "api" &&
        segments[1] === "provider" &&
        segments[2] === "models"
      ) {
        const configured = await createConfiguredProviderClient();
        if (!configured) return providerNotConfigured(request);
        try {
          const models = await configured.client.listModels();
          return json(request, { models });
        } catch (error) {
          return providerRouteError(request, error);
        }
      }

      if (
        request.method === "POST" &&
        segments.length === 3 &&
        segments[0] === "api" &&
        segments[1] === "provider" &&
        segments[2] === "test"
      ) {
        const configured = await createConfiguredProviderClient();
        if (!configured) return providerNotConfigured(request);
        try {
          const models = await configured.client.listModels();
          const planner = capabilityFromModel({
            provider: configured.provider.provider,
            baseUrl: configured.provider.baseUrl,
            model: requireModel(models, configured.provider.plannerModel),
          });
          const executor = capabilityFromModel({
            provider: configured.provider.provider,
            baseUrl: configured.provider.baseUrl,
            model: requireModel(models, configured.provider.executorModel),
          });
          return json(request, {
            planner,
            executor,
            craftControl: evaluateProviderCapabilities(executor),
          });
        } catch (error) {
          return providerRouteError(request, error);
        }
      }

      if (
        request.method === "POST" &&
        segments.length === 3 &&
        segments[0] === "api" &&
        segments[1] === "provider" &&
        segments[2] === "chat-smoke"
      ) {
        const configured = await createConfiguredProviderClient();
        if (!configured) return providerNotConfigured(request);
        try {
          const response = await configured.client.chat({
            model: configured.provider.executorModel,
            messages: [
              {
                role: "user",
                content: "Reply with ready if this non-streaming provider lane is usable.",
              },
            ],
          });
          return json(request, {
            ok: true,
            content: response.content,
            toolCalls: response.toolCalls,
          });
        } catch (error) {
          return providerRouteError(request, error);
        }
      }

      if (
        request.method === "POST" &&
        segments.length === 3 &&
        segments[0] === "api" &&
        segments[1] === "kos" &&
        segments[2] === "test-connection"
      ) {
        const body = await readJsonObject(request);
        if (!body) {
          return json(request, { error: "invalid_json_body" }, { status: 400 });
        }

        let settings;
        try {
          settings = parseKosConnectionRequest(body);
        } catch (error) {
          return invalidKosSettings(request, error);
        }

        try {
          const bridge = liveBridgeFactory(settings);
          const result = await bridge.testConnection();
          return json(request, {
            ...result,
            warning: settings.warning ?? result.warning,
          });
        } catch (error) {
          return bridgeError(request, error);
        }
      }

      if (
        request.method === "POST" &&
        segments.length === 3 &&
        segments[0] === "api" &&
        segments[1] === "kos" &&
        segments[2] === "connect"
      ) {
        const body = await readJsonObject(request);
        if (!body) {
          return json(request, { error: "invalid_json_body" }, { status: 400 });
        }

        let settings;
        try {
          settings = parseKosConnectRequest(body);
        } catch (error) {
          return invalidKosSettings(request, error);
        }

        const bridge = liveBridgeFactory(settings);
        try {
          const result = await bridge.testConnection();
          const cpuExists = result.cpus.some((cpu) => cpu.pick === settings.cpuPick);
          if (!cpuExists) {
            return json(request, { error: "cpu_not_found" }, { status: 400 });
          }
          activeBridge = bridge;
          return json(request, {
            ok: true,
            mode: "live",
            host: settings.host,
            port: settings.port,
            cpuPick: settings.cpuPick,
            warning: settings.warning ?? result.warning,
            cpus: result.cpus,
          });
        } catch (error) {
          return bridgeError(request, error);
        }
      }

      if (
        request.method === "POST" &&
        segments.length === 2 &&
        segments[0] === "api" &&
        segments[1] === "missions"
      ) {
        const body = await readJsonObject(request);
        if (!body) {
          return json(request, { error: "invalid_json_body" }, { status: 400 });
        }

        const modeInput = "mode" in body ? body.mode : "observe";
        const mode = parseMissionMode(modeInput);
        if (!mode) {
          return json(
            request,
            { error: "invalid_mission_mode" },
            { status: 400 },
          );
        }

        try {
          const createdMission = await orchestrator.createMission({ mode });
          await orchestrator.refreshTelemetry(createdMission.id);
          const mission = store.getMission(createdMission.id);
          if (!mission) {
            return json(request, { error: "mission_unavailable" }, { status: 500 });
          }
          return json(request, mission, { status: 201 });
        } catch (error) {
          return bridgeError(request, error);
        }
      }

      if (
        request.method === "GET" &&
        segments.length === 3 &&
        segments[0] === "api" &&
        segments[1] === "missions"
      ) {
        const missionId = segments[2];
        if (!missionId) {
          return json(request, { error: "not_found" }, { status: 404 });
        }

        const mission = store.getMission(missionId);
        return mission ? json(request, mission) : missionNotFound(request);
      }

      if (
        request.method === "POST" &&
        segments.length === 4 &&
        segments[0] === "api" &&
        segments[1] === "missions" &&
        segments[3] === "telemetry"
      ) {
        const missionId = segments[2];
        if (!missionId || !store.getMission(missionId)) {
          return missionNotFound(request);
        }

        try {
          const telemetry = await orchestrator.refreshTelemetry(missionId);
          return json(request, {
            telemetry,
            mission: store.getMission(missionId),
          });
        } catch (error) {
          return bridgeError(request, error);
        }
      }

      if (
        request.method === "POST" &&
        segments.length === 6 &&
        segments[0] === "api" &&
        segments[1] === "missions" &&
        segments[3] === "review-tasks" &&
        segments[5] === "actions"
      ) {
        const missionId = segments[2];
        const taskId = segments[4];
        if (!missionId || !taskId || !store.getMission(missionId)) {
          return missionNotFound(request);
        }

        const body = await readJsonObject(request);
        if (!body) {
          return json(request, { error: "invalid_json_body" }, { status: 400 });
        }

        try {
          const decision = reviewWorkflow.decide(taskId, {
            missionId,
            ...parseReviewAction(body),
          });
          return json(request, {
            ...decision,
            mission: store.getMission(missionId),
          });
        } catch (error) {
          return invalidSettings(request, error);
        }
      }

      if (
        request.method === "POST" &&
        segments.length === 4 &&
        segments[0] === "api" &&
        segments[1] === "missions" &&
        segments[3] === "hold"
      ) {
        const missionId = segments[2];
        if (!missionId || !store.getMission(missionId)) {
          return missionNotFound(request);
        }

        try {
          return json(request, await orchestrator.hold(missionId));
        } catch (error) {
          return bridgeError(request, error);
        }
      }

      if (
        request.method === "POST" &&
        segments.length === 4 &&
        segments[0] === "api" &&
        segments[1] === "missions" &&
        segments[3] === "abort"
      ) {
        const missionId = segments[2];
        if (!missionId || !store.getMission(missionId)) {
          return missionNotFound(request);
        }

        try {
          const result = await orchestrator.abort(missionId);
          const runningOperation = runningOperationForMission(missionId);
          if (runningOperation) {
            markOperationFailed(
              runningOperation,
              "aborted_by_operator",
              true,
            );
          }
          return json(request, result);
        } catch (error) {
          return bridgeError(request, error);
        }
      }

      if (
        request.method === "POST" &&
        segments.length === 4 &&
        segments[0] === "api" &&
        segments[1] === "missions" &&
        segments[3] === "orbit-ascent"
      ) {
        const missionId = segments[2];
        if (!missionId || !store.getMission(missionId)) {
          return missionNotFound(request);
        }

        const body = await readJsonObject(request);
        if (!body) {
          return json(request, { error: "invalid_json_body" }, { status: 400 });
        }

        let options;
        try {
          options = parseOrbitAscentOptions(body);
        } catch (error) {
          return invalidKosSettings(request, error);
        }

        try {
          if (runningOperationForMission(missionId)) {
            return json(
              request,
              { error: "mission_operation_running" },
              { status: 409 },
            );
          }

          const launchLease = validLeaseFor(missionId, "launch");
          if (!launchLease) {
            const reviewTask = createMissingOrbitApproval(
              missionId,
              "launch",
              options,
            );
            return json(
              request,
              {
                error: "approval_required",
                reviewTask,
                mission: store.getMission(missionId),
              },
              { status: 409 },
            );
          }

          const stagingLease = validLeaseFor(missionId, "staging");
          if (!stagingLease) {
            const reviewTask = createMissingOrbitApproval(
              missionId,
              "staging",
              options,
            );
            return json(
              request,
              {
                error: "approval_required",
                reviewTask,
                mission: store.getMission(missionId),
              },
              { status: 409 },
            );
          }

          store.consumeLease(missionId, launchLease.leaseId);
          store.consumeLease(missionId, stagingLease.leaseId);
          const operation = createOperation(missionId, "orbit_ascent");
          runOrbitAscentOperation(operation, options);
          return json(
            request,
            {
              ok: true,
              operation: operationSnapshot(operation),
              mission: store.getMission(missionId),
            },
            { status: 202 },
          );
        } catch (error) {
          return bridgeError(request, error);
        }
      }

      if (
        request.method === "POST" &&
        segments.length === 4 &&
        segments[0] === "api" &&
        segments[1] === "missions" &&
        segments[3] === "runway-return"
      ) {
        const missionId = segments[2];
        if (!missionId || !store.getMission(missionId)) {
          return missionNotFound(request);
        }

        const body = await readJsonObject(request);
        if (!body) {
          return json(request, { error: "invalid_json_body" }, { status: 400 });
        }

        let options;
        try {
          options = parsePlaneReturnOptions(body);
        } catch (error) {
          return invalidKosSettings(request, error);
        }

        try {
          if (runningOperationForMission(missionId)) {
            return json(
              request,
              { error: "mission_operation_running" },
              { status: 409 },
            );
          }

          const runwayLease = validLeaseFor(
            missionId,
            "landing_finalization",
            runwayReturnObjectiveId,
            runwayReturnScriptHash,
          );
          if (!runwayLease) {
            const capability = await requireActiveBridge().classifyCraftCapabilities();
            if (!capability.canAttemptRunwayReturn && capability.blockers.length > 0) {
              return json(
                request,
                {
                  error: "craft_capability_blocked",
                  capability,
                  mission: store.getMission(missionId),
                },
                { status: 409 },
              );
            }
            const reviewTask = createMissingRunwayReturnApproval(
              missionId,
              options,
              [
                {
                  label: "Runway return",
                  value: capability.canAttemptRunwayReturn ? "available" : "unknown",
                  tone: capability.canAttemptRunwayReturn ? "good" : "warn",
                },
                {
                  label: "Capability unknowns",
                  value: String(capability.unknowns.length),
                  tone: capability.unknowns.length > 0 ? "warn" : "good",
                },
              ],
            );
            return json(
              request,
              {
                error: "approval_required",
                reviewTask,
                mission: store.getMission(missionId),
              },
              { status: 409 },
            );
          }

          store.consumeLease(missionId, runwayLease.leaseId);
          const operation = createOperation(missionId, "runway_return");
          runPlaneReturnOperation(operation, options);
          return json(
            request,
            {
              ok: true,
              operation: operationSnapshot(operation),
              mission: store.getMission(missionId),
            },
            { status: 202 },
          );
        } catch (error) {
          return bridgeError(request, error);
        }
      }

      if (
        request.method === "GET" &&
        segments.length === 5 &&
        segments[0] === "api" &&
        segments[1] === "missions" &&
        segments[3] === "operations"
      ) {
        const missionId = segments[2];
        const operationId = segments[4];
        if (!missionId || !store.getMission(missionId)) {
          return missionNotFound(request);
        }

        const operation = operationId ? operations.get(operationId) : undefined;
        if (!operation || operation.missionId !== missionId) {
          return json(request, { error: "operation_not_found" }, { status: 404 });
        }

        return json(request, {
          operation: operationSnapshot(operation),
          mission: store.getMission(missionId),
        });
      }

      if (
        request.method === "GET" &&
        segments.length === 4 &&
        segments[0] === "api" &&
        segments[1] === "missions" &&
        segments[3] === "operations"
      ) {
        const missionId = segments[2];
        if (!missionId || !store.getMission(missionId)) {
          return missionNotFound(request);
        }

        return json(request, {
          operations: Array.from(operations.values())
            .filter((operation) => operation.missionId === missionId)
            .map((operation) => operationSnapshot(operation)),
          mission: store.getMission(missionId),
        });
      }

      if (
        request.method === "POST" &&
        segments.length === 4 &&
        segments[0] === "api" &&
        segments[1] === "missions" &&
        segments[3] === "chat"
      ) {
        const missionId = segments[2];
        if (!missionId || !store.getMission(missionId)) {
          return missionNotFound(request);
        }

        const body = await readJsonObject(request);
        if (!body) {
          return json(request, { error: "invalid_json_body" }, { status: 400 });
        }
        const message =
          typeof body.message === "string" && body.message.trim().length > 0
            ? body.message
            : "Run mission";

        const configured = await createConfiguredProviderClient();
        if (!configured) return providerNotConfigured(request);
        try {
          const result = await orchestrator.handleChatMessage(missionId, message, {
            provider: configured.client,
            model: configured.provider.plannerModel,
            toolExecutor,
          });
          return json(request, result);
        } catch (error) {
          return providerRouteError(request, error);
        }
      }

      if (
        request.method === "GET" &&
        segments.length === 4 &&
        segments[0] === "api" &&
        segments[1] === "missions" &&
        segments[3] === "log"
      ) {
        const missionId = segments[2];
        const mission = missionId ? store.getMission(missionId) : undefined;
        if (!missionId || !mission) {
          return missionNotFound(request);
        }
        await missionLogWriteQueue;
        const persisted = await missionLogs.readEvents(missionId);
        return json(request, {
          events: mission.events,
          persisted,
        });
      }

      if (
        request.method === "GET" &&
        segments.length === 4 &&
        segments[0] === "api" &&
        segments[1] === "missions" &&
        segments[3] === "summary"
      ) {
        const missionId = segments[2];
        const mission = missionId ? store.getMission(missionId) : undefined;
        if (!missionId || !mission) {
          return missionNotFound(request);
        }
        await missionLogWriteQueue;
        return json(request, {
          summary: await missionLogs.readSummary(missionId),
        });
      }

      if (
        request.method === "GET" &&
        segments.length === 4 &&
        segments[0] === "api" &&
        segments[1] === "missions" &&
        segments[3] === "events"
      ) {
        const missionId = segments[2];
        if (!missionId) {
          return missionNotFound(request);
        }

        const mission = store.getMission(missionId);
        if (!mission) {
          return missionNotFound(request);
        }

        // Finite snapshot SSE for the current mission event log.
        const payload = formatSnapshotSse(mission.events);
        return new Response(payload, {
          headers: corsHeaders(request, {
            "content-type": "text/event-stream",
            "cache-control": "no-cache",
          }),
        });
      }

      return json(request, { error: "not_found" }, { status: 404 });
    },
  };
}
