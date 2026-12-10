import { migrate, SqliteDatabase } from "@gtm/db";
import { afterEach, describe, expect, it } from "vitest";
import { readiness, registerHealthRoutes } from "../../src/http/health.js";
import { Contract } from "../../test-support/openapi-contract.js";
import { buildIdentityFixture, type IdentityFixture } from "../../test-support/identity-fixture.js";
import { buildTestServer } from "../helpers.js";

// Task T127, spec FR-044, SC-009: liveness and readiness answer without sign-in, conform to
// health.openapi.yaml, name failing checks only, and answer within a second even when a check hangs.
const contract = new Contract("health.openapi.yaml");

let fx: IdentityFixture | undefined;
afterEach(async () => {
  await fx?.app.close();
  fx = undefined;
});

const conforms = (
  path: string,
  res: { statusCode: number; headers: Record<string, unknown>; json(): unknown },
) =>
  expect(
    contract.check(path, "get", res.statusCode, String(res.headers["content-type"]), res.json()),
  ).toEqual([]);

describe("health and readiness", () => {
  it("answers live and ready without a token, and conforms", async () => {
    fx = await buildIdentityFixture();
    const live = await fx.app.inject({ method: "GET", url: "/health/live" });
    expect(live.statusCode).toBe(200);
    expect(live.json()).toEqual({ status: "alive" });
    conforms("/health/live", live);

    const started = performance.now();
    const ready = await fx.app.inject({ method: "GET", url: "/health/ready" });
    expect(performance.now() - started).toBeLessThan(1000);
    expect(ready.statusCode).toBe(200);
    conforms("/health/ready", ready);
    expect(ready.json()).toEqual({
      status: "ready",
      checks: [
        { name: "database", status: "ok" },
        { name: "migrations", status: "ok" },
        { name: "job_queue", status: "ok" },
        { name: "identity_provider_keys", status: "ok" },
      ],
    });
  });

  it("returns 503 naming the failing checks when the database is down, revealing nothing else", async () => {
    const db = new SqliteDatabase(":memory:");
    migrate(db);
    db.close();
    const server = await buildTestServer({
      routes: (app) => registerHealthRoutes(app, { db, keysReady: async () => true }),
    });
    const res = await server.app.inject({ method: "GET", url: "/health/ready" });
    expect(res.statusCode).toBe(503);
    conforms("/health/ready", res);
    expect(res.json()).toEqual({
      status: "not_ready",
      checks: [
        { name: "database", status: "failing" },
        { name: "migrations", status: "failing" },
        { name: "job_queue", status: "failing" },
        { name: "identity_provider_keys", status: "ok" },
      ],
    });
    expect(res.body).not.toMatch(/sqlite|error|closed|localhost|127\.0\.0\.1|postgres/i);
    await server.app.close();
  });

  it("reports pending migrations and a key set that cannot be fetched in time", async () => {
    const db = new SqliteDatabase(":memory:");
    db.raw.exec("CREATE TABLE job (state TEXT)");
    const started = performance.now();
    const result = await readiness({
      db,
      keysReady: () => new Promise<boolean>(() => undefined),
      timeoutMs: 200,
    });
    expect(performance.now() - started).toBeLessThan(1000);
    expect(result).toEqual({
      status: "not_ready",
      checks: [
        { name: "database", status: "ok" },
        { name: "migrations", status: "failing" },
        { name: "job_queue", status: "ok" },
        { name: "identity_provider_keys", status: "failing" },
      ],
    });
    db.close();
  });
});
