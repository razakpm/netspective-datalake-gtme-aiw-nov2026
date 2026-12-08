// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { CatalogueApiError } from "../src/lib/catalogue-http.js";
import { typedApi } from "../src/lib/api/client.js";

afterEach(() => vi.unstubAllGlobals());

function stub(response: Response) {
  const fetchMock = vi.fn().mockResolvedValue(response);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("typed API client", () => {
  it("calls the same-origin proxy without an idempotency key on a read", async () => {
    const f = stub(json({ items: [] }));
    await typedApi.pipeline.GET("/opportunities", { params: { query: {} } });
    const req = f.mock.calls[0]![0] as Request;
    expect(new URL(req.url).pathname).toBe("/api/v1/opportunities");
    expect(req.headers.get("idempotency-key")).toBeNull();
  });

  it("adds an Idempotency-Key to every change", async () => {
    const f = stub(json({}, 201));
    await typedApi.pipeline.POST("/opportunities", { body: {} } as never);
    const req = f.mock.calls[0]![0] as Request;
    expect(req.headers.get("idempotency-key")).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("keeps a key the caller gave", async () => {
    const f = stub(json({}, 201));
    await typedApi.pipeline.POST("/opportunities", {
      body: {} as never,
      params: { header: { "Idempotency-Key": "k-1" } },
    } as never);
    expect((f.mock.calls[0]![0] as Request).headers.get("idempotency-key")).toBe("k-1");
  });

  it("maps a refusal to CatalogueApiError with the codes preserved", async () => {
    stub(json({ codes: ["sql_not_met", "x"] }, 422));
    const error = await typedApi.pipeline
      .POST("/opportunities", { body: {} } as never)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CatalogueApiError);
    expect((error as CatalogueApiError).status).toBe(422);
    expect((error as CatalogueApiError).codes).toEqual(["sql_not_met", "x"]);
  });

  it("maps a refusal without a body to an error with no codes", async () => {
    stub(new Response("", { status: 500 }));
    const error = await typedApi.pipeline
      .GET("/opportunities", { params: { query: {} } })
      .catch((e: unknown) => e);
    expect((error as CatalogueApiError).codes).toEqual([]);
  });
});
