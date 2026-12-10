import { describe, expect, it } from "vitest";
import { compare, contractOperations, key, loadBaseline, normalise } from "./drift.js";
import { servedOperations } from "./served.js";

// Task T137 (FR-046): the routes the API serves and the operations in specs/*/contracts agree, apart from the
// gaps listed in baseline.json with a reason. Runs in CI with the contracts project and as `pnpm openapi:drift`.

describe("OpenAPI drift", () => {
  it("normalises parameter names on both sides", () => {
    expect(normalise("/api/v1/accounts/{id}/stakeholders")).toBe(
      "/api/v1/accounts/{}/stakeholders",
    );
    expect(key({ method: "get", path: "/api/v1/accounts/:accountId" })).toBe(
      "GET /api/v1/accounts/{}",
    );
  });

  it("reports both directions and a stale baseline entry", () => {
    const contracts = new Map([
      ["GET /api/v1/a", "x"],
      ["POST /api/v1/b", "x"],
    ]);
    const report = compare(
      [
        { method: "GET", path: "/api/v1/a" },
        { method: "HEAD", path: "/api/v1/a" },
        { method: "GET", path: "/api/v1/c/:id" },
        { method: "GET", path: "/internal/x" },
      ],
      contracts,
      { missing: {}, undocumented: { "GET /api/v1/gone": "old" } },
    );
    expect(report).toMatchObject({
      newMissing: ["POST /api/v1/b"],
      newUndocumented: ["GET /api/v1/c/{}"],
      staleBaseline: ["GET /api/v1/gone"],
    });
  });

  it("finds no gap outside the baseline in the real API", async () => {
    const report = compare(await servedOperations(), contractOperations(), loadBaseline());
    expect(report.newMissing).toEqual([]);
    expect(report.newUndocumented).toEqual([]);
    expect(report.staleBaseline).toEqual([]);
  }, 60_000);
});
