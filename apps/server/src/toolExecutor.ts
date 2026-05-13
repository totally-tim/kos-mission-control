import {
  classifyToolCall,
  type MissionMode,
  type ReviewTask,
  type TelemetrySnapshot,
} from "@kosmc/core";
import type { MissionStore } from "./missionStore";
import type { ApprovalTaskInput } from "./reviewWorkflow";

type ToolBridge = {
  getVesselSnapshot: () => Promise<TelemetrySnapshot>;
  getStageSnapshot: () => Promise<unknown>;
  getPartsSummary: () => Promise<unknown>;
  getActionGroupSummary: () => Promise<unknown>;
  classifyCraftCapabilities: () => Promise<unknown>;
};

type ReviewWorkflowLike = {
  createApprovalTask: (
    missionId: string,
    input: ApprovalTaskInput,
  ) => ReviewTask;
};

export type ToolExecutionInput = {
  missionId: string;
  mode: MissionMode;
  toolName: string;
  argumentsJson: string;
};

export type ToolExecutionResult =
  | { status: "executed"; output: unknown }
  | { status: "approval_required"; reviewTask: ReviewTask }
  | { status: "blocked"; reason: string };

export function createToolExecutor(input: {
  store: MissionStore;
  bridge: ToolBridge;
  reviewWorkflow: ReviewWorkflowLike;
}) {
  return {
    async execute(call: ToolExecutionInput): Promise<ToolExecutionResult> {
      input.store.assertMissionExists(call.missionId);
      const args = parseArguments(call.argumentsJson);
      const policy = classifyToolCall({
        mode: call.mode,
        tool: call.toolName,
      });

      if (policy.decision === "blocked") {
        return { status: "blocked", reason: policy.reason };
      }

      if (policy.decision === "approval_required") {
        return {
          status: "approval_required",
          reviewTask: input.reviewWorkflow.createApprovalTask(
            call.missionId,
            approvalForTool(call.toolName, args),
          ),
        };
      }

      switch (call.toolName) {
        case "get_vessel_snapshot": {
          const telemetry = await input.bridge.getVesselSnapshot();
          const storedTelemetry = input.store.addTelemetry(call.missionId, {
            ...telemetry,
            missionId: call.missionId,
          });
          return { status: "executed", output: storedTelemetry };
        }
        case "get_stage_snapshot":
          return {
            status: "executed",
            output: await input.bridge.getStageSnapshot(),
          };
        case "get_parts_summary":
          return {
            status: "executed",
            output: await input.bridge.getPartsSummary(),
          };
        case "get_action_group_summary":
          return {
            status: "executed",
            output: await input.bridge.getActionGroupSummary(),
          };
        case "classify_craft_capabilities":
          return {
            status: "executed",
            output: await input.bridge.classifyCraftCapabilities(),
          };
        default:
          return { status: "blocked", reason: "tool_not_implemented" };
      }
    },
  };
}

function parseArguments(argumentsJson: string): Record<string, unknown> {
  try {
    const value = JSON.parse(argumentsJson);
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  } catch {
    throw new Error("Tool call arguments must be valid JSON");
  }
}

function approvalForTool(
  toolName: string,
  args: Record<string, unknown>,
): ApprovalTaskInput {
  if (toolName === "start_objective" && args.objectiveType === "orbit_ascent") {
    const targetApoapsisM =
      typeof args.targetApoapsisM === "number" ? args.targetApoapsisM : 100_000;
    const targetPeriapsisM =
      typeof args.targetPeriapsisM === "number" ? args.targetPeriapsisM : 99_000;
    return {
      title: "Orbit ascent approval",
      proposedAction: `Start orbit ascent to ${targetApoapsisM.toFixed(0)} m apoapsis`,
      riskLevel: "high",
      body:
        "Approve launch, throttle authority, guarded staging, and RCS-assisted circularization for the bounded orbit-ascent objective.",
      scriptHash: "sha256:live-orbit-ascent",
      capability: "launch",
      objectiveId: "objective-live-orbit-ascent",
      leaseBounds: {
        targetApoapsisM: {
          min: targetApoapsisM - 10_000,
          max: targetApoapsisM + 20_000,
          unit: "m",
        },
        targetPeriapsisM: {
          min: targetPeriapsisM - 10_000,
          max: targetPeriapsisM + 20_000,
          unit: "m",
        },
      },
      maxUses: 1,
    };
  }

  if (toolName === "start_objective" && args.objectiveType === "runway_return") {
    const outboundDistanceM =
      typeof args.outboundDistanceM === "number" ? args.outboundDistanceM : 5_000;
    const climbAltitudeM =
      typeof args.climbAltitudeM === "number" ? args.climbAltitudeM : 500;
    return {
      title: "Runway return approval",
      proposedAction: "Take raw aircraft control for runway return and landing",
      riskLevel: "high",
      body:
        "Approve raw pitch, roll, yaw, wheel steering, throttle, gear, and brake authority for the bounded runway return objective.",
      scriptHash: "sha256:live-plane-return",
      capability: "landing_finalization",
      objectiveId: "objective-live-runway-return",
      leaseBounds: {
        outboundDistanceM: {
          min: Math.max(0, outboundDistanceM - 1_000),
          max: outboundDistanceM + 1_000,
          unit: "m",
        },
        climbAltitudeM: {
          min: Math.max(0, climbAltitudeM - 200),
          max: climbAltitudeM + 500,
          unit: "m",
        },
      },
      maxUses: 1,
    };
  }

  return {
    title: "Tool approval",
    proposedAction: `Run ${toolName}`,
    riskLevel: "high",
    body: "Approve this high-risk craft-changing tool call.",
    scriptHash: "sha256:manual-approval",
    capability: "script_patch",
    objectiveId: "objective-manual",
    leaseBounds: {},
    maxUses: 1,
  };
}
