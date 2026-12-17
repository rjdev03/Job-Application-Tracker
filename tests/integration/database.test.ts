import { randomUUID } from "node:crypto";
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";

import connectDB from "@/lib/db";

describe("MongoDB integration", () => {
  beforeAll(async () => {
    await connectDB();
  });

  afterAll(async () => {
    const mongoose = await import("mongoose");
    await mongoose.default.disconnect();
  });

  it("connects to the isolated kanban_test database", async () => {
    const mongoose = await import("mongoose");

    expect(mongoose.default.connection.name).toBe("kanban_test");

    const pingResult = await mongoose.default.connection.db!.command({
      ping: 1,
    });

    expect(pingResult.ok).toBe(1);
  });

  it("can insert, retrieve, and clean up a test document", async () => {
    const mongoose = await import("mongoose");
    const db = mongoose.default.connection.db;

    if (!db) {
      throw new Error("MongoDB connection is not established");
    }

    const collection = db.collection<{
      _id: string;
      purpose: string;
      createdAt: Date;
    }>("integration_test_probes");
    
    const probeId = randomUUID();

    try {
      await collection.insertOne({
        _id: probeId,
        purpose: "integration-test",
        createdAt: new Date(),
      });

      const document = await collection.findOne({ _id: probeId });

      expect(document).not.toBeNull();
      expect(document?.purpose).toBe("integration-test");
    } finally {
      await collection.deleteOne({ _id: probeId });
    }
  });
});
