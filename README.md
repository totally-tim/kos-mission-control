# kOS Mission Control

Local natural-language mission control for kOS-equipped Kerbal Space Program craft.

The app runs on your machine, connects to a live kOS telnet CPU, uses an OpenAI-compatible provider for planning/tool calls, and gates craft-changing actions through inline approval tasks and scoped leases. There is no production mock bridge.

## Setup

The Bun dependency age gate is already configured in `bunfig.toml`:

```toml
[install]
minimumReleaseAge = 172800
```

Install and run:

```bash
bun install
bun run dev
```

Open `http://127.0.0.1:5173`.

## Provider

Use the setup screen to enter:

- OpenRouter or custom OpenAI-compatible base URL.
- API key. It is written only to `.kosmc/secrets.json`.
- Planner and executor model IDs.

The app checks whether the executor supports tool calls and reliable tool choice before enabling craft control.

## kOS

Default kOS telnet is:

```text
127.0.0.1:5410
```

The port is kOS `CONFIG:TPORT`. For Tailscale/LAN hosts, set kOS `CONFIG:IPADDRESS` in-game and accept the extra kOS warning dialog. Telnet is unauthenticated and unencrypted, so only use trusted private networks.

The setup screen lists the kOS CPU welcome menu rows and open telnet counts. Pick the active vessel CPU before opening mission control.

## Live E2E

Rocket objective:

1. Load a kOS-equipped launchpad rocket.
2. Connect the CPU in setup.
3. Ask for a 100 km orbit.
4. Approve inline launch and staging tasks.
5. Confirm final apoapsis 80-120 km, periapsis at least 70 km, eccentricity below 0.08, and released controls.

Plane objective:

1. Load a runway aircraft with kOS.
2. Confirm raw-control and landing capability unknowns or blockers.
3. Approve the runway return objective only when the craft is suitable.
4. Confirm takeoff, outbound leg, return, touchdown, rollout stop, brakes on, and raw controls neutralized.

Mission logs are available at:

```text
GET /api/missions/:missionId/log
GET /api/missions/:missionId/summary
```

## Verification

```bash
bun run verify
```

The kOS telnet bridge tests bind local TCP sockets. If a sandbox blocks local listeners, rerun the test command with permission to bind `127.0.0.1`.
