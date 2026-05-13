import type { ProviderTool } from "@kosmc/core";

type JsonSchema = Record<string, unknown>;

const emptyObjectSchema = {
  type: "object",
  properties: {},
  additionalProperties: false,
} satisfies JsonSchema;

const toolSchemas = {
  test_kos_connection: emptyObjectSchema,
  list_kos_cpus: emptyObjectSchema,
  attach_kos_cpu: objectSchema({
    cpuPick: { type: "integer", minimum: 1 },
  }),
  detach_kos_cpu: emptyObjectSchema,
  interrupt_cpu: emptyObjectSchema,
  get_vessel_snapshot: emptyObjectSchema,
  get_stage_snapshot: emptyObjectSchema,
  get_parts_summary: emptyObjectSchema,
  get_action_group_summary: emptyObjectSchema,
  classify_craft_capabilities: emptyObjectSchema,
  deploy_script: objectSchema({
    path: { type: "string" },
    source: { type: "string" },
    scriptHash: { type: "string" },
  }),
  run_script: objectSchema({
    path: { type: "string" },
    scriptHash: { type: "string" },
  }),
  stop_script: emptyObjectSchema,
  propose_script_patch: objectSchema({
    path: { type: "string" },
    source: { type: "string" },
    scriptHash: { type: "string" },
    summary: { type: "string" },
  }),
  rollback_script: objectSchema({
    path: { type: "string" },
    version: { type: "string" },
  }),
  start_objective: objectSchema({
    objectiveType: { type: "string", enum: ["orbit_ascent", "runway_return"] },
    targetApoapsisM: { type: "number" },
    targetPeriapsisM: { type: "number" },
    climbAltitudeM: { type: "number" },
    outboundDistanceM: { type: "number" },
    runwayLatitudeDeg: { type: "number" },
    runwayLongitudeDeg: { type: "number" },
  }),
  update_objective_parameters: objectSchema({
    objectiveId: { type: "string" },
    parameters: { type: "object", additionalProperties: true },
  }),
  pause_objective: objectSchema({
    objectiveId: { type: "string" },
  }),
  resume_objective: objectSchema({
    objectiveId: { type: "string" },
  }),
  abort_objective: objectSchema({
    objectiveId: { type: "string" },
  }),
  stage_with_guard: objectSchema({
    objectiveId: { type: "string" },
    reason: { type: "string" },
  }),
  request_clarification: objectSchema({
    question: { type: "string" },
  }),
  request_approval: objectSchema({
    title: { type: "string" },
    proposedAction: { type: "string" },
    body: { type: "string" },
    capability: { type: "string" },
    scriptHash: { type: "string" },
  }),
} satisfies Record<string, JsonSchema>;

export type MissionToolName = keyof typeof toolSchemas;

export const missionTools: ProviderTool[] = Object.entries(toolSchemas).map(
  ([name, parameters]) => ({
    type: "function",
    function: {
      name,
      description: toolDescription(name as MissionToolName),
      parameters,
    },
  }),
);

export function getMissionToolSchema(name: string): JsonSchema | undefined {
  return toolSchemas[name as MissionToolName];
}

function objectSchema(properties: Record<string, JsonSchema>): JsonSchema {
  return {
    type: "object",
    properties,
    additionalProperties: false,
  };
}

function toolDescription(name: MissionToolName): string {
  return name.replaceAll("_", " ");
}
