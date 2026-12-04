import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { normaliseSesEvent, strongerStatus } from "../../src/index.js";

// Feature 010 task T020 (research R-04) over tests/fixtures/replies/ses-events.
const DIR = join(import.meta.dirname, "../../../../tests/fixtures/replies/ses-events");
const load = (name: string) =>
  JSON.parse(
    readFileSync(join(DIR, `${name}.json`), "utf8").replaceAll("$PROVIDER_MESSAGE_ID", "ses-1"),
  );

describe("normaliseSesEvent", () => {
  it.each([
    ["delivery", "delivered"],
    ["bounce-permanent", "bounced_hard"],
    ["bounce-transient", "bounced_soft"],
    ["complaint", "complained"],
    ["reject", "rejected"],
    ["delivery-delay", "deferred"],
    ["open", "opened"],
    ["click", "clicked"],
    ["subscription", "unsubscribed"],
  ])("maps %s to %s with the provider message id and time", (file, kind) => {
    const r = normaliseSesEvent(load(file));
    expect(r).toMatchObject({ ignored: false, kind, providerMessageId: "ses-1" });
    if (!r.ignored) expect(r.occurredAt).toMatch(/^2026-12-03T/);
  });
  it("ignores an unknown type and a malformed record", () => {
    expect(normaliseSesEvent(load("unknown"))).toEqual({ ignored: true, reason: "unknown_type" });
    expect(normaliseSesEvent({})).toEqual({ ignored: true, reason: "malformed" });
    expect(normaliseSesEvent("text")).toEqual({ ignored: true, reason: "malformed" });
  });
  it("covers every fixture file", () => {
    expect(readdirSync(DIR).length).toBe(10);
  });
});

describe("status precedence", () => {
  it("lets a complaint outrank a hard bounce, a rejection, delivered and deferred", () => {
    expect(strongerStatus(null, "deferred")).toBe("deferred");
    expect(strongerStatus("deferred", "delivered")).toBe("delivered");
    expect(strongerStatus("delivered", "deferred")).toBe("delivered");
    expect(strongerStatus("delivered", "bounced_hard")).toBe("bounced_hard");
    expect(strongerStatus("bounced_hard", "complained")).toBe("complained");
    expect(strongerStatus("complained", "delivered")).toBe("complained");
    expect(strongerStatus("delivered", "opened")).toBe("delivered");
  });
});
