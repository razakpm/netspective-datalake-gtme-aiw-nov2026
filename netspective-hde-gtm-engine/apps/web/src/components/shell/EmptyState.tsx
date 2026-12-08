export function EmptyState({ what, hint }: { what: string; hint?: string }) {
  return (
    <div className="rounded-md border border-dashed border-border-strong p-4 text-sm text-text-muted">
      <p>No {what} to show.</p>
      {hint ? <p>{hint}</p> : null}
    </div>
  );
}
