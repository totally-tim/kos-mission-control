import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMissionLogStore } from "./missionLogStore";

describe("mission log store", () => {
  test("writes replayable jsonl events and final summary", async () => {
    const root = mkdtempSync(join(tmpdir(), "kosmc-logs-"));
    const logs = createMissionLogStore({ rootDir: root });

    await logs.append("mission-1", {
      type: "approval",
      timestamp: "2026-05-13T12:00:00.000Z",
      payload: { taskId: "review-1", action: "approve" },
    });
    await logs.writeSummary("mission-1", {
      status: "completed",
      finalApoapsisM: 100000,
      finalPeriapsisM: 99000,
      eccentricity: 0.01,
      scriptHashes: ["sha256:abc"],
    });

    expect(readFileSync(join(root, "mission-1", "events.jsonl"), "utf8")).toContain(
      "\"approval\"",
    );
    expect(
      JSON.parse(readFileSync(join(root, "mission-1", "summary.json"), "utf8")),
    ).toMatchObject({
      status: "completed",
      finalPeriapsisM: 99000,
    });
  });
});
