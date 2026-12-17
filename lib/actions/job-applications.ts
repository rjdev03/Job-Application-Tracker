"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "../auth/auth";
import connectDB from "../db";
import { Board, Column, JobApplication } from "../models";
import { lockColumnOrder } from "./column-order-lock";
import {
  createJobApplicationSchema,
  updateJobApplicationSchema,
  objectIdSchema,
  type CreateJobApplicationInput,
  type UpdateJobApplicationInput,
} from "@/lib/validation/job-application";

export async function createJobApplication(data: CreateJobApplicationInput) {
  const parsed = createJobApplicationSchema.safeParse(data);

  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "Invalid job application data",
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
        const {
          company,
          position,
          location,
          notes,
          salary,
          jobUrl,
          columnId,
          boardId,
          tags,
          description,
        } = validatedData;

        const board = await Board.findOne({
          _id: boardId,
          userId: session.user.id,
        }).session(dbSession);

        if (!board) {
          return { error: "Board not found or access denied" };
        }

        const column = await Column.findOne({
          _id: columnId,
          boardId,
        }).session(dbSession);

        if (!column) {
          return { error: "Column not found" };
        }

        // Serialize ordering operations for this column.
        const locked = await lockColumnOrder(
          columnId,
          boardId,
          dbSession
        );

        if (!locked) {
          throw new Error("Failed to lock column ordering");
        }

        const maxOrderJob = await JobApplication.findOne({
          columnId,
          boardId,
          userId: session.user.id,
        })
          .sort({ order: -1 })
          .select("order")
          .session(dbSession)
          .lean<{ order: number }>();

        const nextOrder = maxOrderJob
          ? maxOrderJob.order + 100
          : 0;

        const [jobApplication] = await JobApplication.create(
          [
            {
              company,
              position,
              location,
              notes,
              salary,
              jobUrl,
              columnId,
              boardId,
              userId: session.user.id,
              tags: tags || [],
              description,
              status: "applied",
              order: nextOrder,
            },
          ],
          { session: dbSession }
        );

        const columnUpdate = await Column.updateOne(
          {
            _id: columnId,
            boardId,
          },
          {
            $addToSet: {
              jobApplications: jobApplication._id,
            },
          },
          { session: dbSession }
        );

        if (columnUpdate.matchedCount !== 1) {
          throw new Error("Failed to update column");
        }

        return {
          data: JSON.parse(JSON.stringify(jobApplication)),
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
    console.error("Failed to create job application:", error);
    return { error: "Failed to create application" };
  }
}

export async function updateJobApplication(
  id: string,
  updates: UpdateJobApplicationInput
) {
  const parsedId = objectIdSchema.safeParse(id);

  if (!parsedId.success) {
    return { error: "Invalid job application ID" };
  }

  const parsedUpdates = updateJobApplicationSchema.safeParse(updates);

  if (!parsedUpdates.success) {
    return {
      error: parsedUpdates.error.issues[0]?.message ?? "Invalid update data",
    };
  }

  const validatedId = parsedId.data;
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
        const jobApplication = await JobApplication.findOne({
          _id: validatedId,
          userId: session.user.id,
        }).session(dbSession);

        if (!jobApplication) {
          return {
            error: "Job application not found or access denied",
          };
        }

        const { columnId, order, ...rawFields } = validatedUpdates;

        const allowedUpdates: Record<string, unknown> = {
          ...rawFields,
        };

        const currentColumnId = jobApplication.columnId.toString();
        const newColumnId = columnId?.toString();

        const isMovingToDifferentColumn =
          newColumnId !== undefined &&
          newColumnId !== currentColumnId;

        if (isMovingToDifferentColumn && newColumnId) {
          const targetColumn = await Column.findById(newColumnId)
            .session(dbSession);

          if (!targetColumn) {
            return { error: "Target column not found" };
          }

          const targetBoard = await Board.findOne({
            _id: targetColumn.boardId,
            userId: session.user.id,
          }).session(dbSession);

          if (!targetBoard) {
            return { error: "Access denied to target column" };
          }

          // Lock both columns in a deterministic order to reduce
          // the possibility of deadlocks between opposite-direction moves.
          const columnsToLock = [
            {
              columnId: jobApplication.columnId,
              boardId: jobApplication.boardId,
            },
            {
              columnId: targetColumn._id,
              boardId: targetColumn.boardId,
            },
          ].sort((a, b) =>
            a.columnId.toString().localeCompare(b.columnId.toString())
          );

          for (const column of columnsToLock) {
            const locked = await lockColumnOrder(
              column.columnId,
              column.boardId,
              dbSession
            );

            if (!locked) {
              throw new Error("Failed to lock column ordering");
            }
          }

          // Read the target ordering only after acquiring its lock.
          const jobsInTargetColumn = await JobApplication.find({
            columnId: newColumnId,
            boardId: targetColumn.boardId,
            userId: session.user.id,
          })
            .sort({ order: 1, _id: 1 })
            .session(dbSession)
            .lean();

          const targetPosition =
            order === undefined
              ? jobsInTargetColumn.length
              : Math.max(
                  0,
                  Math.min(order, jobsInTargetColumn.length)
                );

          jobsInTargetColumn.splice(targetPosition, 0, {
            _id: jobApplication._id,
            order: 0,
          } as (typeof jobsInTargetColumn)[number]);

          const targetBulkOps = jobsInTargetColumn.map(
            (job, index) => ({
              updateOne: {
                filter: {
                  _id: job._id,
                  userId: session.user.id,
                },
                update: {
                  $set: { order: index * 100 },
                },
              },
            })
          );

          if (targetBulkOps.length > 0) {
            await JobApplication.bulkWrite(targetBulkOps, {
              session: dbSession,
            });
          }

          const oldColumnUpdate = await Column.updateOne(
            {
              _id: jobApplication.columnId,
              boardId: jobApplication.boardId,
            },
            {
              $pull: { jobApplications: jobApplication._id },
            },
            { session: dbSession }
          );

          if (oldColumnUpdate.matchedCount !== 1) {
            throw new Error("Failed to update previous column");
          }

          const targetColumnUpdate = await Column.updateOne(
            {
              _id: targetColumn._id,
              boardId: targetColumn.boardId,
            },
            {
              $addToSet: { jobApplications: jobApplication._id },
            },
            { session: dbSession }
          );

          if (targetColumnUpdate.matchedCount !== 1) {
            throw new Error("Failed to update target column");
          }

          allowedUpdates.columnId = targetColumn._id;
          allowedUpdates.boardId = targetColumn.boardId;
          allowedUpdates.order = targetPosition * 100;

          // Update the moved application before reading the source
          // column so it is excluded from the remaining applications.
          const updated = await JobApplication.findOneAndUpdate(
            {
              _id: validatedId,
              userId: session.user.id,
            },
            {
              $set: allowedUpdates,
            },
            {
              returnDocument: "after",
              runValidators: true,
              session: dbSession,
            }
          );

          if (!updated) {
            throw new Error("Failed to update job application");
          }

          // Compact the source column after removing the application.
          const remainingSourceJobs = await JobApplication.find({
            columnId: currentColumnId,
            boardId: jobApplication.boardId,
            userId: session.user.id,
          })
            .sort({ order: 1, _id: 1 })
            .session(dbSession)
            .lean();

          const sourceBulkOps = remainingSourceJobs.map(
            (job, index) => ({
              updateOne: {
                filter: {
                  _id: job._id,
                  userId: session.user.id,
                },
                update: {
                  $set: { order: index * 100 },
                },
              },
            })
          );

          if (sourceBulkOps.length > 0) {
            await JobApplication.bulkWrite(sourceBulkOps, {
              session: dbSession,
            });
          }

          return {
            data: JSON.parse(JSON.stringify(updated)),
          };
        }

        if (order !== undefined) {
          // Reordering within the same column also requires a lock.
          const locked = await lockColumnOrder(
            jobApplication.columnId,
            jobApplication.boardId,
            dbSession
          );

          if (!locked) {
            throw new Error("Failed to lock column ordering");
          }

          const jobsInCurrentColumn = await JobApplication.find({
            columnId: currentColumnId,
            boardId: jobApplication.boardId,
            userId: session.user.id,
          })
            .sort({ order: 1, _id: 1 })
            .session(dbSession)
            .lean();

          const currentPosition = jobsInCurrentColumn.findIndex(
            (job) => job._id.toString() === validatedId
          );

          if (currentPosition === -1) {
            throw new Error("Application missing from its column");
          }

          const [currentJob] = jobsInCurrentColumn.splice(
            currentPosition,
            1
          );

          const targetPosition = Math.max(
            0,
            Math.min(order, jobsInCurrentColumn.length)
          );

          jobsInCurrentColumn.splice(targetPosition, 0, currentJob);

          const reorderBulkOps = jobsInCurrentColumn.map(
            (job, index) => ({
              updateOne: {
                filter: {
                  _id: job._id,
                  userId: session.user.id,
                },
                update: {
                  $set: { order: index * 100 },
                },
              },
            })
          );

          if (reorderBulkOps.length > 0) {
            await JobApplication.bulkWrite(reorderBulkOps, {
              session: dbSession,
            });
          }

          allowedUpdates.order = targetPosition * 100;
        }

        const updated = await JobApplication.findOneAndUpdate(
          {
            _id: validatedId,
            userId: session.user.id,
          },
          {
            $set: allowedUpdates,
          },
          {
            returnDocument: "after",
            runValidators: true,
            session: dbSession,
          }
        );

        if (!updated) {
          throw new Error("Failed to update job application");
        }

        return {
          data: JSON.parse(JSON.stringify(updated)),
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
    console.error("Failed to update job application:", error);
    return { error: "Failed to update application" };
  }
}

export async function deleteJobApplication(id: string) {
  const parsedId = objectIdSchema.safeParse(id);

  if (!parsedId.success) {
    return { error: "Invalid job application ID" };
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
        const jobApplication = await JobApplication.findOne({
          _id: parsedId.data,
          userId: session.user.id,
        }).session(dbSession);

        if (!jobApplication) {
          return {
            error: "Job application not found or access denied",
          };
        }

        const locked = await lockColumnOrder(
          jobApplication.columnId,
          jobApplication.boardId,
          dbSession
        );

        if (!locked) {
          throw new Error("Failed to lock column ordering");
        }

        const deletedJob = await JobApplication.findOneAndDelete(
          {
            _id: parsedId.data,
            userId: session.user.id,
          },
          {
            session: dbSession,
          }
        );

        if (!deletedJob) {
          throw new Error("Failed to delete job application");
        }

        const columnUpdate = await Column.updateOne(
          {
            _id: jobApplication.columnId,
            boardId: jobApplication.boardId,
          },
          {
            $pull: {
              jobApplications: parsedId.data,
            },
          },
          {
            session: dbSession,
          }
        );

        if (columnUpdate.matchedCount !== 1) {
          throw new Error("Failed to update column after deletion");
        }

        // Compact the remaining applications after deletion.
        const remainingJobs = await JobApplication.find({
          columnId: jobApplication.columnId,
          boardId: jobApplication.boardId,
          userId: session.user.id,
        })
          .sort({ order: 1, _id: 1 })
          .session(dbSession)
          .lean();

        const reorderBulkOps = remainingJobs.map(
          (job, index) => ({
            updateOne: {
              filter: {
                _id: job._id,
                userId: session.user.id,
              },
              update: {
                $set: { order: index * 100 },
              },
            },
          })
        );

        if (reorderBulkOps.length > 0) {
          await JobApplication.bulkWrite(reorderBulkOps, {
            session: dbSession,
          });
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
    console.error("Failed to delete job application:", error);
    return { error: "Failed to delete application" };
  }
}
