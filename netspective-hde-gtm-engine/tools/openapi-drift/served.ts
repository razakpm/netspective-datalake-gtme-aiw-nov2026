import { buildHttpApp, buildServices, openDatabase } from "../../apps/api/src/app.js";
import { loadConfig } from "../../apps/api/src/config/index.js";
import { createLogger } from "../../apps/api/src/logging/logger.js";
import type { Operation } from "./drift.js";

/** Build the real API (fake providers, in-memory database) and record every route it registers. */
export async function servedOperations(): Promise<Operation[]> {
  const config = loadConfig({
    NODE_ENV: "test",
    DATABASE_URL: "postgres://gtm:drift-check@localhost:5432/gtm",
  });
  const db = openDatabase(":memory:");
  const services = buildServices(config, db);
  const ops: Operation[] = [];
  const app = await buildHttpApp(config, createLogger({ level: "silent" }), services, {
    onRoute: (method, path) => ops.push({ method, path }),
  });
  await app.ready();
  await app.close();
  db.close();
  return ops;
}
