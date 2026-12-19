import type { PortfolioPerformance } from "@/types";

export interface PerformanceChartPoint {
  date: string;
  portfolio: number | null;
  ihsg: number | null;
}

const MAX_CHART_POINTS = 150;

const finiteNumber = (value: number | null | undefined): number | null =>
  value != null && Number.isFinite(value) ? value : null;

const percent = (value: number | null | undefined) => {
  const valid = finiteNumber(value);
  return valid === null ? null : Math.round(valid * 10000) / 100;
};

/** Price-only TWR uses daily NAV without dividend receivables, net of external deposits. */
export function buildPerformanceChartData(
  performance: PortfolioPerformance | null,
  includeDividends: boolean,
  rebaseAtOpening: boolean,
): PerformanceChartPoint[] {
  if (!performance) return [];
  let previousNav = finiteNumber(performance.initial_capital);
  let growth: number | null = 1;

  const raw = performance.series.map((point, index) => {
    let portfolio = point.portfolio_return;
    if (!includeDividends) {
      const nav = finiteNumber(point.portfolio_value_excluding_dividends);
      const contribution = finiteNumber(point.capital_contribution ?? 0);
      if (index === 0 && rebaseAtOpening) {
        // The selected period opens at post-execution NAV, with that day's deposit already included.
        growth = nav !== null && nav > 0 ? 1 : null;
      } else if (growth !== null && nav !== null && nav >= 0 && previousNav !== null && previousNav > 0 && contribution !== null) {
        const factor = (nav - contribution) / previousNav;
        const nextGrowth = growth * factor;
        growth = factor >= 0 && Number.isFinite(nextGrowth) ? nextGrowth : null;
      } else {
        growth = null;
      }
      portfolio = growth === null ? null : growth - 1;
      previousNav = nav;
    }
    return {
      date: point.date.slice(0, 10),
      portfolio: percent(portfolio),
      ihsg: percent(point.ihsg_return),
    };
  });

  // Calculate TWR before downsampling so every deposit and valuation is included.
  if (raw.length <= MAX_CHART_POINTS) return raw;
  const step = Math.ceil((raw.length - 1) / (MAX_CHART_POINTS - 1));
  const sampled = raw.filter((_, index) => index % step === 0);
  const last = raw[raw.length - 1];
  if (sampled.at(-1) !== last) sampled.push(last);
  return sampled;
}
