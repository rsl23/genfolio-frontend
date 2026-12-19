import type { PortfolioListSnapshot, PortfolioPerformance, PortfolioTradeEvent } from "@/types";
import { addDaysIso } from "./portfolioMode.ts";
import { calculateReturnMetrics } from "./portfolioReturnMetrics.ts";
import { groupRebalanceSteps, snapshotDay } from "./rebalanceSteps.ts";

export interface PortfolioPerformanceWindow {
  data: PortfolioPerformance;
  isSegment: boolean;
  nextExecutionDate: string | null;
  /** Match the requested snapshot to the same date window sent for evaluation. */
  evaluationPortfolioId: string;
}

/** Load the initial decision and its fills through the day before the next decision. */
export function initialPerformanceTarget(snapshots: PortfolioListSnapshot[]) {
  const [initial, next] = groupRebalanceSteps(snapshots);
  if (!initial) return null;
  if (!next) return { portfolioId: initial.snapshots.at(-1)!.id };
  const endDate = addDaysIso(snapshotDay(next.initial), -1);
  const last = initial.snapshots.findLast((snapshot) => snapshotDay(snapshot) <= endDate);
  return last ? { portfolioId: last.id, endDate } : null;
}

/** One decision period includes its delayed executions; overall covers the full ledger. */
export function selectPerformanceWindow(
  full: PortfolioPerformance,
  snapshots: PortfolioListSnapshot[],
  selectedId: string,
  scope: "period" | "overall" = "period",
): PortfolioPerformanceWindow {
  const overallWindow = {
    data: full, isSegment: false, nextExecutionDate: null,
    evaluationPortfolioId: full.evaluated_portfolio_id ?? snapshots.at(-1)?.id ?? selectedId,
  };
  if (scope === "overall") return overallWindow;
  const steps = groupRebalanceSteps(snapshots);
  const index = steps.findIndex(step => step.snapshots.some(snapshot => snapshot.id === selectedId));
  if (index < 0) return overallWindow;
  if (index === 0 && steps.length === 1) {
    return { ...overallWindow, isSegment: true };
  }

  const start = snapshotDay(steps[index].initial);
  const nextExecutionDate = steps[index + 1] ? snapshotDay(steps[index + 1].initial) : null;
  const windowPoints = full.series.filter((point) => {
    const day = point.date.slice(0, 10);
    return day >= start && (!nextExecutionDate || day < nextExecutionDate);
  });
  const first = windowPoints[0];
  const last = windowPoints.at(-1);

  const relativeReturn = (current: number | null, baseline: number | null) => {
    if (current === null || baseline === null || 1 + baseline <= 0) return null;
    return (1 + current) / (1 + baseline) - 1;
  };
  const normalizedPoints = windowPoints.map((point, pointIndex) => ({
    ...point,
    daily_return: pointIndex === 0 ? null : point.daily_return,
    portfolio_return: relativeReturn(point.portfolio_return, first?.portfolio_return ?? null),
    ihsg_return: relativeReturn(point.ihsg_return, first?.ihsg_return ?? null),
  }));
  const firstNav = first?.portfolio_value ?? null;
  const lastNav = last?.portfolio_value ?? null;
  const contributions = (last?.total_contributions ?? 0) - (first?.total_contributions ?? 0);
  const finalReturn = normalizedPoints.at(-1)?.portfolio_return ?? null;
  const startDate = first?.date.slice(0, 10) ?? start;
  const endDate = last?.date.slice(0, 10) ?? start;
  const stepIds = new Set(steps[index].snapshots.map(snapshot => snapshot.id));
  const inWindow = (event: PortfolioTradeEvent) => Boolean(last) && stepIds.has(event.portfolio_id)
    && event.execution_date.slice(0, 10) >= startDate && event.execution_date.slice(0, 10) <= endDate;
  const rebalanceEvents = full.rebalance_events?.filter(inWindow);
  const initialTrade = full.initial_trade_event && inWindow(full.initial_trade_event)
    ? full.initial_trade_event : null;
  const tradeEvents = [...(initialTrade ? [initialTrade] : []), ...(rebalanceEvents ?? [])];
  const sumEvents = (key: "realized_profit" | "realized_loss" | "realized_pnl_delta" |
    "buy_fees" | "sell_fees" | "recorded_transaction_costs") => {
    if (!last || full.initial_trade_event === undefined || rebalanceEvents === undefined) return null;
    const values = tradeEvents.map(event => event[key]);
    return values.every(value => value != null) ? values.reduce<number>((sum, value) => sum + (value ?? 0), 0) : null;
  };
  const dividendValues = windowPoints.map(point => point.dividend_income);
  const metrics = calculateReturnMetrics({
    initialCapital: firstNav,
    finalNav: lastNav,
    startDate,
    endDate,
    twrReturnPct: finalReturn === null ? null : finalReturn * 100,
    // Opening NAV already includes any deposit on the first selected day.
    contributions: windowPoints.slice(1).map((point) => ({
      date: point.date, amount: point.capital_contribution ?? 0,
    })),
  });

  return {
    isSegment: true,
    nextExecutionDate,
    evaluationPortfolioId: steps[index].snapshots.findLast(
      (snapshot) => snapshotDay(snapshot) <= endDate,
    )?.id ?? selectedId,
    data: {
      ...full,
      ...metrics,
      start_date: startDate,
      requested_start_date: start,
      start_date_adjusted: first ? first.date.slice(0, 10) > start : false,
      end_date: endDate,
      initial_capital: firstNav,
      total_contributions: contributions,
      final_nav: lastNav,
      net_investment_gain: firstNav !== null && lastNav !== null ? lastNav - firstNav - contributions : null,
      total_return_pct: finalReturn === null ? null : finalReturn * 100,
      rebalance_events: rebalanceEvents,
      initial_trade_event: full.initial_trade_event === undefined ? undefined : initialTrade,
      realized_pnl: sumEvents("realized_pnl_delta"),
      realized_profit: sumEvents("realized_profit"),
      realized_loss: sumEvents("realized_loss"),
      unrealized_pnl: last?.unrealized_pnl ?? null,
      unrealized_profit: last?.unrealized_profit ?? null,
      unrealized_loss: last?.unrealized_loss ?? null,
      buy_fees: sumEvents("buy_fees"),
      sell_fees: sumEvents("sell_fees"),
      recorded_transaction_costs: sumEvents("recorded_transaction_costs"),
      transaction_costs: sumEvents("recorded_transaction_costs"),
      dividend_income: last && dividendValues.every(value => value != null)
        ? dividendValues.reduce<number>((sum, value) => sum + (value ?? 0), 0) : null,
      missing_price_tickers: [],
      series: normalizedPoints,
    },
  };
}
