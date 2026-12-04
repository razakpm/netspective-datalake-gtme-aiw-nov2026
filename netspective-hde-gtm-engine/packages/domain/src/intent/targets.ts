import { ACTION_SPECS, type NbaAction, type TargetKind } from "./actions.js";
import type { IntentState } from "./state.js";

// The target of an action (spec FR-016): the account, a contact, or a stakeholder role to find. Pure.

export interface Target {
  kind: TargetKind;
  id: string;
}

/** The contact the contact actions address: contactable, a known buyer role first, then by id. */
export function primaryContact(state: IntentState): string | null {
  const usable = state.contacts
    .filter((c) => c.contactable)
    .sort((a, b) =>
      (a.buyerRole === null) !== (b.buyerRole === null)
        ? a.buyerRole === null
          ? 1
          : -1
        : a.id < b.id
          ? -1
          : 1,
    );
  return usable[0]?.id ?? null;
}

export function targetFor(action: NbaAction, state: IntentState): Target {
  const kind = ACTION_SPECS[action].targetKind;
  if (kind === "stakeholder_role") {
    return { kind, id: state.missingStakeholderRole ?? "economic_buyer" };
  }
  if (kind === "contact") {
    if (action === "suppress_contact") {
      const c = state.contacts.find((x) => x.pendingOptOut);
      if (c) return { kind, id: c.id };
    } else {
      const id = primaryContact(state);
      if (id) return { kind, id };
    }
    return { kind: "account", id: state.accountId };
  }
  return { kind: "account", id: state.accountId };
}

/** Every target the state lists, for checking an assistant's choice. */
export function knownTargets(state: IntentState): Target[] {
  return [
    { kind: "account", id: state.accountId },
    ...state.contacts.map((c) => ({ kind: "contact" as const, id: c.id })),
    { kind: "stakeholder_role", id: state.missingStakeholderRole ?? "economic_buyer" },
  ];
}
