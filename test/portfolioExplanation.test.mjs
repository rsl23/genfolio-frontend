import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { explanationBody, formatExplanationMetric, legacyStockExplanations, metricExample, presentExplanationMetric } from "../src/lib/portfolioExplanation.ts";

let server, View;
before(async () => {
  server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
  View = (await server.ssrLoadModule("/src/components/PortfolioExplanation.tsx")).default;
});
after(async () => { await server?.close(); });

const metric = (id, value, unit = "multiple") => ({ id, value, unit, label: id, meaning: "Makna khusus perusahaan." });
const snapshot = version => ({
  rebalance_diagnostics: { narrative_source: "openai", explanation: {
    version, summary: "Dana dibagi ke beberapa saham.", reasons: [{ title: "Saat pasar melemah", explanation: "Lihat hasil simulasi saat pasar turun.", metric_ids: ["cvar", "stress_lag"] }],
    portfolio_metrics: [metric("max_drawdown", .1578, "percent"), metric("sharpe", 1.2, "ratio"), metric("volatility", .2, "percent"), metric("cvar", .1, "percent"), metric("stress_lag", 1.6, "percentage_point")],
    stocks: [{ ticker: "ABC", weight: .5, description: "Bagian dana pada perusahaan ini.", watchout: "",
      metrics: [metric("per", 10), metric("roe", .2, "percent"), metric("der", .5), metric("eps", 100, "rupiah"), metric("pbv", 2)] }],
    risks: ["Harga bisa turun bersama."], limitations: [], conclusion: "Baca hasil bersama naik-turun nilainya.", disclaimer: "Kinerja historis bukan jaminan hasil mendatang atau batas kerugian.",
  } },
});
const render = portfolio => renderToStaticMarkup(React.createElement(View, { portfolio }, React.createElement("div", null, "Berita terkait")));

test("saved v1 and v2 snapshots preserve metric names, expand acronyms and explain their values", () => {
  for (const version of ["portfolio_explanation_v1", "portfolio_explanation_v2"]) {
    const html = render(snapshot(version));
    for (const fullName of ["Maximum Drawdown (MDD)", "Price to Earnings Ratio (PER)", "Return on Equity (ROE)", "Debt to Equity Ratio (DER)", "Earnings per Share (EPS)", "Price to Book Value (PBV)", "Conditional Value at Risk (CVaR)", "Indeks Harga Saham Gabungan (IHSG)"])
      assert.ok(html.includes(fullName), fullName);
    assert.match(html, /PER · Harga terhadap laba/);
    assert.match(html, /<h3[^>]*>Sharpe Ratio<\/h3>/);
    assert.match(html, /Membandingkan hasil di atas tingkat bebas risiko dengan fluktuasi nilai investasi/);
    assert.doesNotMatch(html, /Hasil dibanding naik-turun nilainya/);
    assert.match(html, /Rp157\.800/);
    assert.match(html, /Rp842\.200/);
    assert.match(html, /setara laba Rp20/);
    assert.match(html, /setara Rp50/);
    assert.match(html, /1,60 poin persentase/);
    assert.doesNotMatch(html, /NaN|undefined|alasan kausal/);
    assert.ok(html.includes("<details"));
    assert.ok(!html.includes("<details open"));
  }
});

test("common financial terms remain labels and their descriptions explain the meaning", () => {
  const volatility = presentExplanationMetric(metric("volatility", .2, "percent"), true);
  assert.equal(volatility.label, "Volatilitas tahunan");
  assert.match(volatility.meaning, /fluktuasi/);
  assert.equal(presentExplanationMetric(metric("per", 10)).label, "PER · Harga terhadap laba");
  assert.equal(presentExplanationMetric(metric("dividend_yield", .02, "percent")).label, "Dividend Yield · Hasil dividen");
});

test("metric cards explain correlation, Sharpe and volatility on saved snapshots", () => {
  const portfolio = snapshot("portfolio_explanation_v2");
  const metrics = portfolio.rebalance_diagnostics.explanation.portfolio_metrics;
  metrics.find(item => item.id === "sharpe").example = null;
  metrics.find(item => item.id === "volatility").value = .2956;
  metrics.push({ ...metric("correlation", .074, "ratio"), example: "Contoh lama" });
  const html = render(portfolio);
  assert.match(html, /di bawah 0,5 menunjukkan hubungan pergerakan yang relatif lemah/);
  assert.match(html, /\(12% − 4%\) ÷ 20% = 0,40/);
  assert.match(html, /29,56%/);
  assert.match(html, /volatilitas bisa lebih besar daripada MDD/);
  assert.match(html, /return harian sekitar 1,86%/);
});

test("collapsed stock cards show PER, ROE, DER and dividend yield including zero values", () => {
  const portfolio = snapshot("portfolio_explanation_v2");
  const stock = portfolio.rebalance_diagnostics.explanation.stocks[0];
  stock.metrics = [metric("pbv", 2), metric("per", 57.16), metric("dividend_yield", 0, "percent"),
    metric("roe", .6593, "percent"), metric("eps", 100, "rupiah"), metric("der", 0)];
  const html = render(portfolio);
  const summary = html.match(/<summary[^>]*>(.*?)<\/summary>/)[1];
  assert.match(summary, /Saham ABC.*PER.*57,16×.*ROE.*65,93%.*DER.*0,00×.*Dividend Yield.*0,00%/);
  assert.doesNotMatch(summary, /PBV|EPS/);
});

test("v2 model prose and backend illustrations are retained", () => {
  const portfolio = snapshot("portfolio_explanation_v2");
  const storedMetric = portfolio.rebalance_diagnostics.explanation.stocks[0].metrics[0];
  storedMetric.example = "Ilustrasi khusus dari backend.";
  const html = render(portfolio);
  assert.match(html, /Makna khusus perusahaan\./);
  assert.match(html, /Ilustrasi khusus dari backend\./);
  assert.doesNotMatch(html, /harga yang sesuai perbandingan ini/);
  assert.equal(presentExplanationMetric({ ...storedMetric, example: null }).example, null);
});

test("expanded metric explanations retain paragraphs and their full text", () => {
  const portfolio = snapshot("portfolio_explanation_v2");
  const paragraph = "PER menghubungkan harga saham dengan laba per lembar. Nilainya membantu memahami harga yang dibayar dibandingkan laba perusahaan.\n\nPertumbuhan laba dan perbandingan dengan perusahaan sejenis dapat memberi konteks tambahan saat membaca rasio ini.";
  portfolio.rebalance_diagnostics.explanation.stocks[0].metrics[0].meaning = paragraph;
  assert.equal(explanationBody(paragraph), paragraph);
  const html = render(portfolio);
  assert.ok(html.includes(paragraph));
  assert.match(html, /whitespace-pre-line/);
  assert.equal(explanationBody("PER menjelaskan harga terhadap laba.\n\nHasil ini bukan jaminan keuntungan."), "PER menjelaskan harga terhadap laba.");
});

test("historical ROE percentages and live fractions produce the same illustration", () => {
  const makePortfolio = backtest => ({ status_portofolio: backtest ? "backtest" : "active", rebalance_diagnostics: {
    ga_metrics: { fundamentals: [{ ticker: "ABC", weight: .5, roe: backtest ? 20 : .2, per: 10, der: .5, pbv: 2, dividend_yield: .02 }] },
  } });
  for (const backtest of [false, true]) {
    const portfolio = makePortfolio(backtest);
    const stocks = legacyStockExplanations(portfolio);
    const roe = presentExplanationMetric(stocks[0].metrics.find(item => item.id === "roe"));
    assert.equal(roe.value, .2);
    assert.match(roe.example, /setara laba Rp20/);
    const html = render(portfolio);
    assert.match(html, /Return on Equity \(ROE\)/);
    assert.match(html, /dividen yang tercatat setara Rp20\.000/);
  }
});

test("illustrations do not convert arithmetic returns into projected wealth or misread negative ratios", () => {
  for (const [id, value] of [["annual_return", 1.15], ["roe", -.2], ["der", -.5], ["per", -2], ["max_drawdown", 1.5], ["per", Infinity]])
    assert.equal(metricExample(id, value), null);
  assert.match(metricExample("der", 0), /Rp0/);
  assert.notEqual(metricExample("correlation", .05), metricExample("correlation", .95));
  assert.equal(formatExplanationMetric(metric("stress_lag", 1.6, "percentage_point")), "1,60 poin persentase");
});

test("the single general warning stays after the conclusion and news", () => {
  const html = render(snapshot("portfolio_explanation_v2"));
  assert.equal(html.match(/bukan jaminan/g)?.length, 1);
  assert.ok(html.indexOf("Gambaran akhirnya") < html.indexOf("Berita terkait"));
  assert.ok(html.indexOf("Berita terkait") < html.indexOf('aria-label="Catatan risiko dan batasan"'));
});

test("LLM metric prose in saved v1 and v2 data is never replaced by a template", () => {
  for (const version of ["portfolio_explanation_v1", "portfolio_explanation_v2"]) {
    const portfolio = snapshot(version);
    const metrics = portfolio.rebalance_diagnostics.explanation.stocks[0].metrics;
    metrics.find(item => item.id === "eps").meaning = "EPS ditafsirkan LLM bersama harga saham, namun ini bukan jaminan keuntungan berikutnya.";
    metrics.find(item => item.id === "pbv").meaning = "PBV 4,33 kali tidak menjamin saham ini murah.";
    const html = render(portfolio);
    assert.match(html, /EPS ditafsirkan LLM bersama harga saham, namun ini bukan jaminan keuntungan berikutnya\./);
    assert.match(html, /PBV 4,33 kali tidak menjamin saham ini murah\./);
    assert.doesNotMatch(html, /Setiap lembar saham ABC mewakili/);
    assert.equal(html.match(/bukan jaminan/g)?.length, 2);
  }
});

test("unstructured LLM responses do not cause frontend stock templates to appear", () => {
  const portfolio = { narasi_llm: "Penjelasan asli LLM tentang laba dan harga saham.", rebalance_diagnostics: {
    narrative_source: "openai", ga_metrics: { fundamentals: [{ ticker: "ABC", weight: 1, eps: 100, per: 10, roe: .2, pbv: 4.33 }] },
  } };
  const html = render(portfolio);
  assert.match(html, /Penjelasan asli LLM tentang laba dan harga saham/);
  assert.doesNotMatch(html, /Harga satu lembar saham ABC setara|Kenali saham di dalamnya/);
});

test("service fallbacks are explicitly labeled as templates", () => {
  const portfolio = snapshot("portfolio_explanation_v2");
  portfolio.rebalance_diagnostics.narrative_source = "verified_template";
  assert.match(render(portfolio), /Penjelasan otomatis dari data \(template\)/);
});
