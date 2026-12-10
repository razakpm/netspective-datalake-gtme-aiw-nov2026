import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { join } from "node:path";

// One-command local run (task T128, spec FR-045, SC-007): `pnpm dev`.
//  - API with the worker loops, on interim in-memory SQLite (ADR-015), seeded with the synthetic organisations,
//    contacts and users of docs/context/04-acceptance-scenarios.md, and with the fake providers only;
//  - a local OpenID Connect sign-in provider that lists the synthetic users (no passwords anywhere);
//  - the Next.js operator interface, signed in through that provider.
// Nothing here is a real credential: the session secret is random for each run and never written to disk.
// Data is in memory, so stopping the command discards it.

if (process.env["NODE_ENV"] === "production") {
  console.error(
    "pnpm dev is for local development only and refuses to run with NODE_ENV=production",
  );
  process.exit(1);
}

const root = join(import.meta.dirname, "..");
const web = join(root, "apps", "web");
const apiPort = Number(process.env["DEV_API_PORT"] ?? 3999);
const idpPort = Number(process.env["DEV_IDP_PORT"] ?? 4010);
const webPort = Number(process.env["DEV_WEB_PORT"] ?? 3100);

const children: ChildProcess[] = [];
let stopping = false;

function run(name: string, args: string[], env: Record<string, string>): ChildProcess {
  const child = spawn("pnpm", ["exec", ...args], {
    cwd: web,
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const prefix = (chunk: Buffer) =>
    chunk
      .toString()
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line) => `[${name}] ${line}\n`)
      .join("");
  child.stdout?.on("data", (c: Buffer) => process.stdout.write(prefix(c)));
  child.stderr?.on("data", (c: Buffer) => process.stderr.write(prefix(c)));
  child.on("exit", (code) => {
    if (!stopping) {
      console.error(`[dev] ${name} stopped (exit ${code ?? "signal"}); stopping the rest`);
      stop(code ?? 1);
    }
  });
  children.push(child);
  return child;
}

function stop(code = 0): void {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill("SIGTERM");
  setTimeout(() => process.exit(code), 500).unref();
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

async function waitFor(url: string, timeoutMs: number): Promise<boolean> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until && !stopping) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (res.status < 500) return true;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

run("api", ["tsx", "e2e/support/api-stack.ts"], {
  NODE_ENV: "test",
  E2E_API_PORT: String(apiPort),
  DEV_IDP_PORT: String(idpPort),
});
run("web", ["next", "dev", "-p", String(webPort)], {
  NODE_ENV: "development",
  API_BASE_URL: `http://127.0.0.1:${apiPort}`,
  AUTH_SECRET: randomBytes(32).toString("base64url"),
  AUTH_TRUST_HOST: "true",
  AUTH_URL: `http://127.0.0.1:${webPort}`,
  OIDC_ISSUER_URL: `http://127.0.0.1:${idpPort}`,
  OIDC_CLIENT_ID: "gtm-engine",
});

const apiReady = await waitFor(`http://127.0.0.1:${apiPort}/health/ready`, 90_000);
const webReady = apiReady && (await waitFor(`http://127.0.0.1:${webPort}/`, 180_000));
if (!apiReady || !webReady) {
  console.error(`[dev] ${apiReady ? "web" : "API"} did not become ready in time`);
  stop(1);
} else {
  console.log(
    [
      "",
      "[dev] Ready. Everything is synthetic and in memory; Ctrl+C stops it and discards the data.",
      `[dev]   Operator interface  http://127.0.0.1:${webPort}  (Sign in, then pick a synthetic user)`,
      `[dev]   API                 http://127.0.0.1:${apiPort}  (readiness: /health/ready)`,
      `[dev]   Sign-in provider    http://127.0.0.1:${idpPort}`,
      "",
    ].join("\n"),
  );
}
