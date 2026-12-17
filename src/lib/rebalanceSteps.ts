import type { PortfolioData, PortfolioListSnapshot } from "@/types";

export interface RebalanceStep<T extends PortfolioListSnapshot = PortfolioData> {
  initial: T;
  snapshots: T[];
}

export function snapshotDay(snapshot: PortfolioListSnapshot): string {
  return (snapshot.execution_date || snapshot.date_ref || snapshot.created_at).slice(0, 10);
}

/** Delayed fills belong to the originating decision, regardless of date distance. */
export function groupRebalanceSteps<T extends PortfolioListSnapshot>(snapshots: T[]): RebalanceStep<T>[] {
  const steps: RebalanceStep<T>[] = [];
  for (const snapshot of snapshots) {
    const previous = steps.at(-1);
    if (snapshot.rebalance_diagnostics?.deferred_fill === true && previous &&
        snapshot.parent_portofolio_id === previous.snapshots.at(-1)?.id) {
      previous.snapshots.push(snapshot);
    } else {
      steps.push({ initial: snapshot, snapshots: [snapshot] });
    }
  }
  return steps;
}

export function deferredExecutions(step: RebalanceStep) {
  return step.snapshots.slice(1).flatMap(snapshot =>
    Object.entries(snapshot.rebalance_diagnostics?.execution_delta_lots ?? {})
      .filter(([, lots]) => Number.isFinite(lots) && lots !== 0)
      .map(([ticker, lots]) => ({
        key: `${snapshot.id}:${ticker}`,
        ticker,
        action: lots > 0 ? "dibeli" : "dijual",
        lots: Math.abs(lots),
        date: snapshot.execution_date?.slice(0, 10) ?? null,
        price: snapshot.execution_prices?.[ticker] ?? null,
      })),
  );
}

/** Never resurrect an initial signal when its later execution has completed. */
export function deferredOrderState(step: RebalanceStep, through?: string) {
  const snapshot = step.snapshots.findLast(row => !through || snapshotDay(row) <= through);
  return {
    signals: snapshot?.deferred_signals ?? [],
    decisionDate: snapshotDay(step.initial),
    expiresBefore: snapshot?.rebalance_diagnostics?.deferred_orders_expire_before,
  };
}

/** Show actual post-fill positions, retaining fully sold tickers as zero-lot rows. */
export function rebalanceHoldings(step: RebalanceStep, through?: string) {
  const snapshots = step.snapshots.filter(row => !through || snapshotDay(row) <= through);
  const snapshot = snapshots.at(-1);
  if (!snapshot) return null;
  const allocations = [...snapshot.allocations];
  const fills = deferredExecutions({ ...step, snapshots });
  for (const fill of fills) {
    if (allocations.some(row => row.ticker === fill.ticker)) continue;
    const previous = snapshots.flatMap(row => row.allocations).findLast(row => row.ticker === fill.ticker);
    if (!previous) continue;
    const lastFill = fills.findLast(row => row.ticker === fill.ticker);
    allocations.push({ ...previous, item_id: "", lots: 0, weight: 0, allocation: 0,
      price_per_lot: lastFill?.price != null ? lastFill.price * 100 : previous.price_per_lot });
  }
  return { snapshot, allocations };
}
