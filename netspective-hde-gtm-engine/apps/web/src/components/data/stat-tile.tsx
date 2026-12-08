import { Card, CardContent, CardHeader, CardTitle } from "../ui/card.js";
import { Skeleton } from "../ui/skeleton.js";
import { ErrorState } from "../shell/ErrorState.js";

// A dashboard tile (feature 013, FR-004): a count, the few most urgent items as links, and a link to the
// destination. Each tile has its own loading, ready and error state so one failure never blanks the page.

export interface TileItem {
  label: string;
  href: string;
}

export type TileState =
  | { state: "loading" }
  | { state: "error" }
  | { state: "ready"; count: number; items: TileItem[]; capped: boolean };

export function StatTile({
  title,
  href,
  state,
}: {
  title: string;
  href: string;
  state: TileState;
}) {
  const headingId = `tile-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <Card aria-labelledby={headingId}>
      <CardHeader>
        <CardTitle id={headingId}>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        {state.state === "loading" ? <Skeleton className="h-10 w-full" /> : null}
        {state.state === "error" ? <ErrorState what={title.toLowerCase()} /> : null}
        {state.state === "ready" ? (
          <>
            <p className="text-3xl font-semibold">
              {state.capped ? `${state.count}+` : state.count}
            </p>
            {state.count === 0 ? <p className="text-text-muted">Nothing waiting.</p> : null}
            {state.items.length > 0 ? (
              <ul className="mt-2 space-y-1">
                {state.items.map((item) => (
                  <li key={item.href + item.label}>
                    <a className="text-link underline" href={item.href}>
                      {item.label}
                    </a>
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        ) : null}
        <p className="mt-2">
          <a className="text-link underline" href={href}>
            View all {title.toLowerCase()}
          </a>
        </p>
      </CardContent>
    </Card>
  );
}
