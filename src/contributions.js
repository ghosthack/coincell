// What went into workplace retirement plans (401(k) and the like) in a year, against the IRS limits.
// Two limits matter:
//   - what you put in yourself, pre-tax and Roth together, is limited per person, however many
//     employers you had that year (IRC 402(g)). Payroll at a new job cannot see what went in at the
//     old one, so changing jobs mid-year is how people go over without noticing.
//   - everything going into one employer's plan (yours, the employer's, and after-tax money) is
//     limited per employer (IRC 415(c)). The gap under it is the room for a "mega backdoor" Roth.
// Plans report "your contributions" as one figure, which can include after-tax money. After-tax money
// does not count toward the per-person limit, so going over it is said as "may be over", with why.
// Some plans say only what came in, not whose money it was: that total may all be yours, so it counts
// toward an "up to" figure. Catch-up amounts for people aged 50 or more are not counted.

// Add a year once the IRS has announced it. A year not listed is shown without a check.
export const LIMITS = {
  2025: { yours: 23_500, total: 70_000 },
  2026: { yours: 24_500, total: 72_000 },
};

// Fidelity's form for asking a plan to pay back what went over, if it has been put in the data folder's
// documents/ (it is Fidelity's, so it is not part of coincell). The dashboard links to it.
export const REFUND_FORM = 'fidelity-return-of-excess-contributions.pdf';

const round = (n) => Math.round(n * 100) / 100;
const split = (p) => p.yours != null || p.employer != null;

/**
 * plans: [{ account_id, bank, name, yours?, employer?, total?, as_of }] for one year, in dollars. A plan
 * gives yours and the employer's, or only a total when it did not say whose money it was.
 * Returns that year's totals, the limits when known, how far over the per-person limit you are on the
 * figures that say whose (`over`) and at most once totals of unknown split are counted as yours
 * (`upTo`), and, per plan, its total and the room left under the per-plan limit.
 */
export function checkYear(year, plans) {
  const limit = LIMITS[year] ?? null;
  const yours = round(plans.reduce((s, p) => s + (split(p) ? p.yours ?? 0 : 0), 0));
  const employer = round(plans.reduce((s, p) => s + (split(p) ? p.employer ?? 0 : 0), 0));
  const unsplit = round(plans.reduce((s, p) => s + (split(p) ? 0 : p.total ?? 0), 0));
  const past = (n) => (limit && n > limit.yours ? round(n - limit.yours) : 0);
  return {
    year, limit, yours, employer, unsplit,
    // The refund must be asked for by then: Fidelity's form says April 1 (the IRS allows until April 15).
    refundBy: `${year + 1}-04-01`,
    over: past(yours), upTo: past(yours + unsplit),
    plans: plans.map((p) => {
      const total = split(p) ? round((p.yours ?? 0) + (p.employer ?? 0)) : p.total ?? 0;
      return { ...p, split: split(p), total, room: limit ? Math.max(0, round(limit.total - total)) : null };
    }),
  };
}
