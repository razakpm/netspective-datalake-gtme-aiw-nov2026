import { describe, expect, it } from "vitest";
import { EVIDENCE_STATUSES } from "@gtm/domain";
import { INTENT_EVIDENCE_STATUSES } from "@gtm/ai-contracts";
import {
  evidenceLabel,
  qualificationFactLabel,
  replyExtractLabel,
  weakestStatus,
} from "../src/lib/evidence-status.js";

describe("evidenceLabel", () => {
  it.each([
    ["buyer_confirmed", "Buyer-confirmed", undefined],
    ["observed", "Observed", undefined],
    ["ai_hypothesis", "AI hypothesis", undefined],
    ["derived_interpretation", "Unconfirmed", "derived interpretation"],
    ["unverified_assumption", "Unconfirmed", "unverified assumption"],
    ["contradictory", "Unconfirmed", "contradicted"],
    ["unknown", "Unconfirmed", "no status stored"],
    [undefined, "Unconfirmed", "no status stored"],
    [null, "Unconfirmed", "no status stored"],
  ])("maps %s", (status, label, qualifier) => {
    expect(evidenceLabel(status as string | null | undefined)).toEqual({ label, qualifier });
  });

  it("never yields AI hypothesis for any status but ai_hypothesis", () => {
    for (const s of [
      ...EVIDENCE_STATUSES,
      ...INTENT_EVIDENCE_STATUSES,
      "unknown",
      "anything",
      "",
      null,
      undefined,
    ]) {
      const isAi = evidenceLabel(s as string | null | undefined).label === "AI hypothesis";
      expect(isAi).toBe(s === "ai_hypothesis");
    }
  });

  it("has a mapping for every status of the domain and intent vocabularies (drift test)", () => {
    for (const s of new Set([...EVIDENCE_STATUSES, ...INTENT_EVIDENCE_STATUSES])) {
      // Only `unknown` is meant to fall through to "no status stored"; any other value needs its own mapping.
      if (s !== "unknown") expect(evidenceLabel(s).qualifier).not.toBe("no status stored");
    }
  });
});

describe("other vocabularies", () => {
  it("maps qualification facts", () => {
    expect(qualificationFactLabel("confirmed")).toEqual({
      label: "Buyer-confirmed",
      qualifier: undefined,
    });
    expect(qualificationFactLabel("hypothesised")).toEqual({
      label: "Unconfirmed",
      qualifier: "unverified assumption",
    });
    expect(qualificationFactLabel("unknown")).toEqual({
      label: "Unconfirmed",
      qualifier: "no status stored",
    });
    expect(qualificationFactLabel("none")).toEqual({
      label: "Unconfirmed",
      qualifier: "no status stored",
    });
  });
  it("maps reply extracts", () => {
    expect(replyExtractLabel("confirmed").label).toBe("Buyer-confirmed");
    expect(replyExtractLabel("suggested").label).toBe("AI hypothesis");
  });
});

describe("weakestStatus", () => {
  it("orders buyer-confirmed > observed > AI hypothesis > unconfirmed", () => {
    expect(weakestStatus(["buyer_confirmed", "observed"]).label).toBe("Observed");
    expect(weakestStatus(["observed", "ai_hypothesis"]).label).toBe("AI hypothesis");
    expect(weakestStatus(["ai_hypothesis", "contradictory"]).label).toBe("Unconfirmed");
    expect(weakestStatus(["buyer_confirmed"]).label).toBe("Buyer-confirmed");
  });
  it("treats an empty list as unconfirmed with no status stored", () => {
    expect(weakestStatus([])).toEqual({ label: "Unconfirmed", qualifier: "no status stored" });
  });
});
