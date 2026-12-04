import type { IntentState } from "../../src/index.js";
import { state } from "./fixtures.js";

// A state where every rule's condition is off (except the ICP/offer mismatch, which always removes one of
// the two ICP-specific offers): coastal-hie with every offer routed and with room, and a pending opt-out.
export function permissive(patch: (s: IntentState) => void = () => {}): IntentState {
  return state("coastal-hie", (s) => {
    for (const o of s.offers) {
      o.capacity = "room";
      o.inForce = true;
      o.routed = true;
    }
    s.contacts.push({
      id: "c-co-2",
      contactable: true,
      blockedBy: null,
      buyerRole: null,
      pendingOptOut: true,
    });
    patch(s);
  });
}

/** A small deterministic generator for property tests. */
export function* mutations(seed: number, count: number): Generator<(s: IntentState) => void> {
  let x = seed;
  const next = () => {
    x = (x * 1_103_515_245 + 12_345) % 2_147_483_648;
    return x / 2_147_483_648;
  };
  const fits = ["strong", "possible", "weak", "excluded", "unknown"] as const;
  const caps = ["room", "exhausted", "no_limit_set", "unknown"] as const;
  for (let i = 0; i < count; i++) {
    const r = [next(), next(), next(), next(), next(), next(), next(), next()];
    yield (s) => {
      s.icp.fit = fits[Math.floor(r[0]! * fits.length)]!;
      s.icp.key = r[1]! < 0.5 ? "icp1" : "icp2";
      s.icp.onHold = r[2]! < 0.1;
      s.accountSuppressed = r[3]! < 0.1;
      for (const o of s.offers) {
        o.capacity = caps[Math.floor(r[4]! * caps.length)]!;
        o.routed = r[5]! < 0.6;
      }
      s.qualification.sqlMet = r[6]! < 0.3;
      s.qualification.open = r[7]! < 0.5;
      if (r[7]! < 0.2) s.contacts = [];
    };
  }
}
