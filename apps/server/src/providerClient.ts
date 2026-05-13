import {
  ProviderChatMessageSchema,
  ProviderChatResponseSchema,
  ProviderModelSchema,
  ProviderToolSchema,
  type ProviderChatMessage,
  type ProviderChatResponse,
  type ProviderModel,
  type ProviderTool,
} from "@kosmc/core";

type ProviderFetch = (request: Request) => Promise<Response>;

export type ProviderClientOptions = {
  baseUrl: string;
  apiKey: string;
  fetchImpl?: ProviderFetch;
  trustMissingSupportedParameters?: boolean;
};

export type ProviderChatInput = {
  model: string;
  messages: ProviderChatMessage[];
  tools?: ProviderTool[];
  toolChoice?: "auto" | "none" | { type: "function"; function: { name: string } };
};

export function createProviderClient(options: ProviderClientOptions) {
  const baseUrl = normalizeBaseUrl(options.baseUrl);
  const fetchImpl = options.fetchImpl ?? fetch;

  async function request(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set("authorization", `Bearer ${options.apiKey}`);
    headers.set("content-type", "application/json");
    const response = await fetchImpl(
      new Request(`${baseUrl}${path}`, {
        ...init,
        headers,
      }),
    );
    if (!response.ok) {
      throw new Error(`Provider request failed: ${response.status} ${response.statusText}`.trim());
    }
    return response;
  }

  return {
    async listModels(): Promise<ProviderModel[]> {
      const response = await request("/models", { method: "GET" });
      const body = await response.json();
      const data = readArray(readObject(body).data);
      return data.map((item) =>
        ProviderModelSchema.parse(
          modelFromProviderRecord(item, Boolean(options.trustMissingSupportedParameters)),
        ),
      );
    },

    async chat(input: ProviderChatInput): Promise<ProviderChatResponse> {
      const messages = input.messages.map((message) =>
        ProviderChatMessageSchema.parse(message),
      );
      const tools = input.tools?.map((tool) => ProviderToolSchema.parse(tool));
      const response = await request("/chat/completions", {
        method: "POST",
        body: JSON.stringify({
          model: input.model,
          messages,
          stream: false,
          ...(tools ? { tools } : {}),
          ...(input.toolChoice ? { tool_choice: input.toolChoice } : {}),
        }),
      });
      const body = readObject(await response.json());
      const firstChoice = readObject(readArray(body.choices)[0]);
      const message = readObject(firstChoice.message);
      const toolCalls = readArray(message.tool_calls).map((rawCall) => {
        const call = readObject(rawCall);
        const fn = readObject(call.function);
        return {
          id: requiredString(call.id, "tool call id"),
          name: requiredString(fn.name, "tool call function name"),
          argumentsJson: requiredString(fn.arguments, "tool call arguments"),
        };
      });

      return ProviderChatResponseSchema.parse({
        role: "assistant",
        content: typeof message.content === "string" ? message.content : null,
        toolCalls,
      });
    },
  };
}

function normalizeBaseUrl(baseUrl: string): string {
  if (baseUrl.trim().length === 0) {
    throw new Error("Provider baseUrl is required");
  }
  return baseUrl.replace(/\/+$/, "");
}

function modelFromProviderRecord(
  value: unknown,
  trustMissingSupportedParameters: boolean,
): ProviderModel {
  const record = readObject(value);
  const supportedParameters = readStringArray(record.supported_parameters);
  const missingSupportedParameters = !Array.isArray(record.supported_parameters);
  const trusted = missingSupportedParameters && trustMissingSupportedParameters;
  return {
    id: requiredString(record.id, "model id"),
    contextLength: positiveInteger(record.context_length),
    maxOutputLength: positiveInteger(record.max_output_length),
    supportsTools: trusted || supportedParameters.includes("tools"),
    supportsToolChoice: trusted || supportedParameters.includes("tool_choice"),
    supportsStreamingToolCalls:
      supportedParameters.includes("stream") &&
      supportedParameters.includes("tools"),
    supportsResponseFormat: trusted || supportedParameters.includes("response_format"),
  };
}

function readObject(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function readArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function readStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function positiveInteger(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value > 0
    ? value
    : undefined;
}

function requiredString(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`Provider response missing ${label}`);
  }
  return value;
}
