import mongoose from "mongoose";
import { Column } from "@/lib/models";

export async function lockColumnOrder(
  columnId: mongoose.Types.ObjectId | string,
  boardId: mongoose.Types.ObjectId | string,
  session: mongoose.ClientSession
): Promise<boolean> {
  const result = await Column.findOneAndUpdate(
    {
      _id: columnId,
      boardId,
    },
    {
      $inc: {
        orderVersion: 1,
      },
    },
    {
      session,
      returnDocument: "after",
    }
  );

  return result !== null;
}
