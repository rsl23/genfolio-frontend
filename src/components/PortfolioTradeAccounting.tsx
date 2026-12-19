import type { PortfolioPerformance, PortfolioTradeEvent } from "@/types";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const rupiah = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 2 });
const money = (value?: number | null) => value == null || !Number.isFinite(value) ? "—" : rupiah.format(value);
const tone = (value?: number | null) => value == null ? "text-slate-400"
  : value < 0 ? "text-red-600" : value > 0 ? "text-emerald-700" : "text-slate-700";

function Amount({ value, colored = false }: { value?: number | null; colored?: boolean }) {
  return <span className={`tabular-nums ${colored ? tone(value) : ""}`}>{money(value)}</span>;
}

function TradeEvent({ event, initial, expand }: { event: PortfolioTradeEvent; initial: boolean; expand: boolean }) {
  const fee = event.recorded_transaction_costs !== undefined ? event.recorded_transaction_costs : event.transaction_costs;
  const title = initial ? "Pembelian awal" : event.deferred_fill ? "Eksekusi tertunda" : "Rebalance";
  return (
    <details open={expand} className="min-w-0 rounded-xl border border-slate-200">
      <summary className="cursor-pointer rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-800">
        <span className="font-semibold">{title} · {event.execution_date.slice(0, 10)}</span>
        <span className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600">
          <span>Profit <Amount value={event.realized_profit} colored /></span>
          <span>Loss <Amount value={event.realized_loss} colored /></span>
          <span>P/L realisasi <Amount value={event.realized_pnl_delta} colored /></span>
          <span>Fee <Amount value={fee} /></span>
        </span>
      </summary>
      {event.trades?.length ? (
        <Table className="[&_td]:px-3 [&_th]:px-3">
          <TableHeader>
            <TableRow>
              <TableHead>Saham</TableHead>
              <TableHead>Aksi</TableHead>
              <TableHead className="text-right">Lot</TableHead>
              <TableHead className="text-right">Harga/lembar</TableHead>
              <TableHead className="text-right">Basis beli/lembar</TableHead>
              <TableHead className="text-right">Nilai transaksi</TableHead>
              <TableHead className="text-right">Modal dijual</TableHead>
              <TableHead className="text-right">Fee</TableHead>
              <TableHead className="text-right">P/L realisasi</TableHead>
              <TableHead className="text-right">P/L setelah fee jual</TableHead>
              <TableHead className="text-right">Arus kas</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {event.trades.map(trade => (
              <TableRow key={trade.ticker}>
                <TableCell className="font-semibold">{trade.ticker}</TableCell>
                <TableCell className={trade.action === "BUY" ? "font-medium text-emerald-700" : "font-medium text-red-600"}>
                  {trade.action === "BUY" ? "Beli" : "Jual"}
                </TableCell>
                <TableCell className="text-right tabular-nums">{trade.lots.toLocaleString("id-ID", { maximumFractionDigits: 4 })}</TableCell>
                <TableCell className="text-right"><Amount value={trade.execution_price} /></TableCell>
                <TableCell className="text-right"><Amount value={trade.average_cost} /></TableCell>
                <TableCell className="text-right"><Amount value={trade.gross_value} /></TableCell>
                <TableCell className="text-right"><Amount value={trade.cost_basis_value} /></TableCell>
                <TableCell className="text-right">
                  <Amount value={trade.fee} />
                  {trade.fee_rate != null && <p className="text-xs text-slate-500">{(trade.fee_rate * 100).toLocaleString("id-ID", { maximumFractionDigits: 4 })}%</p>}
                </TableCell>
                <TableCell className="text-right"><Amount value={trade.realized_pnl} colored /></TableCell>
                <TableCell className="text-right"><Amount value={trade.realized_pnl_after_sell_fee} colored /></TableCell>
                <TableCell className="text-right"><Amount value={trade.cash_flow} colored /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <p className="px-4 py-3 text-sm text-slate-500">
          {event.trades ? "Tidak ada perubahan lot yang dieksekusi." : "Rincian transaksi belum tersedia pada data ini."}
        </p>
      )}
    </details>
  );
}

export default function PortfolioTradeAccounting({ performance, period }: {
  performance: PortfolioPerformance;
  period: boolean;
}) {
  const fee = performance.recorded_transaction_costs !== undefined
    ? performance.recorded_transaction_costs : performance.transaction_costs;
  const events = [
    ...(performance.initial_trade_event ? [performance.initial_trade_event] : []),
    ...(performance.rebalance_events ?? []),
  ];
  const metrics = [
    {
      title: "P/L terealisasi sebelum fee", value: performance.realized_pnl, colored: true,
      rows: [{ label: "Realized profit", value: performance.realized_profit, colored: true },
        { label: "Realized loss", value: performance.realized_loss, colored: true }],
    },
    {
      title: "P/L belum terealisasi", value: performance.unrealized_pnl, colored: true,
      rows: [{ label: "Unrealized profit", value: performance.unrealized_profit, colored: true },
        { label: "Unrealized loss", value: performance.unrealized_loss, colored: true }],
    },
    {
      title: "Total fee transaksi", value: fee, colored: false,
      rows: [{ label: "Fee beli", value: performance.buy_fees, colored: false },
        { label: "Fee jual", value: performance.sell_fees, colored: false }],
    },
  ];

  return (
    <section aria-label="Rincian profit, loss, dan biaya" className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-card shadow-sm">
      <header className="px-5 pt-5 pb-3">
        <h2 className="text-lg font-semibold text-slate-900">Profit, loss & fee</h2>
        <p className="mt-1 text-xs text-slate-500">{period ? "Transaksi pada periode terpilih" : "Seluruh riwayat transaksi"} · {performance.start_date} – {performance.end_date}</p>
      </header>
      <div className="grid divide-y divide-slate-100 md:grid-cols-3 md:divide-x md:divide-y-0">
        {metrics.map(metric => (
          <div key={metric.title} className="min-w-0 px-5 py-3">
            <h3 className="text-xs font-medium text-slate-600">{metric.title}</h3>
            <p className="mt-2 break-words text-xl font-semibold xl:text-2xl"><Amount value={metric.value} colored={metric.colored} /></p>
            <dl className="mt-3 space-y-1.5 border-t border-slate-100 pt-3 text-sm">
              {metric.rows.map(row => (
                <div key={row.label} className="flex flex-wrap justify-between gap-x-2 gap-y-0.5">
                  <dt className="text-slate-500">{row.label}</dt>
                  <dd className="font-medium"><Amount value={row.value} colored={row.colored} /></dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
      <div className="border-t border-slate-100 px-5 py-4 text-xs leading-relaxed text-slate-500">
        <p>Realisasi = (harga jual − rata-rata harga perolehan tertimbang) × lembar terjual. Fee = nilai transaksi × tarif beli atau jual. Unrealized P/L memakai nilai pasar dikurangi basis biaya posisi pada akhir periode, termasuk nilai hak saham bonus.</p>
        {performance.initial_trade_event === undefined && (
          <p className="mt-1 text-amber-700">API belum mengirim rincian transaksi. Muat ulang backend dan halaman ini untuk mengambil data terbaru.</p>
        )}
        {period && <p className="mt-1">Pada periode rebalance, hasil periode memakai NAV setelah transaksi pembuka. Rincian realisasi dan fee mencakup seluruh eksekusi dalam periode tersebut.</p>}
        {!period && <p className="mt-1">Dividen tercatat <span className="font-medium text-slate-700"><Amount value={performance.dividend_income} /></span>. Dividen juga memengaruhi hasil investasi.</p>}
        {!period && performance.price_accounting_status && performance.price_accounting_status !== "verified" && (
          <p className="mt-1 text-amber-700">Sebagian data harga atau pembukuan historis belum terverifikasi.</p>
        )}
        <p className="mt-1">Tanda — berarti tidak berlaku atau data harga, basis biaya, atau rincian fee belum tersedia.</p>
      </div>
      <details className="border-t border-slate-100">
        <summary className="cursor-pointer px-5 py-4 text-sm font-semibold text-slate-800">
          Rincian transaksi beli dan jual{events.length > 0 && ` (${events.length} eksekusi)`}
        </summary>
        <div className="space-y-3 px-5 pb-5">
          {events.length ? events.map((event, index) => (
            <TradeEvent key={event.portfolio_id} event={event} initial={event === performance.initial_trade_event}
              expand={period || index === events.length - 1} />
          )) : <p className="text-sm text-slate-500">Belum ada rincian eksekusi pada periode ini.</p>}
        </div>
      </details>
    </section>
  );
}
