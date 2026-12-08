// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { RelatedLinks } from "../src/components/shell/related-links.js";

afterEach(cleanup);

describe("related links on an account", () => {
  it("has one link to each workspace the person may open", () => {
    render(
      <RelatedLinks
        accountId="acc-1"
        permissions={[
          "contacts.read",
          "workshops.read",
          "qualification.read",
          "opportunities.read",
          "campaigns.read",
        ]}
      />,
    );
    const nav = screen.getByRole("navigation", { name: "Related to this account" });
    expect(Array.from(nav.querySelectorAll("a")).map((a) => a.textContent)).toEqual([
      "Stakeholders",
      "Workshops",
      "Qualification",
      "Opportunity",
      "Campaigns",
    ]);
    expect(screen.getByRole("link", { name: "Stakeholders" }).getAttribute("href")).toBe(
      "/accounts/acc-1/stakeholders",
    );
  });
  it("omits a link the person cannot open, and the block when none", () => {
    const { container, rerender } = render(
      <RelatedLinks accountId="a" permissions={["workshops.read"]} />,
    );
    expect(screen.queryByRole("link", { name: "Campaigns" })).toBeNull();
    expect(screen.getByRole("link", { name: "Workshops" })).toBeTruthy();
    rerender(<RelatedLinks accountId="a" permissions={[]} />);
    expect(container.querySelector("nav")).toBeNull();
  });
});
