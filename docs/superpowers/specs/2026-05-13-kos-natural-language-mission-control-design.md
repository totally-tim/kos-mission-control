# kOS Natural-Language Mission Control Design

Date: 2026-05-13

## Summary

Build a local-only mission-control webapp for Kerbal Space Program that lets a
player control a kOS-equipped active craft through natural language. The app
runs locally, talks to a configurable kOS telnet endpoint, uses OpenRouter by
default for model access, and exposes kOS capabilities to the LLM through typed
tools, approvals, and structured clarifications.

Local-only means there is no hosted backend in the MVP. The app may still
connect to KSP on another trusted machine over LAN or Tailscale by configuring
the kOS host and port.

## Goals

- Control the currently active launchpad or runway vessel, not only bundled demo
  craft.
- Support OpenRouter as the default LLM provider and custom OpenAI-compatible
  API domains for self-hosted or alternative providers.
- Split agent behavior into long-horizon planning and continuous bounded
  control.
- Let the agent ask the user structured questions when craft semantics are
  ambiguous.
- Keep fast steering, throttle, PID, and watchdog behavior inside kOS
  KerboScript.
- Gate high-risk craft-changing actions behind explicit approvals.
- Prove the architecture with two demos:
  - A launchpad rocket that launches, reaches orbit, and circularizes.
  - A runway plane that takes off, flies outbound, turns back, and lands.

## Non-Goals

- Hosted service or multiplayer coordination.
- Public internet exposure for kOS control.
- A custom KSP plugin bridge in the MVP.
- Perfect support for every arbitrary craft design.
- LLM control at physics-tick frequency.
- Fully autonomous hot-swapping of controller code without approval.
- Mobile UI.

## Architecture

```text
Web UI
  -> Local agent server
  -> OpenRouter or custom OpenAI-compatible provider
  -> Mission state, approvals, clarification forms
  -> Typed kOS bridge
  -> kOS telnet plus script deployment
  -> Active vessel in KSP
```

### Components

**Web UI**

Mission chat, connection setup, model setup, live telemetry, approvals,
clarification cards, script diff review, mode controls, and abort/hold controls.
The UI should feel like an operational tool: dense, calm, readable, and focused
on state, risk, and intervention.

**Local Agent Server**

Owns provider calls, tool execution, mission state, event logs, autonomy policy,
clarification requests, approvals, and bridge orchestration.

**Provider Adapter**

Uses OpenRouter by default and supports custom OpenAI-compatible base URLs. The
adapter supports one-model and two-model setups.

**Mission Orchestrator**

Runs the Gated Operator loop and the Bounded Autopilot loop. It decides which
tools are available, records tool calls, and routes approval or clarification
requests to the UI.

**kOS Bridge**

Connects to configurable `host:port`, selects a kOS CPU from the telnet welcome
menu, uploads or writes scripts, runs commands, reads terminal output, and
normalizes telemetry into structured snapshots.

**Script and Controller Library**

Local KerboScript templates and generated mission scripts. Generated scripts are
versioned with rollback metadata and include reusable controller modules.

**Policy Engine**

Classifies every tool call as allowed, approval-required, or blocked based on
mode, mission phase, tool risk, and current craft state.

## Provider And Model Modes

The app defaults to OpenRouter:

```text
base_url = https://openrouter.ai/api/v1
chat endpoint = /chat/completions
models endpoint = /models
```

Users can override the base URL and API key for a custom OpenAI-compatible
provider. API keys are stored locally and sent only to the selected provider.

Model lanes:

```text
Simple setup:
  planner_model = selected_model
  executor_model = selected_model

Advanced setup:
  planner_model = deeper, more expensive model
  executor_model = faster, cheaper model
```

Planner model responsibilities:

- Interpret long-horizon goals.
- Inspect craft summaries.
- Ask clarification questions.
- Write or revise KerboScript.
- Generate mission plans.
- Explain risks and blockers.
- Review proposed autopilot patches.

Executor model responsibilities:

- Run the Bounded Autopilot objective loop.
- Monitor telemetry summaries.
- Choose high-level objective parameter updates.
- Request clarifications or patch proposals when needed.
- Stay inside policy limits.

The selected model for craft control must support tool/function calling.
OpenRouter exposes `supported_parameters`, and models can be filtered with
`supported_parameters=tools`. Custom endpoints should run a startup capability
check before the UI enables craft control. If tool calling is unavailable, the
app degrades to read-only planning/chat.

## Agent Modes

### Observe

Read telemetry, diagnose, and explain. No craft-changing actions.

### Gated Operator

Long-horizon planner and programmer. It can inspect the craft, ask structured
questions, draft plans, write KerboScript, propose mission execution, and review
controller patches. Craft-changing actions require approval.

### Bounded Autopilot

Continuous objective loop that runs until a goal, stop condition, or abort. It
maintains objectives such as climb, hold heading, hold altitude, fly a waypoint,
execute a mission phase, or land.

Bounded Autopilot can detect that its current tool/controller is insufficient.
It can pause or hold, draft a KerboScript patch or tool-contract extension, and
explain why the change is needed. In the MVP, applying that patch is
approval-gated.

## kOS Bridge Constraints

The bridge must reflect how kOS actually works:

- kOS exposes terminal access through a telnet server.
- The documented default endpoint is `127.0.0.1:5410`.
- kOS telnet can be enabled with `SET CONFIG:TELNET TO TRUE.`
- Host and port are configurable through `CONFIG:IPADDRESS` and `CONFIG:TPORT`.
- Telnet has no encryption or authentication. Non-loopback connections require
  explicit user awareness and should be treated as trusted-network-only.
- The KSP option "Simulate in Background" must be enabled for telnet control
  while another app has focus.
- On connection, kOS shows a CPU welcome menu. The bridge must list and select
  CPUs instead of assuming a single CPU.
- kOS telnet is a terminal protocol, not structured RPC. The bridge must either
  speak the required telnet/XTERM subset correctly or use a maintained telnet
  client library.
- Multiple terminals can attach to one CPU, so the bridge must treat terminal
  output as shared state and avoid assuming exclusive control.

Script deployment has two paths:

**Same-machine fast path**

If the user configures the local KSP `Ships/Script` path, generated `.ks` files
are written into the Archive volume. kOS sees Archive edits immediately the next
time it runs that program.

**Remote-safe path**

If KSP is on another machine over Tailscale/LAN and no shared `Ships/Script`
path is configured, the bridge uses a small resident bootstrap loader over
telnet. The loader receives script chunks and writes them with kOS file APIs
such as `CREATE`, `OPEN(path):CLEAR`, `WRITE`, and `WRITELN`.

Because local kOS CPU volumes are small, generated controller code should prefer
Archive scripts or minimal resident scripts that call into Archive scripts when
possible.

## kOS Control Model

Fast control stays in KerboScript.

For rockets, generated controllers can use cooked control such as
`LOCK STEERING` and `LOCK THROTTLE`. Those lock expressions are evaluated
repeatedly in the background, so generated code must not put slow logic or
`WAIT` inside those expressions.

For planes, the controller likely needs raw control for reliable aircraft
behavior. kOS cooked steering is useful for simple pointing, but aircraft
heading, bank, approach, and flare behavior require a custom controller using
`SHIP:CONTROL` fields such as pitch, roll, yaw, wheel throttle, brakes/action
groups, and possibly pilot/custom axes depending on craft setup.

All controllers must include:

- Watchdog timeout.
- Abort handler.
- Manual takeover path.
- Objective phase reporting.
- Telemetry emission.
- Control release on stop.

## Tool Surface

Connection tools:

- `test_kos_connection`
- `list_kos_cpus`
- `attach_kos_cpu`
- `detach_kos_cpu`
- `interrupt_cpu`

Vessel introspection tools:

- `get_vessel_snapshot`
- `get_stage_snapshot`
- `get_parts_summary`
- `get_action_group_summary`
- `classify_craft_capabilities`

Script management tools:

- `deploy_script`
- `run_script`
- `stop_script`
- `propose_script_patch`
- `rollback_script`

Mission control tools:

- `start_objective`
- `update_objective_parameters`
- `pause_objective`
- `resume_objective`
- `abort_objective`
- `stage_with_guard`

User interaction tools:

- `request_clarification`
- `request_approval`

The LLM never receives invisible raw authority over the craft. It sees tool
schemas, calls tools, and the policy engine decides whether to execute, gate, or
block.

## Active Craft Introspection

Every mission starts by inspecting the current craft.

Rocket inspection:

- kOS CPU/session availability.
- Vessel name, status, mass, thrust, available thrust, delta-v, stage number.
- Stage delta-v and resources.
- Engines, fuel resources, decouplers/separators, launch clamps.
- Control authority, reaction wheels/RCS if detectable.
- Staging uncertainty and inferred role of stages.

Plane inspection:

- kOS CPU/session availability.
- Vessel status and runway/flight state.
- Engines, available thrust, fuel, mass, airspeed/groundspeed.
- Control surfaces and raw control authority where inferable.
- Gear, brakes, flaps, action groups, and custom axes when inferable.
- Takeoff and landing plausibility.

If the craft is not feasible, the app should fail with concrete blockers instead
of attempting a mission.

## Structured Clarification

When introspection is uncertain and the answer affects safety or mission
correctness, the agent uses a structured clarification tool rather than
free-form chat.

Example:

```json
{
  "reason": "Staging ambiguity",
  "question": "Which stage performs orbital insertion?",
  "options": [
    {
      "id": "stage_2",
      "label": "Stage 2",
      "evidence": "Vacuum-capable engine and estimated delta-v"
    },
    {
      "id": "stage_3",
      "label": "Stage 3",
      "evidence": "Small upper engine and remaining propellant"
    }
  ],
  "toggles": [
    {
      "id": "allow_auto_staging",
      "label": "Allow automatic staging after confirmation"
    },
    {
      "id": "require_first_stage_approval",
      "label": "Require approval before first staging event"
    }
  ]
}
```

Clarification responses are saved as structured JSON in mission context and are
shown in the mission log.

Worth asking:

- Staging role.
- Gear, brakes, flaps, and custom action group semantics.
- Target runway or waypoint.
- Abort behavior.
- Whether to spend reserve fuel.
- Whether to overwrite or patch an existing kOS script.

Not worth asking:

- Cosmetic details.
- Data the bridge can determine reliably.
- Decisions that do not affect safety or mission correctness.

## Approval And Policy

Tool calls are classified before execution.

Read-only:

- Telemetry.
- Craft summaries.
- Logs.
- Script diff previews.

Allowed in Observe, Gated Operator, and Bounded Autopilot.

Low-risk control:

- Pause/resume objective.
- Update heading, altitude, waypoint, or speed targets inside approved bounds.

Allowed in Bounded Autopilot while an objective is active.

High-risk control:

- Stage.
- Launch.
- Throttle authority.
- Landing finalization.
- Overwrite or patch script.
- Enable auto-staging.
- Connect to non-loopback kOS host.

Requires approval.

Blocked:

- Public network telnet exposure.
- Destructive script deletion without rollback.
- Uncontrolled arbitrary terminal execution.
- Bypassing abort constraints.

Approval cards include:

- Proposed action.
- Why it is needed.
- Risk level.
- Affected script or tool.
- Expected craft effect.
- Rollback or abort plan.
- Approve, reject, or ask for revision actions.

## Failure Handling

Connection lost:

- kOS-side timeout enters hold or abort behavior without needing the LLM.

Model call fails:

- Existing kOS controller continues only if the active objective policy says that
  is safe; otherwise the objective pauses or aborts.

Telemetry stale:

- Stop issuing new commands and surface stale state in the UI.

Script patch fails validation:

- Reject the patch, retry through Gated Operator, or ask the user.

Craft becomes unsafe:

- Trigger abort policy, log the exact reason, and stop the agent loop.

User rejects approval:

- Keep the current safe state and ask for a revised goal or alternate plan.

Always-visible controls:

- Abort.
- Hold/Pause.
- Manual takeover indicator.
- Connection status.
- kOS authority status for steering, throttle, staging, and raw controls.

## UX Shape

Setup:

- Provider: OpenRouter or custom OpenAI-compatible endpoint.
- Model lanes: planner and executor, with one-model simple mode.
- kOS connection: host, port, CPU selection, connection test.
- KSP path: optional local `Ships/Script` path for same-machine sync.

Mission Control:

- Left: natural-language mission chat and agent reasoning summary.
- Center: active vessel status, mission phase, telemetry, objective progress.
- Right: approvals, clarifications, script diffs, connection/model status.
- Bottom or toolbar: Observe, Gated Operator, Bounded Autopilot, Hold, Abort.

Pencil-based visual design is deferred until the product spec is stable.

## Demo 1: Active Launchpad Rocket

Acceptance criteria:

- Detects the active kOS CPU and active vessel.
- Produces a craft capability summary from the current vessel.
- Identifies staging uncertainty and asks the user only when needed.
- Generates or configures launch, ascent, and circularization controllers.
- Gets approval before launch and staging authority.
- Launches, performs ascent guidance, reaches stable orbit, and circularizes.
- Logs phase transitions, approvals, telemetry snapshots, and abort conditions.

## Demo 2: Active Runway Plane

Acceptance criteria:

- Detects current runway vessel and classifies flight capability.
- Asks for ambiguous controls such as gear, brakes, flaps, and abort behavior.
- Takes off, climbs, flies outbound, turns back, approaches, and lands.
- Uses an aircraft-appropriate controller, likely raw control rather than only
  cooked steering.
- Shows continuous objective progress and allows Hold/Abort.
- Fails gracefully with concrete blockers if the craft is not flyable or
  landable enough.

## Testing

- Unit-test provider adapter with mocked OpenRouter/custom responses.
- Unit-test policy engine against allowed, gated, and blocked tool calls.
- Unit-test kOS terminal parsing with recorded telnet welcome menu/session
  transcripts.
- Unit-test script deployment in same-machine and remote-safe modes.
- Snapshot-test generated KerboScript for required watchdogs, abort handlers,
  and forbidden patterns such as slow logic inside `LOCK` expressions.
- Use reference craft as repeatable internal fixtures.
- Maintain manual live-KSP end-to-end test scripts because physics behavior
  cannot be fully mocked.

## Persistence

Local settings:

- Provider config.
- Connection profiles.
- Model lane choices.
- Optional KSP `Ships/Script` path.

Mission logs:

- User prompts.
- Tool calls.
- Approvals.
- Clarifications.
- Script versions.
- Telemetry summaries.
- Abort/failure reasons.

Generated scripts:

- Versioned locally.
- Include rollback metadata.
- Never overwrite without approval.

Secrets:

- Stored locally.
- Prefer OS keychain in a later milestone.
- Never committed.
- Never sent anywhere except the selected provider.

## Grounding References

- KSP-KOS/KOS repository: https://github.com/KSP-KOS/KOS
- kOS telnet docs: https://github.com/KSP-KOS/KOS/blob/develop/doc/source/general/telnet.rst
- kOS volumes docs: https://github.com/KSP-KOS/KOS/blob/develop/doc/source/general/volumes.rst
- kOS file I/O docs: https://github.com/KSP-KOS/KOS/blob/develop/doc/source/commands/files.rst
- kOS cooked control docs: https://github.com/KSP-KOS/KOS/blob/develop/doc/source/commands/flight/cooked.rst
- kOS raw control docs: https://github.com/KSP-KOS/KOS/blob/develop/doc/source/commands/flight/raw.rst
- kOS vessel docs: https://github.com/KSP-KOS/KOS/blob/develop/doc/source/structures/vessels/vessel.rst
- kOS stage docs: https://github.com/KSP-KOS/KOS/blob/develop/doc/source/structures/vessels/stage.rst
- OpenRouter API overview: https://openrouter.ai/docs/api/reference/overview/
- OpenRouter tool calling: https://openrouter.ai/docs/features/tool-calling/
- OpenRouter models API: https://openrouter.ai/docs/guides/overview/models
- OpenAI Node SDK: https://github.com/openai/openai-node
