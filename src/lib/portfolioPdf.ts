import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import type { RiskEvaluation } from "@/services/riskEvaluationService";
import type {
  DeferredRebalanceSignal, PortfolioData, PortfolioMode, PortfolioPerformance, PortfolioReturnMetrics, PortofolioItem,
} from "@/types";
import { explanationBody, formatExplanationMetric, legacyStockExplanations, presentExplanationMetric } from "./portfolioExplanation.ts";
import { snapshotDay, type deferredExecutions } from "./rebalanceSteps.ts";
import { evaluationAbsence } from "./riskEvaluationPresentation.ts";

export interface PortfolioPdfData {
  name: string;
  mode: PortfolioMode;
  portfolio: PortfolioData;
  holdingsDate: string;
  holdings: PortofolioItem[];
  performance: PortfolioPerformance | null;
  returns: PortfolioReturnMetrics | null;
  scope: "period" | "overall";
  initial?: PortfolioData;
  risk?: RiskEvaluation;
  delayedExecutions?: ReturnType<typeof deferredExecutions>;
  remainingSignals?: DeferredRebalanceSignal[];
}

const margin = 16;
const width = 178;
const ink = "#173531";
const teal = "#117a58";
const muted = "#4b635e";
const border = "#d7e5df";
const pale = "#f0f7f3";
const palette = [teal, "#c0952f", "#287f96", "#b65f44", "#7555a3", "#4e835c", "#83644c", "#63679c"];
const number = (n: number | null | undefined, digits = 2) =>
  n == null || !Number.isFinite(n) ? "—" : n.toLocaleString("id-ID", { maximumFractionDigits: digits });
const money = (n?: number | null) => n == null || !Number.isFinite(n) ? "—" : `Rp${number(n)}`;
const percent = (n?: number | null, fraction = false) =>
  n == null || !Number.isFinite(n) ? "—" : `${number(n * (fraction ? 100 : 1))}%`;
const dateOnly = (value?: string | null) => value?.slice(0, 10) || "—";

// Built-in PDF fonts cover the report's Indonesian text and these punctuation marks.
const pdfText = (value: string) => value.replace(/[\u202f\u00a0]/g, " ").replaceAll("−", "-")
  .replaceAll("≤", "<=").replaceAll("≥", ">=").replaceAll("→", "->");

export function buildPortfolioPdf(data: PortfolioPdfData) {
  const doc = new jsPDF({ format: "a4", compress: true, putOnlyUsedFonts: true });
  const { portfolio, performance, returns, holdings, risk } = data;
  const metadata = portfolio.rebalance_diagnostics;
  const snapshot = snapshotDay(portfolio);
  let y = 28;
  doc.setProperties({ title: `GenFolio | ${data.name}`, subject: "Laporan portofolio GenFolio" });

  function ensure(height: number) {
    if (y + height > 277) {
      doc.addPage();
      y = 29;
    }
  }

  function font(size: number, color = ink, bold = false) {
    doc.setFont("helvetica", bold ? "bold" : "normal").setFontSize(size).setTextColor(color);
  }

  function paragraph(value: string, color = ink, bold = false, size = 10) {
    font(size, color, bold);
    const lines: string[] = doc.splitTextToSize(pdfText(value), width);
    for (const line of lines) {
      ensure(5);
      font(size, color, bold);
      doc.text(line, margin, y);
      y += size * 0.44;
    }
    y += 2;
  }

  function section(title: string, note?: string) {
    ensure(note ? 26 : 19);
    y += 3;
    paragraph(title, teal, true, 14);
    if (note) paragraph(note, muted, false, 9);
  }

  function table(head: string[], rows: (string | number)[][]) {
    if (!rows.length) return;
    ensure(20);
    autoTable(doc, {
      startY: y - 1, head: [head.map(pdfText)],
      body: rows.map(row => row.map(cell => pdfText(String(cell)))),
      margin: { top: 27, right: margin, bottom: 22, left: margin },
      styles: { font: "helvetica", fontSize: 8.5, cellPadding: 2.2, textColor: ink, overflow: "linebreak" },
      headStyles: { fillColor: teal, textColor: "#ffffff", fontStyle: "bold" },
      alternateRowStyles: { fillColor: pale },
      rowPageBreak: "avoid",
    });
    // AutoTable advances the underlying document when a table spans pages.
    y = ((doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY) + 6;
  }

  function pairedMetrics(rows: string[][]) {
    table(["Metrik", "Nilai", "Metrik", "Nilai"], rows);
  }

  paragraph(data.name, ink, true, 24);
  paragraph(`${data.mode === "backtest" ? "Backtest" : "Live"}  |  Profil ${portfolio.risk_profile}  |  Snapshot analisis ${snapshot}`, muted);

  section("Performa portofolio", performance
    ? `${data.scope === "overall" ? "Seluruh rangkaian" : "Periode snapshot"}  |  ${dateOnly(performance.start_date)} hingga ${dateOnly(performance.end_date)}`
    : "Data performa belum tersedia untuk pilihan ini.");
  if (performance) {
    const last = performance.series.at(-1);
    pairedMetrics([
      ["Nilai akhir", money(performance.final_nav), "Nilai awal periode", money(performance.initial_capital)],
      ["TWR periode", percent(returns?.twr_return_pct), "MWR periode", percent(returns?.money_weighted_return_pct)],
      ["TWR tahunan", percent(returns?.annualized_twr_return_pct), "XIRR tahunan", percent(returns?.money_weighted_return_annualized_pct)],
      ["Return atas dana masuk", percent(returns?.cash_return_pct), "Untung/rugi rupiah", money(returns?.cash_return)],
      ["Kas akhir", money(last?.cash_balance), "Nilai saham akhir", money(last?.holdings_market_value)],
      ["Setoran dalam periode", money(performance.total_contributions), "IHSG", percent(last?.ihsg_return, true)],
      ...(data.scope === "overall" ? [
        ["Dividen tercatat", money(performance.dividend_income), "Biaya transaksi", money(performance.transaction_costs)],
        ["Laba/rugi terealisasi", money(performance.realized_pnl), "Laba/rugi belum terealisasi", money(performance.unrealized_pnl)],
      ] : []),
    ]);
    ensure(80);
    y = drawPerformance(doc, y, performance);
    if (performance.start_date_adjusted) paragraph(`Tanggal mulai disesuaikan dari ${dateOnly(performance.requested_start_date)} ke ${dateOnly(performance.start_date)}.`, muted);
    if (performance.missing_price_tickers?.length) paragraph(`Harga belum tersedia untuk ${performance.missing_price_tickers.join(", ")}.`, muted);
    if (performance.estimated_price_sessions) paragraph(`Valuasi estimasi digunakan pada ${performance.estimated_price_sessions} sesi.`, muted);
  }

  if (data.mode === "backtest" && performance) {
    section("Risiko periode");
    if (risk) {
      const riskValue = (value?: number | null, status?: string) =>
        value == null ? evaluationAbsence(status) : percent(value);
      pairedMetrics([
        ["Max drawdown", riskValue(risk.drawdown.mdd_pct, risk.drawdown.status), "Volatilitas tahunan", riskValue(risk.annualized_volatility_pct, risk.availability?.volatility)],
        ["CVaR harian 95%", riskValue(risk.daily_cvar_95_pct, risk.cvar_status), "Volatilitas IHSG", percent(risk.ihsg_annualized_volatility_pct)],
      ]);
      if (risk.profile_assessment) {
        const assessment = risk.profile_assessment;
        const profileStatus = {
          within_limit: "Fluktuasi berada dalam batas eksperimen profil.",
          above_limit: "Fluktuasi melampaui batas eksperimen profil.",
          no_limit: "Profil ini memakai pengukuran volatilitas tanpa batas atas terhadap IHSG.",
          insufficient_data: "Kesesuaian profil belum dapat dinilai.",
        }[assessment.status];
        paragraph(profileStatus + (assessment.limit_volatility_pct == null
          ? "" : ` Batas profil ${percent(assessment.limit_volatility_pct)}.`), muted);
      }
    } else {
      paragraph("Evaluasi risiko belum dapat dimuat untuk periode ini.", muted);
    }
  }

  ensure(100);
  section("Alokasi saham", `Posisi pada ${dateOnly(data.holdingsDate)}. Bobot dihitung terhadap nilai saham.`);
  const active = holdings.filter(item => item.lots > 0).sort((a, b) => b.weight - a.weight);
  if (active.length) {
    y = drawAllocation(doc, y, active);
    table(["Saham", "Lot", "Harga acuan/lembar", "Rata-rata beli", "Nilai posisi", "Bobot"],
      holdings.map(item => [item.ticker, number(item.lots), money(item.price_per_lot / 100),
        money(item.harga_beli), money(item.allocation), percent(item.weight, true)]));
  } else {
    paragraph("Tidak ada posisi saham aktif pada snapshot ini.", muted);
  }

  if (data.initial?.allocations.some(item => item.lots > 0)) {
    section("Pembelian awal", snapshotDay(data.initial));
    table(["Saham", "Lot beli", "Harga beli/lembar", "Nilai alokasi"],
      data.initial.allocations.filter(item => item.lots > 0).map(item =>
        [item.ticker, number(item.lots), money(item.harga_beli), money(item.allocation)]));
  }

  const events = performance?.rebalance_events?.filter(event =>
    dateOnly(event.execution_date) >= dateOnly(performance.start_date) &&
    dateOnly(event.execution_date) <= dateOnly(performance.end_date)) ?? [];
  if (events.length) {
    section("Riwayat rebalance");
    const lots = (event: typeof events[number], buy: boolean) =>
      Object.entries(event.delta_lots).filter(([, qty]) => buy ? qty > 0 : qty < 0)
        .map(([ticker, qty]) => `${ticker} ${number(Math.abs(qty))}`).join(", ") || "—";
    table(["Eksekusi", "Beli/tambah (lot)", "Jual/kurangi (lot)", "Setoran", "Biaya"],
      events.map(event => [dateOnly(event.execution_date), lots(event, true), lots(event, false),
        money(event.capital_contribution), money(event.transaction_costs)]));
  }
  if (portfolio.rebalance_deltas?.length) {
    section("Perubahan posisi pada snapshot analisis", snapshot);
    table(["Saham", "Aksi", "Lot lama", "Lot baru", "Alasan"],
      portfolio.rebalance_deltas.map(row => [row.kode, row.action, number(row.old_lot), number(row.new_lot), row.reason]));
  }
  if (data.delayedExecutions?.length || data.remainingSignals?.length) {
    section("Eksekusi dan order tertunda");
    table(["Saham", "Eksekusi", "Aksi", "Lot", "Harga/lembar"], (data.delayedExecutions ?? []).map(fill =>
      [fill.ticker, dateOnly(fill.date), fill.action, number(fill.lots), money(fill.price)]));
    for (const order of data.remainingSignals ?? []) {
      paragraph(`${order.ticker}  |  ${order.action === "SELL" ? "Jual" : "Beli"}  |  ${order.held_lots} ke ${order.target_lots} lot. ${order.reason}`);
    }
  }

  section("Metrik optimasi GA", `Snapshot analisis ${snapshot}.`);
  const ga = metadata?.ga_metrics;
  const cvar = portfolio.fitness_diagnostics;
  pairedMetrics([
    ["Dana terpakai", money(portfolio.total_terpakai), "Sisa kas snapshot", money(portfolio.sisa_budget)],
    ["Fitness score", number(portfolio.fitness_score, 6), "Sharpe ratio", number(portfolio.sharpe_ratio, 4)],
    ["Max drawdown optimasi", percent(portfolio.max_drawdown, true), "Korelasi absolut", number(portfolio.avg_correlation, 4)],
    ["Skor fundamental", number(portfolio.skor_fundamental, 4), "Saham aktif", number(portfolio.n_active, 0)],
    ["Alokasi modal", portfolio.allocated_budget_ok ? "Lolos" : "Tidak lolos", "Biaya eksekusi", money(portfolio.transaction_costs)],
    ...(ga ? [
      ["Return historis tahunan", percent(ga.roi_annual, true), "Turnover GA", percent(ga.turnover_rate, true)],
      ["Risiko gabungan", percent(ga.risk_component, true), "Cakupan bukti stress", percent(ga.market_stress_coverage, true)],
      ["Rasio volatilitas", number(ga.volatility_ratio, 4), "Skor dividen", number(ga.dividend_score, 4)],
    ] : []),
    ...(cvar ? [
      ["Return bersih skenario", percent(cvar.mean_net_return, true), "Downside CVaR", percent(cvar.downside_cvar, true)],
      ["Penalti CVaR", number(cvar.cvar_penalty, 6), "Skenario / horizon", `${cvar.scenario_count} / ${cvar.horizon_days} sesi`],
    ] : []),
  ]);
  if (portfolio.holdings_edited) paragraph("Metrik optimasi mengacu pada komposisi awal sebelum kepemilikan diedit.", muted);
  if (metadata?.fitness_excludes_frozen_outside_universe) paragraph("Posisi beku di luar kandidat belum tercakup dalam metrik optimasi.", muted);
  if (ga?.fundamentals.length) {
    section("Input fundamental GA");
    table(["Saham", "Bobot", "Skor", "PER", "PBV", "ROE", "DER", "Dividen"],
      ga.fundamentals.map(row => [row.ticker, percent(row.weight, true), number(row.score, 4),
        number(row.per), number(row.pbv), percent(row.roe, true), number(row.der), percent(row.dividend_yield, true)]));
  }

  const source = metadata?.narrative_source;
  const fromLlm = source === "openai" || source === "groq";
  const sourceLabel = source === "openai" ? "OpenAI" : source === "groq" ? "Groq"
    : source === "ga_template" || source === "verified_template" ? "Template otomatis GenFolio" : "Penjelasan tersimpan";
  section(fromLlm ? "Narasi LLM" : "Penjelasan portofolio", sourceLabel);
  const explanation = metadata?.explanation;
  const narrativeBody = fromLlm ? (value: string) => value : explanationBody;
  const narrative = portfolio.narasi_llm?.trim();
  if (narrative) {
    const headings = new Set(["Pertimbangan kombinasi portofolio", "Kesimpulan", "Catatan dan batasan", "Cakupan data"]);
    for (const part of narrative.split(/\n\s*\n/).map(narrativeBody).filter(Boolean)) {
      paragraph(part, headings.has(part) ? teal : ink, headings.has(part));
    }
  } else if (explanation) {
    paragraph(narrativeBody(explanation.summary));
    for (const reason of explanation.reasons) {
      paragraph(reason.title, teal, true);
      paragraph(narrativeBody(reason.explanation));
    }
    if (explanation.conclusion) paragraph(narrativeBody(explanation.conclusion));
    for (const text of [...explanation.risks, ...explanation.limitations, explanation.disclaimer].filter(Boolean)) {
      paragraph(narrativeBody(text));
    }
  } else {
    paragraph("Penjelasan belum tersedia untuk snapshot ini.", muted);
  }
  const stocks = explanation?.stocks ?? (fromLlm ? [] : legacyStockExplanations(portfolio));
  if (stocks.length) {
    section("Kenali saham di dalamnya");
    for (const stock of stocks) {
      ensure(23);
      const weight = stock.weight == null ? "" :
        `  |  ${stock.weight_basis === "stock_basket" ? "Porsi dana saham" : "Porsi modal"} ${percent(stock.weight, true)}`;
      paragraph(stock.ticker + weight, teal, true);
      if (stock.description) paragraph(narrativeBody(stock.description));
      if (stock.metrics.length) paragraph(stock.metrics.map(item => {
        const metric = presentExplanationMetric(item);
        return `${metric.label} ${formatExplanationMetric(metric)}`;
      }).join("  |  "), muted, false, 9);
    }
  }
  const news = metadata?.news_context;
  if (news && news.status !== "disabled") {
    section("Konteks berita emiten");
    for (const item of news.items) {
      paragraph(`[${item.id}] ${item.ticker}  |  ${item.source}  |  ${dateOnly(item.published_at)}`, teal, true, 9);
      paragraph(item.title);
      if (item.evidence_level === "excerpt" && item.summary) paragraph(item.summary, muted);
    }
    if (news.reason) paragraph(news.reason, muted);
  }
  const count = doc.getNumberOfPages();
  for (let page = 1; page <= count; page++) {
    doc.setPage(page);
    doc.setFillColor(teal).rect(0, 0, 210, 2.5, "F");
    font(9, teal, true);
    doc.text("GENFOLIO  /  LAPORAN PORTOFOLIO", margin, 15);
    doc.setDrawColor(border).setLineWidth(0.2).line(margin, 282, 194, 282);
    font(8, muted);
    doc.text("GenFolio", margin, 287);
    doc.text(`${page} / ${count}`, 194, 287, { align: "right" });
  }
  return doc;
}

function drawPerformance(doc: jsPDF, y: number, performance: PortfolioPerformance) {
  const series = performance.series;
  const values = series.flatMap(p => [p.portfolio_return, p.ihsg_return]).filter(
    (n): n is number => n != null && Number.isFinite(n),
  ).map(n => n * 100);
  doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(muted);
  if (!values.length) {
    doc.text("Data grafik belum tersedia.", margin, y + 2);
    return y + 9;
  }
  const axes = [
    { key: "portfolio_return", name: "Portofolio (TWR)", color: teal },
    { key: "ihsg_return", name: "IHSG", color: "#a56816" },
  ] as const;
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  const low = min === max ? min - 1 : min;
  const high = min === max ? max + 1 : max;
  const chartLeft = margin + 15;
  const chartRight = 194;
  const top = y + 10;
  const bottom = y + 63;
  const xAt = (index: number) => chartLeft + index * (chartRight - chartLeft) / Math.max(1, series.length - 1);
  const yAt = (value: number) => bottom - (value - low) / (high - low) * (bottom - top);
  for (let i = 0; i <= 4; i++) {
    const value = low + (high - low) * i / 4;
    const yy = yAt(value);
    doc.setDrawColor(border).setLineWidth(0.2).line(chartLeft, yy, chartRight, yy);
    doc.text(percent(value), chartLeft - 2, yy + 1, { align: "right" });
  }
  for (const [i, axis] of axes.entries()) {
    const x = chartLeft + i * 43;
    doc.setDrawColor(axis.color).setLineWidth(0.55).line(x, y, x + 6, y);
    doc.text(axis.name, x + 8, y + 1);
    let previous: [number, number] | null = null;
    for (const [index, point] of series.entries()) {
      const value = point[axis.key];
      if (value == null || !Number.isFinite(value)) {
        previous = null;
      } else {
        const current: [number, number] = [xAt(index), yAt(value * 100)];
        if (previous) doc.line(...previous, ...current);
        else doc.setFillColor(axis.color).circle(...current, 0.55, "F");
        previous = current;
      }
    }
  }
  doc.text(dateOnly(performance.start_date), chartLeft, bottom + 6);
  if (dateOnly(performance.end_date) !== dateOnly(performance.start_date)) {
    doc.text(dateOnly(performance.end_date), chartRight, bottom + 6, { align: "right" });
  }
  return bottom + 13;
}

function drawAllocation(doc: jsPDF, y: number, active: PortofolioItem[]) {
  const total = active.reduce((sum, item) => sum + Math.max(0, item.weight), 0);
  if (total <= 0) return y;
  // Keep the chart legend compact even for legacy portfolios with many positions.
  const rows = active.slice(0, 8).map(item => ({ name: item.ticker, weight: item.weight }));
  if (active.length > 8) rows.push({ name: "Lainnya", weight: active.slice(8).reduce((sum, row) => sum + row.weight, 0) });
  const centerX = margin + 32;
  const centerY = y + 25;
  let angle = -Math.PI / 2;
  for (const [index, row] of rows.entries()) {
    const color = palette[index % palette.length];
    const arc = Math.PI * 2 * Math.max(0, row.weight) / total;
    const gap = Math.min(0.025, arc / 4);
    const segments = Math.max(1, Math.ceil(arc * 24));
    const pointAt = (step: number): [number, number] => {
      const point = angle + gap + (arc - 2 * gap) * step / segments;
      return [centerX + 17 * Math.cos(point), centerY + 17 * Math.sin(point)];
    };
    doc.setDrawColor(color).setLineWidth(7);
    let previous = pointAt(0);
    for (let step = 1; step <= segments; step++) {
      const next = pointAt(step);
      if (arc > 0) doc.line(...previous, ...next);
      previous = next;
    }
    angle += arc;
    const legendX = margin + 65 + Math.floor(index / 5) * 53;
    const legendY = y + 10 + (index % 5) * 7;
    doc.setFillColor(color).rect(legendX, legendY - 2.5, 3, 3, "F");
    doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(ink);
    doc.text(pdfText(row.name), legendX + 6, legendY);
    doc.text(percent(row.weight, true), legendX + 45, legendY, { align: "right" });
  }
  doc.setFont("helvetica", "bold").setFontSize(11).setTextColor(teal);
  doc.text(String(active.length), centerX, centerY, { align: "center" });
  doc.setFont("helvetica", "normal").setFontSize(8);
  doc.text("saham", centerX, centerY + 4, { align: "center" });
  return y + 52;
}

export function downloadPortfolioPdf(data: PortfolioPdfData) {
  const name = data.name.replace(/[<>:"/\\|?*]|\p{Cc}/gu, "-").trim().replace(/[. ]+$/, "");
  buildPortfolioPdf(data).save(`GenFolio - ${name || "Portofolio"}.pdf`);
}
