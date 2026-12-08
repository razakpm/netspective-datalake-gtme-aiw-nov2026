// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Can } from "../src/components/shell/Can.js";
import { MutatingAction } from "../src/components/shell/MutatingAction.js";

describe("Can and MutatingAction", () => {
  it("render the control only with the right (absent, not disabled)", () => {
    render(
      <>
        <Can permission="a.edit" permissions={["a.read"]}>
          <button>hidden</button>
        </Can>
        <MutatingAction permission="a.edit" permissions={["a.read"]}>
          <button>hidden too</button>
        </MutatingAction>
      </>,
    );
    expect(screen.queryByRole("button")).toBeNull();
  });
  it("mark a held control as mutating", () => {
    render(
      <MutatingAction permission="a.edit" permissions={["a.edit"]}>
        <button>Save</button>
      </MutatingAction>,
    );
    expect(screen.getByRole("button", { name: "Save" }).getAttribute("data-mutates")).toBe("true");
  });
});
