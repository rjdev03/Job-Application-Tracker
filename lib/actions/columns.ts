"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "../auth/auth";
import connectDB from "../db";
import { Board, Column, JobApplication } from "../models";
import {
  createColumnSchema,
  updateColumnSchema,
  type CreateColumnInput,
  type UpdateColumnInput,
} from "@/lib/validation/column";
import { objectIdSchema } from "@/lib/validation/job-application";

export async function createColumn(data: CreateColumnInput) {
  const parsed = createColumnSchema.safeParse(data);

  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "Invalid column data",
    };
  }

  const validatedData = parsed.data;

  try {
    const session = await getSession();

    if (!session?.user) {
      return { error: "Unauthorized" };
    }

    const mongoose = await connectDB();
    const dbSession = await mongoose.startSession();

    try {
      const result = await dbSession.withTransaction(async () => {
        const { boardId, name, color = "cyan" } = validatedData;

        // Verify that the current user owns the board.
        const board = await Board.findOne({
          _id: boardId,
          userId: session.user.id,
        }).session(dbSession);

        if (!board) {
          return { error: "Board not found or access denied" };
        }

        // Determine the next column order.
        const lastColumn = await Column.findOne({ boardId })
          .sort({ order: -1 })
          .select("order")
          .session(dbSession)
          .lean<{ order: number }>();

        const nextOrder = lastColumn ? lastColumn.order + 1 : 0;

        // Create the column.
        const [column] = await Column.create(
          [
            {
              name,
              boardId,
              order: nextOrder,
              color,
              jobApplications: [],
            },
          ],
          { session: dbSession }
        );

        // Add the column reference to its board.
        const boardUpdate = await Board.updateOne(
          {
            _id: boardId,
            userId: session.user.id,
          },
          {
            $addToSet: { columns: column._id },
          },
          { session: dbSession }
        );

        if (boardUpdate.matchedCount !== 1) {
          throw new Error("Failed to update board");
        }

        return {
          data: JSON.parse(JSON.stringify(column)),
        };
      });

      if (!result) {
        return { error: "Transaction failed" };
      }

      if ("error" in result) {
        return result;
      }

      revalidatePath("/dashboard");

      return result;
    } finally {
      await dbSession.endSession();
    }
  } catch (error) {
    console.error("Failed to create column:", error);
    return { error: "Failed to create column" };
  }
}

export async function updateColumn(
  columnId: string,
  boardId: string,
  updates: UpdateColumnInput
) {
  const parsedColumnId = objectIdSchema.safeParse(columnId);
  const parsedBoardId = objectIdSchema.safeParse(boardId);

  if (!parsedColumnId.success || !parsedBoardId.success) {
    return { error: "Invalid column or board ID" };
  }

  const parsedUpdates = updateColumnSchema.safeParse(updates);

  if (!parsedUpdates.success) {
    return {
      error: parsedUpdates.error.issues[0]?.message ?? "Invalid column update",
    };
  }

  const validatedUpdates = parsedUpdates.data;

  try {
    const session = await getSession();

    if (!session?.user) {
      return { error: "Unauthorized" };
    }

    const mongoose = await connectDB();
    const dbSession = await mongoose.startSession();

    try {
      const result = await dbSession.withTransaction(async () => {
        // Verify that the board belongs to the current user.
        const board = await Board.findOne({
          _id: parsedBoardId.data,
          userId: session.user.id,
        }).session(dbSession);

        if (!board) {
          return { error: "Board not found or access denied" };
        }

        // Update only a column belonging to this board.
        const updatedColumn = await Column.findOneAndUpdate(
          {
            _id: parsedColumnId.data,
            boardId: parsedBoardId.data,
          },
          {
            $set: validatedUpdates,
          },
          {
            new: true,
            runValidators: true,
            session: dbSession,
          }
        );

        if (!updatedColumn) {
          return { error: "Column not found" };
        }

        return {
          data: JSON.parse(JSON.stringify(updatedColumn)),
        };
      });

      if (!result) {
        return { error: "Transaction failed" };
      }

      if ("error" in result) {
        return result;
      }

      revalidatePath("/dashboard");

      return result;
    } finally {
      await dbSession.endSession();
    }
  } catch (error) {
    console.error("Failed to update column:", error);
    return { error: "Failed to update column" };
  }
}

export async function deleteColumn(columnId: string, boardId: string) {
  const parsedColumnId = objectIdSchema.safeParse(columnId);
  const parsedBoardId = objectIdSchema.safeParse(boardId);

  if (!parsedColumnId.success || !parsedBoardId.success) {
    return { error: "Invalid column or board ID" };
  }

  try {
    const session = await getSession();

    if (!session?.user) {
      return { error: "Unauthorized" };
    }

    const mongoose = await connectDB();
    const dbSession = await mongoose.startSession();

    try {
      const result = await dbSession.withTransaction(async () => {
        const validatedColumnId = parsedColumnId.data;
        const validatedBoardId = parsedBoardId.data;

        // Verify that the board belongs to the current user.
        const board = await Board.findOne({
          _id: validatedBoardId,
          userId: session.user.id,
        }).session(dbSession);

        if (!board) {
          return { error: "Board not found or access denied" };
        }

        // Verify that the column belongs to this board.
        const column = await Column.findOne({
          _id: validatedColumnId,
          boardId: validatedBoardId,
        }).session(dbSession);

        if (!column) {
          return { error: "Column not found or access denied" };
        }

         // Find every application referencing this column.
        const applications = await JobApplication.find({
          columnId: validatedColumnId,
        })
        .select("_id userId boardId")
        .session(dbSession)
        .lean();

        // Ensure every application belongs to the authenticated user and board.
        const hasInvalidApplication = applications.some(
          (application) =>
            application.userId !== session.user.id ||
          String(application.boardId) !== String(validatedBoardId)
        );

        if (hasInvalidApplication) {
          throw new Error(
            "Column contains applications with inconsistent ownership or board references"
          );
        }

        // Delete all verified applications.
        await JobApplication.deleteMany(
          {
            columnId: validatedColumnId,
            userId: session.user.id,
            boardId: validatedBoardId,
          },
          { session: dbSession }
        );

        // Delete the column itself.
        const columnDeletion = await Column.deleteOne(
          {
            _id: validatedColumnId,
            boardId: validatedBoardId,
          },
          { session: dbSession }
        );

        if (columnDeletion.deletedCount !== 1) {
          throw new Error("Failed to delete column");
        }

        // Remove the column reference from the board.
        const boardUpdate = await Board.updateOne(
          {
            _id: validatedBoardId,
            userId: session.user.id,
          },
          {
            $pull: { columns: validatedColumnId },
          },
          { session: dbSession }
        );

        if (boardUpdate.matchedCount !== 1) {
          throw new Error("Failed to update board");
        }

        return { success: true };
      });

      if (!result) {
        return { error: "Transaction failed" };
      }

      if ("error" in result) {
        return result;
      }

      revalidatePath("/dashboard");

      return result;
    } finally {
      await dbSession.endSession();
    }
  } catch (error) {
    console.error("Failed to delete column:", error);
    return { error: "Failed to delete column" };
  }
}
