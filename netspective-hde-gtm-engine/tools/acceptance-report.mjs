#!/usr/bin/env node
// Failure report of the acceptance suite (feature 014, FR-021, SC-007): reads the Vitest JSON results and
// prints, for each failing check, its owner tag, its place, and the expected and actual result, with
// anything that looks like personal or patient content replaced. A ticket can be written from it alone.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PATTERNS = [
  /\b\d{3}-\d{2}-\d{4}\b/g, // SSN
  /\bMRN[\s:#-]*[A-Z0-9-]{4,}\b/gi, // medical record number
  /\b(?:19|20)\d{2}-\d{2}-\d{2}\b/g, // date that may be a birth date
  /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g, // email address
  /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/g, // bearer token
  /\b\d{9,}\b/g, // long digit run
];

export function redact(text) {
  let out = String(text);
  for (const re of PATTERNS) out = out.replace(re, "[redacted]");
  return out.length > 600 ? `${out.slice(0, 600)}…` : out;
}

const OWNER = /^\[(\d{3}\s[^\]]+)\]/;

export function renderReport(results) {
  const failures = [];
  for (const file of results.testResults ?? []) {
    for (const t of file.assertionResults ?? []) {
      if (t.status !== "failed") continue;
      const title = t.fullName ?? t.title;
      const owner = OWNER.exec(title) ?? OWNER.exec((t.ancestorTitles ?? []).join(" ")) ?? null;
      const message = (t.failureMessages ?? []).join("\n");
      const expected = /Expected[^\n]*\n?[^\n]*/i.exec(message)?.[0] ?? "";
      const actual = /Received[^\n]*\n?[^\n]*/i.exec(message)?.[0] ?? "";
      failures.push({
        title: redact(title),
        owner: owner ? owner[1] : "unknown owner",
        file: String(file.name ?? "").replace(/^.*\/(tests\/acceptance\/)/, "$1"),
        expected: redact(expected),
        actual: redact(actual || message.split("\n")[0] || ""),
      });
    }
  }
  const lines = [`Acceptance suite: ${failures.length} failing check(s)`, ""];
  failures.forEach((f, i) => {
    lines.push(`${i + 1}. ${f.title}`);
    lines.push(`   owner:    ${f.owner}`);
    lines.push(`   file:     ${f.file}`);
    if (f.expected) lines.push(`   expected: ${f.expected.trim()}`);
    lines.push(`   actual:   ${f.actual.trim()}`);
    lines.push("");
  });
  return lines.join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const input = process.argv[2] ?? "acceptance-results.json";
  if (!existsSync(input)) {
    console.error(`acceptance report: ${input} not found (run pnpm test:acceptance first)`);
    process.exit(2);
  }
  const report = renderReport(JSON.parse(readFileSync(input, "utf8")));
  writeFileSync("acceptance-report.txt", report);
  console.log(report);
}
