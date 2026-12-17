import { z } from "zod";

// MongoDB ObjectIds are represented as 24-character hexadecimal strings.
export const objectIdSchema = z
  .string()
  .regex(/^[a-f\d]{24}$/i, "Invalid ID format");

// Optional form fields accept empty strings because HTML forms
// commonly submit "" rather than undefined.
const optionalText = (maxLength: number) =>
  z.string().trim().max(maxLength).optional();

const jobApplicationFields = {
  company: z.string().trim().min(1, "Company is required").max(120),
  position: z.string().trim().min(1, "Position is required").max(120),
  location: optionalText(120),
  notes: optionalText(5000),
  salary: optionalText(120),
  jobUrl: optionalText(2048),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  description: optionalText(5000),
};

export const createJobApplicationSchema = z
  .object({
    ...jobApplicationFields,
    columnId: objectIdSchema,
    boardId: objectIdSchema,
  })
  .strict();

export const updateJobApplicationSchema = z
  .object({
    company: jobApplicationFields.company.optional(),
    position: jobApplicationFields.position.optional(),
    location: jobApplicationFields.location,
    notes: jobApplicationFields.notes,
    salary: jobApplicationFields.salary,
    jobUrl: jobApplicationFields.jobUrl,
    tags: jobApplicationFields.tags,
    description: jobApplicationFields.description,
    columnId: objectIdSchema.optional(),
    order: z.number().int().min(0).optional(),
  })
  .strict()
  .refine((updates) => Object.keys(updates).length > 0, {
    message: "At least one update field is required",
  });

export type CreateJobApplicationInput = z.infer<
  typeof createJobApplicationSchema
>;

export type UpdateJobApplicationInput = z.infer<
  typeof updateJobApplicationSchema
>;
