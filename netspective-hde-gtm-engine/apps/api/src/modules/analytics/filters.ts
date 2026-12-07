import { ICP_FILTERS, OFFER_FILTERS, type IcpFilter, type OfferFilter } from "@gtm/domain";
import { z } from "zod";
import { CatalogueRefusal } from "../../platform/catalogue.js";

// The filters every KPI and report accepts (FR-026): the period, the ICP and the offer. A missing or reversed period is
// refused with `invalid_period`; the filters are echoed with every figure.

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const QuerySchema = z
  .object({
    from: date,
    to: date,
    icp: z.enum(["all", "icp_1", "icp_2"]).default("all"),
    offer: z.enum(["all", "offer_1", "offer_5", "offer_6"]).default("all"),
    group: z
      .enum(["icp_acquisition", "offer1", "offer6", "offer5", "pipeline", "operations"])
      .optional(),
    format: z.enum(["json", "csv"]).optional(),
  })
  .strict();

export interface Filters {
  from: string;
  to: string;
  icp: IcpFilter;
  offer: OfferFilter;
}
export interface KpiQuery extends Filters {
  group?: "icp_acquisition" | "offer1" | "offer6" | "offer5" | "pipeline" | "operations";
  format: "json" | "csv";
}

const invalid = (detail: string) =>
  new CatalogueRefusal(422, "Invalid period", ["invalid_period"], [], detail);

export function parseQuery(raw: unknown, defaults: Partial<Filters> = {}): KpiQuery {
  const merged = { ...defaults, ...((raw ?? {}) as Record<string, unknown>) };
  const parsed = QuerySchema.safeParse(merged);
  if (!parsed.success) throw invalid("Give a period as from and to dates (YYYY-MM-DD).");
  const q = parsed.data;
  if (
    Number.isNaN(Date.parse(`${q.from}T00:00:00.000Z`)) ||
    Number.isNaN(Date.parse(`${q.to}T00:00:00.000Z`))
  ) {
    throw invalid("The dates are not real dates.");
  }
  if (q.from > q.to) throw invalid("The period starts after it ends.");
  return {
    from: q.from,
    to: q.to,
    icp: q.icp,
    offer: q.offer,
    format: q.format ?? "json",
    ...(q.group ? { group: q.group } : {}),
  };
}

export const icpKeyOf = (f: Filters): string | null => ICP_FILTERS[f.icp];
export const offerKeyOfFilter = (f: Filters): string | null => OFFER_FILTERS[f.offer];
export const echo = (f: Filters): Filters => ({
  from: f.from,
  to: f.to,
  icp: f.icp,
  offer: f.offer,
});
