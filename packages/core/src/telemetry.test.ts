import { describe, expect, test } from "bun:test";
import { TelemetrySnapshotSchema, normalizeKosStatus } from "./telemetry";

describe("telemetry schema", () => {
  test("accepts orbit metrics needed by circularization demo", () => {
    const snapshot = TelemetrySnapshotSchema.parse({
      missionId: "mission-1",
      objectiveId: "objective-1",
      bridgeSessionId: "bridge-1",
      scriptVersion: "rocket-1",
      scriptHash: "sha256:abc",
      timestamp: "2026-05-13T12:00:00.000Z",
      vessel: {
        name: "Demo Rocket",
        status: "ORBITING",
        body: "Kerbin",
        latitudeDeg: 0,
        longitudeDeg: 0,
        altitudeM: 81000,
        radarAltitudeM: 81000,
        verticalSpeedMps: 0,
        surfaceSpeedMps: 20,
        orbitalSpeedMps: 2240,
        headingDeg: 90,
        pitchDeg: 0,
        rollDeg: 0,
        apoapsisM: 82000,
        periapsisM: 76000,
        timeToApoapsisS: 45,
        timeToPeriapsisS: 1220,
        orbitalPeriodS: 1860,
        inclinationDeg: 0.3,
        eccentricity: 0.04,
        massT: 5.4,
        availableThrustKn: 0,
        throttle: 0,
        stageNumber: 0,
      },
      resources: [],
      authority: {
        steering: "released",
        throttle: "released",
        rawPitch: "released",
        rawRoll: "released",
        rawYaw: "released",
        wheelThrottle: "released",
        wheelSteering: "released",
        brakes: "released",
        gear: "unknown",
        sas: "unknown",
        rcs: "unknown",
        staging: "released",
      },
      objective: {
        phase: "circularized",
        progress: 1,
        watchdogDeadline: "2026-05-13T12:00:02.000Z",
        stopCondition: "met",
        abortCondition: "clear",
        activeBounds: {
          apoapsisM: { min: 80000, max: 120000, unit: "m" },
        },
      },
      units: {
        altitudeM: "m",
        eccentricity: "dimensionless",
        inclinationDeg: "deg",
        orbitalPeriodS: "s",
        stageNumber: "ksp-countdown",
      },
    });

    expect(snapshot.vessel.eccentricity).toBeLessThan(0.08);
    expect(snapshot.vessel.stageNumber).toBe(0);
    expect(snapshot.objective).toMatchObject({
      activeBounds: {
        apoapsisM: { min: 80000, max: 120000, unit: "m" },
      },
    });
  });

  test("preserves unknown future statuses with a reason", () => {
    expect(normalizeKosStatus("ORBITING")).toEqual({ status: "ORBITING" });
    expect(normalizeKosStatus("LANDED_ON_COMET")).toEqual({
      status: "UNKNOWN",
      unknownStatus: "LANDED_ON_COMET",
      reason: "kOS returned a vessel status not in the documented status set",
    });
  });

  test("accepts normalized unknown statuses in telemetry snapshots", () => {
    const snapshot = TelemetrySnapshotSchema.parse({
      missionId: "mission-1",
      objectiveId: "objective-1",
      bridgeSessionId: "bridge-1",
      scriptVersion: "rocket-1",
      scriptHash: "sha256:abc",
      timestamp: "2026-05-13T12:00:00.000Z",
      vessel: {
        name: "Demo Rocket",
        status: normalizeKosStatus("LANDED_ON_COMET"),
        body: "Kerbin",
        latitudeDeg: 0,
        longitudeDeg: 0,
        altitudeM: 81000,
        radarAltitudeM: 81000,
        verticalSpeedMps: 0,
        surfaceSpeedMps: 20,
        orbitalSpeedMps: 2240,
        headingDeg: 90,
        pitchDeg: 0,
        rollDeg: 0,
        apoapsisM: 82000,
        periapsisM: 76000,
        timeToApoapsisS: 45,
        timeToPeriapsisS: 1220,
        orbitalPeriodS: 1860,
        inclinationDeg: 0.3,
        eccentricity: 0.04,
        massT: 5.4,
        availableThrustKn: 0,
        throttle: 0,
        stageNumber: 0,
      },
      resources: [],
      authority: {
        steering: "released",
        throttle: "released",
        rawPitch: "released",
        rawRoll: "released",
        rawYaw: "released",
        wheelThrottle: "released",
        wheelSteering: "released",
        brakes: "released",
        gear: "unknown",
        sas: "unknown",
        rcs: "unknown",
        staging: "released",
      },
      objective: {
        phase: "circularized",
        progress: 1,
        watchdogDeadline: "2026-05-13T12:00:02.000Z",
        stopCondition: "met",
        abortCondition: "clear",
        activeBounds: {
          apoapsisM: { min: 80000, max: 120000, unit: "m" },
        },
      },
      units: {
        altitudeM: "m",
        eccentricity: "dimensionless",
        inclinationDeg: "deg",
        orbitalPeriodS: "s",
        stageNumber: "ksp-countdown",
      },
    });

    expect(snapshot.vessel.status).toEqual({
      status: "UNKNOWN",
      unknownStatus: "LANDED_ON_COMET",
      reason: "kOS returned a vessel status not in the documented status set",
    });
  });

  test("accepts normalized known statuses in telemetry snapshots", () => {
    const snapshot = TelemetrySnapshotSchema.parse({
      missionId: "mission-1",
      objectiveId: "objective-1",
      bridgeSessionId: "bridge-1",
      scriptVersion: "rocket-1",
      scriptHash: "sha256:abc",
      timestamp: "2026-05-13T12:00:00.000Z",
      vessel: {
        name: "Demo Rocket",
        status: normalizeKosStatus("ORBITING"),
        body: "Kerbin",
        latitudeDeg: 0,
        longitudeDeg: 0,
        altitudeM: 81000,
        radarAltitudeM: 81000,
        verticalSpeedMps: 0,
        surfaceSpeedMps: 20,
        orbitalSpeedMps: 2240,
        headingDeg: 90,
        pitchDeg: 0,
        rollDeg: 0,
        apoapsisM: 82000,
        periapsisM: 76000,
        timeToApoapsisS: 45,
        timeToPeriapsisS: 1220,
        orbitalPeriodS: 1860,
        inclinationDeg: 0.3,
        eccentricity: 0.04,
        massT: 5.4,
        availableThrustKn: 0,
        throttle: 0,
        stageNumber: 0,
      },
      resources: [],
      authority: {
        steering: "released",
        throttle: "released",
        rawPitch: "released",
        rawRoll: "released",
        rawYaw: "released",
        wheelThrottle: "released",
        wheelSteering: "released",
        brakes: "released",
        gear: "unknown",
        sas: "unknown",
        rcs: "unknown",
        staging: "released",
      },
      objective: {
        phase: "circularized",
        progress: 1,
        watchdogDeadline: "2026-05-13T12:00:02.000Z",
        stopCondition: "met",
        abortCondition: "clear",
        activeBounds: {
          apoapsisM: { min: 80000, max: 120000, unit: "m" },
        },
      },
      units: {
        altitudeM: "m",
        eccentricity: "dimensionless",
        inclinationDeg: "deg",
        orbitalPeriodS: "s",
        stageNumber: "ksp-countdown",
      },
    });

    expect(snapshot.vessel.status).toEqual({ status: "ORBITING" });
  });
});
