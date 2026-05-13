import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

export type MissionLogEvent = {
  type: string;
  timestamp: string;
  payload: unknown;
};

export type MissionSummary = {
  status: "completed" | "failed" | "canceled" | "running";
  finalApoapsisM?: number;
  finalPeriapsisM?: number;
  eccentricity?: number;
  stageNumber?: number;
  landingDistanceFromTargetM?: number;
  finalSurfaceSpeedMps?: number;
  finalPlanePhase?: string;
  scriptHashes: string[];
  leaseIds?: string[];
  stageEvents?: string[];
  controlRelease?: string;
};

export function createMissionLogStore(options: { rootDir?: string } = {}) {
  const rootDir = options.rootDir ?? process.env.KOSMC_MISSION_LOG_DIR ?? "mission-logs";

  async function missionDir(missionId: string): Promise<string> {
    const dir = join(rootDir, safeMissionId(missionId));
    await mkdir(dir, { recursive: true });
    return dir;
  }

  return {
    rootDir,

    async append(missionId: string, event: MissionLogEvent): Promise<void> {
      const dir = await missionDir(missionId);
      await writeFile(
        join(dir, "events.jsonl"),
        `${JSON.stringify(event)}\n`,
        { flag: "a" },
      );
    },

    async readEvents(missionId: string): Promise<MissionLogEvent[]> {
      try {
        const dir = await missionDir(missionId);
        const text = await readFile(join(dir, "events.jsonl"), "utf8");
        return text
          .split("\n")
          .filter((line) => line.trim().length > 0)
          .map((line) => JSON.parse(line) as MissionLogEvent);
      } catch (error) {
        if (isMissingFileError(error)) return [];
        throw error;
      }
    },

    async writeSummary(
      missionId: string,
      summary: MissionSummary,
    ): Promise<void> {
      const dir = await missionDir(missionId);
      await writeFile(
        join(dir, "summary.json"),
        `${JSON.stringify(summary, null, 2)}\n`,
        "utf8",
      );
    },

    async readSummary(missionId: string): Promise<MissionSummary | null> {
      try {
        const dir = await missionDir(missionId);
        return JSON.parse(await readFile(join(dir, "summary.json"), "utf8")) as MissionSummary;
      } catch (error) {
        if (isMissingFileError(error)) return null;
        throw error;
      }
    },
  };
}

function safeMissionId(missionId: string): string {
  return missionId.replace(/[^a-zA-Z0-9_.-]/g, "_");
}

function isMissingFileError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "ENOENT"
  );
}
