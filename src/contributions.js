// What went into workplace retirement plans (401(k) and the like) in a year, against the IRS limits.
// Two limits matter:
//   - what you put in yourself, pre-tax and Roth together, is limited per person, however many
//     employers you had that year (IRC 402(g)). Payroll at a new job cannot see what went in at the
//     old one, so changing jobs mid-year is how people go over without noticing.
//   - everything going into one employer's plan (yours, the employer's, and after-tax money) is
//     limited per employer (IRC 415(c)). The gap under it is the room for a "mega backdoor" Roth.
// Plans report "your contributions" as one figure, which can include after-tax money. After-tax money
// does not count toward the per-person limit, so going over it is said as "may be over", with why.
// Catch-up amounts for people aged 50 or more are not counted.

// Add a year once the IRS has announced it. A year not listed is shown without a check.
export const LIMITS = {
  2025: { yours: 23_500, total: 70_000 },
  2026: { yours: 24_500, total: 72_000 },
};

/**
 * plans: [{ account_id, bank, name, yours, employer, as_of }] for one year, in dollars.
 * Returns that year's totals, the limits when known, how far over the per-person limit you may be,
 * and, per plan, the room left under the per-employer limit.
 */
export function checkYear(year, plans) {
  const limit = LIMITS[year] ?? null;
  const add = (key) => Math.round(plans.reduce((s, p) => s + (p.yours == null && p.employer == null ? 0 : p[key] ?? 0), 0) * 100) / 100;
  const yours = add('yours'), employer = add('employer');
  return {
    year, limit, yours, employer,
    over: limit && yours > limit.yours ? Math.round((yours - limit.yours) * 100) / 100 : 0,
    plans: plans.map((p) => {
      const total = Math.round(((p.yours ?? 0) + (p.employer ?? 0)) * 100) / 100;
      return { ...p, total, room: limit ? Math.max(0, Math.round((limit.total - total) * 100) / 100) : null };
    }),
  };
}
