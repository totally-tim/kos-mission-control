import { z } from "zod";

export const ProviderSettingsSchema = z.object({
  provider: z.enum(["openrouter", "custom"]),
  baseUrl: z.string().url(),
  apiKey: z.string().min(1),
  plannerModel: z.string().min(1),
  executorModel: z.string().min(1),
  twoModelMode: z.boolean(),
});
export type ProviderSettings = z.infer<typeof ProviderSettingsSchema>;

export const ProviderModelSchema = z.object({
  id: z.string().min(1),
  contextLength: z.number().int().positive().optional(),
  maxOutputLength: z.number().int().positive().optional(),
  supportsTools: z.boolean(),
  supportsToolChoice: z.boolean(),
  supportsStreamingToolCalls: z.boolean(),
  supportsResponseFormat: z.boolean(),
});
export type ProviderModel = z.infer<typeof ProviderModelSchema>;

export const ProviderCapabilitySchema = z.object({
  provider: z.string().min(1),
  baseUrl: z.string().url(),
  modelId: z.string().min(1),
  contextLength: z.number().int().positive().optional(),
  maxOutputLength: z.number().int().positive().optional(),
  supportsTools: z.boolean(),
  supportsToolChoice: z.boolean(),
  supportsStreamingToolCalls: z.boolean(),
  supportsResponseFormat: z.boolean(),
});

export type ProviderCapability = z.infer<typeof ProviderCapabilitySchema>;

export const ProviderChatMessageSchema = z.object({
  role: z.enum(["system", "user", "assistant", "tool"]),
  content: z.string().nullable(),
  tool_call_id: z.string().min(1).optional(),
  name: z.string().min(1).optional(),
});
export type ProviderChatMessage = z.infer<typeof ProviderChatMessageSchema>;

export const ProviderToolSchema = z.object({
  type: z.literal("function"),
  function: z.object({
    name: z.string().min(1),
    description: z.string().min(1),
    parameters: z.record(z.string(), z.unknown()),
  }),
});
export type ProviderTool = z.infer<typeof ProviderToolSchema>;

export const ProviderToolCallSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  argumentsJson: z.string().refine((value) => {
    try {
      JSON.parse(value);
      return true;
    } catch {
      return false;
    }
  }, "tool-call arguments must be valid JSON"),
});
export type ProviderToolCall = z.infer<typeof ProviderToolCallSchema>;

export const ProviderChatResponseSchema = z.object({
  role: z.literal("assistant").default("assistant"),
  content: z.string().nullable(),
  toolCalls: z.array(ProviderToolCallSchema),
});
export type ProviderChatResponse = z.infer<typeof ProviderChatResponseSchema>;
