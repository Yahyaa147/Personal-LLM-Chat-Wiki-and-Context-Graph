import { isTauriRuntime } from "./environment";
import { MemoryContextGraphRepository } from "./db/memoryRepository";
import { SqliteContextGraphRepository } from "./db/sqliteRepository";
import type { DatabaseLike, TransactionStatementInput } from "./db/types";
import { AppService, type AppStorage } from "./services/appService";
import { RechunkMigrationService } from "./services/rechunkMigrationService";

export type { AppStorage };

export async function createAppStorage(): Promise<AppStorage> {
  const repository = isTauriRuntime()
    ? await createSqliteRepository()
    : new MemoryContextGraphRepository("context-graph-browser-store-v2");

  await repository.initialize();
  await new RechunkMigrationService(repository).migrateIfNeeded();
  return new AppService(repository);
}

async function createSqliteRepository(): Promise<SqliteContextGraphRepository> {
  const [{ default: Database }, { invoke }] = await Promise.all([
    import("@tauri-apps/plugin-sql"),
    import("@tauri-apps/api/core")
  ]);
  const db = await Database.load("sqlite:context_graph.sqlite");

  const database: DatabaseLike = {
    execute: (query, bindValues) => db.execute(query, bindValues),
    select: <T>(query: string, bindValues?: unknown[]) => db.select<T[]>(query, bindValues),
    executeTransaction: (statements) =>
      invoke("execute_sqlite_transaction", {
        db: db.path,
        statements: statements.map(toTauriTransactionStatement)
      })
  };

  return new SqliteContextGraphRepository(database);
}

function toTauriTransactionStatement(statement: TransactionStatementInput): {
  query: string;
  values: unknown[];
} {
  return {
    query: statement.query,
    values: statement.bindValues
  };
}
