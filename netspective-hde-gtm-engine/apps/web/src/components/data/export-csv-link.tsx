/** A plain link to the API's CSV of the screen's current filters; a read, so it is not a MutatingAction. */
export function ExportCsvLink({
  href,
  label,
  computedAt,
}: {
  href: string;
  label: string;
  computedAt?: string;
}) {
  return (
    <span className="inline-flex items-center gap-2 text-sm">
      <a className="text-link underline" href={href}>
        Export {label} as CSV
      </a>
      {computedAt ? <span className="text-text-muted">Computed {computedAt}</span> : null}
    </span>
  );
}
