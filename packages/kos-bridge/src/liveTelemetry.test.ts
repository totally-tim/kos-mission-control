import { describe, expect, test } from "bun:test";
import { TelemetrySnapshotSchema } from "@kosmc/core";
import {
  buildLiveTelemetrySnapshot,
  extractTelemetryValue,
  LIVE_TELEMETRY_EXPRESSIONS,
} from "./liveTelemetry";

describe("live kOS telemetry mapping", () => {
  test("extracts the final sentinel value from echoed kOS terminal output", () => {
    const output =
      'PRINT "__KOSMC__name|" + SHIP:NAME.__KOSMC__name|Ariane 5\r\n>';

    expect(extractTelemetryValue(output, "__KOSMC__name|")).toBe("Ariane 5");
  });

  test("maps command values into a valid telemetry snapshot", () => {
    const snapshot = buildLiveTelemetrySnapshot({
      bridgeSessionId: "bridge-live-test",
      timestamp: "2026-05-13T12:00:00.000Z",
      values: {
        name: "Ariane 5",
        status: "PRELAUNCH",
        body: "Kerbin",
        latitudeDeg: "-0.0971870124340057",
        longitudeDeg: "-74.5575790405273",
        altitudeM: "95.2243165385444",
        terrainHeightM: "72.4842905262485",
        verticalSpeedMps: "0.0028903618077436",
        surfaceSpeedMps: "3.69873526604189E-05",
        airSpeedMps: "0.00288013231489913",
        orbitalSpeedMps: "174.96698538785",
        apoapsisM: "84.7064240118489",
        periapsisM: "-598435.171054809",
        timeToApoapsisS: "-0.019702623103683",
        timeToPeriapsisS: "275.805853619478",
        orbitalPeriodS: "551.651113703634",
        inclinationDeg: "0.0971876866936105",
        eccentricity: "0.994798204542625",
        headingDeg: "304.598999023438",
        pitchDeg: "0.0296628177165985",
        rollDeg: "180.403625488281",
        massT: "132.102874755859",
        availableThrustKn: "0",
        throttle: "0",
        stageNumber: "4",
      },
    });

    expect(TelemetrySnapshotSchema.parse(snapshot)).toEqual(snapshot);
    expect(snapshot.vessel.name).toBe("Ariane 5");
    expect(snapshot.vessel.status).toEqual({ status: "PRELAUNCH" });
    expect(snapshot.vessel.radarAltitudeM).toBeCloseTo(22.740026012295857);
    expect(snapshot.vessel.stageNumber).toBe(4);
  });

  test("normalizes undocumented vessel statuses without throwing", () => {
    const snapshot = buildLiveTelemetrySnapshot({
      bridgeSessionId: "bridge-live-test",
      timestamp: "2026-05-13T12:00:00.000Z",
      values: {
        name: "Ariane 5",
        status: "SUBMERGED",
      },
    });

    expect(snapshot.vessel.status).toEqual({
      status: "UNKNOWN",
      unknownStatus: "SUBMERGED",
      reason: "kOS returned a vessel status not in the documented status set",
    });
  });

  test("documents all read-only telemetry expressions sent to kOS", () => {
    expect(LIVE_TELEMETRY_EXPRESSIONS).toMatchObject({
      name: "SHIP:NAME",
      status: "SHIP:STATUS",
      body: "SHIP:BODY:NAME",
      orbitalSpeedMps: "SHIP:VELOCITY:ORBIT:MAG",
      stageNumber: "SHIP:STAGENUM",
    });
  });
});
