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
  -> Mission state, inline approvals and clarification review tasks
  -> Typed kOS bridge
  -> kOS telnet plus script deployment
  -> Active vessel in KSP
```

### Components

**Web UI**

Mission chat, connection setup, model setup, live telemetry, inline approval and
clarification review tasks, script diff review, mode controls, and abort/hold
controls. The UI should feel like an operational tool: dense, calm, readable,
and focused on state, risk, and intervention.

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

Capability checks are lane-specific. The planner and executor lanes each record
the provider, base URL, model ID, context length, maximum output length, and
supported request parameters. Craft control is enabled only when the active
executor lane supports:

- OpenAI-compatible chat completions.
- Function/tool calls using JSON-schema tool definitions.
- Tool-call result messages.
- A usable `tool_choice` mode or equivalent automatic tool selection.
- Either non-streaming tool calls or streaming tool-call assembly implemented by
  the adapter.

Structured clarifications and approvals prefer `response_format` or structured
outputs when available, but the local server still validates every model-produced
JSON object against local schemas before using it. If a provider supports tool
calling but not reliable structured outputs, the agent can still control the
craft, but all user-facing structured cards are generated by server-side code
from validated tool arguments.

Provider capability failures degrade by feature:

- No tools: read-only planning/chat only.
- Tools but no reliable tool choice: Gated Operator only, with no Bounded
  Autopilot.
- Tools but no streaming tool-call support in the adapter: use non-streaming
  calls for control loops.
- Context or output limits too small for script review: block script generation
  and allow only telemetry explanation.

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

Each Bounded Autopilot objective has a server-side contract:

- `objective_id`, `objective_type`, and mission phase.
- Target values with units, such as heading degrees, altitude meters, speed
  meters per second, apoapsis meters, periapsis meters, or runway coordinates.
- Hard bounds the executor cannot exceed without a new approval.
- Stop conditions, success criteria, timeout, and watchdog deadline.
- Allowed tools and allowed parameter ranges.
- Required telemetry fields and maximum telemetry age.
- Active controller script version and hash.
- Abort policy and control-release behavior.

The executor can adjust only parameters covered by the active objective contract.
Changing objective type, widening bounds, changing script hash, staging outside
an approved staging lease, or moving from hold to mission execution requires a
new approval.

## kOS Bridge Constraints

The bridge must reflect how kOS actually works:

- kOS exposes terminal access through a telnet server.
- The documented default endpoint is `127.0.0.1:5410`.
- kOS telnet can be enabled with `SET CONFIG:TELNET TO TRUE.`
- Host and port are configurable through `CONFIG:IPADDRESS` and `CONFIG:TPORT`.
- Telnet has no encryption or authentication. Non-loopback connections require
  explicit user awareness and should be treated as trusted-network-only.
- Changing `CONFIG:IPADDRESS` away from loopback can trigger a secondary
  in-game warning dialog that the user must accept before the telnet server is
  available on that address.
- The KSP option "Simulate in Background" must be enabled for telnet control
  while another app has focus.
- On connection, kOS shows a CPU welcome menu. The bridge must list and select
  CPUs instead of assuming a single CPU.
- kOS telnet is a terminal protocol, not structured RPC. The bridge must either
  speak the required telnet/XTERM subset correctly or use a maintained telnet
  client library.
- Multiple terminals can attach to one CPU, so the bridge must treat terminal
  output as shared state and avoid assuming exclusive control.

The telnet session layer must implement a deterministic state machine:

- Negotiate telnet options and terminal type as XTERM or VT100.
- Read the welcome menu, strip terminal escape sequences, and parse CPU rows.
- Attach by numeric menu selection and verify the attached terminal prompt.
- Send commands one line at a time with prompt or sentinel detection.
- Support Control-C interrupt and Control-D detach.
- Redraw/resynchronize the screen when output parsing becomes ambiguous.
- Mark stale or interleaved terminal output instead of treating it as trusted
  telemetry.

The bridge should not claim exclusive control of a CPU. It maintains a local
bridge session ID, embeds that ID in generated script names and telemetry
records, and warns when the welcome menu reports other open telnet sessions. If
terminal output indicates another user is typing, the bridge pauses new control
commands and asks the user whether to continue, detach, or abort.

Script deployment has two paths:

**Same-machine fast path**

If the user configures the local KSP `Ships/Script` path, generated `.ks` files
are written into the Archive volume. kOS sees Archive edits immediately the next
time it runs that program.

**Remote-safe path**

If KSP is on another machine over Tailscale/LAN and no shared `Ships/Script`
path is configured, the bridge uses a small resident bootstrap loader over
telnet. The loader receives script chunks and writes them with documented kOS
file APIs only: `EXISTS`, `DELETEPATH`, `CREATE`, `LOG text TO path`,
`WRITEJSON`, `READJSON`, `COPYPATH`, and `MOVEPATH`.

The bootstrap upload protocol is explicit:

- The server chunks generated scripts into escaped text payloads with sequence
  numbers, byte counts, target path, temporary path, final path, and checksum.
- The remote bootstrap path is line-oriented text deployment. The server
  normalizes generated script line endings to LF, sends escaped line chunks, and
  computes byte counts and checksums over that normalized text.
- The loader deletes any prior temporary path with `DELETEPATH`, creates a new
  empty temp file with `CREATE`, appends each decoded line with `LOG`, and
  writes chunk metadata with `WRITEJSON`.
- The loader verifies sequence numbers, decoded line count, byte count, and
  checksum before promotion.
- Promotion to the final path uses `COPYPATH` or `MOVEPATH` only after
  validation. The loader never relies on undocumented `VolumeFile` write or
  clear suffixes.
- Failed, partial, or mismatched uploads leave the previous final script in
  place and return a structured error.
- The server records the generated script hash and the kOS-side installed hash
  in mission state before allowing `run_script`.
- Large controller libraries prefer Archive deployment; resident CPU-volume
  scripts remain minimal launchers when possible.

Because local kOS CPU volumes are small, generated controller code should prefer
Archive scripts or minimal resident scripts that call into Archive scripts when
possible.

## kOS Control Model

Fast control stays in KerboScript.

For rockets, generated controllers can use cooked control such as
`LOCK STEERING` and `LOCK THROTTLE`. Those lock expressions are evaluated
repeatedly in the background, so generated code must not put slow logic or
`WAIT` inside those expressions.

For planes, the MVP controller uses raw control for reliable aircraft behavior.
kOS cooked steering can still help with simple pointing, but aircraft heading,
bank, approach, and flare behavior require a custom controller using
`SHIP:CONTROL` fields such as pitch, roll, yaw, wheel throttle, brakes/action
groups, and pilot/custom axes when craft inspection identifies them.

Manual takeover must be concrete in every generated controller:

- Cooked-control controllers release with `UNLOCK STEERING.` and
  `UNLOCK THROTTLE.` before exit, hold, abort, or user takeover.
- Raw-control controllers release with `SET SHIP:CONTROL:NEUTRALIZE TO TRUE.`
  before exit, hold, abort, or user takeover.
- Controllers monitor `CONFIG:SUPPRESSAUTOPILOT` as the kOS emergency
  suppression signal and transition to takeover/hold when it is enabled.
- `CONFIG:SUPPRESSAUTOPILOT` is not enough by itself to prove control has been
  released. Generated scripts must still execute their explicit release path:
  cooked scripts unlock steering/throttle, and raw-control scripts neutralize
  raw axes before reporting released authority.
- Controllers emit a final telemetry record stating which controls were released.
- The UI shows whether steering, throttle, staging, wheel, and raw controls are
  currently under kOS authority, released, or unknown.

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

## Telemetry And Objective State

The bridge normalizes kOS terminal output into a canonical telemetry snapshot.
Every snapshot includes:

- `mission_id`, `objective_id`, `bridge_session_id`, script version, script hash,
  and timestamp.
- Vessel identity, vessel status, body, latitude, longitude, altitude, radar
  altitude, vertical speed, surface speed, orbital speed, heading, pitch, roll,
  apoapsis, periapsis, time to apoapsis, time to periapsis, orbital period,
  orbital inclination, orbital eccentricity, mass, available thrust, throttle,
  stage number, and current resources reported by kOS.
- Vessel status is normalized to the kOS `SHIP:STATUS` values: `LANDED`,
  `SPLASHED`, `PRELAUNCH`, `FLYING`, `SUB_ORBITAL`, `ORBITING`, `ESCAPING`, and
  `DOCKED`. Unknown future values are preserved with an `unknown_status` reason.
- Orbit telemetry uses `SHIP:OBT` where needed. Apoapsis and periapsis are
  meters, ETA values are seconds, period is seconds, inclination is degrees, and
  eccentricity is dimensionless.
- Stage number records the kOS/KSP convention: `SHIP:STAGENUM` counts down
  toward stage 0, so higher numbers are lower/earlier stages in the staging
  stack.
- Explicit `unknown` markers with reasons for any required telemetry field the
  bridge cannot derive from the current craft or kOS session.
- Control authority flags for steering, throttle, raw pitch/roll/yaw,
  wheel throttle, wheel steering, brakes, gear, SAS, RCS, and staging.
- Objective phase, objective progress, active bounds, watchdog deadline,
  stop-condition status, and abort-condition status.
- Unit metadata for every numeric field whose unit is not obvious from the field
  name.

Telemetry is stale when no complete snapshot has arrived within the active
objective's maximum age. The MVP default is 2 seconds for active flight control,
5 seconds for observe mode, and immediate stale state after a bridge disconnect.
When telemetry is stale, the server stops issuing new craft-changing tools and
the kOS-side watchdog decides hold or abort according to the active objective
contract.

Objective state transitions are explicit:

```text
draft -> awaiting_approval -> active -> holding -> active
draft -> awaiting_approval -> rejected
active -> succeeded
active -> failed
active -> aborted
active -> stale_hold
holding -> aborted
stale_hold -> active
stale_hold -> aborted
```

Only server-side policy transitions can move an objective into `active`. The
executor model can request a transition, but the policy engine applies guards,
approvals, telemetry freshness checks, and lease checks before changing state.

## Active Craft Introspection

Every mission starts by inspecting the current craft.

Rocket inspection:

- kOS CPU/session availability.
- Vessel name, status, mass, thrust, available thrust, delta-v summary, stage
  number.
- Stage delta-v summaries and resources.
- Delta-v values come from kOS `DeltaV` structures such as `SHIP:DELTAV` and
  `SHIP:STAGEDELTAV(num)`. The bridge serializes specific suffixes from those
  structures instead of treating delta-v as a scalar.
- Engines, fuel resources, decouplers/separators, launch clamps.
- Control authority and reaction wheels/RCS, with explicit `unknown` markers for
  capabilities the bridge cannot detect.
- Staging uncertainty and inferred role of stages.

Plane inspection:

- kOS CPU/session availability.
- Vessel status and runway/flight state.
- Engines, available thrust, fuel, mass, airspeed/groundspeed.
- Control surfaces and raw control authority, with explicit `unknown` markers
  for capabilities the bridge cannot infer.
- Gear, brakes, flaps, action groups, and custom axes, with explicit `unknown`
  markers for semantics the bridge cannot infer.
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

Approvals create scoped leases, not open-ended authority. A lease records:

- Lease ID, approving user action, creation time, expiry time, and revocation
  state.
- Mission ID, objective ID, mission phase, and active script hash.
- Approved capability, such as launch, throttle authority, staging,
  auto-staging, landing finalization, non-loopback connection, or script patch.
- Permitted tools and permitted argument bounds.
- Guard predicates that must be true at execution time.
- Maximum repeat count for repeated actions such as staging.
- Abort or rollback action if the lease expires or a guard fails.

Single-shot high-risk actions consume their lease after one successful
execution. Repeated actions, such as auto-staging during ascent, must name the
allowed stage range, resource or thrust guards, maximum count, and expiry. Any
script hash change, objective change, phase change outside the lease, telemetry
staleness, or user Hold/Abort revokes the lease.

Blocked:

- Public network telnet exposure.
- Destructive script deletion without rollback.
- Uncontrolled arbitrary terminal execution.
- Bypassing abort constraints.

Approval cards are rendered as inline review tasks in the mission chat, at the
point where the agent asks the user for a decision. They are not a persistent
right-side queue in the default Mission Control layout because approval context
is conversational: the relevant tool call, reasoning, craft state, and user
response should remain adjacent.

Approval cards include:

- Proposed action.
- Why it is needed.
- Risk level.
- Affected script or tool.
- Expected craft effect.
- Rollback or abort plan.
- Lease scope, bounds, expiry, and repeat count.
- Approve, reject, or ask for revision actions.

Completed or superseded review tasks collapse into compact chat-log summaries
that preserve the decision, lease ID, affected script hash, and timestamp. The
active pending review task stays expanded. If several review tasks are pending,
the chat shows the newest task expanded and older pending tasks as compact
expandable rows so they remain visible without consuming the flight-visual
workspace.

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

- Left: natural-language mission chat, agent reasoning summary, inline review
  tasks, approvals, clarifications, and script-diff decisions.
- Center: active vessel status, mission phase, telemetry, objective progress,
  trajectory, attitude, resource, and control visuals.
- Header and bottom bars: connection/model status, Observe, Gated Operator,
  Bounded Autopilot, Hold, Abort, and current kOS authority state.

The Mission Control layout deliberately avoids a default persistent right review
rail. That space belongs to the flight visuals unless a future responsive mode
or temporary drawer is explicitly introduced for narrow tasks. The current
Pencil design reference is `design.pen`.

## Demo 1: Active Launchpad Rocket

Fixture baseline:

- KSP 1.12.x with an exact kOS release pinned at demo time. The default
  documentation baseline is kOS v1.4.0.0 or later, but the installed version
  string must be verified against the KSP-KOS/KOS releases page and recorded in
  the demo log before evidence is accepted.
- Stock or explicitly documented DLC/mod list.
- A checked-in reference craft file plus a short user checklist for placing it
  on the launchpad with a kOS CPU.
- Default target orbit: Kerbin, apoapsis 80-120 km, periapsis at least 70 km,
  final `SHIP:OBT:ECCENTRICITY` below 0.08 unless the user chooses a different
  target.

Acceptance criteria:

- Detects the active kOS CPU and active vessel.
- Produces a craft capability summary from the current vessel.
- Identifies staging uncertainty and asks the user only when needed.
- Generates or configures launch, ascent, and circularization controllers.
- Gets a launch approval lease and a bounded staging lease before launch and
  staging authority.
- Launches, performs ascent guidance, reaches stable orbit, and circularizes.
- Releases steering and throttle authority when the mission succeeds, fails,
  holds, or aborts.
- Logs phase transitions, approvals, telemetry snapshots, and abort conditions.
- Produces a replayable mission log with final orbit metrics and pass/fail
  status.

## Demo 2: Active Runway Plane

Fixture baseline:

- KSP 1.12.x with an exact kOS release pinned at demo time. The default
  documentation baseline is kOS v1.4.0.0 or later, but the installed version
  string must be verified against the KSP-KOS/KOS releases page and recorded in
  the demo log before evidence is accepted.
- Stock or explicitly documented DLC/mod list.
- A checked-in reference craft file plus a short user checklist for placing it
  on the runway with a kOS CPU.
- Default profile: take off from KSC runway, climb to 500-1500 m AGL, fly at
  least 5 km outbound, return to KSC, touch down on or near the runway, stop
  with brakes, and release controls.

Acceptance criteria:

- Detects current runway vessel and classifies flight capability.
- Asks for ambiguous controls such as gear, brakes, flaps, and abort behavior.
- Takes off, climbs, flies outbound, turns back, approaches, and lands.
- Uses the MVP raw-control aircraft controller rather than relying only on
  cooked steering.
- Shows continuous objective progress and allows Hold/Abort.
- Releases raw, wheel, throttle, brake, and gear authority when the mission
  succeeds, fails, holds, or aborts.
- Fails gracefully with concrete blockers if the craft is not flyable or
  landable enough.
- Produces a replayable mission log with touchdown speed, final distance from
  runway centerline or target zone, stop state, and pass/fail status.

## Testing

- Unit-test provider adapter with mocked OpenRouter/custom responses.
- Unit-test policy engine against allowed, gated, and blocked tool calls.
- Unit-test approval leases for scope, expiry, revocation, repeat count, script
  hash mismatch, stale telemetry, and Hold/Abort.
- Unit-test kOS terminal parsing with recorded telnet welcome menu/session
  transcripts.
- Unit-test script deployment in same-machine and remote-safe modes.
- Unit-test the bootstrap upload protocol for chunk ordering, escaping, checksum
  mismatch, partial upload recovery, use of documented kOS file APIs only, and
  final script preservation.
- Unit-test telemetry schema parsing, unit normalization, stale thresholds, and
  objective state transitions, including kOS status values, stage countdown
  convention, and orbit metrics needed for demo pass/fail checks.
- Snapshot-test generated KerboScript for required watchdogs, abort handlers,
  manual takeover release commands, and forbidden patterns such as slow logic
  inside `LOCK` expressions.
- Use reference craft files as repeatable internal fixtures and document exact
  KSP/kOS versions used for demo evidence.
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
- Stored in the OS keychain when the platform supports it.
- If keychain storage is unavailable, stored in a local settings file that is
  excluded from git and clearly marked as sensitive.
- Never committed.
- Never sent anywhere except the selected provider.

## Grounding References

- KSP-KOS/KOS repository: https://github.com/KSP-KOS/KOS
- kOS telnet docs: https://github.com/KSP-KOS/KOS/blob/develop/doc/source/general/telnet.rst
- kOS volumes docs: https://github.com/KSP-KOS/KOS/blob/develop/doc/source/general/volumes.rst
- kOS configuration docs: https://github.com/KSP-KOS/KOS/blob/develop/doc/source/structures/misc/config.rst
- kOS file I/O docs: https://github.com/KSP-KOS/KOS/blob/develop/doc/source/commands/files.rst
- kOS VolumeFile docs: https://github.com/KSP-KOS/KOS/blob/develop/doc/source/structures/volumes_and_files/volumefile.rst
- kOS cooked control docs: https://github.com/KSP-KOS/KOS/blob/develop/doc/source/commands/flight/cooked.rst
- kOS raw control docs: https://github.com/KSP-KOS/KOS/blob/develop/doc/source/commands/flight/raw.rst
- kOS orbit docs: https://github.com/KSP-KOS/KOS/blob/develop/doc/source/structures/orbits/orbit.rst
- kOS vessel docs: https://github.com/KSP-KOS/KOS/blob/develop/doc/source/structures/vessels/vessel.rst
- kOS DeltaV docs: https://github.com/KSP-KOS/KOS/blob/develop/doc/source/structures/vessels/deltav.rst
- kOS stage docs: https://github.com/KSP-KOS/KOS/blob/develop/doc/source/structures/vessels/stage.rst
- KSP-KOS/KOS releases: https://github.com/KSP-KOS/KOS/releases
- OpenRouter API overview: https://openrouter.ai/docs/api/reference/overview/
- OpenRouter API parameters: https://openrouter.ai/docs/api/reference/parameters
- OpenRouter tool calling: https://openrouter.ai/docs/features/tool-calling/
- OpenRouter models API: https://openrouter.ai/docs/guides/overview/models
- OpenAI Node SDK: https://github.com/openai/openai-node
