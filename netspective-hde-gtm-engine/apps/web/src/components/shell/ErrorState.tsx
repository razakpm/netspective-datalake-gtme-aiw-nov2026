export function ErrorState({ what }: { what: string }) {
  return (
    <div role="alert" className="rounded-md border border-danger p-4 text-sm text-danger">
      Could not load {what}. Reload the page to try again.
    </div>
  );
}
