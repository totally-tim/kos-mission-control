import { ProviderCapabilitySchema, type ProviderCapability } from "@kosmc/core";

export type CraftControlCapability =
  | { craftControl: "enabled" }
  | {
      craftControl: "gated_operator_only";
      reason: "model_does_not_support_reliable_tool_choice";
    }
  | {
      craftControl: "read_only";
      reason: "model_does_not_support_tool_calls";
    };

export function evaluateProviderCapabilities(
  input: ProviderCapability,
): CraftControlCapability {
  const capability = ProviderCapabilitySchema.parse(input);

  if (!capability.supportsTools) {
    return {
      craftControl: "read_only",
      reason: "model_does_not_support_tool_calls",
    };
  }

  if (!capability.supportsToolChoice) {
    return {
      craftControl: "gated_operator_only",
      reason: "model_does_not_support_reliable_tool_choice",
    };
  }

  return { craftControl: "enabled" };
}
