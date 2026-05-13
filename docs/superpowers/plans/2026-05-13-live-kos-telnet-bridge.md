# Live kOS Telnet Bridge Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the mock-only vertical slice with a real kOS telnet bridge that can connect to KSP, list CPUs, attach to the selected CPU, collect live read-only telemetry, and expose safe Hold/Abort terminal controls.

**Architecture:** Keep the existing mock bridge for tests and offline demos, but make the server runtime choose between mock and live bridge per connection settings. The live bridge owns telnet protocol negotiation, terminal text cleanup, CPU attachment, command execution, and telemetry mapping; the server owns HTTP validation, mission state, and SSE snapshots; the web client owns host/port/CPU selection and status display.

**Tech Stack:** Bun workspaces, TypeScript project references, Node-compatible `node:net` sockets under Bun, Bun test fake TCP servers, React/Vite UI, existing shared contracts.

---

## Source Grounding

- kOS telnet uses default `127.0.0.1:5410`, has no auth or encryption, and non-loopback use must be deliberate.
- Homemade kOS telnet clients must negotiate the TELNET protocol, identify as `XTERM` or `VT100`, and support NAWS terminal sizing.
- The welcome menu contains numbered CPU rows; typing a number and return attaches; Control-D detaches back to the menu; Control-C interrupts a running process.
- kOS file APIs are `CREATE`, `DELETEPATH`, `COPYPATH`, `MOVEPATH`, `WRITEJSON`, `READJSON`, and `LOG text TO path`; this plan does not invent file suffixes.
- Read-only live telemetry should use documented suffixes such as `SHIP:NAME`, `SHIP:STATUS`, `SHIP:BODY:NAME`, `SHIP:LATITUDE`, `SHIP:LONGITUDE`, `SHIP:ALTITUDE`, `SHIP:VERTICALSPEED`, `SHIP:GROUNDSPEED`, `SHIP:AIRSPEED`, `SHIP:OBT:*`, `SHIP:FACING:*`, `SHIP:MASS`, `SHIP:AVAILABLETHRUST`, `SHIP:CONTROL:MAINTHROTTLE`, and `SHIP:STAGENUM`.

## Scope

This plan implements a working live read-only mission control path plus safe terminal controls:

- Connect to the user-provided endpoint `ksp-host.tailnet.example:5410`.
- List CPUs and parse the live welcome menu.
- Attach to a selected CPU and run read-only `PRINT` telemetry commands.
- Display live vessel/orbit telemetry in the existing UI.
- Expose Hold as TELNET interrupt and Abort as interrupt plus raw/cooked release commands, with no staging or throttle changes.

Out of scope for this plan:

- Autonomous launch/circularization and aircraft landing controllers.
- Long script deployment to Archive or CPU volumes.
- LLM provider integration beyond the existing inline review task surface.

## File Structure

- `packages/kos-bridge/src/telnetProtocol.ts`: byte-level TELNET command parser and response generator.
- `packages/kos-bridge/src/telnetTerminal.ts`: socket lifecycle, menu read, CPU attach, command execution, Control-C, Control-D.
- `packages/kos-bridge/src/liveBridge.ts`: live bridge factory and telemetry command mapping.
- `packages/kos-bridge/src/liveTelemetry.ts`: parse command output values into `TelemetrySnapshot`.
- `packages/kos-bridge/src/*.test.ts`: fake-server and parser tests.
- `apps/server/src/kosSettings.ts`: runtime host/port/cpu settings validation.
- `apps/server/src/server.ts`: `/api/kos/*`, live/mock mode routing, Hold/Abort endpoints.
- `apps/server/src/orchestrator.ts`: bridge abstraction extended with control methods.
- `apps/server/src/routes.test.ts`: route-level regressions for live bridge config and controls.
- `apps/web/src/api.ts`: typed kOS connection/control API.
- `apps/web/src/App.tsx`: connection form, CPU picker, live status pills, enabled Hold/Abort.
- `apps/web/src/styles.css`: compact connection panel and status states.

---

### Task 1: TELNET Protocol Core

**Files:**
- Create: `packages/kos-bridge/src/telnetProtocol.ts`
- Create: `packages/kos-bridge/src/telnetProtocol.test.ts`
- Modify: `packages/kos-bridge/src/index.ts`

- [ ] Write failing Bun tests for: terminal type negotiation returns `XTERM`, NAWS sends `80x24`, unknown options are refused, TELNET command bytes are stripped from text, and IAC bytes in normal text are handled.
- [ ] Run `bun test packages/kos-bridge/src/telnetProtocol.test.ts` and confirm the tests fail because the module does not exist.
- [ ] Implement the parser with explicit constants for IAC, DO, DONT, WILL, WONT, SB, SE, ECHO, SUPPRESS_GO_AHEAD, TERMINAL_TYPE, and NAWS.
- [ ] Export the protocol utilities from `packages/kos-bridge/src/index.ts`.
- [ ] Re-run the protocol tests and commit with `feat: add telnet protocol negotiation`.

### Task 2: Terminal Session

**Files:**
- Create: `packages/kos-bridge/src/telnetTerminal.ts`
- Create: `packages/kos-bridge/src/telnetTerminal.test.ts`
- Modify: `packages/kos-bridge/src/index.ts`

- [ ] Write failing fake TCP server tests for: reading the welcome menu, selecting CPU `1`, executing a command until a sentinel output line appears, sending Control-C as TELNET IP, and sending Control-D as a literal detach byte at a fresh prompt.
- [ ] Run `bun test packages/kos-bridge/src/telnetTerminal.test.ts` and confirm expected failures.
- [ ] Implement `KosTelnetTerminal` using `node:net`, the TELNET protocol core, timeout-aware buffered reads, stripped terminal output, and explicit `close()`.
- [ ] Re-run terminal tests and commit with `feat: add live kos terminal session`.

### Task 3: Live Bridge And Telemetry

**Files:**
- Create: `packages/kos-bridge/src/liveTelemetry.ts`
- Create: `packages/kos-bridge/src/liveTelemetry.test.ts`
- Create: `packages/kos-bridge/src/liveBridge.ts`
- Create: `packages/kos-bridge/src/liveBridge.test.ts`
- Modify: `packages/kos-bridge/src/index.ts`

- [ ] Write failing tests that map telemetry command output into the existing `TelemetrySnapshotSchema`, including unknown status normalization and numeric fallback behavior.
- [ ] Write a fake-server integration test proving `createLiveKosBridge().listCpus()` parses a CPU row and `getVesselSnapshot()` attaches and reads telemetry commands.
- [ ] Run the new tests and confirm expected failures.
- [ ] Implement read-only telemetry commands with stable `__KOSMC__key|value` markers.
- [ ] Implement `hold()` as Control-C and `abort()` as Control-C plus documented release commands (`UNLOCK STEERING.`, `UNLOCK THROTTLE.`, `SET SHIP:CONTROL:NEUTRALIZE TO TRUE.`).
- [ ] Re-run live bridge tests and commit with `feat: add live kos telemetry bridge`.

### Task 4: Server Runtime Wiring

**Files:**
- Create: `apps/server/src/kosSettings.ts`
- Create: `apps/server/src/kosSettings.test.ts`
- Modify: `apps/server/src/orchestrator.ts`
- Modify: `apps/server/src/server.ts`
- Modify: `apps/server/src/routes.test.ts`

- [ ] Write failing tests for kOS settings validation: default host/port, Tailscale host acceptance with a non-loopback warning, invalid port rejection, and CPU pick requirement for live telemetry.
- [ ] Write failing route tests for `POST /api/kos/test-connection`, `POST /api/kos/connect`, `POST /api/missions/:id/telemetry`, `POST /api/missions/:id/hold`, and `POST /api/missions/:id/abort`.
- [ ] Run server tests and confirm expected failures.
- [ ] Add settings storage in `createApp()`, inject a live bridge factory, and keep mock mode available when no live CPU is connected.
- [ ] Re-run server tests and commit with `feat: wire live kos bridge into server`.

### Task 5: Web UI Live Controls

**Files:**
- Modify: `apps/web/src/api.ts`
- Modify: `apps/web/src/App.tsx`
- Modify: `apps/web/src/styles.css`

- [ ] Add typed API helpers for test connection, connect CPU, refresh telemetry, hold, and abort.
- [ ] Add a compact connection panel in the existing visual surface with host, port, test, CPU picker, connect, and refresh controls.
- [ ] Replace the hard-coded mock status pill with live/mock/error state.
- [ ] Enable Hold and Abort only after a live CPU connection exists.
- [ ] Run `bun run --cwd apps/web build` and commit with `feat: add live kos controls to mission ui`.

### Task 6: Real Endpoint Smoke Test

**Files:**
- No source files unless the smoke test exposes a defect.

- [ ] Run `bun run verify`.
- [ ] Start the app locally with `PORT=8787 bun run dev`.
- [ ] Call `POST /api/kos/test-connection` for `ksp-host.tailnet.example:5410` and confirm it returns the live `Ariane 5 (RC-001S())` CPU row.
- [ ] Call `POST /api/kos/connect` with CPU pick `1`.
- [ ] Create a mission and call `POST /api/missions/:id/telemetry`; confirm live telemetry names the active vessel rather than `Demo Rocket`.
- [ ] Call Hold and Abort endpoints only after telemetry succeeds; confirm they return JSON success responses without staging or throttle commands.
- [ ] Stop the dev server, check `git status --short`, and commit smoke-test fixes if needed.
