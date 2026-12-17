
import { describe, expect, it } from "vitest";
import {
  objectIdSchema,
  createJobApplicationSchema,
  updateJobApplicationSchema,
} from "@/lib/validation/job-application";

const validJobApplication = {
  company: "Google",
  position: "Software Engineer",
  columnId: "507f1f77bcf86cd799439011",
  boardId: "507f1f77bcf86cd799439012",
};

describe("objectIdSchema", () => {
  it("accepts a valid MongoDB ObjectId", () => {
    expect(
      objectIdSchema.safeParse("507f1f77bcf86cd799439011").success
    ).toBe(true);
  });

  it("rejects an invalid ObjectId", () => {
    expect(objectIdSchema.safeParse("invalid-id").success).toBe(false);
  });

  it("rejects an ObjectId with an incorrect length", () => {
    expect(objectIdSchema.safeParse("507f1f77bcf86cd79943901").success)
      .toBe(false);
  });
});

describe("createJobApplicationSchema", () => {
  it("accepts valid application data", () => {
    const result = createJobApplicationSchema.safeParse(
      validJobApplication
    );

    expect(result.success).toBe(true);
  });

  it("trims company and position whitespace", () => {
    const result = createJobApplicationSchema.safeParse({
      ...validJobApplication,
      company: "  Google  ",
      position: "  Software Engineer  ",
    });

    expect(result.success).toBe(true);

    if (result.success) {
      expect(result.data.company).toBe("Google");
      expect(result.data.position).toBe("Software Engineer");
    }
  });

  it("rejects a missing company", () => {
    const invalidData = { ...validJobApplication };
    delete (invalidData as Partial<typeof validJobApplication>).company;
    
    expect(createJobApplicationSchema.safeParse(invalidData).success)
    .toBe(false);
  });

  it("rejects an empty company", () => {
    const result = createJobApplicationSchema.safeParse({
      ...validJobApplication,
      company: "   ",
    });

    expect(result.success).toBe(false);
  });

  it("rejects a missing position", () => {
    const invalidData = { ...validJobApplication };
    delete (invalidData as Partial<typeof validJobApplication>).position;
    
    expect(createJobApplicationSchema.safeParse(invalidData).success)
    .toBe(false);
  });

  it("rejects an invalid column ID", () => {
    expect(
      createJobApplicationSchema.safeParse({
        ...validJobApplication,
        columnId: "invalid",
      }).success
    ).toBe(false);
  });

  it("rejects unexpected properties", () => {
    expect(
      createJobApplicationSchema.safeParse({
        ...validJobApplication,
        userId: "another-user",
      }).success
    ).toBe(false);
  });

  it("rejects more than 20 tags", () => {
    expect(
      createJobApplicationSchema.safeParse({
        ...validJobApplication,
        tags: Array.from({ length: 21 }, (_, index) => `tag-${index}`),
      }).success
    ).toBe(false);
  });

  it("accepts optional empty text fields", () => {
    expect(
      createJobApplicationSchema.safeParse({
        ...validJobApplication,
        location: "",
        notes: "   ",
      }).success
    ).toBe(true);
  });
});

describe("updateJobApplicationSchema", () => {
  it("accepts a valid partial update", () => {
    expect(
      updateJobApplicationSchema.safeParse({
        company: "Microsoft",
      }).success
    ).toBe(true);
  });

  it("accepts a valid order update", () => {
    expect(
      updateJobApplicationSchema.safeParse({
        order: 200,
      }).success
    ).toBe(true);
  });

  it("rejects an empty update object", () => {
    expect(updateJobApplicationSchema.safeParse({}).success).toBe(false);
  });

  it("rejects a negative order", () => {
    expect(
      updateJobApplicationSchema.safeParse({
        order: -1,
      }).success
    ).toBe(false);
  });

  it("rejects a decimal order", () => {
    expect(
      updateJobApplicationSchema.safeParse({
        order: 1.5,
      }).success
    ).toBe(false);
  });

  it("rejects unexpected properties", () => {
    expect(
      updateJobApplicationSchema.safeParse({
        userId: "another-user",
      }).success
    ).toBe(false);
  });

  it("rejects an invalid column ID", () => {
    expect(
      updateJobApplicationSchema.safeParse({
        columnId: "invalid",
      }).success
    ).toBe(false);
  });
});
