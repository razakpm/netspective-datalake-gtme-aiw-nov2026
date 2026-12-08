// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AccountsView } from "../src/app/accounts/accounts-view.js";
import { CatalogueApiError } from "../src/lib/catalogue-http.js";
import { account, fakeAccountsApi } from "./accounts-fakes.js";

afterEach(cleanup);

describe("the accounts list", () => {
  it("lists accounts with type, fit and a link to each workspace", async () => {
    render(<AccountsView permissions={["accounts.read"]} api={fakeAccountsApi()} />);
    const link = await screen.findByRole("link", { name: "Northvale HIE" });
    expect(link.getAttribute("href")).toBe("/accounts/acc-1/workspace");
    expect(screen.getByText("icp1: strong")).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: /ICP fit/ })).toBeTruthy();
  });

  it("sends the filters it was given", async () => {
    const api = fakeAccountsApi();
    render(<AccountsView permissions={["accounts.read"]} api={api} />);
    await screen.findByRole("link", { name: "Northvale HIE" });
    fireEvent.change(screen.getByLabelText("Type"), { target: { value: "health_system" } });
    fireEvent.change(screen.getByLabelText("ICP fit"), { target: { value: "strong" } });
    fireEvent.change(screen.getByLabelText("Priority eligible"), { target: { value: "true" } });
    fireEvent.change(screen.getByLabelText("Search"), { target: { value: "north" } });
    await waitFor(() =>
      expect(api.list).toHaveBeenLastCalledWith({
        orgType: "health_system",
        fit: "strong",
        eligible: "true",
        q: "north",
      }),
    );
  });

  it("loads more with the cursor", async () => {
    const list = vi
      .fn()
      .mockResolvedValueOnce({ items: [account()], nextCursor: "c1" })
      .mockResolvedValueOnce({
        items: [account({ id: "acc-9", name: "Lakeshore HIE" })],
        nextCursor: null,
      });
    render(<AccountsView permissions={["accounts.read"]} api={fakeAccountsApi({ list })} />);
    fireEvent.click(await screen.findByRole("button", { name: "Load more accounts" }));
    expect(await screen.findByRole("link", { name: "Lakeshore HIE" })).toBeTruthy();
    expect(list).toHaveBeenLastCalledWith({ cursor: "c1" });
  });

  it("shows the import link only with accounts.import", async () => {
    const { rerender } = render(
      <AccountsView permissions={["accounts.read"]} api={fakeAccountsApi()} />,
    );
    await screen.findByRole("link", { name: "Northvale HIE" });
    expect(screen.queryByRole("link", { name: "Import accounts" })).toBeNull();
    rerender(
      <AccountsView permissions={["accounts.read", "accounts.import"]} api={fakeAccountsApi()} />,
    );
    expect(await screen.findByRole("link", { name: "Import accounts" })).toBeTruthy();
  });

  it("shows the empty and error states", async () => {
    render(
      <AccountsView
        permissions={["accounts.read"]}
        api={fakeAccountsApi({ list: vi.fn(async () => ({ items: [], nextCursor: null })) })}
      />,
    );
    expect(await screen.findByText(/no accounts to show/i)).toBeTruthy();
    cleanup();
    render(
      <AccountsView
        permissions={["accounts.read"]}
        api={fakeAccountsApi({ list: vi.fn().mockRejectedValue(new CatalogueApiError(500, [])) })}
      />,
    );
    expect((await screen.findByRole("alert")).textContent).toMatch(/could not load accounts/i);
  });
});
