import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { getSession } from "@/lib/auth/auth";
import connectDB from "@/lib/db";
import { Board, Column, JobApplication } from "@/lib/models";
import {
  createJobApplication,
  updateJobApplication,
  deleteJobApplication,
} from "@/lib/actions/job-applications";

// Prevent Better Auth and Next.js from being initialized.
// MongoDB models and transactions remain real.
vi.mock("@/lib/auth/auth", () => ({
  getSession: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

describe("Job application integration", () => {
  let userId: string;
  let boardId: mongoose.Types.ObjectId;
  let columnId: mongoose.Types.ObjectId;

  beforeEach(async () => {
    await connectDB();

    userId = `integration-${randomUUID()}`;

    vi.mocked(getSession).mockReset();

    // Create a real board for this test user.
    const board = await Board.create({
      name: "Integration Test Board",
      userId,
      columns: [],
    });

    boardId = board._id;

    // Create a real column belonging to that board.
    const column = await Column.create({
      name: "Applied",
      boardId,
      order: 0,
      color: "purple",
      jobApplications: [],
    });

    columnId = column._id;

    await Board.updateOne(
      { _id: boardId },
      { $push: { columns: columnId } }
    );
  });

  afterEach(async () => {
    vi.restoreAllMocks();

    // Find every board created for this test user.
    const testBoards = await Board.find({ userId })
      .select("_id")
      .lean();

    const testBoardIds = testBoards.map((board) => board._id);

    // Remove applications belonging to this test user.
    await JobApplication.deleteMany({ userId });

    // Remove columns belonging to this user's test boards.
    await Column.deleteMany({
      boardId: { $in: testBoardIds },
    });

    // Remove the test user's boards.
    await Board.deleteMany({ userId });
  });

  afterAll(async () => {
    await mongoose.disconnect();
  });

  function authenticateAs(id: string) {
    vi.mocked(getSession).mockResolvedValue({
      user: { id },
    } as unknown as Awaited<ReturnType<typeof getSession>>);
  }

  async function createTestApplication(company: string) {
    const result = await createJobApplication({
      company,
      position: "Software Engineer",
      boardId: boardId.toString(),
      columnId: columnId.toString(),
    });

    if (!("data" in result)) {
      throw new Error(
        `Failed to create test application: ${result.error}`
      );
    }

    return String(result.data._id);
  }

  async function createTestColumn(name: string) {
    const column = await Column.create({
      name,
      boardId,
      order: 1,
      color: "blue",
      jobApplications: [],
    });

    await Board.updateOne(
      { _id: boardId, userId },
      { $addToSet: { columns: column._id } }
    );

    return column;
  }

  // --------------------------------------------------
  // CREATE
  // --------------------------------------------------

  it("creates a job application and updates its column reference", async () => {
    authenticateAs(userId);

    const result = await createJobApplication({
      company: "Acme Technologies",
      position: "Software Engineer",
      location: "Remote",
      boardId: boardId.toString(),
      columnId: columnId.toString(),
      tags: ["TypeScript", "React"],
    });

    expect(result).toHaveProperty("data");

    if (!("data" in result)) {
      throw new Error("Expected job application creation to succeed");
    }

    const savedApplication = await JobApplication.findOne({
      _id: result.data._id,
      userId,
    }).lean();

    expect(savedApplication).not.toBeNull();
    expect(savedApplication?.company).toBe("Acme Technologies");
    expect(savedApplication?.position).toBe("Software Engineer");
    expect(savedApplication?.boardId.toString()).toBe(boardId.toString());
    expect(savedApplication?.columnId.toString()).toBe(columnId.toString());
    expect(savedApplication?.order).toBe(0);
    expect(savedApplication?.status).toBe("applied");

    const savedColumn = await Column.findById(columnId).lean();

    expect(
      savedColumn?.jobApplications.map(
        (id: mongoose.Types.ObjectId) => id.toString()
      )
    ).toContain(result.data._id);
  });

  it("rejects unauthenticated users", async () => {
    vi.mocked(getSession).mockResolvedValue(null);

    const result = await createJobApplication({
      company: "Unauthorized Company",
      position: "Developer",
      boardId: boardId.toString(),
      columnId: columnId.toString(),
    });

    expect(result).toEqual({ error: "Unauthorized" });

    expect(
      await JobApplication.countDocuments({ userId })
    ).toBe(0);
  });

  it("prevents users from creating applications on another user's board", async () => {
    authenticateAs(userId);

    const foreignBoard = await Board.create({
      name: "Foreign Board",
      userId: `another-user-${randomUUID()}`,
      columns: [],
    });

    const result = await createJobApplication({
      company: "Unauthorized Company",
      position: "Developer",
      boardId: foreignBoard._id.toString(),
      columnId: columnId.toString(),
    });

    expect(result).toEqual({
      error: "Board not found or access denied",
    });

    expect(
      await JobApplication.countDocuments({ userId })
    ).toBe(0);

    await Board.deleteOne({ _id: foreignBoard._id });
  });

  it("rejects a column that does not belong to the supplied board", async () => {
    authenticateAs(userId);

    const anotherBoard = await Board.create({
      name: "Another Test Board",
      userId,
      columns: [],
    });

    const foreignColumn = await Column.create({
      name: "Foreign Column",
      boardId: anotherBoard._id,
      order: 0,
      jobApplications: [],
    });

    const result = await createJobApplication({
      company: "Invalid Column Company",
      position: "Developer",
      boardId: boardId.toString(),
      columnId: foreignColumn._id.toString(),
    });

    expect(result).toEqual({ error: "Column not found" });

    expect(
      await JobApplication.countDocuments({ userId })
    ).toBe(0);

    await Column.deleteOne({ _id: foreignColumn._id });
    await Board.deleteOne({ _id: anotherBoard._id });
  });

  it("rolls back application creation when the column update fails", async () => {
    authenticateAs(userId);

    vi.spyOn(console, "error").mockImplementation(() => {});

    // Simulate a failed column update after the application
    // has been created inside the transaction.
    vi.spyOn(Column, "updateOne").mockResolvedValue({
      matchedCount: 0,
    } as never);

    const result = await createJobApplication({
      company: "Rollback Technologies",
      position: "Backend Engineer",
      boardId: boardId.toString(),
      columnId: columnId.toString(),
    });

    expect(result).toEqual({
      error: "Failed to create application",
    });

    // The transaction must have rolled back the inserted application.
    expect(
      await JobApplication.countDocuments({
        userId,
        company: "Rollback Technologies",
      })
    ).toBe(0);
  });

  // --------------------------------------------------
  // UPDATE
  // --------------------------------------------------

  it("updates application fields without changing column membership", async () => {
    authenticateAs(userId);

    const applicationId = await createTestApplication("Original Company");

    const result = await updateJobApplication(applicationId, {
      company: "Updated Company",
      position: "Senior Software Engineer",
    });

    expect(result).toHaveProperty("data");

    const savedApplication = await JobApplication.findById(
      applicationId
    ).lean();

    expect(savedApplication?.company).toBe("Updated Company");
    expect(savedApplication?.position).toBe("Senior Software Engineer");
    expect(savedApplication?.columnId.toString()).toBe(
      columnId.toString()
    );

    const savedColumn = await Column.findById(columnId).lean();

    expect(
      savedColumn?.jobApplications.map(
        (id: mongoose.Types.ObjectId) => id.toString()
      )
    ).toContain(applicationId);
  });

  it("moves an application between columns and updates both references", async () => {
    authenticateAs(userId);

    const applicationId = await createTestApplication("Move Technologies");
    const targetColumn = await createTestColumn("In Progress");

    const result = await updateJobApplication(applicationId, {
      columnId: targetColumn._id.toString(),
    });

    expect(result).toHaveProperty("data");

    const savedApplication = await JobApplication.findById(
      applicationId
    ).lean();

    expect(savedApplication?.columnId.toString()).toBe(
      targetColumn._id.toString()
    );
    expect(savedApplication?.boardId.toString()).toBe(
      boardId.toString()
    );

    const oldColumn = await Column.findById(columnId).lean();
    const newColumn = await Column.findById(targetColumn._id).lean();

    expect(
      oldColumn?.jobApplications.map(
        (id: mongoose.Types.ObjectId) => id.toString()
      )
    ).not.toContain(applicationId);

    expect(
      newColumn?.jobApplications.map(
        (id: mongoose.Types.ObjectId) => id.toString()
      )
    ).toContain(applicationId);
  });

  it("reorders applications within the same column", async () => {
    authenticateAs(userId);

    const firstId = await createTestApplication("First Company");
    const secondId = await createTestApplication("Second Company");

    const result = await updateJobApplication(firstId, {
      order: 1,
    });

    expect(result).toHaveProperty("data");

    const applications = await JobApplication.find({
      columnId,
      userId,
    })
      .sort({ order: 1, _id: 1 })
      .lean();

    expect(
      applications.map((application) => application._id.toString())
    ).toEqual([secondId, firstId]);

    expect(applications[0]?.order).toBe(0);
    expect(applications[1]?.order).toBe(100);
  });

  it("rolls back a move when updating the source column reference fails", async () => {
    authenticateAs(userId);

    vi.spyOn(console, "error").mockImplementation(() => {});

    const applicationId = await createTestApplication("Rollback Move");
    const targetColumn = await createTestColumn("Target Column");

    // An existing target application ensures that the move operation
    // has an order to adjust before the simulated failure.
    const targetApplicationId = await createJobApplication({
      company: "Existing Target Application",
      position: "Backend Engineer",
      boardId: boardId.toString(),
      columnId: targetColumn._id.toString(),
    });

    if (!("data" in targetApplicationId)) {
      throw new Error("Failed to create target application");
    }

    const existingTargetId = String(targetApplicationId.data._id);

    const targetOrderBefore = await JobApplication.findById(
      existingTargetId
    ).select("order").lean();

    const sourceColumnBefore = await Column.findById(columnId).lean();
    const targetColumnBefore = await Column.findById(
      targetColumn._id
    ).lean();

    // The move operation must fail when updating a column reference.
    // The preceding application/order changes must be rolled back too.
    vi.spyOn(Column, "updateOne").mockResolvedValue({
      matchedCount: 0,
    } as never);

    const result = await updateJobApplication(applicationId, {
      columnId: targetColumn._id.toString(),
    });

    expect(result).toEqual({
      error: "Failed to update application",
    });

    const savedApplication = await JobApplication.findById(
      applicationId
    ).lean();

    const savedTargetApplication = await JobApplication.findById(
      existingTargetId
    ).lean();

    const sourceColumnAfter = await Column.findById(columnId).lean();
    const targetColumnAfter = await Column.findById(
      targetColumn._id
    ).lean();

    // The application must remain in its original column.
    expect(savedApplication?.columnId.toString()).toBe(
      columnId.toString()
    );

    // The target application's order must not have been changed.
    expect(savedTargetApplication?.order).toBe(targetOrderBefore?.order);

    // Both column membership arrays must remain unchanged.
    expect(
      sourceColumnAfter?.jobApplications.map((id: mongoose.Types.ObjectId) => id.toString())
    ).toEqual(
      sourceColumnBefore?.jobApplications.map((id: mongoose.Types.ObjectId) => id.toString())
    );

    expect(
      targetColumnAfter?.jobApplications.map((id: mongoose.Types.ObjectId) => id.toString())
    ).toEqual(
      targetColumnBefore?.jobApplications.map((id: mongoose.Types.ObjectId) => id.toString())
    );
  });

  it("prevents another user from moving an application into their column", async () => {
    authenticateAs(userId);

    const applicationId = await createTestApplication("Protected Company");

    const foreignUserId = `another-user-${randomUUID()}`;

    const foreignBoard = await Board.create({
      name: "Foreign Board",
      userId: foreignUserId,
      columns: [],
    });

    const foreignColumn = await Column.create({
      name: "Foreign Column",
      boardId: foreignBoard._id,
      order: 0,
      jobApplications: [],
    });

    authenticateAs(userId);

    const result = await updateJobApplication(applicationId, {
      columnId: foreignColumn._id.toString(),
    });

    expect(result).toEqual({
      error: "Access denied to target column",
    });

    const savedApplication = await JobApplication.findById(
      applicationId
    ).lean();

    expect(savedApplication?.columnId.toString()).toBe(
      columnId.toString()
    );

    await Column.deleteOne({ _id: foreignColumn._id });
    await Board.deleteOne({ _id: foreignBoard._id });
  });

  // --------------------------------------------------
  // DELETE
  // --------------------------------------------------

  it("deletes an application and removes its column reference", async () => {
    authenticateAs(userId);

    const applicationId = await createTestApplication("Delete Technologies");

    const result = await deleteJobApplication(applicationId);

    expect(result).toEqual({ success: true });

    const deletedApplication = await JobApplication.findById(applicationId);

    expect(deletedApplication).toBeNull();

    const savedColumn = await Column.findById(columnId).lean();

    expect(
      savedColumn?.jobApplications.map(
        (id: mongoose.Types.ObjectId) => id.toString()
      )
    ).not.toContain(applicationId);
  });

  it("rolls back application deletion when the column update fails", async () => {
    authenticateAs(userId);

    vi.spyOn(console, "error").mockImplementation(() => {});

    const applicationId = await createTestApplication("Rollback Delete");

    // Simulate failure when removing the application reference.
    vi.spyOn(Column, "updateOne").mockResolvedValue({
      matchedCount: 0,
    } as never);

    const result = await deleteJobApplication(applicationId);

    expect(result).toEqual({
      error: "Failed to delete application",
    });

    // The deletion must be rolled back.
    const savedApplication = await JobApplication.findById(
      applicationId
    ).lean();

    expect(savedApplication).not.toBeNull();
    expect(savedApplication?.company).toBe("Rollback Delete");

    // The column must still contain the application's reference.
    const savedColumn = await Column.findById(columnId).lean();

    expect(
      savedColumn?.jobApplications.map(
        (id: mongoose.Types.ObjectId) => id.toString()
      )
    ).toContain(applicationId);
  });

  it("prevents another user from updating or deleting an application", async () => {
    authenticateAs(userId);

    const applicationId = await createTestApplication("Protected Company");

    authenticateAs(`another-user-${randomUUID()}`);

    const updateResult = await updateJobApplication(applicationId, {
      company: "Unauthorized Modification",
    });

    expect(updateResult).toEqual({
      error: "Job application not found or access denied",
    });

    const deleteResult = await deleteJobApplication(applicationId);

    expect(deleteResult).toEqual({
      error: "Job application not found or access denied",
    });

    const savedApplication = await JobApplication.findById(
      applicationId
    );

    expect(savedApplication).not.toBeNull();
    expect(savedApplication?.company).toBe("Protected Company");
  });
});
