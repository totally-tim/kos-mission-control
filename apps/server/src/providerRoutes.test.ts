import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "./server";

const baseUrl = "http://127.0.0.1:8787";
const localWebOrigin = "http://127.0.0.1:5173";

function request(path: string, method: "GET" | "POST" | "PUT", body?: unknown) {
  return new Request(`${baseUrl}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      origin: localWebOrigin,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function saveProviderSettings(app: ReturnType<typeof createApp>) {
  await app.fetch(
    request("/api/settings/provider", "PUT", {
      provider: "openrouter",
      baseUrl: "https://provider.test/v1",
      apiKey: "secret",
      plannerModel: "planner-tools",
      executorModel: "executor-tools",
      twoModelMode: true,
    }),
  );
}

describe("provider routes", () => {
  test("lists configured provider models without returning the API key", async () => {
    const providerRequests: Request[] = [];
    const app = createApp({
      settingsRoot: mkdtempSync(join(tmpdir(), "kosmc-provider-routes-")),
      providerFetch: async (providerRequest) => {
        providerRequests.push(providerRequest);
        return Response.json({
          data: [
            {
              id: "executor-tools",
              context_length: 128000,
              supported_parameters: ["tools", "tool_choice", "response_format"],
            },
          ],
        });
      },
    });
    await saveProviderSettings(app);

    const response = await app.fetch(request("/api/provider/models", "GET"));

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.models[0]).toMatchObject({
      id: "executor-tools",
      supportsTools: true,
      supportsToolChoice: true,
    });
    expect(JSON.stringify(body)).not.toContain("secret");
    expect(providerRequests[0]!.headers.get("authorization")).toBe("Bearer secret");
  });

  test("checks planner and executor lanes and enables craft control only for executor tools", async () => {
    const app = createApp({
      settingsRoot: mkdtempSync(join(tmpdir(), "kosmc-provider-routes-")),
      providerFetch: async () =>
        Response.json({
          data: [
            {
              id: "planner-tools",
              context_length: 200000,
              supported_parameters: ["tools", "tool_choice", "response_format"],
            },
            {
              id: "executor-tools",
              context_length: 200000,
              supported_parameters: ["tools", "tool_choice", "response_format"],
            },
          ],
        }),
    });
    await saveProviderSettings(app);

    const response = await app.fetch(request("/api/provider/test", "POST", {}));

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.planner.modelId).toBe("planner-tools");
    expect(body.executor.modelId).toBe("executor-tools");
    expect(body.craftControl).toEqual({ craftControl: "enabled" });
  });

  test("runs a non-streaming chat smoke request against the executor model", async () => {
    const providerRequests: Request[] = [];
    const app = createApp({
      settingsRoot: mkdtempSync(join(tmpdir(), "kosmc-provider-routes-")),
      providerFetch: async (providerRequest) => {
        providerRequests.push(providerRequest);
        if (providerRequest.url.endsWith("/models")) {
          return Response.json({ data: [] });
        }
        return Response.json({
          choices: [{ message: { role: "assistant", content: "ready" } }],
        });
      },
    });
    await saveProviderSettings(app);

    const response = await app.fetch(request("/api/provider/chat-smoke", "POST", {}));

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({ ok: true, content: "ready", toolCalls: [] });
    const chatRequest = providerRequests.at(-1);
    expect(chatRequest).toBeDefined();
    expect(await chatRequest!.json()).toMatchObject({
      model: "executor-tools",
      stream: false,
    });
  });
});
