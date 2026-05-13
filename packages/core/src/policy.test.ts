import { describe, expect, test } from "bun:test";
import { classifyToolCall, createLease, evaluateLease, LeaseSchema } from "./policy";

const baseLeaseInput = {
  leaseId: "lease-1",
  missionId: "mission-1",
  objectiveId: "objective-1",
  capability: "staging" as const,
  scriptHash: "sha256:abc",
  expiresAt: "2026-05-13T12:05:00.000Z",
  maxUses: 1,
};

const baseLeaseContext = {
  missionId: "mission-1",
  objectiveId: "objective-1",
  capability: "staging" as const,
  now: "2026-05-13T12:01:00.000Z",
  scriptHash: "sha256:abc",
  telemetryFresh: true,
  holdOrAbortActive: false,
};

describe("policy engine", () => {
  test("observe mode blocks craft-changing tools", () => {
    expect(classifyToolCall({ mode: "observe", tool: "get_vessel_snapshot" }).decision).toBe("allowed");
    expect(classifyToolCall({ mode: "observe", tool: "run_script" }).decision).toBe("blocked");
  });

  test("gated operator requires approval for launch and script patch", () => {
    expect(classifyToolCall({ mode: "gated_operator", tool: "deploy_script" }).decision).toBe(
      "approval_required",
    );
    expect(classifyToolCall({ mode: "gated_operator", tool: "stage_with_guard" }).decision).toBe(
      "approval_required",
    );
  });

  test("bounded autopilot allows parameter updates only inside active objective", () => {
    expect(
      classifyToolCall({
        mode: "bounded_autopilot",
        tool: "update_objective_parameters",
        objectiveState: "active",
      }).decision,
    ).toBe("allowed");

    expect(
      classifyToolCall({
        mode: "bounded_autopilot",
        tool: "update_objective_parameters",
        objectiveState: "holding",
      }).decision,
    ).toBe("blocked");
  });

  test("bounded autopilot gates lifecycle safety tools by objective state", () => {
    expect(
      classifyToolCall({
        mode: "bounded_autopilot",
        tool: "pause_objective",
        objectiveState: "active",
      }).decision,
    ).toBe("allowed");
    expect(
      classifyToolCall({
        mode: "bounded_autopilot",
        tool: "pause_objective",
        objectiveState: "holding",
      }).decision,
    ).toBe("blocked");

    for (const objectiveState of ["holding", "stale_hold"] as const) {
      expect(
        classifyToolCall({
          mode: "bounded_autopilot",
          tool: "resume_objective",
          objectiveState,
        }).decision,
      ).toBe("allowed");
    }
    expect(
      classifyToolCall({
        mode: "bounded_autopilot",
        tool: "resume_objective",
        objectiveState: "active",
      }).decision,
    ).toBe("blocked");

    for (const objectiveState of ["active", "holding", "stale_hold"] as const) {
      expect(
        classifyToolCall({
          mode: "bounded_autopilot",
          tool: "abort_objective",
          objectiveState,
        }).decision,
      ).toBe("allowed");
    }
    expect(
      classifyToolCall({
        mode: "bounded_autopilot",
        tool: "abort_objective",
        objectiveState: "succeeded",
      }).decision,
    ).toBe("blocked");
  });

  test("lease creation validates capability and initializes usage state", () => {
    const lease = createLease(baseLeaseInput);

    expect(lease).toMatchObject({
      capability: "staging",
      uses: 0,
      revoked: false,
    });
    expect(LeaseSchema.safeParse({ ...baseLeaseInput, capability: "unbounded_control" }).success).toBe(false);
  });

  test("lease is valid while guards match", () => {
    const lease = createLease(baseLeaseInput);

    expect(
      evaluateLease(lease, {
        ...baseLeaseContext,
      }),
    ).toEqual({ decision: "valid", reason: "lease_guards_passed" });
  });

  test("lease rejects attempted mission, objective, and capability mismatches", () => {
    const lease = createLease(baseLeaseInput);

    expect(
      evaluateLease(lease, {
        ...baseLeaseContext,
        missionId: "mission-2",
      }).reason,
    ).toBe("mission_mismatch");

    expect(
      evaluateLease(lease, {
        ...baseLeaseContext,
        objectiveId: "objective-2",
      }).reason,
    ).toBe("objective_mismatch");

    for (const capability of ["launch", "script_patch", "throttle_authority"] as const) {
      expect(
        evaluateLease(lease, {
          ...baseLeaseContext,
          capability,
        }).reason,
      ).toBe("capability_mismatch");
    }
  });

  test("lease rejects script hash mismatch and stale telemetry", () => {
    const lease = createLease(baseLeaseInput);

    expect(
      evaluateLease(lease, {
        ...baseLeaseContext,
        scriptHash: "sha256:def",
      }).decision,
    ).toBe("revoked");

    expect(
      evaluateLease(lease, {
        ...baseLeaseContext,
        telemetryFresh: false,
      }).reason,
    ).toBe("telemetry_stale");
  });

  test("lease rejects expired and fully used leases", () => {
    expect(
      evaluateLease(createLease(baseLeaseInput), {
        ...baseLeaseContext,
        now: baseLeaseInput.expiresAt,
      }).reason,
    ).toBe("expired");

    expect(
      evaluateLease(createLease(baseLeaseInput), {
        ...baseLeaseContext,
        now: "2026-05-13T12:05:01.000Z",
      }).reason,
    ).toBe("expired");

    expect(
      evaluateLease({ ...createLease(baseLeaseInput), uses: 1 }, {
        ...baseLeaseContext,
      }).reason,
    ).toBe("max_uses_consumed");
  });

  test("lease rejects active hold or abort state", () => {
    expect(
      evaluateLease(createLease(baseLeaseInput), {
        ...baseLeaseContext,
        holdOrAbortActive: true,
      }),
    ).toEqual({ decision: "revoked", reason: "hold_or_abort_active" });
  });
});
