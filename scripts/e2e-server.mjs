import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const localEnv = parseEnv(readFileSync(".env.local", "utf8"));
const testEnv = parseEnv(readFileSync(".env.test", "utf8"));

const env = {
  ...process.env,
  ...localEnv,
  ...testEnv,
  BETTER_AUTH_URL: "http://127.0.0.1:3100",
};

delete env.NODE_OPTIONS;

if (env.MONGODB_DB_NAME !== "kanban_test") {
  throw new Error("E2E server must use the kanban_test database.");
}

const next = spawn(
  process.execPath,
  [
    "./node_modules/next/dist/bin/next",
    "dev",
    "--hostname",
    "127.0.0.1",
    "--port",
    "3100",
  ],
  {
    env,
    stdio: "inherit",
  }
);

next.on("error", (error) => {
  console.error("Failed to start E2E server:", error);
  process.exitCode = 1;
});

next.on("exit", (code, signal) => {
  process.exitCode = code ?? (signal ? 1 : 0);
});
