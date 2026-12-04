// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebhookSources } from "../src/app/admin/webhooks/webhook-sources.js";
import { fakeEngagementApi, source } from "./replies-fakes.js";

// Feature 010 task T055.
afterEach(cleanup);
describe("webhook administration", () => {
  it("shows sources, deliveries and subscriptions without controls to a reader, and never a secret", async () => {
    const api = fakeEngagementApi({
      sources: vi.fn().mockResolvedValue({
        items: [
          source(),
          source({
            key: "fake-inbound",
            sourceType: "generic_inbound",
            verificationMode: "hmac_sha256",
            secretConfigured: true,
            topicArns: [],
          }),
        ],
      }),
    });
    render(<WebhookSources permissions={["webhooks.read"]} api={api} />);
    expect(
      await screen.findByText(/Shared-secret signature · Enabled · Secret reference set/),
    ).toBeTruthy();
    expect(screen.getByText(/Amazon SNS signature/)).toBeTruthy();
    expect(screen.getByText(/verified · processed · delivered/)).toBeTruthy();
    expect(
      screen.getByText(/ses-events · arn:aws:sns:us-east-1:000000000000:ses-events · pending/),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Disable/ })).toBeNull();
    expect(document.body.textContent).not.toMatch(/WEBHOOK_SECRET/);
  });
  it("lets an administrator enable, set topics and confirm a subscription", async () => {
    const api = fakeEngagementApi();
    render(<WebhookSources permissions={["webhooks.read", "webhooks.manage"]} api={api} />);
    fireEvent.click(await screen.findByRole("button", { name: "Disable ses-events" }));
    await waitFor(() =>
      expect(api.updateSource).toHaveBeenCalledWith("ses-events", { enabled: false }),
    );
    fireEvent.change(screen.getByLabelText("Topic ARNs for ses-events"), {
      target: {
        value: "arn:aws:sns:us-east-1:000000000000:a, arn:aws:sns:us-east-1:000000000000:b",
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save topics for ses-events" }));
    await waitFor(() =>
      expect(api.updateSource).toHaveBeenLastCalledWith("ses-events", {
        topicArns: ["arn:aws:sns:us-east-1:000000000000:a", "arn:aws:sns:us-east-1:000000000000:b"],
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await waitFor(() => expect(api.decideSubscription).toHaveBeenCalledWith("sub1", "confirm"));
  });
});
