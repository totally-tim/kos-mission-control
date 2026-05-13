import { z } from "zod";
import type { ObjectiveState } from "./objectives";

export const MissionModeSchema = z.enum(["observe", "gated_operator", "bounded_autopilot"]);
export type MissionMode = z.infer<typeof MissionModeSchema>;

export type PolicyDecision = "allowed" | "approval_required" | "blocked";
export type PolicyReason =
  | "read_only_tool"
  | "observe_mode_blocks_control"
  | "high_risk_tool"
  | "active_objective_low_risk_tool"
  | "objective_lifecycle_safety_tool"
  | "tool_not_available_in_current_context";

export const READ_ONLY_TOOL_NAMES = [
  "test_kos_connection",
  "list_kos_cpus",
  "get_vessel_snapshot",
  "get_stage_snapshot",
  "get_parts_summary",
  "get_action_group_summary",
  "classify_craft_capabilities",
] as const;

export const HIGH_RISK_TOOL_NAMES = [
  "deploy_script",
  "run_script",
  "propose_script_patch",
  "rollback_script",
  "stage_with_guard",
  "start_objective",
] as const;

export const LOW_RISK_ACTIVE_TOOL_NAMES = [
  "pause_objective",
  "resume_objective",
  "abort_objective",
  "update_objective_parameters",
] as const;

export type ReadOnlyToolName = (typeof READ_ONLY_TOOL_NAMES)[number];
export type HighRiskToolName = (typeof HIGH_RISK_TOOL_NAMES)[number];
export type LowRiskActiveToolName = (typeof LOW_RISK_ACTIVE_TOOL_NAMES)[number];
export type KnownPolicyToolName = ReadOnlyToolName | HighRiskToolName | LowRiskActiveToolName;

const READ_ONLY_TOOLS: ReadonlySet<string> = new Set(READ_ONLY_TOOL_NAMES);
const HIGH_RISK_TOOLS: ReadonlySet<string> = new Set(HIGH_RISK_TOOL_NAMES);

function lowRiskToolAllowed(tool: string, objectiveState: ObjectiveState | undefined): boolean {
  switch (tool) {
    case "update_objective_parameters":
    case "pause_objective":
      return objectiveState === "active";
    case "resume_objective":
      return objectiveState === "holding" || objectiveState === "stale_hold";
    case "abort_objective":
      return objectiveState === "active" || objectiveState === "holding" || objectiveState === "stale_hold";
    default:
      return false;
  }
}

export interface ToolCallPolicyInput {
  mode: MissionMode;
  tool: KnownPolicyToolName | string;
  objectiveState?: ObjectiveState;
}

export interface ToolCallPolicyResult {
  decision: PolicyDecision;
  reason: PolicyReason;
}

export function classifyToolCall(input: ToolCallPolicyInput): ToolCallPolicyResult {
  if (READ_ONLY_TOOLS.has(input.tool)) {
    return { decision: "allowed", reason: "read_only_tool" };
  }

  if (input.mode === "observe") {
    return { decision: "blocked", reason: "observe_mode_blocks_control" };
  }

  if (HIGH_RISK_TOOLS.has(input.tool)) {
    return { decision: "approval_required", reason: "high_risk_tool" };
  }

  if (
    input.mode === "bounded_autopilot" &&
    LOW_RISK_ACTIVE_TOOL_NAMES.includes(input.tool as LowRiskActiveToolName) &&
    lowRiskToolAllowed(input.tool, input.objectiveState)
  ) {
    if (input.tool === "update_objective_parameters") {
      return { decision: "allowed", reason: "active_objective_low_risk_tool" };
    }
    return { decision: "allowed", reason: "objective_lifecycle_safety_tool" };
  }

  return { decision: "blocked", reason: "tool_not_available_in_current_context" };
}

export const LeaseCapabilitySchema = z.enum([
  "launch",
  "throttle_authority",
  "staging",
  "auto_staging",
  "landing_finalization",
  "non_loopback_connection",
  "script_patch",
]);
export type LeaseCapability = z.infer<typeof LeaseCapabilitySchema>;

export const LeaseSchema = z.object({
  leaseId: z.string().min(1),
  missionId: z.string().min(1),
  objectiveId: z.string().min(1),
  capability: LeaseCapabilitySchema,
  scriptHash: z.string().min(1),
  expiresAt: z.string().datetime(),
  maxUses: z.number().int().positive(),
  uses: z.number().int().min(0).default(0),
  revoked: z.boolean().default(false),
});
export type Lease = z.infer<typeof LeaseSchema>;

export const CreateLeaseInputSchema = LeaseSchema.omit({ uses: true, revoked: true });
export type CreateLeaseInput = z.infer<typeof CreateLeaseInputSchema>;

export function createLease(input: CreateLeaseInput): Lease {
  return LeaseSchema.parse(input);
}

export const EvaluateLeaseContextSchema = z.object({
  missionId: z.string().min(1),
  objectiveId: z.string().min(1),
  capability: LeaseCapabilitySchema,
  now: z.string().datetime(),
  scriptHash: z.string().min(1),
  telemetryFresh: z.boolean(),
  holdOrAbortActive: z.boolean(),
  tool: z.string().min(1).optional(),
});
export type EvaluateLeaseContext = z.infer<typeof EvaluateLeaseContextSchema>;

export type LeaseEvaluationDecision = "valid" | "revoked";
export type LeaseEvaluationReason =
  | "lease_guards_passed"
  | "already_revoked"
  | "max_uses_consumed"
  | "expired"
  | "mission_mismatch"
  | "objective_mismatch"
  | "capability_mismatch"
  | "script_hash_mismatch"
  | "telemetry_stale"
  | "hold_or_abort_active";

export interface LeaseEvaluation {
  decision: LeaseEvaluationDecision;
  reason: LeaseEvaluationReason;
}

export function evaluateLease(lease: Lease, context: EvaluateLeaseContext): LeaseEvaluation {
  const parsedLease = LeaseSchema.parse(lease);
  const parsedContext = EvaluateLeaseContextSchema.parse(context);

  if (parsedLease.revoked) return { decision: "revoked", reason: "already_revoked" };
  if (parsedLease.uses >= parsedLease.maxUses) return { decision: "revoked", reason: "max_uses_consumed" };
  if (Date.parse(parsedContext.now) >= Date.parse(parsedLease.expiresAt)) {
    return { decision: "revoked", reason: "expired" };
  }
  if (parsedContext.missionId !== parsedLease.missionId) {
    return { decision: "revoked", reason: "mission_mismatch" };
  }
  if (parsedContext.objectiveId !== parsedLease.objectiveId) {
    return { decision: "revoked", reason: "objective_mismatch" };
  }
  if (parsedContext.capability !== parsedLease.capability) {
    return { decision: "revoked", reason: "capability_mismatch" };
  }
  if (parsedContext.scriptHash !== parsedLease.scriptHash) {
    return { decision: "revoked", reason: "script_hash_mismatch" };
  }
  if (!parsedContext.telemetryFresh) {
    return { decision: "revoked", reason: "telemetry_stale" };
  }
  if (parsedContext.holdOrAbortActive) {
    return { decision: "revoked", reason: "hold_or_abort_active" };
  }

  return { decision: "valid", reason: "lease_guards_passed" };
}
