const databaseName = process.env.MONGODB_DB_NAME ?? "kanban";

if (process.env.NODE_ENV === "test" && databaseName !== "kanban_test") {
  throw new Error(
    'Integration tests must use MONGODB_DB_NAME="kanban_test". Refusing database connection.'
  );
}

export const MONGODB_DB_NAME = databaseName;
