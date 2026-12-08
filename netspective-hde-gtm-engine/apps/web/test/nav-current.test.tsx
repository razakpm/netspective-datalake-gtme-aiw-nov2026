// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

let pathname = "/pipeline/o1";
vi.mock("next/navigation.js", () => ({ usePathname: () => pathname }));
import { Nav } from "../src/components/shell/nav.js";

afterEach(cleanup);

describe("navigation current page", () => {
  it("marks the most specific matching link with aria-current", () => {
    pathname = "/pipeline/o1";
    render(<Nav permissions={["opportunities.read", "analytics.read"]} />);
    expect(screen.getByRole("link", { name: "Pipeline" }).getAttribute("aria-current")).toBe(
      "page",
    );
    expect(screen.getByRole("link", { name: "Analytics" }).getAttribute("aria-current")).toBeNull();
  });
  it("marks nothing when the path is not in the navigation", () => {
    pathname = "/somewhere";
    render(<Nav permissions={["opportunities.read"]} />);
    expect(screen.getByRole("link", { name: "Pipeline" }).getAttribute("aria-current")).toBeNull();
  });
});
