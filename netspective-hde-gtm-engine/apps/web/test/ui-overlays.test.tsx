// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "../src/components/ui/dialog.js";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../src/components/ui/select.js";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../src/components/ui/tabs.js";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../src/components/ui/table.js";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../src/components/ui/tooltip.js";

afterEach(cleanup);

describe("Dialog", () => {
  function Example() {
    return (
      <Dialog>
        <DialogTrigger>Open evidence</DialogTrigger>
        <DialogContent>
          <DialogTitle>Evidence</DialogTitle>
          <DialogDescription>Details</DialogDescription>
          <button>Inside</button>
        </DialogContent>
      </Dialog>
    );
  }

  it("opens, traps focus inside, closes on Escape and returns focus to the trigger", async () => {
    const user = userEvent.setup();
    render(<Example />);
    const trigger = screen.getByRole("button", { name: "Open evidence" });
    await user.click(trigger);
    const dialog = screen.getByRole("dialog", { name: "Evidence" });
    expect(dialog).toBeTruthy();
    for (let i = 0; i < 4; i++) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});

describe("Tabs", () => {
  it("moves between tabs with the arrow keys", async () => {
    const user = userEvent.setup();
    render(
      <Tabs defaultValue="a">
        <TabsList aria-label="Sections">
          <TabsTrigger value="a">First</TabsTrigger>
          <TabsTrigger value="b">Second</TabsTrigger>
        </TabsList>
        <TabsContent value="a">One</TabsContent>
        <TabsContent value="b">Two</TabsContent>
      </Tabs>,
    );
    await user.click(screen.getByRole("tab", { name: "First" }));
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Second" }));
    expect(screen.getByRole("tab", { name: "Second" }).getAttribute("aria-selected")).toBe("true");
  });
});

describe("Table", () => {
  it("renders a caption and column and row headers with scope", () => {
    render(
      <Table>
        <TableCaption>Accounts</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Fit</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableHead scope="row">Northvale</TableHead>
            <TableCell>High</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );
    expect(screen.getByRole("table", { name: "Accounts" })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "Name" }).getAttribute("scope")).toBe("col");
    expect(screen.getByRole("rowheader", { name: "Northvale" }).getAttribute("scope")).toBe("row");
  });
});

describe("Select and Tooltip", () => {
  it("renders a labelled select trigger", () => {
    render(
      <Select defaultValue="a">
        <SelectTrigger aria-label="Filter">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="a">A</SelectItem>
        </SelectContent>
      </Select>,
    );
    expect(screen.getByRole("combobox", { name: "Filter" })).toBeTruthy();
  });
  it("reveals tooltip text on keyboard focus", async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider delayDuration={0}>
        <Tooltip>
          <TooltipTrigger>Why</TooltipTrigger>
          <TooltipContent>Because</TooltipContent>
        </Tooltip>
      </TooltipProvider>,
    );
    await user.tab();
    expect((await screen.findAllByText("Because")).length).toBeGreaterThan(0);
  });
});
