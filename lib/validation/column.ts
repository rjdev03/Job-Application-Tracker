import { z } from "zod";
import { objectIdSchema } from "./job-application";

export const createColumnSchema = z
  .object({
    boardId: objectIdSchema,
    name: z.string().trim().min(1, "Column name is required").max(60),
    color: z.string().trim().min(1).max(40).optional(),
  })
  .strict();

export const updateColumnSchema = z
  .object({
    name: z.string().trim().min(1, "Column name is required").max(60).optional(),
    color: z.string().trim().min(1).max(40).optional(),
  })
  .strict()
  .refine((updates) => Object.keys(updates).length > 0, {
    message: "At least one update field is required",
  });

export type CreateColumnInput = z.infer<typeof createColumnSchema>;
export type UpdateColumnInput = z.infer<typeof updateColumnSchema>;
