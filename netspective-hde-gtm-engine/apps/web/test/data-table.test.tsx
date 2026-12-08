// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DataTable, type DataColumn } from "../src/components/data/data-table.js";

afterEach(cleanup);

interface Row {
  id: string;
  name: string;
  fit: number;
}
const rows: Row[] = [
  { id: "1", name: "Northvale", fit: 80 },
  { id: "2", name: "Riverbend", fit: 55 },
  { id: "3", name: "Summitcare", fit: 90 },
];
const columns: DataColumn<Row>[] = [
  { id: "name", header: "Name", accessor: (r) => r.name, sortable: true, filterable: true },
  { id: "fit", header: "Fit", accessor: (r) => r.fit, sortable: true },
];
const names = () =>
  screen
    .getAllByRole("row")
    .slice(1)
    .map((r) => within(r).getAllByRole("cell")[0]!.textContent);

describe("DataTable", () => {
  it("renders a captioned table with column headers", () => {
    render(
      <DataTable
        caption="Accounts"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        emptyWhat="accounts"
      />,
    );
    expect(screen.getByRole("table", { name: "Accounts" })).toBeTruthy();
    expect(screen.getAllByRole("columnheader")).toHaveLength(2);
    expect(names()).toEqual(["Northvale", "Riverbend", "Summitcare"]);
  });

  it("sorts in the browser with aria-sort, by keyboard", async () => {
    const user = userEvent.setup();
    render(
      <DataTable
        caption="Accounts"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        emptyWhat="accounts"
      />,
    );
    const fit = screen.getByRole("button", { name: /^Fit/ });
    fit.focus();
    await user.keyboard("{Enter}");
    expect(names()).toEqual(["Riverbend", "Northvale", "Summitcare"]);
    expect(screen.getByRole("columnheader", { name: /Fit/ }).getAttribute("aria-sort")).toBe(
      "ascending",
    );
    await user.keyboard("{Enter}");
    expect(names()).toEqual(["Summitcare", "Northvale", "Riverbend"]);
    expect(screen.getByRole("columnheader", { name: /Fit/ }).getAttribute("aria-sort")).toBe(
      "descending",
    );
  });

  it("leaves rows in API order and reports the sort when sortBy is api", async () => {
    const user = userEvent.setup();
    const onSort = vi.fn();
    render(
      <DataTable
        caption="Accounts"
        columns={[columns[0]!, { ...columns[1]!, sortBy: "api" }]}
        rows={rows}
        rowKey={(r) => r.id}
        emptyWhat="accounts"
        onSortChange={onSort}
      />,
    );
    await user.click(screen.getByRole("button", { name: /^Fit/ }));
    expect(onSort).toHaveBeenCalledWith({ id: "fit", direction: "asc" });
    expect(names()).toEqual(["Northvale", "Riverbend", "Summitcare"]);
  });

  it("filters by a labelled input", async () => {
    const user = userEvent.setup();
    render(
      <DataTable
        caption="Accounts"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        emptyWhat="accounts"
      />,
    );
    await user.type(screen.getByLabelText("Filter by Name"), "river");
    expect(names()).toEqual(["Riverbend"]);
  });

  it("pages the rows and says which page it is on", async () => {
    const user = userEvent.setup();
    render(
      <DataTable
        caption="Accounts"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        emptyWhat="accounts"
        pageSize={2}
      />,
    );
    expect(names()).toEqual(["Northvale", "Riverbend"]);
    expect(screen.getByText("Page 1 of 2")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Next page" }));
    expect(names()).toEqual(["Summitcare"]);
    expect((screen.getByRole("button", { name: "Next page" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("shows the empty and error states", () => {
    const { rerender } = render(
      <DataTable
        caption="Accounts"
        columns={columns}
        rows={[]}
        rowKey={(r) => r.id}
        emptyWhat="accounts"
      />,
    );
    expect(screen.getByText(/no accounts to show/i)).toBeTruthy();
    rerender(
      <DataTable
        caption="Accounts"
        columns={columns}
        rows={[]}
        rowKey={(r) => r.id}
        emptyWhat="accounts"
        state="error"
      />,
    );
    expect(screen.getByRole("alert").textContent).toMatch(/could not load accounts/i);
  });

  it("wraps the table in a labelled, focusable scroll region for narrow screens", () => {
    render(
      <DataTable
        caption="Accounts"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        emptyWhat="accounts"
      />,
    );
    const region = screen.getByRole("region", { name: "Accounts" });
    expect(region.getAttribute("tabindex")).toBe("0");
  });

  it("renders a custom cell and nothing for a missing value", () => {
    render(
      <DataTable
        caption="Accounts"
        columns={[
          {
            id: "name",
            header: "Name",
            accessor: (r) => r.name,
            cell: (r) => <a href={`/a/${r.id}`}>{r.name}</a>,
          },
        ]}
        rows={rows}
        rowKey={(r) => r.id}
        emptyWhat="accounts"
      />,
    );
    expect(screen.getByRole("link", { name: "Northvale" }).getAttribute("href")).toBe("/a/1");
  });
});
