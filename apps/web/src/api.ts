import type { ReviewTask, TelemetrySnapshot } from "@kosmc/core";

const API_BASE = import.meta.env.VITE_API_BASE ?? "http://127.0.0.1:8787";

export type MissionMode = "observe" | "gated_operator" | "bounded_autopilot";

export type MissionEvent = Readonly<{
  id: string;
  type:
    | "telemetry"
    | "review_task_created"
    | "orbit_ascent_started"
    | "orbit_ascent_progress"
    | "orbit_ascent_completed"
    | "orbit_ascent_failed"
    | "orbit_ascent_canceled"
    | "runway_return_started"
    | "runway_return_progress"
    | "runway_return_completed"
    | "runway_return_failed"
    | "runway_return_canceled";
  timestamp: string;
  payload: unknown;
}>;

export type MissionState = Readonly<{
  id: string;
  mode: MissionMode;
  createdAt: string;
  telemetry: readonly TelemetrySnapshot[];
  reviewTasks: readonly ReviewTask[];
  events: readonly MissionEvent[];
}>;

type MissionChatResponse = Readonly<{
  messages: readonly unknown[];
  toolResults: readonly unknown[];
  reviewTasks: readonly ReviewTask[];
  mission: MissionState;
}>;

export type KosCpuMenuRow = Readonly<{
  pick: number;
  menuGuiOpen: boolean;
  openTelnets: number;
  vesselName: string;
  cpuTag: string;
}>;

export type KosConnectionResponse = Readonly<{
  ok: true;
  host: string;
  port: number;
  warning: string | null;
  cpus: readonly KosCpuMenuRow[];
}>;

export type KosConnectResponse = KosConnectionResponse &
  Readonly<{
    mode: "live";
    cpuPick: number;
  }>;

type MissionTelemetryResponse = Readonly<{
  telemetry: TelemetrySnapshot;
  mission: MissionState;
}>;

export type MissionOperation = Readonly<{
  id: string;
  missionId: string;
  kind: "orbit_ascent" | "runway_return";
  status: "running" | "completed" | "failed" | "canceled";
  startedAt: string;
  completedAt?: string;
  error?: string;
}>;

type OrbitAscentStartResponse = Readonly<{
  ok: true;
  operation: MissionOperation;
  mission: MissionState;
}>;

type RunwayReturnStartResponse = Readonly<{
  ok: true;
  operation: MissionOperation;
  mission: MissionState;
}>;

type MissionOperationResponse = Readonly<{
  operation: MissionOperation;
  mission: MissionState;
}>;

export type ReviewTaskAction = "approve" | "reject" | "revise";

export type ReviewTaskActionResponse = Readonly<{
  task: ReviewTask;
  lease: unknown | null;
  mission: MissionState;
}>;

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: unknown };
    if (typeof body.error === "string") {
      return `${response.status} ${body.error}`;
    }
  } catch {
    // Fall back to the HTTP status if the server did not return JSON.
  }

  return `${response.status} ${response.statusText}`.trim();
}

async function fetchJson<T>(path: string, init: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, init);
  if (!response.ok) {
    throw new Error(await readErrorMessage(response));
  }
  return (await response.json()) as T;
}

export async function createMission(): Promise<MissionState> {
  return fetchJson<MissionState>("/api/missions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mode: "gated_operator" }),
  });
}

export async function sendMissionMessage(
  missionId: string,
  message: string,
): Promise<MissionChatResponse> {
  return fetchJson<MissionChatResponse>(`/api/missions/${missionId}/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ message }),
  });
}

export async function decideReviewTask(input: {
  missionId: string;
  taskId: string;
  action: ReviewTaskAction;
  operatorNote?: string;
}): Promise<ReviewTaskActionResponse> {
  return fetchJson<ReviewTaskActionResponse>(
    `/api/missions/${input.missionId}/review-tasks/${input.taskId}/actions`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: input.action,
        ...(input.operatorNote ? { operatorNote: input.operatorNote } : {}),
      }),
    },
  );
}

export async function testKosConnection(input: {
  host: string;
  port: number;
}): Promise<KosConnectionResponse> {
  return fetchJson<KosConnectionResponse>("/api/kos/test-connection", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function connectKosCpu(input: {
  host: string;
  port: number;
  cpuPick: number;
}): Promise<KosConnectResponse> {
  return fetchJson<KosConnectResponse>("/api/kos/connect", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function refreshMissionTelemetry(
  missionId: string,
): Promise<MissionTelemetryResponse> {
  return fetchJson<MissionTelemetryResponse>(
    `/api/missions/${missionId}/telemetry`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    },
  );
}

export async function holdMission(missionId: string): Promise<{ ok: true }> {
  return fetchJson<{ ok: true }>(`/api/missions/${missionId}/hold`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({}),
  });
}

export async function abortMission(missionId: string): Promise<{ ok: true }> {
  return fetchJson<{ ok: true }>(`/api/missions/${missionId}/abort`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({}),
  });
}

export async function runOrbitAscent(input: {
  missionId: string;
  targetApoapsisM: number;
  targetPeriapsisM: number;
}): Promise<OrbitAscentStartResponse> {
  return fetchJson<OrbitAscentStartResponse>(
    `/api/missions/${input.missionId}/orbit-ascent`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        targetApoapsisM: input.targetApoapsisM,
        targetPeriapsisM: input.targetPeriapsisM,
      }),
    },
  );
}

export async function runRunwayReturn(input: {
  missionId: string;
  climbAltitudeM: number;
  outboundDistanceM: number;
  runwayLatitudeDeg: number;
  runwayLongitudeDeg: number;
}): Promise<RunwayReturnStartResponse> {
  return fetchJson<RunwayReturnStartResponse>(
    `/api/missions/${input.missionId}/runway-return`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        climbAltitudeM: input.climbAltitudeM,
        outboundDistanceM: input.outboundDistanceM,
        runwayLatitudeDeg: input.runwayLatitudeDeg,
        runwayLongitudeDeg: input.runwayLongitudeDeg,
      }),
    },
  );
}

export async function getMissionOperation(input: {
  missionId: string;
  operationId: string;
}): Promise<MissionOperationResponse> {
  return fetchJson<MissionOperationResponse>(
    `/api/missions/${input.missionId}/operations/${input.operationId}`,
    {
      method: "GET",
    },
  );
}
