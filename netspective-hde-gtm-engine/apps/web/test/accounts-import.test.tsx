// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ImportForm } from "../src/app/accounts/import/import-form.js";
import { CatalogueApiError } from "../src/lib/catalogue-http.js";
import { fakeAccountsApi } from "./accounts-fakes.js";

afterEach(cleanup);
const csv = () =>
  new File(["name,type\nNorthvale,health_information_exchange\n"], "accounts.csv", {
    type: "text/csv",
  });
const pick = () =>
  fireEvent.change(screen.getByLabelText("CSV file"), { target: { files: [csv()] } });

describe("the account import", () => {
  it("imports the file and shows counts and per-row reasons, never row content", async () => {
    const api = fakeAccountsApi();
    render(<ImportForm permissions={["accounts.import"]} api={api} />);
    pick();
    fireEvent.click(screen.getByRole("button", { name: "Import accounts" }));
    const result = await screen.findByRole("region", { name: "Import result" });
    expect(api.importCsv).toHaveBeenCalledWith(expect.stringContaining("Northvale"), false);
    expect(result.textContent).toMatch(/2 rows/);
    expect(result.textContent).toMatch(/created: 1/);
    expect(result.textContent).toMatch(/missing name/);
    expect(result.textContent).not.toMatch(/Northvale/);
  });

  it("a trial run asks the API for a dry run", async () => {
    const api = fakeAccountsApi();
    render(<ImportForm permissions={["accounts.import"]} api={api} />);
    pick();
    fireEvent.click(screen.getByRole("button", { name: /Trial run/ }));
    await waitFor(() => expect(api.importCsv).toHaveBeenCalledWith(expect.any(String), true));
  });

  it("asks for a file first, with the error tied to the field", async () => {
    render(<ImportForm permissions={["accounts.import"]} api={fakeAccountsApi()} />);
    fireEvent.click(screen.getByRole("button", { name: "Import accounts" }));
    expect(await screen.findByText("Choose a CSV file first.")).toBeTruthy();
    expect(screen.getByLabelText("CSV file").getAttribute("aria-describedby")).toBe("csv-error");
  });

  it("shows a refused file plainly", async () => {
    const api = fakeAccountsApi({
      importCsv: vi.fn().mockRejectedValue(new CatalogueApiError(422, [])),
    });
    render(<ImportForm permissions={["accounts.import"]} api={api} />);
    pick();
    fireEvent.click(screen.getByRole("button", { name: "Import accounts" }));
    expect(await screen.findByText("Please check the details and try again.")).toBeTruthy();
  });

  it("has no import button without the right", () => {
    render(<ImportForm permissions={["accounts.read"]} api={fakeAccountsApi()} />);
    expect(screen.queryByRole("button", { name: "Import accounts" })).toBeNull();
  });
});
