// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Alert } from "../src/components/ui/alert.js";
import { Badge } from "../src/components/ui/badge.js";
import { Button } from "../src/components/ui/button.js";
import { Card, CardContent, CardTitle } from "../src/components/ui/card.js";
import { Input } from "../src/components/ui/input.js";
import { Label } from "../src/components/ui/label.js";
import { Skeleton } from "../src/components/ui/skeleton.js";
import { cn } from "../src/lib/cn.js";

afterEach(cleanup);

describe("cn", () => {
  it("merges conflicting Tailwind classes and drops falsy values", () => {
    expect(cn("px-2", false, "px-4")).toBe("px-4");
  });
});

describe("Button", () => {
  it("defaults to type=button so it never submits a form by accident", () => {
    render(<Button>Save</Button>);
    expect(screen.getByRole("button", { name: "Save" }).getAttribute("type")).toBe("button");
  });
  it("marks the primary variant with the tablet target class", () => {
    render(<Button variant="primary">Go</Button>);
    expect(screen.getByRole("button", { name: "Go" }).className).toContain("primary-action");
  });
  it("renders the child element with asChild and keeps the styling", () => {
    render(
      <Button asChild>
        <a href="/x">Open</a>
      </Button>,
    );
    const link = screen.getByRole("link", { name: "Open" });
    expect(link.className).toContain("min-h-6");
    expect(link.getAttribute("type")).toBeNull();
  });
  it("passes aria attributes and disabled", () => {
    render(
      <Button aria-label="Close panel" disabled>
        x
      </Button>,
    );
    const b = screen.getByRole("button", { name: "Close panel" });
    expect((b as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("Badge", () => {
  it("applies the evidence pattern class for its tone", () => {
    render(<Badge tone="evidence-ai">AI hypothesis</Badge>);
    expect(screen.getByText("AI hypothesis").className).toContain("evidence-ai");
  });
});

describe("Card", () => {
  it("renders a section with a heading", () => {
    render(
      <Card aria-label="Tile">
        <CardTitle>Title</CardTitle>
        <CardContent>Body</CardContent>
      </Card>,
    );
    expect(screen.getByRole("region", { name: "Tile" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Title" })).toBeTruthy();
  });
});

describe("Label and Input", () => {
  it("associates the label with the input", () => {
    render(
      <>
        <Label htmlFor="q">Search</Label>
        <Input id="q" />
      </>,
    );
    expect(screen.getByLabelText("Search")).toBeTruthy();
  });
});

describe("Skeleton and Alert", () => {
  it("announces loading as busy", () => {
    render(<Skeleton />);
    expect(screen.getByRole("status", { name: "Loading" }).getAttribute("aria-busy")).toBe("true");
  });
  it("uses role alert for danger and status for info", () => {
    render(
      <>
        <Alert tone="danger">Bad</Alert>
        <Alert>Fine</Alert>
      </>,
    );
    expect(screen.getByRole("alert").textContent).toBe("Bad");
    expect(screen.getByRole("status").textContent).toBe("Fine");
  });
});
