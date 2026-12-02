import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

// Feature 008 task T073 (quickstart V31): the visitor sends the Offer 1 intake from the hosted page in a
// browser; the lead's steps (link, convert, book, hold, findings, open a qualification, record and confirm the
// economic buyer and the funding path, scope request) then run through the API with the lead's token, because
// signing in through an identity provider is outside this test. The assistant is off. Nothing is sent.
// Synthetic data only. Run on request with `pnpm test:e2e`.
const API = "http://127.0.0.1:3999/api/v1";
const SLUG = "sender-onboarding-friction-map";
const token = (file: string) =>
  readFileSync(join(import.meta.dirname, ".runtime", file), "utf8").trim();
const findings = () => {
  const corpus = JSON.parse(
    readFileSync(
      join(import.meta.dirname, "../../../tests/fixtures/workshops/findings-cases.json"),
      "utf8",
    ),
  ) as { offer1: { id: string; content: unknown }[] };
  return corpus.offer1.find((c) => c.id === "offer1-complete")!.content;
};

test("a held workshop becomes a sales-qualified account with a scope request", async ({
  page,
  request,
}) => {
  await page.goto(`/public/offers/${SLUG}`);
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Work email").fill("sam.integration@northvale-hie.example");
  await page.getByLabel("Your role").fill("Integration Lead");
  await page
    .getByLabel("Organisation", { exact: true })
    .fill("Northvale Health Information Exchange");
  await page
    .getByRole("combobox", { name: /^Organisation type/ })
    .selectOption("health_information_exchange");
  await page
    .getByRole("combobox", { name: /^Organisation or program type/ })
    .selectOption("health_information_exchange");
  await page.getByLabel("Organisation name").fill("Northvale HIE");
  await page.getByLabel(/^One recent sender onboarding/).fill("Synthetic sender A");
  await page.getByLabel(/^Format and implementation guide/).fill("HL7 v2 results with the guide");
  await page.getByLabel(/^Timeline and stages/).fill("Registration, testing, review, production");
  await page.getByLabel(/^Roles who will attend/).fill("Integration lead");
  await page.getByRole("combobox", { name: /non-PHI specifications/ }).selectOption("yes");
  await page.getByRole("combobox", { name: /scrubbed rejection logs/ }).selectOption("unsure");
  await page.getByRole("checkbox").check();
  await page.waitForTimeout(3500);
  await page.getByRole("button", { name: "Send the intake" }).click();
  await expect(page.getByRole("status")).toContainText("received your request");

  const as = (file: string) => {
    const authorization = `Bearer ${token(file)}`;
    return (method: "get" | "post" | "put" | "patch", path: string, data?: unknown) =>
      request[method](`${API}${path}`, {
        headers: { authorization, "idempotency-key": `e2e-q-${path}-${method}-${Date.now()}` },
        ...(data === undefined ? {} : { data }),
      });
  };
  const operator = as("operator-token.txt");
  const lead = as("lead-token.txt");
  const ok = async (response: Awaited<ReturnType<typeof operator>>) => {
    expect(response.ok(), `${response.url()} ${await response.text()}`).toBe(true);
    return response.json();
  };

  const inbox = await ok(await operator("get", "/offer-requests?kind=intake"));
  const requestId = inbox.items[0].id as string;
  await ok(await operator("post", `/offer-requests/${requestId}/review`, { action: "link" }));
  const workshop = await ok(await operator("post", "/workshops", { requestId }));
  const id = workshop.id as string;
  await ok(
    await operator("post", `/workshops/${id}/transition`, {
      action: "book",
      lockNo: 1,
      scheduledAt: new Date().toISOString(),
    }),
  );
  await ok(await operator("post", `/workshops/${id}/transition`, { action: "hold", lockNo: 2 }));
  await ok(await operator("put", `/workshops/${id}/findings`, { content: findings() }));
  await ok(await operator("post", `/workshops/${id}/findings/finalise`, {}));

  // An operator can read a qualification but not open one.
  expect((await operator("post", "/qualifications", { workshopId: id })).status()).toBe(403);
  const q = await ok(await lead("post", "/qualifications", { workshopId: id }));
  expect(q.evaluation.sqlMet).toBe(false);
  const today = new Date().toISOString().slice(0, 10);
  const factOf = async (dimension: string) =>
    (await ok(await lead("get", `/qualifications/${q.id}`))).facts.find(
      (f: { dimension: string }) => f.dimension === dimension,
    ) as { id: string; lockNo: number };

  const buyerNote = await ok(
    await lead("post", `/qualifications/${q.id}/evidence`, {
      kind: "note",
      note: "The buyer lead said on the call that they decide on this work",
      source: "call",
      statedByLabel: "Buyer lead",
      buyerSide: true,
      occurredOn: today,
    }),
  );
  const buyer = await factOf("economic_buyer");
  await ok(
    await lead("patch", `/qualification-facts/${buyer.id}/confirm`, {
      source: "call",
      occurredOn: today,
      evidenceIds: [buyerNote.id],
      value: { name: "Pat Example", role: "Chief data officer" },
      lockNo: buyer.lockNo,
    }),
  );
  let detail = await ok(await lead("get", `/qualifications/${q.id}`));
  expect(detail.evaluation.sqlMet).toBe(false);
  const fundingNote = await ok(
    await lead("post", `/qualifications/${q.id}/evidence`, {
      kind: "note",
      note: "The buyer lead said the state program funds cover this on the call",
      source: "call",
      statedByLabel: "Buyer lead",
      buyerSide: true,
      occurredOn: today,
    }),
  );
  const funding = await factOf("funding_path");
  await ok(
    await lead("patch", `/qualification-facts/${funding.id}/confirm`, {
      source: "call",
      occurredOn: today,
      evidenceIds: [fundingNote.id],
      value: { category: "state_program_funds" },
      lockNo: funding.lockNo,
    }),
  );
  detail = await ok(await lead("get", `/qualifications/${q.id}`));
  expect(detail.evaluation.sqlMet).toBe(true);

  const scope = await ok(
    await lead("post", "/scope-requests", {
      qualificationId: q.id,
      engagementTypeKey: "sender_readiness_sprint",
      formats: ["HL7 v2"],
      sources: ["Source system A"],
      senders: ["Sender A"],
      useCase: "Onboard senders faster",
      environment: "test environment",
    }),
  );
  expect(scope).toMatchObject({ state: "requested", supported: true });

  // The screens need a signed-in session: without one the browser is sent to sign in.
  await page.goto("/qualifications");
  await expect(page).not.toHaveURL(/\/qualifications$/);
});
