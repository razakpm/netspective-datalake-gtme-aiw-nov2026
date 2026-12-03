import { buildContentHarness, type ContentHarnessOptions } from "./content-harness.js";

// A campaign for Northvale with two eligible recipients (and Pat, excluded), ready to submit (feature 009).
export async function campaignWithRecipients(options: ContentHarnessOptions = {}, verified = true) {
  const h = buildContentHarness(options);
  await h.identity(verified);
  const c = h.campaign();
  const ids = h.seedContacts("northvale");
  for (const k of ["alex", "taylor"]) await h.recommend(ids[k]!.accountId, ids[k]!.id);
  const view = h.campaigns.addRecipients(h.operator(), c.id, {
    lockNo: 1,
    contacts: ["alex", "taylor", "pat"].map((k) => ({
      contactId: ids[k]!.id,
      accountId: ids[k]!.accountId,
    })),
  });
  return { h, c: view, ids };
}

/** Submit and approve (by the approver, who is not the author). */
export async function approvedCampaign(options: ContentHarnessOptions = {}) {
  const r = await campaignWithRecipients(options);
  r.h.campaigns.submit(r.h.operator(), r.c.id);
  r.h.campaigns.decide(r.h.approver2(), r.c.id, { decision: "approve" });
  return r;
}
