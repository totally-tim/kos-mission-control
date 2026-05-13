# Manual Live E2E Checklist

Record before testing:

- Date:
- KSP version:
- kOS version from installed release:
- Craft name:
- CPU pick:
- kOS endpoint:
- Planner model:
- Executor model:

## Rocket Orbit

Target: 100 km orbit unless intentionally changed.

1. Load the launchpad rocket with an active kOS CPU.
2. Connect the webapp to the CPU.
3. Ask the chat for a stable 100 km orbit.
4. Approve launch authority.
5. Approve guarded staging authority.
6. Watch for SRB burnout staging before main engine cutoff.
7. Watch for RCS during coast/circularization alignment.
8. Pass criteria:
   - Apoapsis 80-120 km.
   - Periapsis at least 70 km.
   - Eccentricity below 0.08.
   - Final status ORBITING.
   - Controls released and RCS off after completion.

## Plane Runway Return

1. Load a kOS-equipped runway aircraft.
2. Record capability unknowns or blockers shown by craft introspection.
3. Approve raw-control runway return only if the craft is suitable.
4. Pass criteria:
   - Takeoff phase starts from runway.
   - Aircraft flies outbound distance.
   - Return and approach phases are reported.
   - Flare starts before touchdown.
   - Rollout stops below 1 m/s.
   - Brakes are on.
   - Raw pitch, roll, yaw, wheel throttle, and wheel steering are neutralized.

## Artifacts

Save the mission IDs and inspect:

```text
GET /api/missions/:missionId/log
GET /api/missions/:missionId/summary
```

The summary should include final orbit or landing metrics, script hashes, lease IDs, stage events, and control release evidence.
