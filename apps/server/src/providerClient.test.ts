import { describe, expect, test } from "bun:test";
import { createProviderClient } from "./providerClient";

describe("provider client", () => {
  test("lists OpenAI-compatible models and detects tool support", async () => {
    const requests: Request[] = [];
    const client = createProviderClient({
      baseUrl: "https://provider.test/v1",
      apiKey: "secret",
      fetchImpl: async (request) => {
        requests.push(request);
        return Response.json({
          data: [
            {
              id: "model-tools",
              context_length: 200000,
              supported_parameters: ["tools", "tool_choice", "response_format"],
            },
          ],
        });
      },
    });

    const models = await client.listModels();
    expect(models[0]).toMatchObject({
      id: "model-tools",
      supportsTools: true,
      supportsToolChoice: true,
      supportsResponseFormat: true,
    });
    expect(requests[0]!.headers.get("authorization")).toBe("Bearer secret");
  });

  test("sends non-streaming tool-capable chat completions", async () => {
    const client = createProviderClient({
      baseUrl: "https://provider.test/v1",
      apiKey: "secret",
      fetchImpl: async () =>
        Response.json({
          choices: [
            {
              message: {
                role: "assistant",
                content: null,
                tool_calls: [
                  {
                    id: "call-1",
                    type: "function",
                    function: {
                      name: "get_vessel_snapshot",
                      arguments: "{}",
                    },
                  },
                ],
              },
            },
          ],
        }),
    });

    const response = await client.chat({
      model: "model-tools",
      messages: [{ role: "user", content: "inspect" }],
      tools: [
        {
          type: "function",
          function: {
            name: "get_vessel_snapshot",
            description: "Read current vessel telemetry",
            parameters: {
              type: "object",
              properties: {},
              additionalProperties: false,
            },
          },
        },
      ],
    });

    expect(response.toolCalls).toEqual([
      { id: "call-1", name: "get_vessel_snapshot", argumentsJson: "{}" },
    ]);
  });
});
