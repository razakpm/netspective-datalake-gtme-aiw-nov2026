// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ExportCsvLink } from "../src/components/data/export-csv-link.js";

afterEach(cleanup);

describe("ExportCsvLink", () => {
  it("is a plain link to the CSV with the computed-at time beside it", () => {
    render(
      <ExportCsvLink
        href="/api/v1/analytics/offers?from=2026-11-01&format=csv"
        computedAt="2026-12-07T09:00:00Z"
        label="offers"
      />,
    );
    const link = screen.getByRole("link", { name: "Export offers as CSV" });
    expect(link.getAttribute("href")).toBe("/api/v1/analytics/offers?from=2026-11-01&format=csv");
    expect(link.getAttribute("data-mutates")).toBeNull();
    expect(screen.getByText(/computed 2026-12-07T09:00:00Z/i)).toBeTruthy();
  });
  it("omits the time when none is known", () => {
    render(<ExportCsvLink href="/x?format=csv" label="x" />);
    expect(screen.queryByText(/computed/i)).toBeNull();
  });
});
