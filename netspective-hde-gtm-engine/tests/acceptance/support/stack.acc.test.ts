import { describe, expect, it } from "vitest";
import { FIXTURE_NOW, freshStack } from "./stack.js";

describe("[014 FR-023] the fresh stack", () => {
  it("shares no rows between two stacks and starts on the fixed clock", async () => {
    const a = await freshStack();
    const b = await freshStack();
    try {
      expect(a.fx.clock.now.toISOString()).toBe(FIXTURE_NOW.toISOString());
      a.fx.db.raw
        .prepare(
          "INSERT INTO account (id, name, name_normalised, created_at, updated_at) VALUES ('only-a', 'Only A', 'only a', ?, ?)",
        )
        .run(FIXTURE_NOW.toISOString(), FIXTURE_NOW.toISOString());
      const inB = b.fx.db.raw.prepare("SELECT id FROM account WHERE id = 'only-a'").all();
      expect(inB).toHaveLength(0);
      const res = await a.as("operator")("GET", "/accounts");
      expect(res.status).toBe(200);
    } finally {
      await a.close();
      await b.close();
    }
  });
});
