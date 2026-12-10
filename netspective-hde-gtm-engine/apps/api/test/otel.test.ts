import { metrics, trace, type MeterProvider, type TracerProvider } from "@opentelemetry/api";
import { beforeAll, describe, expect, it } from "vitest";
import { runWithContext } from "../src/context.js";
import { CORRELATION_ATTRIBUTE, withSpan } from "../src/observability/otel.js";
import { buildTestServer } from "./helpers.js";

// Task T136: every request yields a server span and request metrics that carry the correlation ID, with the
// route pattern only (never the raw URL or query string). Jobs and provider calls can run in a span the same way.

interface RecordedSpan {
  name: string;
  attributes: Record<string, unknown>;
  status?: number;
  ended: boolean;
}
const spans: RecordedSpan[] = [];
const points: { instrument: string; value: number; attributes: Record<string, unknown> }[] = [];

function recordingSpan(name: string, attributes: Record<string, unknown> = {}) {
  const span: RecordedSpan = { name, attributes: { ...attributes }, ended: false };
  spans.push(span);
  const api = {
    updateName: (n: string) => ((span.name = n), api),
    setAttributes: (a: Record<string, unknown>) => (Object.assign(span.attributes, a), api),
    setAttribute: (k: string, v: unknown) => ((span.attributes[k] = v), api),
    setStatus: (s: { code: number }) => ((span.status = s.code), api),
    end: () => {
      span.ended = true;
    },
  };
  return api;
}

beforeAll(() => {
  const tracer = {
    startSpan: (name: string, opts?: { attributes?: Record<string, unknown> }) =>
      recordingSpan(name, opts?.attributes),
    startActiveSpan: (
      name: string,
      opts: { attributes?: Record<string, unknown> },
      fn: (span: unknown) => unknown,
    ) => fn(recordingSpan(name, opts.attributes)),
  };
  trace.setGlobalTracerProvider({ getTracer: () => tracer } as unknown as TracerProvider);
  const instrument = (name: string) => ({
    add: (value: number, attributes: Record<string, unknown> = {}) =>
      points.push({ instrument: name, value, attributes }),
    record: (value: number, attributes: Record<string, unknown> = {}) =>
      points.push({ instrument: name, value, attributes }),
  });
  metrics.setGlobalMeterProvider({
    getMeter: () => ({ createCounter: instrument, createHistogram: instrument }),
  } as unknown as MeterProvider);
});

describe("OpenTelemetry", () => {
  it("traces and counts a request with its correlation ID and route pattern, not the raw URL", async () => {
    const server = await buildTestServer({
      routes: (app) => {
        app.get("/api/v1/things/:id", async () => ({ ok: true }));
      },
    });
    const res = await server.app.inject({
      method: "GET",
      url: "/api/v1/things/acc-123?q=Casey",
      headers: { "x-correlation-id": "corr-otel-0001" },
    });
    expect(res.statusCode).toBe(200);
    const span = spans.find((s) => s.name === "GET /api/v1/things/:id");
    expect(span).toMatchObject({
      ended: true,
      attributes: {
        [CORRELATION_ATTRIBUTE]: "corr-otel-0001",
        "http.route": "/api/v1/things/:id",
        "http.response.status_code": 200,
      },
    });
    const counted = points.find((p) => p.instrument === "http.server.requests");
    expect(counted?.attributes).toMatchObject({ "http.route": "/api/v1/things/:id" });
    expect(points.some((p) => p.instrument === "http.server.request.duration")).toBe(true);
    expect(JSON.stringify([spans, points])).not.toMatch(/acc-123|Casey|\?q=/);
    await server.app.close();
  });

  it("runs work in a span with the correlation ID and marks a failure without its message", async () => {
    await runWithContext({ correlationId: "corr-job-0001" }, async () => {
      expect(await withSpan("job demo", { "gtm.job.queue": "demo" }, async () => 7)).toBe(7);
      await expect(
        withSpan("job failing", {}, async () => {
          throw new TypeError("contains content that must not be recorded");
        }),
      ).rejects.toThrow(TypeError);
    });
    expect(spans.find((s) => s.name === "job demo")?.attributes).toMatchObject({
      [CORRELATION_ATTRIBUTE]: "corr-job-0001",
      "gtm.job.queue": "demo",
    });
    const failed = spans.find((s) => s.name === "job failing")!;
    expect(failed.status).toBe(2);
    expect(failed.attributes["error.type"]).toBe("TypeError");
    expect(JSON.stringify(failed)).not.toMatch(/must not be recorded/);
  });
});
