
import { describe, expect, it } from "vitest";
import {
  createColumnSchema,
  updateColumnSchema,
} from "@/lib/validation/column";

const validColumn = {
  boardId: "507f1f77bcf86cd799439011",
  name: "Interviewing",
};

describe("createColumnSchema", () => {
  it("accepts valid column data", () => {
    expect(createColumnSchema.safeParse(validColumn).success).toBe(true);
  });

  it("trims column names", () => {
    const result = createColumnSchema.safeParse({
      ...validColumn,
      name: "  Interviewing  ",
    });

    expect(result.success).toBe(true);

    if (result.success) {
      expect(result.data.name).toBe("Interviewing");
    }
  });

  it("rejects an empty column name", () => {
    expect(
      createColumnSchema.safeParse({
        ...validColumn,
        name: "   ",
      }).success
    ).toBe(false);
  });

  it("rejects a missing board ID", () => {
    expect(
      createColumnSchema.safeParse({
        name: "Interviewing",
      }).success
    ).toBe(false);
  });

  it("rejects an invalid board ID", () => {
    expect(
      createColumnSchema.safeParse({
        ...validColumn,
        boardId: "invalid",
      }).success
    ).toBe(false);
  });

  it("rejects unexpected properties", () => {
    expect(
      createColumnSchema.safeParse({
        ...validColumn,
        userId: "another-user",
      }).success
    ).toBe(false);
  });

  it("accepts an optional color", () => {
    expect(
      createColumnSchema.safeParse({
        ...validColumn,
        color: "purple",
      }).success
    ).toBe(true);
  });
});

describe("updateColumnSchema", () => {
  it("accepts a name update", () => {
    expect(
      updateColumnSchema.safeParse({
        name: "Offer",
      }).success
    ).toBe(true);
  });

  it("accepts a color update", () => {
    expect(
      updateColumnSchema.safeParse({
        color: "emerald",
      }).success
    ).toBe(true);
  });

  it("rejects an empty update object", () => {
    expect(updateColumnSchema.safeParse({}).success).toBe(false);
  });

  it("rejects an empty name", () => {
    expect(
      updateColumnSchema.safeParse({
        name: "   ",
      }).success
    ).toBe(false);
  });

  it("rejects unexpected properties", () => {
    expect(
      updateColumnSchema.safeParse({
        name: "Offer",
        boardId: "507f1f77bcf86cd799439011",
      }).success
    ).toBe(false);
  });
});
