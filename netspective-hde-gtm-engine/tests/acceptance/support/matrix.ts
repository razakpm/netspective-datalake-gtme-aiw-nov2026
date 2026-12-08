import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ACCEPTANCE_ROOT } from "./owner.js";
import { MatrixFile } from "./schemas.js";

export type Dimensions = Record<string, string[]>;

/** Every combination of the dimensions' values, in a stable order. */
export function crossProduct(dimensions: Dimensions): Record<string, string>[] {
  const names = Object.keys(dimensions);
  let out: Record<string, string>[] = [{}];
  for (const name of names) {
    out = out.flatMap((partial) => dimensions[name]!.map((v) => ({ ...partial, [name]: v })));
  }
  return out;
}

export const keyOf = (values: Record<string, string>, names: string[]): string =>
  names.map((n) => `${n}=${values[n] ?? "?"}`).join("|");

export interface MatrixCheck {
  missing: string[];
  duplicated: string[];
  unknown: string[];
}

/** FR-017: a matrix with a missing or duplicated combination, or a row naming an unknown dimension or value, is incomplete. */
export function checkMatrix(matrix: MatrixFile): MatrixCheck {
  const names = Object.keys(matrix.dimensions);
  const wanted = new Set(crossProduct(matrix.dimensions).map((c) => keyOf(c, names)));
  const seen = new Map<string, number>();
  const unknown: string[] = [];
  for (const row of matrix.rows) {
    const bad = Object.entries(row.values).filter(
      ([dim, v]) => !matrix.dimensions[dim] || !matrix.dimensions[dim]!.includes(v),
    );
    const absent = names.filter((n) => !(n in row.values));
    if (bad.length > 0 || absent.length > 0) {
      unknown.push(
        [...bad.map(([d, v]) => `${d}=${v}`), ...absent.map((n) => `${n}=<absent>`)].join(", "),
      );
      continue;
    }
    const k = keyOf(row.values, names);
    seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  return {
    missing: [...wanted].filter((k) => !seen.has(k)),
    duplicated: [...seen].filter(([, n]) => n > 1).map(([k]) => k),
    unknown,
  };
}

export function loadMatrix(name: string): MatrixFile {
  return MatrixFile.parse(
    JSON.parse(
      readFileSync(
        join(
          process.env.ACCEPTANCE_MATRICES_DIR ?? join(ACCEPTANCE_ROOT, "matrices"),
          `${name}.json`,
        ),
        "utf8",
      ),
    ),
  );
}
