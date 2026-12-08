"use client";
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type ColumnFiltersState,
  type SortingState,
} from "@tanstack/react-table";
import { useMemo, useState, type ReactNode } from "react";
import { Button } from "../ui/button.js";
import { Input } from "../ui/input.js";
import { Label } from "../ui/label.js";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../ui/table.js";
import { EmptyState } from "../shell/EmptyState.js";
import { ErrorState } from "../shell/ErrorState.js";

// The shared list component (feature 013, data-model.md "Table column definition"). A real <table> with a
// caption and header scopes; sortable headers are buttons with aria-sort; wide tables scroll inside a labelled,
// focusable region so nothing is cut off at tablet width.

export interface DataColumn<T> {
  id: string;
  header: string;
  accessor: (row: T) => string | number | null | undefined;
  sortable?: boolean;
  /** `api`: the API sorts, the table only reports the choice. `browser` (default): the table sorts. */
  sortBy?: "api" | "browser";
  filterable?: boolean;
  cell?: (row: T) => ReactNode;
}

export interface SortChange {
  id: string;
  direction: "asc" | "desc";
}

export interface DataTableProps<T> {
  caption: string;
  columns: DataColumn<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  emptyWhat: string;
  state?: "ready" | "error";
  pageSize?: number;
  onSortChange?: (sort: SortChange) => void;
}

export function DataTable<T>({
  caption,
  columns,
  rows,
  rowKey,
  emptyWhat,
  state = "ready",
  pageSize = 25,
  onSortChange,
}: DataTableProps<T>) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [filters, setFilters] = useState<ColumnFiltersState>([]);
  const [apiSortState, setApiSortState] = useState<Record<string, "asc" | "desc">>({});

  const defs = useMemo<ColumnDef<T>[]>(
    () =>
      columns.map((c) => ({
        id: c.id,
        header: c.header,
        accessorFn: (row) => c.accessor(row) ?? "",
        sortDescFirst: false,
        enableSorting: !!c.sortable && c.sortBy !== "api",
        enableColumnFilter: !!c.filterable,
        filterFn: "includesString",
        cell: (ctx) =>
          c.cell ? c.cell(ctx.row.original) : String(c.accessor(ctx.row.original) ?? ""),
      })),
    [columns],
  );

  const table = useReactTable({
    data: rows as T[],
    columns: defs,
    state: { sorting, columnFilters: filters },
    onSortingChange: setSorting,
    onColumnFiltersChange: setFilters,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize } },
    getRowId: (row) => rowKey(row),
  });

  if (state === "error") return <ErrorState what={emptyWhat} />;
  if (rows.length === 0) return <EmptyState what={emptyWhat} />;

  const pageCount = Math.max(table.getPageCount(), 1);
  const pageIndex = table.getState().pagination.pageIndex;
  const filterable = columns.filter((c) => c.filterable);
  const apiSort = (id: string) => {
    const current = apiSortState[id];
    const direction = current === "asc" ? "desc" : "asc";
    setApiSortState({ [id]: direction });
    onSortChange?.({ id, direction });
  };
  return (
    <div className="space-y-2">
      {filterable.length > 0 ? (
        <div className="flex flex-wrap gap-3">
          {filterable.map((c) => (
            <div key={c.id} className="flex items-center gap-2">
              <Label htmlFor={`filter-${c.id}`}>Filter by {c.header}</Label>
              <Input
                id={`filter-${c.id}`}
                className="w-48"
                value={String(filters.find((f) => f.id === c.id)?.value ?? "")}
                onChange={(e) => table.getColumn(c.id)?.setFilterValue(e.target.value || undefined)}
              />
            </div>
          ))}
        </div>
      ) : null}
      <div role="region" aria-label={caption} tabIndex={0} className="overflow-x-auto">
        <Table>
          <TableCaption className="sr-only">{caption}</TableCaption>
          <TableHeader>
            <TableRow>
              {table.getHeaderGroups()[0]!.headers.map((h) => {
                const col = columns.find((c) => c.id === h.column.id)!;
                const sortedBy = h.column.getIsSorted();
                const apiDirection = apiSortState[col.id];
                const ariaSort =
                  col.sortBy === "api"
                    ? apiDirection === "asc"
                      ? "ascending"
                      : apiDirection === "desc"
                        ? "descending"
                        : "none"
                    : sortedBy === "asc"
                      ? "ascending"
                      : sortedBy === "desc"
                        ? "descending"
                        : "none";
                return (
                  <TableHead key={h.id} aria-sort={col.sortable ? ariaSort : undefined}>
                    {col.sortable ? (
                      <Button
                        variant="link"
                        onClick={
                          col.sortBy === "api"
                            ? () => apiSort(col.id)
                            : h.column.getToggleSortingHandler()
                        }
                      >
                        {col.header}
                        <span aria-hidden="true">
                          {ariaSort === "ascending" ? " ▲" : ariaSort === "descending" ? " ▼" : ""}
                        </span>
                      </Button>
                    ) : (
                      col.header
                    )}
                  </TableHead>
                );
              })}
            </TableRow>
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.map((row) => (
              <TableRow key={row.id}>
                {row.getVisibleCells().map((cell) => (
                  <TableCell key={cell.id}>
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {table.getFilteredRowModel().rows.length === 0 ? (
        <EmptyState what={emptyWhat} hint="Clear a filter to see more." />
      ) : null}
      {pageCount > 1 ? (
        <nav aria-label={`${caption} pages`} className="flex items-center gap-2 text-sm">
          <Button disabled={!table.getCanPreviousPage()} onClick={() => table.previousPage()}>
            Previous page
          </Button>
          <span aria-live="polite">{`Page ${pageIndex + 1} of ${pageCount}`}</span>
          <Button disabled={!table.getCanNextPage()} onClick={() => table.nextPage()}>
            Next page
          </Button>
        </nav>
      ) : null}
    </div>
  );
}
