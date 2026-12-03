import { describe, expect, it } from "vitest";
import { issueToken } from "@gtm/domain";
import { checkSuppression } from "../src/modules/contacts/index.js";
import { approvedCampaign } from "../test-support/campaign-flow.js";

// Feature 009 US8 (task T056; quickstart V35, V36 part): the unsubscribe link works at once, without
// sign-in, is safe to repeat and reveals nothing.
describe("unsubscribe", () => {
  it("V35: a valid and a bad token get the same generic page; perform records the opt-out once", async () => {
    const { h, c, ids } = await approvedCampaign();
    const r = h.campaigns
      .get(h.reader(), c.id)
      .recipients.find((x) => x.contactId === ids["alex"]!.id)!;
    const token = issueToken(r.id, h.config.email.unsubscribeKey);
    const message = h.messages.list(h.reader(), c.id)[0]!;
    expect(message.text).toContain(`/public/unsubscribe/${token}`);
    const good = h.unsubscribe.describe();
    expect(h.unsubscribe.describe()).toEqual(good);
    expect(h.unsubscribe.perform("not-a-token", "link")).toEqual(good);
    expect(h.count("email_optout", `contact_id = '${ids["alex"]!.id}'`)).toBe(0);

    expect(h.unsubscribe.perform(token, "one_click")).toEqual(good);
    expect(h.unsubscribe.perform(token, "link")).toEqual(good);
    expect(h.count("email_optout", `contact_id = '${ids["alex"]!.id}'`)).toBe(1);
    expect(
      h.db.raw
        .prepare("SELECT used_via FROM unsubscribe_token WHERE campaign_recipient_id = ?")
        .get(r.id),
    ).toEqual({ used_via: "one_click" });
    expect(h.outboxOf("contact.unsubscribed")).toEqual([
      ...h.outboxOf("contact.unsubscribed").slice(0, -1),
      { contact_id: ids["alex"]!.id, kind: "unsubscribe" },
    ]);
    expect(
      h.db.transaction((tx) =>
        checkSuppression(tx, { contactId: ids["alex"]!.id, emailHash: ids["alex"]!.emailHash }),
      ).suppressed,
    ).toBe(true);
    expect(
      JSON.stringify(h.db.raw.prepare("SELECT after_summary FROM audit_event").all()),
    ).not.toContain("@");
  });

  it("makes the contact ineligible at once: queued messages are skipped and routing excludes them", async () => {
    const { h, c, ids } = await approvedCampaign();
    h.send.queue(h.lead(), c.id);
    const r = h.campaigns
      .get(h.reader(), c.id)
      .recipients.find((x) => x.contactId === ids["alex"]!.id)!;
    h.unsubscribe.perform(issueToken(r.id, h.config.email.unsubscribeKey), "link");
    await h.runSends();
    expect(h.email.sent.map((s) => s.to)).toEqual(["taylor.onboarding@northvale-hie.example"]);
    const rec = await h.recommend(ids["alex"]!.accountId, ids["alex"]!.id);
    expect(rec).toMatchObject({ outreach: "blocked" });
  });
});
