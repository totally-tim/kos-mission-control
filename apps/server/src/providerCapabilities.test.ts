import { describe, expect, test } from "bun:test";
import { evaluateProviderCapabilities } from "./providerCapabilities";

describe("provider capability checks", () => {
  test("enables craft control only when tools and tool choice are present", () => {
    const result = evaluateProviderCapabilities({
      provider: "openrouter",
      baseUrl: "https://openrouter.ai/api/v1",
      modelId: "demo/tools-model",
      contextLength: 128000,
      maxOutputLength: 8192,
      supportsTools: true,
      supportsToolChoice: true,
      supportsStreamingToolCalls: false,
      supportsResponseFormat: true,
    });

    expect(result.craftControl).toBe("enabled");
  });

  test("degrades to read-only when tools are missing", () => {
    const result = evaluateProviderCapabilities({
      provider: "custom",
      baseUrl: "http://127.0.0.1:11434/v1",
      modelId: "chat-only",
      supportsTools: false,
      supportsToolChoice: false,
      supportsStreamingToolCalls: false,
      supportsResponseFormat: false,
    });

    expect(result).toEqual({
      craftControl: "read_only",
      reason: "model_does_not_support_tool_calls",
    });
  });

  test("gates craft control when tool choice is unreliable", () => {
    const result = evaluateProviderCapabilities({
      provider: "custom",
      baseUrl: "http://127.0.0.1:11434/v1",
      modelId: "tool-calls-without-choice",
      supportsTools: true,
      supportsToolChoice: false,
      supportsStreamingToolCalls: false,
      supportsResponseFormat: true,
    });

    expect(result).toEqual({
      craftControl: "gated_operator_only",
      reason: "model_does_not_support_reliable_tool_choice",
    });
  });
});
