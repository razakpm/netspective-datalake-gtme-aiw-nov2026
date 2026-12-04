import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readMime } from "../../src/index.js";

// Feature 010 task T027 (research R-06) over tests/fixtures/replies/mime.
const eml = (name: string) =>
  readFileSync(
    join(import.meta.dirname, "../../../../tests/fixtures/replies/mime", `${name}.eml`),
    "utf8",
  );

describe("readMime", () => {
  it("reads headers, thread ids and the plain body", () => {
    const m = readMime(eml("plain-interested"));
    expect(m).toMatchObject({
      fromAddress: "alex.interop@northvale-hie.example",
      subject: "Re: A practical note on sender onboarding",
      messageId: "<reply-1@northvale-hie.example>",
      inReplyTo: "<THREAD_REF>",
      references: ["<THREAD_REF>"],
      autoSubmitted: false,
      attachments: 0,
    });
    expect(m.text).toContain("Sam Pilot owns the rejection review");
  });
  it("prefers text/plain in multipart/alternative and reduces html-only to text", () => {
    expect(readMime(eml("multipart-alternative")).text).toBe(
      "We have a question about the session format.",
    );
    expect(readMime(eml("html-only")).text).toContain("Not now, maybe in the spring.");
    expect(readMime(eml("html-only")).text).not.toContain("<p>");
  });
  it("decodes quoted-printable, base64, latin-1 and encoded-word subjects", () => {
    expect(readMime(eml("quoted-printable")).text).toBe(
      "Please remove me from your mailing list. Thank you – Alex",
    );
    expect(readMime(eml("base64")).text).toBe("We are not interested at this time.");
    expect(readMime(eml("latin1")).text).toContain("intéressant");
    expect(readMime(eml("encoded-subject")).subject).toBe("Re: Sender readiness – question");
  });
  it("counts attachments and never returns them", () => {
    const m = readMime(eml("attachment"));
    expect(m.attachments).toBe(1);
    expect(m.text).toBe("See the attached spec, we are interested.");
    expect(m.text).not.toContain("JVBER");
  });
  it("recognises auto-replies and out-of-office messages", () => {
    expect(readMime(eml("auto-replied")).autoSubmitted).toBe(true);
    expect(readMime(eml("out-of-office")).outOfOffice).toBe(true);
    expect(readMime(eml("plain-interested")).outOfOffice).toBe(false);
  });
  it("reads a forwarded reply's own sender and survives hostile input", () => {
    expect(readMime(eml("forwarded-other-address")).fromAddress).toBe(
      "casey.colleague@northvale-hie.example",
    );
    const deep = Array.from(
      { length: 20 },
      (_, i) => `Content-Type: multipart/mixed; boundary="b${i}"\r\n\r\n--b${i}\r\n`,
    ).join("");
    expect(() => readMime(deep)).not.toThrow();
    expect(() => readMime("")).not.toThrow();
    expect(readMime("x".repeat(2_000_000)).text.length).toBeLessThanOrEqual(1_048_576);
  });
});
