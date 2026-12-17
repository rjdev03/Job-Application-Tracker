import mongoose, { Schema, Document } from "mongoose";

export interface IBoard extends Document {
  name: string;
  userId: string;
  columns: mongoose.Types.ObjectId[];
  createdAt: Date;
  updatedAt: Date;
}

const BoardSchema = new Schema<IBoard>(
  {
    name: {
      type: String,
      required: true,
    },
    userId: {
      type: String,
      required: true,
    },
    columns: [
      {
        type: Schema.Types.ObjectId,
        ref: "Column",
      },
    ],
  },
  {
    timestamps: true,
  }
);

// Prevent duplicate board names for the same user.
BoardSchema.index(
  { userId: 1, name: 1 },
  {
    unique: true,
    name: "userId_1_name_1",
  }
);

// Support retrieving the user's most recently updated board.
BoardSchema.index(
  { userId: 1, updatedAt: -1 },
  {
    name: "userId_1_updatedAt_-1",
  }
);

export default mongoose.models.Board ||
  mongoose.model<IBoard>("Board", BoardSchema);
