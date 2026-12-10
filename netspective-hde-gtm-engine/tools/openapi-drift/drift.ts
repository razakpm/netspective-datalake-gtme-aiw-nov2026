import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";

// OpenAPI drift check (feature 001 task T137, plan: contracts, FR-046). Compares the routes the API actually
// serves with the operations written in specs/*/contracts/*.yaml, both ways:
//   missing       an operation in a contract that the API does not serve;
//   undocumented  a route the API serves that no contract describes.
// Known gaps are listed in baseline.json, each with a reason. A new gap fails, and so does a baseline entry
// that is no longer a gap, so the list only shrinks.

export const ROOT = join(import.meta.dirname, "..", "..");
const METHODS = ["get", "post", "put", "patch", "delete"] as const;

export interface Operation {
  method: string;
  path: string;
}

/** `/accounts/{id}` and `/accounts/:accountId` both become `/accounts/{}`. */
export const normalise = (path: string): string =>
  path
    .replace(/\{[^}]+\}/g, "{}")
    .replace(/:[A-Za-z0-9_]+/g, "{}")
    .replace(/\/\*$/, "/{}")
    .replace(/\/$/, "") || "/";

export const key = (op: Operation): string => `${op.method.toUpperCase()} ${normalise(op.path)}`;

export function contractOperations(root = ROOT): Map<string, string> {
  const ops = new Map<string, string>();
  const specs = join(root, "specs");
  for (const feature of readdirSync(specs).sort()) {
    let files: string[];
    try {
      files = readdirSync(join(specs, feature, "contracts"));
    } catch {
      continue;
    }
    for (const file of files.filter((f) => /\.ya?ml$/.test(f)).sort()) {
      const doc = parse(readFileSync(join(specs, feature, "contracts", file), "utf8")) as {
        servers?: { url: string }[];
        paths?: Record<string, Record<string, unknown>>;
      };
      const base = (doc.servers?.[0]?.url ?? "/").replace(/\/$/, "");
      for (const [path, item] of Object.entries(doc.paths ?? {})) {
        for (const method of METHODS) {
          if (item[method]) ops.set(key({ method, path: `${base}${path}` }), `${feature}/${file}`);
        }
      }
    }
  }
  return ops;
}

/** Only the public surface is compared: the versioned API, health, webhooks and the public pages. */
export const inScope = (op: Operation): boolean =>
  !["HEAD", "OPTIONS"].includes(op.method.toUpperCase()) &&
  /^\/(api\/v1|health|webhooks)(\/|$)/.test(op.path);

export interface Baseline {
  $comment?: string;
  missing: Record<string, string>;
  undocumented: Record<string, string>;
}

export interface DriftReport {
  missing: string[];
  undocumented: string[];
  newMissing: string[];
  newUndocumented: string[];
  staleBaseline: string[];
}

export function compare(
  served: Operation[],
  contracts: Map<string, string>,
  baseline: Baseline,
): DriftReport {
  const servedKeys = new Set(served.filter(inScope).map(key));
  const missing = [...contracts.keys()].filter((k) => !servedKeys.has(k)).sort();
  const undocumented = [...servedKeys].filter((k) => !contracts.has(k)).sort();
  const known = new Set([...Object.keys(baseline.missing), ...Object.keys(baseline.undocumented)]);
  return {
    missing,
    undocumented,
    newMissing: missing.filter((k) => !(k in baseline.missing)),
    newUndocumented: undocumented.filter((k) => !(k in baseline.undocumented)),
    staleBaseline: [...known]
      .filter((k) => !missing.includes(k) && !undocumented.includes(k))
      .sort(),
  };
}

export const loadBaseline = (): Baseline =>
  JSON.parse(readFileSync(join(import.meta.dirname, "baseline.json"), "utf8")) as Baseline;
