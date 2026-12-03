import { describe, expect, it } from "vitest";
import { sendGate, type SendGateState } from "../../src/index.js";

// Feature 009 task T063 (research R-14).
const ok = (): SendGateState => ({
  messageState: "queued",
  cover: "covered",
  contentApproved: true,
  claimsUsable: true,
  eligibility: { eligible: true, reasons: [] },
  identityVerified: true,
  jurisdictionCovered: true,
  sendingOn: true,
});
describe("sendGate", () => {
  it("passes when every condition holds, with or without a needed approval", () => {
    expect(sendGate(ok())).toEqual({ ok: true });
    expect(sendGate({ ...ok(), cover: "not_needed" })).toEqual({ ok: true });
  });
  it.each([
    [{ messageState: "sent" }, "ignore", "not_queued"],
    [{ cover: "missing" as const }, "skip", "approval_missing"],
    [{ cover: "stale" as const }, "skip", "approval_stale"],
    [{ contentApproved: false }, "skip", "content_not_approved"],
    [{ claimsUsable: false }, "skip", "claim_not_usable"],
    [
      {
        eligibility: { eligible: false, reasons: ["unsubscribed" as const, "complaint" as const] },
      },
      "skip",
      "unsubscribed",
    ],
    [{ identityVerified: false }, "hold", "sender_not_verified"],
    [{ jurisdictionCovered: false }, "skip", "jurisdiction_not_covered"],
    [{ sendingOn: false }, "hold", "sending_off"],
  ])("%j gives %s %s", (over, action, code) => {
    expect(sendGate({ ...ok(), ...over } as SendGateState)).toEqual({ ok: false, action, code });
  });
  it("checks in order: the first failing condition wins", () => {
    expect(
      sendGate({ ...ok(), cover: "missing", sendingOn: false, identityVerified: false }),
    ).toMatchObject({ code: "approval_missing" });
    expect(sendGate({ ...ok(), identityVerified: false, sendingOn: false })).toMatchObject({
      code: "sender_not_verified",
    });
  });
});
