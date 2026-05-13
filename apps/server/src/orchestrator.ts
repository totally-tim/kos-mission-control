import {
  type ProviderChatMessage,
  type ProviderChatResponse,
  TelemetrySnapshotSchema,
  type ReviewTask,
  type TelemetrySnapshot,
} from "@kosmc/core";
import type {
  OrbitAscentCallbacks,
  LiveOrbitAscentResult,
  OrbitAscentOptions,
} from "@kosmc/kos-bridge";
import type { MissionStore, ReviewTaskDraft } from "./missionStore";
import { missionTools } from "./missionTools";
import type {
  ToolExecutionInput,
  ToolExecutionResult,
} from "./toolExecutor";

type KosBridgeTelemetrySource = {
  getVesselSnapshot: () => Promise<TelemetrySnapshot>;
  runOrbitAscent: (
    options?: OrbitAscentOptions,
    callbacks?: OrbitAscentCallbacks,
  ) => Promise<LiveOrbitAscentResult>;
  hold: () => Promise<{ ok: true }>;
  abort: () => Promise<{ ok: true }>;
};

type ProviderChatSource = {
  chat: (input: {
    model: string;
    messages: ProviderChatMessage[];
    tools: typeof missionTools;
    toolChoice?: "auto";
  }) => Promise<ProviderChatResponse>;
};

type ToolExecutorSource = {
  execute: (input: ToolExecutionInput) => Promise<ToolExecutionResult>;
};

export function createOrchestrator(input: {
  store: MissionStore;
  bridge: KosBridgeTelemetrySource;
}) {
  return {
    async createMission(options: { mode: unknown }) {
      return input.store.createMission(options);
    },

    async refreshTelemetry(missionId: string): Promise<TelemetrySnapshot> {
      input.store.assertMissionExists(missionId);
      const telemetry = await input.bridge.getVesselSnapshot();
      const missionTelemetry = TelemetrySnapshotSchema.parse({
        ...telemetry,
        missionId,
      });
      return input.store.addTelemetry(missionId, missionTelemetry);
    },

    async requestLaunchPlan(
      missionId: string,
      goal: string,
    ): Promise<ReviewTask> {
      const task = {
        missionId,
        kind: "approval",
        state: "pending",
        title: "Launch approval",
        proposedAction: `Launch: ${goal}`,
        riskLevel: "high",
        scriptHash: "sha256:live-orbit-ascent",
        body:
          "Authorize live launch, throttle authority, SRB burnout staging, RCS-assisted circularization, and abort authority for the bounded ascent objective.",
        actions: ["approve", "reject", "revise"],
        facts: [],
        leaseScope: {
          capability: "launch",
          objectiveId: "objective-live-orbit-ascent",
          scriptHash: "sha256:live-orbit-ascent",
          maxUses: 1,
          bounds: {
            targetApoapsisM: { min: 90_000, max: 120_000, unit: "m" },
            targetPeriapsisM: { min: 90_000, max: 120_000, unit: "m" },
          },
        },
      } satisfies ReviewTaskDraft;
      return input.store.addReviewTask(missionId, task);
    },

    async handleChatMessage(
      missionId: string,
      goal: string,
      chatInput: {
        provider: ProviderChatSource;
        model: string;
        toolExecutor: ToolExecutorSource;
      },
    ): Promise<{
      messages: ProviderChatMessage[];
      toolResults: ToolExecutionResult[];
      reviewTasks: ReviewTask[];
      mission: ReturnType<MissionStore["getMission"]>;
    }> {
      const mission = input.store.getMission(missionId);
      if (!mission) {
        throw new Error(`Mission not found: ${missionId}`);
      }
      const latestTelemetry = mission.telemetry.at(-1);
      const messages: ProviderChatMessage[] = [
        {
          role: "system",
          content:
            "You are kOS Mission Control. Use typed tools for craft facts and request approvals for craft-changing actions.",
        },
        {
          role: "user",
          content: JSON.stringify({
            goal,
            mode: mission.mode,
            latestTelemetry,
          }),
        },
      ];
      const response = await chatInput.provider.chat({
        model: chatInput.model,
        messages,
        tools: missionTools,
        toolChoice: "auto",
      });

      const toolResults: ToolExecutionResult[] = [];
      const reviewTasks: ReviewTask[] = [];
      for (const toolCall of response.toolCalls) {
        const result = await chatInput.toolExecutor.execute({
          missionId,
          mode: mission.mode,
          toolName: toolCall.name,
          argumentsJson: toolCall.argumentsJson,
        });
        toolResults.push(result);
        if (result.status === "approval_required") {
          reviewTasks.push(result.reviewTask);
        }
      }

      return {
        messages: [
          ...messages,
          {
            role: "assistant",
            content: response.content,
          },
        ],
        toolResults,
        reviewTasks,
        mission: input.store.getMission(missionId),
      };
    },

    async runOrbitAscent(
      missionId: string,
      options?: OrbitAscentOptions,
      callbacks?: OrbitAscentCallbacks,
    ): Promise<LiveOrbitAscentResult> {
      input.store.assertMissionExists(missionId);
      const result = await input.bridge.runOrbitAscent(options, callbacks);
      const missionTelemetry = TelemetrySnapshotSchema.parse({
        ...result.finalTelemetry,
        missionId,
      });
      const finalTelemetry = input.store.addTelemetry(missionId, missionTelemetry);
      return {
        ...result,
        finalTelemetry,
      };
    },

    async hold(missionId: string): Promise<{ ok: true }> {
      input.store.assertMissionExists(missionId);
      return input.bridge.hold();
    },

    async abort(missionId: string): Promise<{ ok: true }> {
      input.store.assertMissionExists(missionId);
      return input.bridge.abort();
    },
  };
}
