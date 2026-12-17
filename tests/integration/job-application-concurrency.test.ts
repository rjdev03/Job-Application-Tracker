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
} from "@/lib/actions/job-applications";

vi.mock("@/lib/auth/auth", () => ({
  getSession: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

describe("Job application concurrency integration", () => {
  let userId: string;
  let boardId: mongoose.Types.ObjectId;
  let sourceColumnId: mongoose.Types.ObjectId;

  beforeEach(async () => {
    await connectDB();

    userId = `concurrency-${randomUUID()}`;

    vi.mocked(getSession).mockReset();
    authenticateAs(userId);

    const board = await Board.create({
      name: "Concurrency Test Board",
      userId,
      columns: [],
    });

    boardId = board._id;

    const column = await Column.create({
      name: "Applied",
      boardId,
      order: 0,
      color: "purple",
      jobApplications: [],
    });

    sourceColumnId = column._id;

    await Board.updateOne(
      { _id: boardId },
      { $push: { columns: sourceColumnId } }
    );
  });

  afterEach(async () => {
    vi.restoreAllMocks();

    const testBoards = await Board.find({ userId })
      .select("_id")
      .lean();

    const testBoardIds = testBoards.map((board) => board._id);

    await JobApplication.deleteMany({ userId });

    await Column.deleteMany({
      boardId: { $in: testBoardIds },
    });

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

  async function createApplication(
    company: string,
    columnId: mongoose.Types.ObjectId = sourceColumnId
  ): Promise<string> {
    const result = await createJobApplication({
      company,
      position: "Software Engineer",
      boardId: boardId.toString(),
      columnId: columnId.toString(),
    });

    if (!("data" in result)) {
      throw new Error(
        `Failed to create ${company}: ${result.error}`
      );
    }

    return String(result.data._id);
  }

  async function createColumn(name: string) {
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

  async function expectValidColumnOrder(
    columnId: mongoose.Types.ObjectId,
    expectedCount: number
  ) {
    const applications = await JobApplication.find({
      userId,
      columnId,
    })
      .sort({ order: 1, _id: 1 })
      .lean();

    expect(applications).toHaveLength(expectedCount);

    const orders = applications.map((application) => application.order);

    // Every application must have a unique order position.
    expect(new Set(orders).size).toBe(expectedCount);

    // Positions must be contiguous in increments of 100.
    expect(orders).toEqual(
      Array.from(
        { length: expectedCount },
        (_, index) => index * 100
      )
    );

    const column = await Column.findById(columnId).lean();

    expect(column).not.toBeNull();

    const applicationIds = applications.map((application) =>
      application._id.toString()
    );

    const columnApplicationIds =
      column?.jobApplications.map((id: mongoose.Types.ObjectId) =>
        id.toString()
      ) ?? [];

    // The column must contain exactly the applications assigned to it.
    expect(columnApplicationIds).toHaveLength(expectedCount);
    expect([...columnApplicationIds].sort()).toEqual(
      [...applicationIds].sort()
    );

    return applications;
  }

  // --------------------------------------------------
  // CONCURRENT CREATE
  // --------------------------------------------------

  it("assigns unique sequential order values during concurrent creation", async () => {
    const companies = [
      "Concurrent Company A",
      "Concurrent Company B",
      "Concurrent Company C",
      "Concurrent Company D",
      "Concurrent Company E",
    ];

    const applicationIds = await Promise.all(
      companies.map((company) => createApplication(company))
    );

    expect(new Set(applicationIds).size).toBe(companies.length);

    await expectValidColumnOrder(
      sourceColumnId,
      companies.length
    );
  });

  // --------------------------------------------------
  // CONCURRENT REORDER
  // --------------------------------------------------

  it("preserves valid ordering during concurrent reorder operations", async () => {
    const firstId = await createApplication("Reorder Company A");
    const secondId = await createApplication("Reorder Company B");
    const thirdId = await createApplication("Reorder Company C");

    const results = await Promise.all([
      updateJobApplication(firstId, {
        order: 2,
      }),
      updateJobApplication(thirdId, {
        order: 0,
      }),
    ]);

    for (const result of results) {
      expect(result).toHaveProperty("data");
    }

    const applications = await expectValidColumnOrder(
      sourceColumnId,
      3
    );

    expect(
      applications.map((application) =>
        application._id.toString()
      ).sort()
    ).toEqual([firstId, secondId, thirdId].sort());
  });

  // --------------------------------------------------
  // CONCURRENT MOVE
  // --------------------------------------------------

  it("preserves source and target ordering during concurrent moves", async () => {
    const firstId = await createApplication("Move Company A");
    const secondId = await createApplication("Move Company B");
    const thirdId = await createApplication("Move Company C");

    const targetColumn = await createColumn("In Progress");

    const existingTargetId = await createApplication(
      "Existing Target Company",
      targetColumn._id
    );

    const results = await Promise.all([
      updateJobApplication(firstId, {
        columnId: targetColumn._id.toString(),
      }),
      updateJobApplication(secondId, {
        columnId: targetColumn._id.toString(),
      }),
    ]);

    for (const result of results) {
      expect(result).toHaveProperty("data");
    }

    // One application should remain in the source column.
    const sourceApplications = await expectValidColumnOrder(
      sourceColumnId,
      1
    );

    expect(sourceApplications[0]?._id.toString()).toBe(thirdId);

    // The target column should contain its original application
    // and both concurrently moved applications.
    const targetApplications = await expectValidColumnOrder(
      targetColumn._id,
      3
    );

    expect(
      targetApplications.map((application) =>
        application._id.toString()
      ).sort()
    ).toEqual(
      [firstId, secondId, existingTargetId].sort()
    );

    // Verify the moved documents reference the target column.
    const movedApplications = await JobApplication.find({
      _id: {
        $in: [firstId, secondId],
      },
      userId,
    }).lean();

    expect(movedApplications).toHaveLength(2);

    for (const application of movedApplications) {
      expect(application.columnId.toString()).toBe(
        targetColumn._id.toString()
      );

      expect(application.boardId.toString()).toBe(
        boardId.toString()
      );
    }
  });
});
