import { describe, expect, test } from "bun:test";
import { summarizeReviewTasksForChat } from "./reviewTaskView";

describe("inline review task chat behavior", () => {
  test("keeps newest pending task expanded and collapses older tasks", () => {
    const result = summarizeReviewTasksForChat([
      { id: "old", state: "pending", createdAt: "2026-05-13T12:00:00.000Z" },
      { id: "done", state: "approved", createdAt: "2026-05-13T12:01:00.000Z" },
      { id: "new", state: "pending", createdAt: "2026-05-13T12:02:00.000Z" },
    ]);

    expect(result).toEqual([
      { id: "old", display: "collapsed" },
      { id: "done", display: "collapsed" },
      { id: "new", display: "expanded" },
    ]);
  });
});
