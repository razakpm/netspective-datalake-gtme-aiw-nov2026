// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReplyInbox } from "../src/app/replies/reply-inbox.js";
import { CatalogueApiError } from "../src/lib/catalogue-http.js";
import { fakeRepliesApi, summary } from "./replies-fakes.js";

// Feature 010 task T052.
afterEach(cleanup);
describe("the reply inbox", () => {
  it("lists replies with their category, badges and preview, and filters", async () => {
    const api = fakeRepliesApi({
      list: vi.fn().mockResolvedValue({
        items: [
          summary(),
          summary({
            id: "r2",
            hold: "held_phi",
            preview: null,
            matched: false,
            accountName: null,
            category: null,
          }),
        ],
      }),
    });
    render(<ReplyInbox api={api} />);
    expect((await screen.findByRole("link", { name: /Northvale HIE/ })).getAttribute("href")).toBe(
      "/replies/r1",
    );
    expect(screen.getByText(/Interested \(suggested\)/)).toBeTruthy();
    expect(screen.getByText(/Sam Pilot owns the rejection review/)).toBeTruthy();
    expect(screen.getByText(/Held: possible patient information/)).toBeTruthy();
    expect(
      screen.getAllByRole("listitem").some((li) => li.textContent?.includes(" · Unmatched")),
    ).toBe(true);
    fireEvent.change(screen.getByLabelText("Show"), { target: { value: "held" } });
    await waitFor(() =>
      expect(api.list).toHaveBeenLastCalledWith({ filter: "held", category: "" }),
    );
    fireEvent.change(screen.getByLabelText("Category"), { target: { value: "question" } });
    await waitFor(() =>
      expect(api.list).toHaveBeenLastCalledWith({ filter: "held", category: "question" }),
    );
  });
  it("never shows a held reply's preview, and shows empty and error states", async () => {
    render(
      <ReplyInbox
        api={fakeRepliesApi({
          list: vi.fn().mockResolvedValue({
            items: [summary({ hold: "held_phi", preview: "should not show" })],
          }),
        })}
      />,
    );
    await screen.findByText(/Held/);
    expect(screen.queryByText("should not show")).toBeNull();
    cleanup();
    render(<ReplyInbox api={fakeRepliesApi({ list: vi.fn().mockResolvedValue({ items: [] }) })} />);
    expect(await screen.findByText("No replies match.")).toBeTruthy();
    cleanup();
    render(
      <ReplyInbox
        api={fakeRepliesApi({ list: vi.fn().mockRejectedValue(new CatalogueApiError(403, [])) })}
      />,
    );
    expect((await screen.findByRole("alert")).textContent).toMatch(/permission/);
  });
});
