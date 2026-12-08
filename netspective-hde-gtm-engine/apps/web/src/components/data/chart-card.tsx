"use client";
import { useId, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardHeader, CardTitle } from "../ui/card.js";
import { Button } from "../ui/button.js";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../ui/table.js";

// A bar chart with an accessible name, a text summary and a table alternative (feature 013, research R-10).
// Recharts draws SVG whose tooltips a keyboard cannot reach, so the table carries the exact values.

export type ChartCell =
  { state: "value"; value: number } | { state: "no_data" } | { state: "not_applicable" };

export interface ChartDatum {
  label: string;
  values: Record<string, ChartCell>;
}

export interface ChartSeries {
  key: string;
  label: string;
}

export interface ChartTarget {
  value: number;
  status: "hypothesis" | "measured" | "replaced";
  source: string;
  reviewedAt: string;
}

// Series differ by pattern as well as colour (WCAG 1.4.1): a stripe angle and a colour per index.
const PALETTE = ["#1e40af", "#92400e", "#166534", "#6b21a8"];
const ANGLES = [45, -45, 0, 90];

const cellText = (c: ChartCell | undefined): string =>
  !c || c.state === "no_data"
    ? "No data"
    : c.state === "not_applicable"
      ? "Not applicable"
      : String(c.value);

export function ChartCard({
  title,
  summary,
  series,
  data,
  target,
}: {
  title: string;
  summary: string;
  series: ChartSeries[];
  data: ChartDatum[];
  target?: ChartTarget;
}) {
  const [asTable, setAsTable] = useState(false);
  const id = useId();
  const hasValues = data.some((d) => Object.values(d.values).some((c) => c.state === "value"));
  // Missing values are left out of the chart (undefined), never drawn as a zero bar.
  const chartData = data.map((d) => ({
    label: d.label,
    ...Object.fromEntries(
      series.map((s) => [
        s.key,
        d.values[s.key]?.state === "value"
          ? (d.values[s.key] as { value: number }).value
          : undefined,
      ]),
    ),
  }));
  return (
    <Card aria-labelledby={`${id}-title`}>
      <CardHeader>
        <CardTitle id={`${id}-title`}>{title}</CardTitle>
        <Button
          aria-expanded={asTable}
          aria-controls={`${id}-table`}
          onClick={() => setAsTable((v) => !v)}
        >
          {asTable ? "Hide table" : "Show as table"}
        </Button>
      </CardHeader>
      <p className="mb-2 text-sm">{summary}</p>
      {target ? (
        <p className="mb-2 text-sm text-text-muted">
          Target {target.value} ({target.status}) from {target.source}, reviewed {target.reviewedAt}
        </p>
      ) : null}
      <ul aria-label="Series" className="mb-2 flex flex-wrap gap-3 text-sm">
        {series.map((s, i) => (
          <li key={s.key} className="flex items-center gap-1">
            <svg width="16" height="16" aria-hidden="true">
              <rect
                width="16"
                height="16"
                fill={`url(#${id}-p${i})`}
                stroke={PALETTE[i % PALETTE.length]}
              />
            </svg>
            {s.label}
          </li>
        ))}
      </ul>
      {!hasValues ? (
        <p className="text-sm text-text-muted">There is no data to chart yet.</p>
      ) : (
        <div role="img" aria-label={`${title}: ${summary}`} className="h-60 w-full">
          <ResponsiveContainer
            width="100%"
            height="100%"
            initialDimension={{ width: 600, height: 240 }}
          >
            <BarChart data={chartData}>
              <defs>
                {series.map((s, i) => (
                  <pattern
                    key={s.key}
                    id={`${id}-p${i}`}
                    width="6"
                    height="6"
                    patternUnits="userSpaceOnUse"
                    patternTransform={`rotate(${ANGLES[i % ANGLES.length]})`}
                  >
                    <rect width="6" height="6" fill="#ffffff" />
                    <rect width="3" height="6" fill={PALETTE[i % PALETTE.length]} />
                  </pattern>
                ))}
              </defs>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="label" />
              <YAxis />
              {target ? (
                <ReferenceLine y={target.value} stroke="#b91c1c" strokeDasharray="6 3" />
              ) : null}
              {series.map((s, i) => (
                <Bar
                  key={s.key}
                  dataKey={s.key}
                  name={s.label}
                  fill={`url(#${id}-p${i})`}
                  stroke={PALETTE[i % PALETTE.length]}
                  isAnimationActive={false}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
      {asTable ? (
        <div id={`${id}-table`} className="mt-2 overflow-x-auto">
          <Table>
            <TableCaption className="sr-only">{title}</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>Category</TableHead>
                {series.map((s) => (
                  <TableHead key={s.key}>{s.label}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((d) => (
                <TableRow key={d.label}>
                  <TableHead scope="row">{d.label}</TableHead>
                  {series.map((s) => (
                    <TableCell key={s.key}>{cellText(d.values[s.key])}</TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : null}
    </Card>
  );
}
