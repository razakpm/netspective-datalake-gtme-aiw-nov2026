import { metrics, SpanKind, SpanStatusCode, trace, type Span } from "@opentelemetry/api";
import type { FastifyInstance } from "fastify";
import { getCorrelationId } from "../context.js";

// OpenTelemetry traces and metrics (feature 001 task T136; plan: primary dependencies; research R-12). Every
// HTTP request gets a server span and is counted and timed, each carrying the correlation ID as the attribute
// `gtm.correlation_id`, so a trace, its log lines, audit events and jobs can be joined. Only the route
// pattern, method and status are recorded: never the raw URL or query string (which can hold PHI), headers,
// bodies or user identifiers. With no SDK registered the API is a no-op; registering an SDK and exporter is a
// deployment choice (open question #16).

export const TELEMETRY_SCOPE = "gtm-engine-api";
export const CORRELATION_ATTRIBUTE = "gtm.correlation_id";

declare module "fastify" {
  interface FastifyRequest {
    otelSpan?: Span;
  }
}

const tracer = () => trace.getTracer(TELEMETRY_SCOPE);
const meter = () => metrics.getMeter(TELEMETRY_SCOPE);

/** Install after the correlation hook so the ID is known when the span starts. */
export function registerTelemetry(app: FastifyInstance): void {
  const requests = meter().createCounter("http.server.requests", {
    description: "HTTP requests handled, by route pattern, method and status",
  });
  const duration = meter().createHistogram("http.server.request.duration", {
    description: "HTTP request duration",
    unit: "ms",
  });

  app.addHook("onRequest", (request, _reply, done) => {
    request.otelSpan = tracer().startSpan(`HTTP ${request.method}`, {
      kind: SpanKind.SERVER,
      attributes: {
        "http.request.method": request.method,
        [CORRELATION_ATTRIBUTE]: request.correlationId,
      },
    });
    done();
  });

  app.addHook("onResponse", (request, reply, done) => {
    const route = request.routeOptions.url ?? "unmatched";
    const attributes = {
      "http.request.method": request.method,
      "http.route": route,
      "http.response.status_code": reply.statusCode,
    };
    const span = request.otelSpan;
    if (span) {
      span.updateName(`${request.method} ${route}`);
      span.setAttributes(attributes);
      if (reply.statusCode >= 500) span.setStatus({ code: SpanStatusCode.ERROR });
      span.end();
    }
    requests.add(1, attributes);
    duration.record(reply.elapsedTime, attributes);
    done();
  });
}

/**
 * Run work (a job, a provider call) in a span that carries the current correlation ID. Errors are marked on the
 * span without their message (which could hold content) and rethrown.
 */
export async function withSpan<T>(
  name: string,
  attributes: Record<string, string | number | boolean>,
  work: () => Promise<T>,
): Promise<T> {
  const correlationId = getCorrelationId();
  return tracer().startActiveSpan(
    name,
    {
      attributes: {
        ...attributes,
        ...(correlationId ? { [CORRELATION_ATTRIBUTE]: correlationId } : {}),
      },
    },
    async (span) => {
      try {
        return await work();
      } catch (error) {
        span.setStatus({ code: SpanStatusCode.ERROR });
        span.setAttribute("error.type", error instanceof Error ? error.name : "unknown");
        throw error;
      } finally {
        span.end();
      }
    },
  );
}
