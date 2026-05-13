import { z } from "zod";

export const ObjectiveStateSchema = z.enum([
  "draft",
  "awaiting_approval",
  "active",
  "holding",
  "rejected",
  "succeeded",
  "failed",
  "aborted",
  "stale_hold",
]);

export type ObjectiveState = z.infer<typeof ObjectiveStateSchema>;
