// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { ChartCard, type ChartDatum } from "../src/components/data/chart-card.js";

beforeAll(() => {
  // Recharts measures its container with ResizeObserver, which jsdom lacks.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
});
afterEach(cleanup);

const series = [
  { key: "sent", label: "Sent" },
  { key: "replied", label: "Replied" },
];
const data: ChartDatum[] = [
  {
    label: "Offer 1",
    values: { sent: { state: "value", value: 40 }, replied: { state: "value", value: 0 } },
  },
  {
    label: "Offer 2",
    values: { sent: { state: "no_data" }, replied: { state: "not_applicable" } },
  },
];

describe("ChartCard", () => {
  it("names the chart and gives a one-sentence summary", () => {
    render(
      <ChartCard
        title="Sends by offer"
        summary="Offer 1 sent 40 messages."
        series={series}
        data={data}
      />,
    );
    expect(screen.getByRole("heading", { name: "Sends by offer" })).toBeTruthy();
    expect(screen.getByText("Offer 1 sent 40 messages.")).toBeTruthy();
    expect(screen.getByRole("img", { name: /Sends by offer/ })).toBeTruthy();
  });

  it("reveals the same data as a keyboard-reachable table", async () => {
    const user = userEvent.setup();
    render(<ChartCard title="Sends by offer" summary="s" series={series} data={data} />);
    expect(screen.queryByRole("table")).toBeNull();
    const button = screen.getByRole("button", { name: "Show as table" });
    button.focus();
    await user.keyboard("{Enter}");
    const table = screen.getByRole("table", { name: "Sends by offer" });
    expect(within(table).getByRole("columnheader", { name: "Sent" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Hide table" }).getAttribute("aria-expanded")).toBe(
      "true",
    );
  });

  it("shows a real zero as 0 and never turns missing data into a zero", async () => {
    const user = userEvent.setup();
    render(<ChartCard title="Sends by offer" summary="s" series={series} data={data} />);
    await user.click(screen.getByRole("button", { name: "Show as table" }));
    const rows = screen.getAllByRole("row");
    expect(
      within(rows[1]!)
        .getAllByRole("cell")
        .map((c) => c.textContent),
    ).toEqual(["40", "0"]);
    expect(
      within(rows[2]!)
        .getAllByRole("cell")
        .map((c) => c.textContent),
    ).toEqual(["No data", "Not applicable"]);
  });

  it("labels a target line with its status, source and review time", async () => {
    const user = userEvent.setup();
    render(
      <ChartCard
        title="Sends by offer"
        summary="s"
        series={series}
        data={data}
        target={{ value: 50, status: "hypothesis", source: "GTM plan", reviewedAt: "2026-11-30" }}
      />,
    );
    expect(
      screen.getByText(/Target 50 \(hypothesis\) from GTM plan, reviewed 2026-11-30/),
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Show as table" }));
  });

  it("distinguishes series by label in a legend, not by colour alone", () => {
    render(<ChartCard title="Sends by offer" summary="s" series={series} data={data} />);
    const legend = screen.getByRole("list", { name: "Series" });
    expect(within(legend).getByText("Sent")).toBeTruthy();
    expect(within(legend).getByText("Replied")).toBeTruthy();
  });

  it("says there is no data when every value is missing", () => {
    render(
      <ChartCard
        title="Empty"
        summary="Nothing yet."
        series={series}
        data={[
          { label: "x", values: { sent: { state: "no_data" }, replied: { state: "no_data" } } },
        ]}
      />,
    );
    expect(screen.getByText(/no data to chart yet/i)).toBeTruthy();
  });
});
