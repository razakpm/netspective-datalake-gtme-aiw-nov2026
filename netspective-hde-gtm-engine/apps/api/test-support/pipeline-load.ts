import type { FixtureStep } from "./pipeline-play.js";

// A deterministic synthetic load for the performance check (feature 012, SC-009): a fixed seed, synthetic organisation
// names and codes only, accounts spread across the year, each with the usual path (created, researched, assessed, a
// request, a booked and held session, findings, and for some a qualification and a scoping call).

/** A small deterministic generator (mulberry32), so the same seed always gives the same load. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function loadSteps(options: {
  accounts: number;
  days: number;
  seed: number;
}): FixtureStep[] {
  const rand = random(options.seed);
  const steps: FixtureStep[] = [];
  for (let i = 0; i < options.accounts; i++) {
    const account = `load-${String(i).padStart(4, "0")}`;
    const offer = rand() < 0.7 ? 1 : 6;
    const icp = offer === 1 ? 1 : 2;
    let d = Math.floor(rand() * (options.days - 60));
    const at = (gap: number) => (d += Math.max(0, Math.round(gap)));
    steps.push({ day: d, account, step: "account_created" });
    steps.push({ day: at(1), account, step: "researched" });
    steps.push({
      day: d,
      account,
      step: "icp_assessed",
      fit: rand() < 0.85 ? "strong" : "possible",
      icp,
    });
    steps.push({ day: d, account, step: "hypothesis_created" });
    if (rand() < 0.2) steps.push({ day: d, account, step: "invitation_accepted", offer });
    if (rand() < 0.75) {
      steps.push({ day: at(2), account, step: "offer_requested", offer });
      if (rand() < 0.8) {
        steps.push({ day: at(3), account, step: "workshop_booked", offer });
        if (rand() < 0.75) {
          steps.push({ day: at(5), account, step: "workshop_held", offer });
          steps.push({
            day: d,
            account,
            step: "findings_recorded",
            offer,
            delay: "Sender onboarding",
            owner: "named",
            confirmation: rand() < 0.7 ? "confirmed" : "hypothesised",
          });
          if (rand() < 0.5) {
            steps.push({
              day: at(1),
              account,
              step: "qualification_recorded",
              offer,
              problem: "validated",
              economic_buyer: rand() < 0.6,
              funding: rand() < 0.5 ? "confirmed" : "none",
              sql: rand() < 0.4,
              outcome: rand() < 0.3 ? "qualified" : "not_yet",
            });
            if (rand() < 0.4)
              steps.push({ day: at(3), account, step: "scoping_call_recorded", offer });
          }
        }
      }
    }
    if (rand() < 0.1) steps.push({ day: at(2), account, step: "lead_magnet_downloaded", offer: 5 });
  }
  // A stable order: by day, then by the order each account's steps were generated.
  return steps
    .map((s, i) => ({ s, i }))
    .sort((a, b) => a.s.day - b.s.day || a.i - b.i)
    .map((x) => x.s);
}
