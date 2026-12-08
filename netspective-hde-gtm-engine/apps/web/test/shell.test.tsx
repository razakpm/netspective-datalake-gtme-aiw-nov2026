// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Can } from "../src/components/shell/Can.js";
import { EmptyState } from "../src/components/shell/EmptyState.js";
import { ErrorState } from "../src/components/shell/ErrorState.js";
import { FormError, errorProps } from "../src/components/shell/FormError.js";
import { HeldNotice } from "../src/components/shell/HeldNotice.js";
import { MutatingAction } from "../src/components/shell/MutatingAction.js";
import { PageShell } from "../src/components/shell/PageShell.js";
import { SafeText } from "../src/components/shell/SafeText.js";
import { SkipLink } from "../src/components/shell/SkipLink.js";

afterEach(cleanup);

describe("SkipLink", () => {
  it("jumps to the main region", () => {
    render(<SkipLink />);
    expect(screen.getByRole("link", { name: /skip to main content/i }).getAttribute("href")).toBe(
      "#main",
    );
  });
});

describe("PageShell", () => {
  it("renders the title, a one-line purpose, the work, then the evidence", () => {
    const { container } = render(
      <PageShell title="Signals" purpose="Review new signals." evidence={<p>Evidence body</p>}>
        <p>Work body</p>
      </PageShell>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Signals" })).toBeTruthy();
    const text = container.textContent ?? "";
    expect(text.indexOf("Signals")).toBeLessThan(text.indexOf("Review new signals."));
    expect(text.indexOf("Review new signals.")).toBeLessThan(text.indexOf("Work body"));
    expect(text.indexOf("Work body")).toBeLessThan(text.indexOf("Evidence body"));
    expect(screen.getByRole("heading", { level: 2, name: "Evidence" })).toBeTruthy();
  });
  it("omits the evidence section when there is none", () => {
    render(
      <PageShell title="T" purpose="P">
        <p>x</p>
      </PageShell>,
    );
    expect(screen.queryByRole("heading", { name: "Evidence" })).toBeNull();
  });
});

describe("Can", () => {
  it("renders children only when the permission is held (absent, not disabled)", () => {
    const { rerender } = render(
      <Can permission="signals.review" permissions={["signals.review"]}>
        <button>Review</button>
      </Can>,
    );
    expect(screen.getByRole("button", { name: "Review" })).toBeTruthy();
    rerender(
      <Can permission="signals.review" permissions={["signals.read"]}>
        <button>Review</button>
      </Can>,
    );
    expect(screen.queryByRole("button", { name: "Review" })).toBeNull();
  });
});

describe("MutatingAction", () => {
  it("renders only with its permission and marks the control data-mutates", () => {
    const { rerender } = render(
      <MutatingAction permission="claims.approve" permissions={["claims.approve"]}>
        <button>Approve</button>
      </MutatingAction>,
    );
    expect(screen.getByRole("button", { name: "Approve" }).getAttribute("data-mutates")).toBe(
      "true",
    );
    rerender(
      <MutatingAction permission="claims.approve" permissions={["claims.read"]}>
        <button>Approve</button>
      </MutatingAction>,
    );
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    expect(document.querySelectorAll("[data-mutates]")).toHaveLength(0);
  });
});

describe("FormError", () => {
  it("ties the error to its field and announces it politely", () => {
    const props = errorProps("name", "Name is required.");
    expect(props).toEqual({ "aria-invalid": true, "aria-describedby": "name-error" });
    render(
      <>
        <label htmlFor="name">Name</label>
        <input id="name" {...props} />
        <FormError fieldId="name" message="Name is required." />
      </>,
    );
    expect(screen.getByLabelText("Name").getAttribute("aria-describedby")).toBe("name-error");
    expect(document.getElementById("name-error")?.textContent).toBe("Name is required.");
    expect(document.querySelector("[aria-live='polite']")).toBeTruthy();
  });
  it("renders an empty live region and no field wiring without a message", () => {
    expect(errorProps("name", undefined)).toEqual({});
    render(<FormError fieldId="name" message={undefined} />);
    expect(document.querySelector("[aria-live='polite']")?.textContent).toBe("");
  });
});

describe("EmptyState and ErrorState", () => {
  it("gives the shared messages", () => {
    render(<EmptyState what="signals" />);
    expect(screen.getByText(/no signals to show/i)).toBeTruthy();
    cleanup();
    render(<ErrorState what="signals" />);
    expect(screen.getByRole("alert").textContent).toMatch(/could not load signals/i);
  });
});

describe("HeldNotice and SafeText", () => {
  it("shows held and never content", () => {
    render(<HeldNotice />);
    expect(screen.getByText(/held/i)).toBeTruthy();
    expect(document.body.textContent).not.toContain("phi_check ");
  });
  it("renders markup as text, never HTML", () => {
    const { container } = render(<SafeText text={'<img src=x onerror="alert(1)"><b>x</b>'} />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("b")).toBeNull();
    expect(container.textContent).toContain("<img");
  });
});
