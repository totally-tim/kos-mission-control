# kOS Mission Control

Natural-language mission control for kOS-equipped Kerbal Space Program craft.

This repository currently contains the public design spec for a local-only MVP.
The goal is a self-hosted webapp that connects to a player's kOS telnet endpoint,
uses OpenRouter or another OpenAI-compatible provider for model calls, and
exposes kOS capabilities to the LLM through typed tools, approvals, structured
clarifications, and kOS-side safety controllers.

## MVP Direction

- Local app, no hosted backend.
- Configurable kOS host and port for same-machine, LAN, or Tailscale setups.
- OpenRouter by default, with custom OpenAI-compatible API domain override.
- Two agent modes:
  - Gated Operator for long-horizon planning and KerboScript generation.
  - Bounded Autopilot for continuous objective control with safety policy gates.
- Active-craft demos:
  - Launchpad rocket: launch, orbit, circularize.
  - Runway plane: take off, fly outbound, return, land.

## Design Spec

See [docs/superpowers/specs/2026-05-13-kos-natural-language-mission-control-design.md](docs/superpowers/specs/2026-05-13-kos-natural-language-mission-control-design.md).

## Status

Design phase. No runnable implementation has landed yet.

## License

MIT
