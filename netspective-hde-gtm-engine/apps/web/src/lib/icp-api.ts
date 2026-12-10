import { call, newKey } from "./catalogue-http.js";

// ICP fit assessments, definitions and the exclusion override (feature 002 T099), over
// specs/002-accounts-contacts-icp/contracts/icp.openapi.yaml. The rule result is authoritative; an AI
// suggestion, when one exists, is labelled advisory and shown apart.

export type FitStatus = "strong" | "possible" | "weak" | "excluded" | "unknown";
export interface CriterionResult {
  criterionId: string;
  label: string;
  evidenceIds: string[];
}
export interface Assessment {
  id: string;
  accountId: string;
  icp: "icp1" | "icp2";
  status: FitStatus;
  confidence: "low" | "medium" | "high";
  basis: { kind: string; ref: string }[];
  met: CriterionResult[];
  unmet: CriterionResult[];
  missing: string[];
  contradictory: string[];
  definitionVersion: number;
  assessedAt: string;
  aiSuggestion: null | { label: string; suggestedStatus: FitStatus; rationale: string };
}
export interface Override {
  accountId: string;
  action: "grant" | "revoke";
  rationale: string;
  decidedBy: string;
  decidedAt: string;
}
export interface IcpDefinition {
  id: string;
  icp: "icp1" | "icp2";
  version: number;
  state: "draft" | "active" | "retired";
  statusLabel: string;
  rules: unknown;
  createdBy?: string;
  createdAt: string;
  activatedAt: string | null;
}

export interface IcpApi {
  history(accountId: string): Promise<{ items: Assessment[] }>;
  assess(accountId: string): Promise<{ items: Assessment[] }>;
  setOverride(accountId: string, action: "grant" | "revoke", rationale: string): Promise<Override>;
  definitions(): Promise<{ items: IcpDefinition[] }>;
  createDefinition(icp: "icp1" | "icp2", rules: unknown): Promise<IcpDefinition>;
  activate(id: string): Promise<IcpDefinition>;
}

export const browserIcpApi: IcpApi = {
  history: (accountId) =>
    call("GET", `/icp-fit-assessments?accountId=${encodeURIComponent(accountId)}`),
  assess: (accountId) => call("POST", "/icp-fit-assessments", newKey(), { accountId }),
  setOverride: (accountId, action, rationale) =>
    call("PUT", `/accounts/${encodeURIComponent(accountId)}/exclusion-override`, newKey(), {
      action,
      rationale,
    }),
  definitions: () => call("GET", "/icps"),
  createDefinition: (icp, rules) => call("POST", "/icps", newKey(), { icp, rules }),
  activate: (id) => call("POST", `/icps/${encodeURIComponent(id)}/activate`, newKey()),
};

/** The latest assessment of each ICP from a newest-first history. */
export function latestByIcp(items: readonly Assessment[]): Assessment[] {
  const seen = new Set<string>();
  return items.filter((a) => (seen.has(a.icp) ? false : (seen.add(a.icp), true)));
}
