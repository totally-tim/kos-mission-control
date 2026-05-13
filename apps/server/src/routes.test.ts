import { describe, expect, test } from "bun:test";
import type { TelemetrySnapshot } from "@kosmc/core";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "./server";

const baseUrl = "http://127.0.0.1:8787";
const localWebOrigin = "http://127.0.0.1:5173";

function jsonRequest(path: string, body: unknown): Request {
  return new Request(`${baseUrl}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: localWebOrigin,
    },
    body: JSON.stringify(body),
  });
}

function expectCorsJson(response: Response, status: number): void {
  expect(response.status).toBe(status);
  expect(response.headers.get("content-type")).toBe("application/json");
  expect(response.headers.get("access-control-allow-origin")).toBe(
    localWebOrigin,
  );
}

describe("server routes", () => {
  test("health route is mounted with JSON and CORS headers", async () => {
    const app = createApp();
    const response = await app.fetch(new Request(`${baseUrl}/healthz`));

    expectCorsJson(response, 200);
    expect(await response.json()).toEqual({
      ok: true,
      service: "kos-mission-control",
    });
  });

  test("mission flow creates telemetry, launch review, state, and SSE events", async () => {
    const app = createTestApp({ providerFetch: fakeProviderChatFetch() });
    await saveProviderSettings(app);

    const createResponse = await app.fetch(
      jsonRequest("/api/missions", { mode: "gated_operator" }),
    );
    expectCorsJson(createResponse, 201);
    const mission = await createResponse.json();
    expect(mission.id).toBe("mission-1");
    expect(mission.mode).toBe("gated_operator");
    expect(mission.telemetry).toHaveLength(1);
    expect(mission.telemetry[0].missionId).toBe(mission.id);
    expect(mission.events.map((event: { type: string }) => event.type)).toEqual(
      ["telemetry"],
    );

    const chatResponse = await app.fetch(
      jsonRequest(`/api/missions/${mission.id}/chat`, {
        message: "Launch to orbit",
      }),
    );
    expectCorsJson(chatResponse, 200);
    const chat = await chatResponse.json();
    expect(chat.reviewTasks).toHaveLength(1);
    expect(chat.reviewTasks[0]).toMatchObject({
      id: "review-1",
      title: "Orbit ascent approval",
      missionId: mission.id,
      state: "pending",
      scriptHash: "sha256:live-orbit-ascent",
      leaseScope: {
        capability: "launch",
      },
    });
    expect(chat.reviewTasks[0].leaseId).toBeUndefined();

    const stateResponse = await app.fetch(
      new Request(`${baseUrl}/api/missions/${mission.id}`, {
        headers: { origin: localWebOrigin },
      }),
    );
    expectCorsJson(stateResponse, 200);
    const state = await stateResponse.json();
    expect(state.reviewTasks).toHaveLength(1);
    expect(state.events.map((event: { type: string }) => event.type)).toEqual([
      "telemetry",
      "review_task_created",
    ]);

    const eventsResponse = await app.fetch(
      new Request(`${baseUrl}/api/missions/${mission.id}/events`, {
        headers: { origin: localWebOrigin },
      }),
    );
    expect(eventsResponse.status).toBe(200);
    expect(eventsResponse.headers.get("content-type")).toBe(
      "text/event-stream",
    );
    expect(eventsResponse.headers.get("access-control-allow-origin")).toBe(
      localWebOrigin,
    );
    const events = await eventsResponse.text();
    expect(events).toContain("event: telemetry");
    expect(events).toContain("event: review_task_created");
    expect(events).toContain(`"missionId":"${mission.id}"`);
  });

  test("review action route approves inline tasks and returns a scoped lease", async () => {
    const app = createTestApp({ providerFetch: fakeProviderChatFetch() });
    await saveProviderSettings(app);
    const createResponse = await app.fetch(
      jsonRequest("/api/missions", { mode: "gated_operator" }),
    );
    const mission = await createResponse.json();
    const chatResponse = await app.fetch(
      jsonRequest(`/api/missions/${mission.id}/chat`, {
        message: "Launch to orbit",
      }),
    );
    const chat = await chatResponse.json();
    const reviewTask = chat.reviewTasks[0];
    expect(reviewTask).toBeDefined();

    const decisionResponse = await app.fetch(
      jsonRequest(
        `/api/missions/${mission.id}/review-tasks/${reviewTask.id}/actions`,
        { action: "approve", operatorNote: "Proceed" },
      ),
    );

    expectCorsJson(decisionResponse, 200);
    const decision = await decisionResponse.json();
    expect(decision.task).toMatchObject({
      id: reviewTask.id,
      state: "approved",
      decision: {
        action: "approve",
        operatorNote: "Proceed",
      },
    });
    expect(decision.lease).toMatchObject({
      missionId: mission.id,
      capability: "launch",
      uses: 0,
      revoked: false,
    });
    expect(decision.mission.leases).toHaveLength(1);
  });

  test("mission events SSE snapshot includes id, event, and data lines", async () => {
    const app = createTestApp();
    const createResponse = await app.fetch(
      jsonRequest("/api/missions", { mode: "observe" }),
    );
    const mission = await createResponse.json();

    const response = await app.fetch(
      new Request(`${baseUrl}/api/missions/${mission.id}/events`, {
        headers: { origin: localWebOrigin },
      }),
    );

    expect(response.status).toBe(200);
    const stream = await response.text();
    expect(stream).toContain("id: event-1\n");
    expect(stream).toContain("event: telemetry\n");
    expect(stream).toContain('data: {"id":"event-1"');
  });

  test("mission log and summary routes expose replay events and nullable summary", async () => {
    const missionLogRoot = mkdtempSync(join(tmpdir(), "kosmc-route-logs-"));
    const app = createTestApp({ missionLogRoot });
    const createResponse = await app.fetch(
      jsonRequest("/api/missions", { mode: "observe" }),
    );
    const mission = await createResponse.json();

    const logResponse = await app.fetch(
      new Request(`${baseUrl}/api/missions/${mission.id}/log`, {
        headers: { origin: localWebOrigin },
      }),
    );
    expectCorsJson(logResponse, 200);
    const log = await logResponse.json();
    expect(log.events[0]).toMatchObject({ type: "telemetry" });
    expect(log.persisted[0]).toMatchObject({
      id: "event-1",
      type: "telemetry",
    });

    const summaryResponse = await app.fetch(
      new Request(`${baseUrl}/api/missions/${mission.id}/summary`, {
        headers: { origin: localWebOrigin },
      }),
    );
    expectCorsJson(summaryResponse, 200);
    expect(await summaryResponse.json()).toEqual({ summary: null });
  });

  test("missing mission routes return 404 instead of throwing", async () => {
    const app = createApp();

    const stateResponse = await app.fetch(
      new Request(`${baseUrl}/api/missions/missing`, {
        headers: { origin: localWebOrigin },
      }),
    );
    expectCorsJson(stateResponse, 404);
    expect(await stateResponse.json()).toEqual({ error: "mission_not_found" });

    const chatResponse = await app.fetch(
      jsonRequest("/api/missions/missing/chat", { message: "Launch" }),
    );
    expectCorsJson(chatResponse, 404);
    expect(await chatResponse.json()).toEqual({ error: "mission_not_found" });

    const eventsResponse = await app.fetch(
      new Request(`${baseUrl}/api/missions/missing/events`, {
        headers: { origin: localWebOrigin },
      }),
    );
    expectCorsJson(eventsResponse, 404);
    expect(await eventsResponse.json()).toEqual({ error: "mission_not_found" });
  });

  test("malformed percent-encoded paths return JSON 400", async () => {
    const app = createApp();

    const response = await app.fetch(
      new Request(`${baseUrl}/api/missions/%E0%A4%A/chat`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: localWebOrigin,
        },
        body: JSON.stringify({ message: "Launch" }),
      }),
    );

    expectCorsJson(response, 400);
    expect(await response.json()).toEqual({ error: "malformed_path" });
  });

  test("invalid mission mode returns 400 and does not consume mission ids", async () => {
    const app = createTestApp();

    const invalidResponse = await app.fetch(
      jsonRequest("/api/missions", { mode: "manual_control" }),
    );
    expectCorsJson(invalidResponse, 400);
    expect(await invalidResponse.json()).toEqual({
      error: "invalid_mission_mode",
    });

    const createResponse = await app.fetch(
      jsonRequest("/api/missions", { mode: "observe" }),
    );
    expectCorsJson(createResponse, 201);
    const mission = await createResponse.json();
    expect(mission.id).toBe("mission-1");
  });

  test("mission creation requires an object JSON body", async () => {
    const app = createTestApp();

    const invalidBodies = [[], null, "observe"] as const;
    for (const body of invalidBodies) {
      const response = await app.fetch(jsonRequest("/api/missions", body));
      expectCorsJson(response, 400);
      expect(await response.json()).toEqual({ error: "invalid_json_body" });
    }

    const createResponse = await app.fetch(
      jsonRequest("/api/missions", { mode: "observe" }),
    );
    expectCorsJson(createResponse, 201);
    const mission = await createResponse.json();
    expect(mission.id).toBe("mission-1");
  });

  test("mission chat requires an object JSON body", async () => {
    const app = createTestApp();
    const createResponse = await app.fetch(
      jsonRequest("/api/missions", { mode: "observe" }),
    );
    const mission = await createResponse.json();

    for (const body of [[], null, "Launch"] as const) {
      const response = await app.fetch(
        jsonRequest(`/api/missions/${mission.id}/chat`, body),
      );
      expectCorsJson(response, 400);
      expect(await response.json()).toEqual({ error: "invalid_json_body" });
    }
  });

  test("OPTIONS preflight supports the local web client", async () => {
    const app = createApp();
    const response = await app.fetch(
      new Request(`${baseUrl}/api/missions`, {
        method: "OPTIONS",
        headers: {
          origin: localWebOrigin,
          "access-control-request-method": "POST",
        },
      }),
    );

    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBe(
      localWebOrigin,
    );
    expect(response.headers.get("access-control-allow-methods")).toBe(
      "GET,POST,PUT,OPTIONS",
    );
    expect(response.headers.get("access-control-allow-headers")).toBe(
      "content-type",
    );
  });

  test("settings routes persist provider secrets and kOS profile without exposing API keys", async () => {
    const settingsRoot = mkdtempSync(join(tmpdir(), "kosmc-routes-"));
    const app = createApp({ settingsRoot });

    const providerResponse = await app.fetch(
      new Request(`${baseUrl}/api/settings/provider`, {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          origin: localWebOrigin,
        },
        body: JSON.stringify({
          provider: "openrouter",
          baseUrl: "https://openrouter.ai/api/v1",
          apiKey: "test-provider-key",
          plannerModel: "anthropic/claude-sonnet-4.6",
          executorModel: "anthropic/claude-haiku-4.5",
          twoModelMode: true,
        }),
      }),
    );
    expectCorsJson(providerResponse, 200);
    expect(await providerResponse.json()).toMatchObject({
      provider: {
        provider: "openrouter",
        hasApiKey: true,
        plannerModel: "anthropic/claude-sonnet-4.6",
      },
    });

    const kosResponse = await app.fetch(
      new Request(`${baseUrl}/api/settings/kos`, {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          origin: localWebOrigin,
        },
        body: JSON.stringify({
          host: "ksp-host.tailnet.example",
          port: 5410,
          cpuPick: 1,
          shipsScriptPath: "/path/to/KSP/Ships/Script",
          trustedNetworkConfirmed: true,
        }),
      }),
    );
    expectCorsJson(kosResponse, 200);

    const settingsResponse = await app.fetch(
      new Request(`${baseUrl}/api/settings`, {
        headers: { origin: localWebOrigin },
      }),
    );
    expectCorsJson(settingsResponse, 200);
    const settings = await settingsResponse.json();
    expect(settings.provider).not.toHaveProperty("apiKey");
    expect(JSON.stringify(settings)).not.toContain("test-provider-key");
    expect(settings.kos).toMatchObject({
      host: "ksp-host.tailnet.example",
      cpuPick: 1,
      trustedNetworkConfirmed: true,
    });
  });

  test("kOS test-connection route returns live CPU rows and non-loopback warning", async () => {
    const app = createApp({
      liveBridgeFactory: ({ host, port }) =>
        fakeLiveBridge({ host, port, vesselName: "Ariane 5" }).bridge,
    });

    const response = await app.fetch(
      jsonRequest("/api/kos/test-connection", {
        host: "ksp-host.tailnet.example",
        port: 5410,
      }),
    );

    expectCorsJson(response, 200);
    const body = await response.json();
    expect(body).toMatchObject({
      ok: true,
      host: "ksp-host.tailnet.example",
      port: 5410,
      warning:
        "kOS telnet is unauthenticated and unencrypted; use only on a trusted private network.",
      cpus: [{ pick: 1, vesselName: "Ariane 5" }],
    });
  });

  test("kOS connect enables mission telemetry from the live bridge", async () => {
    const live = fakeLiveBridge({
      host: "ksp-host.tailnet.example",
      port: 5410,
      vesselName: "Ariane 5",
    });
    const app = createApp({
      liveBridgeFactory: () => live.bridge,
    });

    const connectResponse = await app.fetch(
      jsonRequest("/api/kos/connect", {
        host: "ksp-host.tailnet.example",
        port: 5410,
        cpuPick: 1,
      }),
    );
    expectCorsJson(connectResponse, 200);
    expect(await connectResponse.json()).toMatchObject({
      ok: true,
      mode: "live",
      cpuPick: 1,
      cpus: [{ vesselName: "Ariane 5" }],
    });

    const createResponse = await app.fetch(
      jsonRequest("/api/missions", { mode: "observe" }),
    );
    const mission = await createResponse.json();
    expect(mission.telemetry[0].vessel.name).toBe("Ariane 5");

    const telemetryResponse = await app.fetch(
      jsonRequest(`/api/missions/${mission.id}/telemetry`, {}),
    );
    expectCorsJson(telemetryResponse, 200);
    const telemetryBody = await telemetryResponse.json();
    expect(telemetryBody.telemetry.vessel.name).toBe("Ariane 5");
    expect(live.calls.telemetry).toBe(2);
  });

  test("hold and abort routes call the active live bridge controls", async () => {
    const live = fakeLiveBridge({
      host: "ksp-host.tailnet.example",
      port: 5410,
      vesselName: "Ariane 5",
    });
    const app = createApp({
      liveBridgeFactory: () => live.bridge,
    });
    await app.fetch(
      jsonRequest("/api/kos/connect", {
        host: "ksp-host.tailnet.example",
        port: 5410,
        cpuPick: 1,
      }),
    );
    const createResponse = await app.fetch(
      jsonRequest("/api/missions", { mode: "gated_operator" }),
    );
    const mission = await createResponse.json();

    const holdResponse = await app.fetch(
      jsonRequest(`/api/missions/${mission.id}/hold`, {}),
    );
    expectCorsJson(holdResponse, 200);
    expect(await holdResponse.json()).toEqual({ ok: true });

    const abortResponse = await app.fetch(
      jsonRequest(`/api/missions/${mission.id}/abort`, {}),
    );
    expectCorsJson(abortResponse, 200);
    expect(await abortResponse.json()).toEqual({ ok: true });
    expect(live.calls.hold).toBe(1);
    expect(live.calls.abort).toBe(1);
  });

  test("mission creation requires a connected live kOS bridge", async () => {
    const app = createApp();

    const response = await app.fetch(
      jsonRequest("/api/missions", { mode: "gated_operator" }),
    );

    expectCorsJson(response, 409);
    expect(await response.json()).toMatchObject({
      error: "kos_not_connected",
    });
  });

  test("orbit-ascent route requires approval before starting the active live bridge operation", async () => {
    const live = fakeLiveBridge({
      host: "ksp-host.tailnet.example",
      port: 5410,
      vesselName: "Ariane 5",
    });
    const app = createApp({
      liveBridgeFactory: () => live.bridge,
    });
    await app.fetch(
      jsonRequest("/api/kos/connect", {
        host: "ksp-host.tailnet.example",
        port: 5410,
        cpuPick: 1,
      }),
    );
    const createResponse = await app.fetch(
      jsonRequest("/api/missions", { mode: "bounded_autopilot" }),
    );
    const mission = await createResponse.json();

    const ascentResponse = await app.fetch(
      jsonRequest(`/api/missions/${mission.id}/orbit-ascent`, {
        targetApoapsisM: 100_000,
        targetPeriapsisM: 99_000,
      }),
    );

    expectCorsJson(ascentResponse, 409);
    const approval = await ascentResponse.json();
    expect(approval).toMatchObject({
      error: "approval_required",
      reviewTask: {
        state: "pending",
        leaseScope: {
          capability: "launch",
        },
      },
    });
    expect(live.calls.ascent).toBe(0);
  });

  test("orbit-ascent route starts the active live bridge operation after launch and staging approvals", async () => {
    const live = fakeLiveBridge({
      host: "ksp-host.tailnet.example",
      port: 5410,
      vesselName: "Ariane 5",
    });
    const app = createApp({
      liveBridgeFactory: () => live.bridge,
    });
    await app.fetch(
      jsonRequest("/api/kos/connect", {
        host: "ksp-host.tailnet.example",
        port: 5410,
        cpuPick: 1,
      }),
    );
    const createResponse = await app.fetch(
      jsonRequest("/api/missions", { mode: "bounded_autopilot" }),
    );
    const mission = await createResponse.json();

    const body = await grantOrbitAscentApprovalsAndStart(app, mission.id);

    expect(body.ok).toBe(true);
    expect(body.operation).toMatchObject({
      id: "operation-1",
      status: "running",
      missionId: mission.id,
    });
    expect(live.calls.ascent).toBe(1);
  });

  test("orbit-ascent route starts a background operation and exposes completion state", async () => {
    const live = fakeLiveBridge({
      host: "ksp-host.tailnet.example",
      port: 5410,
      vesselName: "Ariane 5",
    });
    const ascent = deferred<Awaited<ReturnType<typeof live.bridge.runOrbitAscent>>>();
    live.bridge.runOrbitAscent = async () => {
      live.calls.ascent += 1;
      return ascent.promise;
    };
    const app = createApp({
      liveBridgeFactory: () => live.bridge,
    });
    await app.fetch(
      jsonRequest("/api/kos/connect", {
        host: "ksp-host.tailnet.example",
        port: 5410,
        cpuPick: 1,
      }),
    );
    const createResponse = await app.fetch(
      jsonRequest("/api/missions", { mode: "bounded_autopilot" }),
    );
    const mission = await createResponse.json();

    const startResponse = await Promise.race([
      grantOrbitAscentApprovalsAndStart(app, mission.id, {
        targetApoapsisM: 100_000,
        targetPeriapsisM: 99_000,
      }),
      Bun.sleep(200).then(() => "timeout" as const),
    ]);

    expect(startResponse).not.toBe("timeout");
    if (startResponse === "timeout") {
      throw new Error("orbit-ascent route blocked instead of starting an operation");
    }
    const started = startResponse;
    expect(started.operation).toMatchObject({
      id: "operation-1",
      kind: "orbit_ascent",
      status: "running",
      missionId: mission.id,
    });
    expect(started.mission.events.at(-1)).toMatchObject({
      type: "orbit_ascent_started",
    });

    ascent.resolve({
      ok: true as const,
      events: [],
      finalTelemetry: fakeTelemetry("Ariane 5", "ORBITING"),
    });
    await waitFor(async () => {
      const statusResponse = await app.fetch(
        new Request(
          `${baseUrl}/api/missions/${mission.id}/operations/${started.operation.id}`,
          { headers: { origin: localWebOrigin } },
        ),
      );
      const body = await statusResponse.json();
      return body.operation.status === "completed";
    });

    const statusResponse = await app.fetch(
      new Request(
        `${baseUrl}/api/missions/${mission.id}/operations/${started.operation.id}`,
        { headers: { origin: localWebOrigin } },
      ),
    );
    expectCorsJson(statusResponse, 200);
    const completed = await statusResponse.json();
    expect(completed.operation.status).toBe("completed");
    expect(completed.mission.telemetry).toHaveLength(2);
    expect(completed.mission.events.at(-1)).toMatchObject({
      type: "orbit_ascent_completed",
    });
  });

  test("runway-return route starts the live plane objective after approval", async () => {
    const live = fakeLiveBridge({
      host: "ksp-host.tailnet.example",
      port: 5410,
      vesselName: "KSC Trainer",
    });
    const app = createApp({
      liveBridgeFactory: () => live.bridge,
    });
    await app.fetch(
      jsonRequest("/api/kos/connect", {
        host: "ksp-host.tailnet.example",
        port: 5410,
        cpuPick: 1,
      }),
    );
    const createResponse = await app.fetch(
      jsonRequest("/api/missions", { mode: "bounded_autopilot" }),
    );
    const mission = await createResponse.json();

    const body = await grantRunwayReturnApprovalAndStart(app, mission.id);

    expect(body.ok).toBe(true);
    expect(body.operation).toMatchObject({
      id: "operation-1",
      kind: "runway_return",
      status: "running",
      missionId: mission.id,
    });
    expect(live.calls.planeReturn).toBe(1);
    expect(body.mission.events.at(-1)).toMatchObject({
      type: "runway_return_started",
    });
  });
});

async function grantOrbitAscentApprovalsAndStart(
  app: ReturnType<typeof createApp>,
  missionId: string,
  options: { targetApoapsisM: number; targetPeriapsisM: number } = {
    targetApoapsisM: 100_000,
    targetPeriapsisM: 99_000,
  },
) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const response = await app.fetch(
      jsonRequest(`/api/missions/${missionId}/orbit-ascent`, options),
    );
    if (response.status === 202) {
      return response.json();
    }
    if (response.status !== 409) {
      throw new Error(`Unexpected orbit-ascent status ${response.status}`);
    }
    const body = await response.json();
    if (body.error !== "approval_required" || !body.reviewTask?.id) {
      throw new Error("Orbit-ascent did not return an approval task");
    }
    const decisionResponse = await app.fetch(
      jsonRequest(
        `/api/missions/${missionId}/review-tasks/${body.reviewTask.id}/actions`,
        { action: "approve", operatorNote: "Approved by test operator" },
      ),
    );
    if (decisionResponse.status !== 200) {
      throw new Error(`Approval failed with status ${decisionResponse.status}`);
    }
  }
  throw new Error("Orbit-ascent did not start after approval loop");
}

async function grantRunwayReturnApprovalAndStart(
  app: ReturnType<typeof createApp>,
  missionId: string,
) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await app.fetch(
      jsonRequest(`/api/missions/${missionId}/runway-return`, {
        climbAltitudeM: 500,
        outboundDistanceM: 5_000,
        runwayLatitudeDeg: -0.0486,
        runwayLongitudeDeg: -74.7245,
      }),
    );
    if (response.status === 202) {
      return response.json();
    }
    if (response.status !== 409) {
      throw new Error(`Unexpected runway-return status ${response.status}`);
    }
    const body = await response.json();
    if (body.error !== "approval_required" || !body.reviewTask?.id) {
      throw new Error("Runway-return did not return an approval task");
    }
    const decisionResponse = await app.fetch(
      jsonRequest(
        `/api/missions/${missionId}/review-tasks/${body.reviewTask.id}/actions`,
        { action: "approve", operatorNote: "Approved by test operator" },
      ),
    );
    if (decisionResponse.status !== 200) {
      throw new Error(`Approval failed with status ${decisionResponse.status}`);
    }
  }
  throw new Error("Runway-return did not start after approval loop");
}

function createTestApp(
  options: {
    providerFetch?: (request: Request) => Promise<Response>;
    missionLogRoot?: string;
  } = {},
) {
  return createApp({
    initialBridge: fakeLiveBridge({
      host: "ksp-host.tailnet.example",
      port: 5410,
      vesselName: "Ariane 5",
    }).bridge,
    ...(options.providerFetch ? { providerFetch: options.providerFetch } : {}),
    ...(options.missionLogRoot ? { missionLogRoot: options.missionLogRoot } : {}),
  });
}

async function saveProviderSettings(app: ReturnType<typeof createApp>): Promise<void> {
  const response = await app.fetch(
    new Request(`${baseUrl}/api/settings/provider`, {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        origin: localWebOrigin,
      },
      body: JSON.stringify({
        provider: "openrouter",
        baseUrl: "https://provider.test/v1",
        apiKey: "secret",
        plannerModel: "planner-tools",
        executorModel: "executor-tools",
        twoModelMode: true,
      }),
    }),
  );
  if (response.status !== 200) {
    throw new Error(`Failed to save provider settings: ${response.status}`);
  }
}

function fakeProviderChatFetch() {
  return async (request: Request) => {
    if (request.url.endsWith("/chat/completions")) {
      return Response.json({
        choices: [
          {
            message: {
              role: "assistant",
              content: "I need launch approval before proceeding.",
              tool_calls: [
                {
                  id: "call-1",
                  type: "function",
                  function: {
                    name: "start_objective",
                    arguments: JSON.stringify({
                      objectiveType: "orbit_ascent",
                      targetApoapsisM: 100000,
                      targetPeriapsisM: 99000,
                    }),
                  },
                },
              ],
            },
          },
        ],
      });
    }
    return Response.json({ data: [] });
  };
}

function fakeLiveBridge(input: {
  host: string;
  port: number;
  vesselName: string;
}) {
  const calls = { telemetry: 0, hold: 0, abort: 0, ascent: 0, planeReturn: 0 };

  return {
    calls,
    bridge: {
      async testConnection() {
        return {
          ok: true as const,
          host: input.host,
          port: input.port,
          warning:
            "kOS telnet is unauthenticated and unencrypted; use only on a trusted private network.",
          cpus: await this.listCpus(),
        };
      },
      async listCpus() {
        return [
          {
            pick: 1,
            menuGuiOpen: true,
            openTelnets: 0,
            vesselName: input.vesselName,
            cpuTag: "RC-001S()",
          },
        ];
      },
      async getVesselSnapshot() {
        calls.telemetry += 1;
        const telemetry = fakeTelemetry(input.vesselName, "PRELAUNCH");
        return {
          ...telemetry,
          bridgeSessionId: "bridge-live-test",
        };
      },
      async getStageSnapshot() {
        return {
          stageNumber: 4,
          stageConvention: "ksp-countdown" as const,
          engines: [
            {
              stageNumber: 4,
              name: "Mainsail",
              ignition: "active",
              availableThrustKn: 1379.5,
            },
          ],
          resources: [
            { name: "LiquidFuel", amount: 900, capacity: 900 },
            { name: "SolidFuel", amount: 1200, capacity: 1200 },
          ],
          rcsThrusterCount: 4,
          unknowns: [],
        };
      },
      async getPartsSummary() {
        return {
          engines: [
            {
              stageNumber: 4,
              name: "Mainsail",
              ignition: "active",
              availableThrustKn: 1379.5,
            },
          ],
          resources: [
            { name: "LiquidFuel", amount: 900, capacity: 900 },
            { name: "SolidFuel", amount: 1200, capacity: 1200 },
          ],
          rcsThrusterCount: 4,
          unknowns: [],
        };
      },
      async getActionGroupSummary() {
        return {
          actionGroups: [],
          unknowns: [],
        };
      },
      async classifyCraftCapabilities() {
        return {
          canAttemptRocketAscent: true,
          canAttemptRunwayReturn: true,
          canUseRcsForSpaceAlignment: true,
          blockers: [],
          unknowns: [
            {
              field: "reaction_wheels",
              reason:
                "kOS does not expose a simple vessel-level reaction wheel authority boolean",
            },
          ],
        };
      },
      async runOrbitAscent() {
        calls.ascent += 1;
        return {
          ok: true as const,
          events: [],
          finalTelemetry: fakeTelemetry(input.vesselName, "ORBITING"),
        };
      },
      async runPlaneReturn() {
        calls.planeReturn += 1;
        return {
          ok: true as const,
          events: [
            {
              phase: "complete",
              message: "runway_return_complete",
              altitudeM: 0,
              distanceToRunwayM: 45,
              surfaceSpeedMps: 0.4,
            },
          ],
          finalTelemetry: fakeTelemetry(input.vesselName, "PRELAUNCH"),
        };
      },
      async hold() {
        calls.hold += 1;
        return { ok: true as const };
      },
      async abort() {
        calls.abort += 1;
        return { ok: true as const };
      },
    },
  };
}

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function waitFor(predicate: () => boolean | Promise<boolean>): Promise<void> {
  const startedAt = Date.now();
  while (!(await predicate())) {
    if (Date.now() - startedAt > 1_000) {
      throw new Error("Timed out waiting for condition");
    }
    await Bun.sleep(10);
  }
}

function fakeTelemetry(
  vesselName: string,
  status: "PRELAUNCH" | "ORBITING",
): TelemetrySnapshot {
  return {
    missionId: "mission-live-test",
    objectiveId: "objective-live-test",
    bridgeSessionId: "bridge-live-test",
    scriptVersion: "live-test-1",
    scriptHash: "sha256:live-test",
    timestamp: "2026-05-13T12:00:00.000Z",
    vessel: {
      name: vesselName,
      status: { status },
      body: "Kerbin",
      latitudeDeg: -0.0972,
      longitudeDeg: -74.5577,
      altitudeM: status === "ORBITING" ? 100_000 : 95,
      radarAltitudeM: status === "ORBITING" ? 100_000 : 22,
      verticalSpeedMps: 0,
      surfaceSpeedMps: status === "ORBITING" ? 2_240 : 0,
      orbitalSpeedMps: status === "ORBITING" ? 2_240 : 175,
      headingDeg: 90,
      pitchDeg: 0,
      rollDeg: 0,
      apoapsisM: status === "ORBITING" ? 101_000 : 85,
      periapsisM: status === "ORBITING" ? 99_000 : -598_000,
      timeToApoapsisS: status === "ORBITING" ? 800 : 0,
      timeToPeriapsisS: status === "ORBITING" ? 800 : 275,
      orbitalPeriodS: status === "ORBITING" ? 1_800 : 551,
      inclinationDeg: 0.1,
      eccentricity: status === "ORBITING" ? 0.002 : 0.994,
      massT: status === "ORBITING" ? 12 : 132,
      availableThrustKn: status === "ORBITING" ? 250 : 0,
      throttle: 0,
      stageNumber: status === "ORBITING" ? 0 : 4,
    },
    resources: [],
    authority: {
      steering: "released",
      throttle: "released",
      rawPitch: "released",
      rawRoll: "released",
      rawYaw: "released",
      wheelThrottle: "released",
      wheelSteering: "released",
      brakes: "unknown",
      gear: "unknown",
      sas: "unknown",
      rcs: "unknown",
      staging: "released",
    },
    objective: {
      phase: status === "ORBITING" ? "complete" : "preflight",
      progress: status === "ORBITING" ? 1 : 0,
      watchdogDeadline: "2026-05-13T12:00:02.000Z",
      stopCondition: "operator",
      abortCondition: "clear",
      activeBounds: {},
    },
    units: {
      altitudeM: "m",
      radarAltitudeM: "m",
      verticalSpeedMps: "m/s",
      surfaceSpeedMps: "m/s",
      orbitalSpeedMps: "m/s",
      apoapsisM: "m",
      periapsisM: "m",
      orbitalPeriodS: "s",
      inclinationDeg: "deg",
      eccentricity: "dimensionless",
      stageNumber: "ksp-countdown",
    },
  };
}
