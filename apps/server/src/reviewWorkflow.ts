import {
  type Lease,
  type LeaseCapability,
  type ObjectiveActiveBound,
  type ReviewTask,
} from "@kosmc/core";
import type { MissionStore } from "./missionStore";

export type ApprovalTaskInput = {
  title: string;
  proposedAction: string;
  riskLevel: "low" | "medium" | "high";
  body: string;
  scriptHash: string;
  capability: LeaseCapability;
  objectiveId: string;
  leaseBounds: Record<string, ObjectiveActiveBound>;
  maxUses: number;
  facts?: ReviewTask["facts"];
};

export type ReviewDecisionInput = {
  missionId: string;
  action: "approve" | "reject" | "revise";
  operatorNote?: string;
};

export function createReviewWorkflow(input: {
  store: MissionStore;
  clock?: () => string;
}) {
  const clock = input.clock ?? (() => new Date().toISOString());

  return {
    createApprovalTask(missionId: string, taskInput: ApprovalTaskInput): ReviewTask {
      return input.store.addReviewTask(missionId, {
        missionId,
        kind: "approval",
        state: "pending",
        title: taskInput.title,
        proposedAction: taskInput.proposedAction,
        riskLevel: taskInput.riskLevel,
        scriptHash: taskInput.scriptHash,
        body: taskInput.body,
        actions: ["approve", "reject", "revise"],
        facts: taskInput.facts ?? [],
        leaseScope: {
          capability: taskInput.capability,
          objectiveId: taskInput.objectiveId,
          scriptHash: taskInput.scriptHash,
          maxUses: taskInput.maxUses,
          bounds: taskInput.leaseBounds,
        },
      });
    },

    decide(taskId: string, decisionInput: ReviewDecisionInput): {
      task: ReviewTask;
      lease: Lease | null;
    } {
      const task = input.store.getReviewTask(taskId);
      if (!task || task.missionId !== decisionInput.missionId) {
        throw new Error(`Review task not found: ${taskId}`);
      }
      if (task.state !== "pending") {
        throw new Error(`Review task is already decided: ${taskId}`);
      }

      const decidedAt = clock();
      if (decisionInput.action !== "approve") {
        const updated = input.store.updateReviewTask(decisionInput.missionId, taskId, {
          state:
            decisionInput.action === "reject"
              ? "rejected"
              : "revision_requested",
          decidedAt,
          decision: {
            action: decisionInput.action,
            operatorNote: decisionInput.operatorNote,
            decidedAt,
          },
        });
        return { task: updated, lease: null };
      }

      if (!task.leaseScope) {
        throw new Error(`Review task has no lease scope: ${taskId}`);
      }

      const lease = input.store.addLease(
        decisionInput.missionId,
        {
          missionId: decisionInput.missionId,
          objectiveId: task.leaseScope.objectiveId,
          capability: task.leaseScope.capability,
          scriptHash: task.leaseScope.scriptHash,
          expiresAt: new Date(Date.parse(decidedAt) + 10 * 60 * 1000).toISOString(),
          maxUses: task.leaseScope.maxUses,
        },
      );
      const updated = input.store.updateReviewTask(decisionInput.missionId, taskId, {
        state: "approved",
        leaseId: lease.leaseId,
        decidedAt,
        decision: {
          action: "approve",
          operatorNote: decisionInput.operatorNote,
          decidedAt,
        },
      });
      return { task: updated, lease };
    },
  };
}
