import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

// Feature 009 task T080 (quickstart V35): the operator submits a prepared campaign, a different approver
// approves it, the lead queues it, and it is sent once through the fake email provider; the recipient then
// opens the unsubscribe link from the message in a browser, sees the generic page and confirms. Signing in
// through an identity provider is outside this test, so the staff steps use tokens. Synthetic data only.
// Run on request with `pnpm test:e2e`.
const API = "http://127.0.0.1:3999/api/v1";
const runtime = (file: string) =>
  readFileSync(join(import.meta.dirname, ".runtime", file), "utf8").trim();

test("a campaign is approved and sent once, and its unsubscribe link works without sign-in", async ({
  page,
  request,
}) => {
  const { campaignId } = JSON.parse(runtime("content.json")) as { campaignId: string };
  const as = (file: string) => ({ authorization: `Bearer ${runtime(file)}` });
  let n = 0;
  const post = (file: string, path: string, data: unknown = {}) =>
    request.post(`${API}${path}`, {
      headers: { ...as(file), "idempotency-key": `e2e-content-${++n}-pad` },
      data,
    });

  expect((await post("operator-token.txt", `/campaigns/${campaignId}/submit`)).status()).toBe(200);
  expect(
    (
      await post("approver-token.txt", `/campaigns/${campaignId}/approvals`, {
        decision: "approve",
      })
    ).status(),
  ).toBe(201);
  expect((await post("lead-token.txt", `/campaigns/${campaignId}/send`)).status()).toBe(200);

  let text = "";
  await expect
    .poll(async () => {
      const r = await request.get(`${API}/campaigns/${campaignId}/messages`, {
        headers: as("operator-token.txt"),
      });
      const m = ((await r.json()) as { items: { state: string; text: string }[] }).items[0]!;
      text = m.text;
      return m.state;
    })
    .toBe("sent");
  const link = /\/public\/unsubscribe\/[A-Za-z0-9_.-]+/.exec(text)?.[0];
  expect(link).toBeTruthy();

  await page.goto(link!);
  await expect(page.getByRole("heading", { name: /Unsubscribe/ })).toBeVisible();
  await page.getByRole("button", { name: "Unsubscribe me" }).click();
  await expect(page.getByRole("status")).toContainText("will not receive further emails");
});
