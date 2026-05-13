import { z } from "zod";
import { LeaseCapabilitySchema } from "./policy";
import { ObjectiveActiveBoundSchema } from "./telemetry";

export const ReviewTaskDecisionSchema = z.object({
  action: z.enum(["approve", "reject", "revise"]),
  operatorNote: z.string().optional(),
  decidedAt: z.string().datetime(),
});

export const ReviewTaskFactSchema = z.object({
  label: z.string().min(1),
  value: z.string().min(1),
  tone: z.enum(["neutral", "good", "warn", "bad"]).optional(),
});

export const ReviewTaskLeaseScopeSchema = z.object({
  capability: LeaseCapabilitySchema,
  objectiveId: z.string().min(1),
  scriptHash: z.string().min(1),
  maxUses: z.number().int().positive(),
  bounds: z.record(z.string(), ObjectiveActiveBoundSchema),
});

export const ReviewTaskSchema = z.object({
  id: z.string().min(1),
  missionId: z.string().min(1),
  kind: z.enum(["approval", "clarification", "script_diff"]),
  state: z.enum(["pending", "approved", "rejected", "revision_requested", "superseded"]),
  title: z.string().min(1),
  proposedAction: z.string().min(1),
  riskLevel: z.enum(["low", "medium", "high"]),
  scriptHash: z.string().optional(),
  leaseId: z.string().optional(),
  createdAt: z.string().datetime(),
  decidedAt: z.string().datetime().optional(),
  body: z.string().min(1),
  actions: z.array(z.enum(["approve", "reject", "revise"])).min(1),
  facts: z.array(ReviewTaskFactSchema).default([]),
  leaseScope: ReviewTaskLeaseScopeSchema.optional(),
  decision: ReviewTaskDecisionSchema.optional(),
});

export type ReviewTask = z.infer<typeof ReviewTaskSchema>;

export function collapseReviewTask(task: ReviewTask) {
  return {
    id: task.id,
    title: task.title,
    state: task.state,
    leaseId: task.leaseId,
    scriptHash: task.scriptHash,
    decidedAt: task.decision?.decidedAt ?? task.decidedAt,
  };
}
