import { describe, expect, test } from "bun:test";
import { createMissionStore } from "./missionStore";
import { createReviewWorkflow } from "./reviewWorkflow";

describe("review workflow", () => {
  test("approval creates a scoped lease and marks the task approved", () => {
    const store = createMissionStore({ clock: testClock() });
    const mission = store.createMission({ mode: "gated_operator" });
    const workflow = createReviewWorkflow({ store, clock: testClock() });
    const task = workflow.createApprovalTask(mission.id, {
      title: "Launch approval",
      proposedAction: "Start 100 km orbit ascent",
      riskLevel: "high",
      body: "Launch and staging authority for active vessel only.",
      scriptHash: "sha256:abc",
      capability: "launch",
      objectiveId: "objective-1",
      leaseBounds: { targetApoapsisM: { min: 90000, max: 120000, unit: "m" } },
      maxUses: 1,
    });

    expect(task.leaseId).toBeUndefined();
    expect(task.leaseScope).toMatchObject({
      capability: "launch",
      objectiveId: "objective-1",
      scriptHash: "sha256:abc",
    });

    const decision = workflow.decide(task.id, {
      missionId: mission.id,
      action: "approve",
      operatorNote: "Proceed",
    });

    expect(decision.task.state).toBe("approved");
    expect(decision.task.decision).toMatchObject({
      action: "approve",
      operatorNote: "Proceed",
      decidedAt: "2026-05-13T12:00:00.000Z",
    });
    expect(decision.lease).toMatchObject({
      missionId: mission.id,
      objectiveId: "objective-1",
      capability: "launch",
      scriptHash: "sha256:abc",
      maxUses: 1,
      uses: 0,
      revoked: false,
    });
  });

  test("reject and revise do not create leases", () => {
    const store = createMissionStore({ clock: testClock() });
    const mission = store.createMission({ mode: "gated_operator" });
    const workflow = createReviewWorkflow({ store, clock: testClock() });
    const task = workflow.createApprovalTask(mission.id, {
      title: "Script patch",
      proposedAction: "Overwrite ascent controller",
      riskLevel: "high",
      body: "Patch controller.",
      scriptHash: "sha256:def",
      capability: "script_patch",
      objectiveId: "objective-1",
      leaseBounds: {},
      maxUses: 1,
    });

    expect(
      workflow.decide(task.id, {
        missionId: mission.id,
        action: "revise",
        operatorNote: "Keep SRB staging explicit",
      }).lease,
    ).toBeNull();
  });
});

function testClock() {
  return () => "2026-05-13T12:00:00.000Z";
}
