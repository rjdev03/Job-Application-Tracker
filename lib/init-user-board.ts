
import connectDB from "./db";
import { Board, Column } from "./models";

const DEFAULT_COLUMNS = [
  {
    name: "Wish List",
    order: 0,
    color: "cyan",
  },
  {
    name: "Applied",
    order: 1,
    color: "purple",
  },
  {
    name: "Interviewing",
    order: 2,
    color: "emerald",
  },
  {
    name: "Offer",
    order: 3,
    color: "amber",
  },
  {
    name: "Rejected",
    order: 4,
    color: "rose",
  },
];

export async function initializeUserBoard(userId: string) {
  const mongoose = await connectDB();
  const session = await mongoose.startSession();

  try {
    const board = await session.withTransaction(async () => {
      // Return the existing board if initialization has already happened.
      const existingBoard = await Board.findOne({
        userId,
        name: "Job Hunt",
      }).session(session);

      if (existingBoard) {
        return existingBoard;
      }

      // Create the board inside the transaction.
      const [newBoard] = await Board.create(
        [
          {
            name: "Job Hunt",
            userId,
            columns: [],
          },
        ],
        { session }
      );

      // Create all default columns inside the same transaction.
      const columns = await Column.insertMany(
        DEFAULT_COLUMNS.map((column) => ({
          ...column,
          boardId: newBoard._id,
          jobApplications: [],
        })),
        { session }
      );

      // Attach the created column IDs to the board.
      const boardUpdate = await Board.updateOne(
        { _id: newBoard._id, userId },
        {
          $set: {
            columns: columns.map((column) => column._id),
          },
        },
        { session }
      );

      if (boardUpdate.matchedCount !== 1) {
        throw new Error("Failed to initialize user board");
      }

      return Board.findById(newBoard._id).session(session);
    });

    if (!board) {
      throw new Error("User board initialization failed");
    }

    return board;
  } catch (error) {
    // A concurrent initialization may win the unique-index race.
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === 11000
    ) {
      const existingBoard = await Board.findOne({
        userId,
        name: "Job Hunt",
      });

      if (existingBoard) {
        return existingBoard;
      }
    }

    throw error;
  } finally {
    await session.endSession();
  }
}
