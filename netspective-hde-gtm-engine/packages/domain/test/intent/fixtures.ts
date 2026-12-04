import { readFileSync } from "node:fs";
import { join } from "node:path";
import { IntentStateSchema, type IntentState } from "../../src/index.js";

// Loads tests/fixtures/intent/states.json (synthetic) for the feature 011 table tests.
const raw = JSON.parse(
  readFileSync(join(import.meta.dirname, "../../../../tests/fixtures/intent/states.json"), "utf8"),
) as { now: string; states: Record<string, unknown> };

export const NOW = raw.now;
export const FIXTURE_NAMES = Object.keys(raw.states);

export function state(name: string, patch: (s: IntentState) => void = () => {}): IntentState {
  const s = IntentStateSchema.parse(structuredClone(raw.states[name]));
  patch(s);
  return IntentStateSchema.parse(s);
}
