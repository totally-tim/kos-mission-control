import { describe, expect, test } from "bun:test";
import {
  buildRemoteUploadPlan,
  verifyInstalledScript,
} from "./scriptDeployment";

describe("script deployment", () => {
  test("chunks normalized LF source and computes a stable hash", () => {
    const plan = buildRemoteUploadPlan({
      source: 'PRINT "hello".\r\nPRINT "orbit".\r\n',
      finalPath: "0:/kosmc/ascent.ks",
      chunkSize: 12,
    });

    expect(plan.normalizedSource).toBe('PRINT "hello".\nPRINT "orbit".\n');
    expect(plan.chunks.map((chunk) => chunk.sequence)).toEqual([0, 1, 2]);
    expect(plan.sha256).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(plan.commands.join("\n")).not.toContain(":CLEAR");
    expect(plan.commands.join("\n")).not.toContain(":WRITE");
  });

  test("rejects installed hash mismatch", () => {
    expect(() =>
      verifyInstalledScript({
        expectedHash: "sha256:expected",
        reportedHash: "sha256:actual",
        expectedBytes: 10,
        reportedBytes: 10,
      }),
    ).toThrow("installed script hash mismatch");
  });
});
