import type { ReactNode } from "react";

/** The page structure of FR-013: title, one-line purpose, the work, then the evidence behind it. */
export function PageShell({
  title,
  purpose,
  children,
  evidence,
}: {
  title: string;
  purpose: string;
  children: ReactNode;
  evidence?: ReactNode;
}) {
  return (
    <div className="mx-auto max-w-6xl px-4 py-4">
      <header className="mb-4">
        <h1 className="text-2xl font-semibold">{title}</h1>
        <p className="text-text-muted">{purpose}</p>
      </header>
      <div className="space-y-4">{children}</div>
      {evidence ? (
        <section aria-labelledby="evidence-heading" className="mt-6">
          <h2 id="evidence-heading" className="mb-2 text-lg font-semibold">
            Evidence
          </h2>
          {evidence}
        </section>
      ) : null}
    </div>
  );
}
