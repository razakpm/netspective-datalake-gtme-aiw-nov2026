import { describe, expect, it } from "vitest";
import { FakeEmail } from "@gtm/providers";
import { AcceptanceNetworkError, expectNoProhibitedToModel, expectNothingSent } from "./setup.js";
import { freshStack } from "./stack.js";

describe("[014 FR-028] the setup file", () => {
  it("fails a stray fetch by name", async () => {
    await expect(fetch("https://x.example/path")).rejects.toBeInstanceOf(AcceptanceNetworkError);
  });
  it("fails a stray http request by name", async () => {
    const http = await import("node:http");
    expect(() => http.default.request("http://x.example/")).toThrow(AcceptanceNetworkError);
  });
  it("reports a message that reached the email provider", async () => {
    const email = new FakeEmail();
    expectNothingSent({ email });
    await email.send({
      to: "x@acceptance.example",
      from: "y@acceptance.example",
      subject: "s",
      text: "t",
      html: "<p>t</p>",
    } as never);
    expect(() => expectNothingSent({ email })).toThrow(/reached the email provider/);
  });
  it("reports prohibited content that reached the model", () => {
    const fakeLlm = { calls: [{ instructions: "do", dataBlocks: [{ text: "MRN 123" }] }] };
    expect(() => expectNoProhibitedToModel({ fakeLlm }, (t) => t.includes("MRN"))).toThrow(
      /reached the model/,
    );
    expect(() => expectNoProhibitedToModel({ fakeLlm }, () => false)).not.toThrow();
  });
  it("gives an unscripted model call a named failure instead of a default", async () => {
    const stack = await freshStack();
    try {
      const result = await stack.fx.fakeLlm.complete({
        task: "never_scripted",
        instructions: "x",
        dataBlocks: [],
        tools: [],
      } as never);
      expect(result.ok).toBe(false);
    } finally {
      await stack.close();
    }
  });
});
