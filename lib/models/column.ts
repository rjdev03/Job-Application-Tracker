
import mongoose, { Schema, Document } from "mongoose";

export interface IColumn extends Document {
  name: string;
  boardId: mongoose.Types.ObjectId;
  order: number;
  orderVersion: number;
  color?: string;
  jobApplications: mongoose.Types.ObjectId[];
  createdAt: Date;
  updatedAt: Date;
}

const ColumnSchema = new Schema<IColumn>(
  {
    name: {
      type: String,
      required: true,
    },
    boardId: {
      type: Schema.Types.ObjectId,
      ref: "Board",
      required: true,
    },
    order: {
      type: Number,
      required: true,
      default: 0,
    },
    orderVersion: {
      type: Number,
      required: true,
      default: 0,
    },
    color: {
      type: String,
      default: "cyan",
    },
    jobApplications: [
      {
        type: Schema.Types.ObjectId,
        ref: "JobApplication",
      },
    ],
  },
  {
    timestamps: true,
  }
);

ColumnSchema.index({ boardId: 1, order: 1 });

export default mongoose.models.Column ||
  mongoose.model<IColumn>("Column", ColumnSchema);
