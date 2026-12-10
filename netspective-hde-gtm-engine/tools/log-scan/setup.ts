import { afterEach } from "vitest";
import { CANARIES } from "../../packages/domain/test-support/canaries.js";

// Global log scan (feature 001 task T131, FR-035, SC-006). Installed in every Vitest project. It watches all
// output a test produces (console, process.stdout and process.stderr, and every line the application logger
// writes to any destination, including the in-memory sinks tests use) and fails the test if a seeded secret or
// PHI-like canary appears. Tests plant the canaries in inputs to prove they never reach output.

const found: { where: string; canary: string }[] = [];

function scan(where: string, value: unknown): void {
  const text =
    typeof value === "string"
      ? value
      : value instanceof Uint8Array
        ? Buffer.from(value).toString()
        : (() => {
            try {
              return JSON.stringify(value) ?? String(value);
            } catch {
              return String(value);
            }
          })();
  for (const canary of CANARIES) {
    if (text.includes(canary) || text.includes(JSON.stringify(canary).slice(1, -1)))
      found.push({ where, canary: canary === CANARIES[0] ? "secret canary" : "PHI canary" });
  }
}

(globalThis as Record<symbol, unknown>)[Symbol.for("gtm.logTap")] = (line: string) =>
  scan("application log", line);

for (const stream of ["stdout", "stderr"] as const) {
  const original = process[stream].write.bind(process[stream]);
  process[stream].write = ((chunk: unknown, ...rest: unknown[]) => {
    scan(stream, chunk);
    return (original as (...a: unknown[]) => boolean)(chunk, ...rest);
  }) as typeof process.stdout.write;
}

for (const method of ["log", "info", "warn", "error", "debug", "trace"] as const) {
  const original = console[method].bind(console);
  console[method] = (...args: unknown[]) => {
    for (const a of args) scan(`console.${method}`, a);
    original(...args);
  };
}

afterEach(() => {
  if (found.length === 0) return;
  const report = [...new Set(found.map((f) => `${f.canary} in ${f.where}`))].join("; ");
  found.length = 0;
  // Names where the canary appeared, never the canary text itself.
  throw new Error(`log scan: a seeded canary reached output (${report})`);
});
