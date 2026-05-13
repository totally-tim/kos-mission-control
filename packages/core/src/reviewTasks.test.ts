import { describe, expect, test } from "bun:test";
import { ReviewTaskSchema, collapseReviewTask } from "./reviewTasks";

describe("inline review tasks", () => {
  test("approval tasks carry lease and script context", () => {
    const task = ReviewTaskSchema.parse({
      id: "review-1",
      missionId: "mission-1",
      kind: "approval",
      state: "pending",
      title: "Launch approval",
      proposedAction: "Launch and take throttle authority",
      riskLevel: "high",
      scriptHash: "sha256:abc",
      leaseId: "lease-1",
      createdAt: "2026-05-13T12:00:00.000Z",
      body: "Authorize launch under bounded ascent guards.",
      actions: ["approve", "reject", "revise"],
    });

    expect(task.kind).toBe("approval");
    expect(task.actions).toContain("approve");
  });

  test("completed tasks collapse into compact log summaries", () => {
    const summary = collapseReviewTask({
      id: "review-1",
      missionId: "mission-1",
      kind: "approval",
      state: "approved",
      title: "Launch approval",
      proposedAction: "Launch",
      riskLevel: "high",
      scriptHash: "sha256:abc",
      leaseId: "lease-1",
      createdAt: "2026-05-13T12:00:00.000Z",
      decidedAt: "2026-05-13T12:01:00.000Z",
      body: "Authorize launch.",
      actions: ["approve", "reject", "revise"],
      facts: [],
    });

    expect(summary).toEqual({
      id: "review-1",
      title: "Launch approval",
      state: "approved",
      leaseId: "lease-1",
      scriptHash: "sha256:abc",
      decidedAt: "2026-05-13T12:01:00.000Z",
    });
  });
});
