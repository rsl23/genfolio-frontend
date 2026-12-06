import type { ExplanationMetric, PortfolioData, StockExplanation } from "@/types";

const METRIC_GUIDE: Record<string, readonly [string, string, string?]> = {
  max_drawdown: ["MDD · Penurunan terbesar", "Maximum Drawdown (MDD)", "Menunjukkan penurunan terbesar dari nilai tertinggi ke titik terendah berikutnya dalam simulasi."],
  correlation: ["Korelasi absolut antarsaham", "", "Mengukur kekuatan hubungan gerak harga antarsaham pada skala 0–1. Angka mendekati 0 berarti hubungan lebih lemah. Angka mendekati 1 berarti lebih kuat, baik searah maupun berlawanan."],
  sharpe: ["Sharpe Ratio", "Sharpe Ratio", "Membandingkan hasil di atas tingkat bebas risiko dengan fluktuasi nilai investasi. Ini membantu menilai hasil tambahan yang diperoleh dibandingkan besar perubahan nilainya selama simulasi."],
  stock_exposure: ["Alokasi modal pada saham", "", "Menunjukkan berapa bagian modal yang dipakai membeli saham."],
  volatility: ["Volatilitas tahunan", "Volatilitas", "Mengukur seberapa lebar fluktuasi return harian, dinyatakan pada skala tahunan. Naik dan turun sama-sama masuk hitungan. MDD mengukur penurunan terbesar dari puncak ke titik terendah berikutnya, sehingga volatilitas bisa lebih besar daripada MDD."],
  annual_return: ["Return aritmetika tahunan historis", "Return aritmetika tahunan", "Rata-rata return harian dikalikan jumlah hari bursa dalam setahun. Angka ini merangkum hasil simulasi dalam ukuran tahunan."],
  fundamental: ["Skor fundamental gabungan", "Skor fundamental", "Menggabungkan penilaian harga saham, laba, utang, dan dividen. Nilainya dibandingkan dengan saham lain yang diperiksa saat analisis."],
  stress_loss: ["Rata-rata kerugian saat pasar turun", "", "Menunjukkan rata-rata penurunan kombinasi ini pada beberapa periode ketika pasar saham sedang turun."],
  stress_lag: ["Ketertinggalan dari IHSG saat pasar turun", "Indeks Harga Saham Gabungan (IHSG)", "Menunjukkan seberapa jauh hasil kombinasi ini tertinggal dari pasar saham Indonesia pada periode penurunan yang diuji."],
  cvar: ["CVaR · Kerugian skenario terburuk", "Conditional Value at Risk (CVaR)", "Mengambil bagian hasil simulasi yang paling buruk, lalu menghitung rata-rata kerugiannya."],
  turnover: ["Turnover · Perubahan posisi", "Turnover", "Menunjukkan besarnya perubahan posisi saham dibandingkan modal saat portofolio disesuaikan."],
  transaction_costs: ["Biaya transaksi", "", "Biaya untuk transaksi pembelian dan penjualan saham yang benar-benar dilakukan."],
  dividend_yield: ["Dividend Yield · Hasil dividen", "Dividend Yield", "Dividen adalah bagian laba yang dibagikan perusahaan kepada pemegang saham. Angka ini membandingkan dividen yang tercatat dengan harga saham acuan."],
  momentum: ["Momentum gabungan", "Momentum", "Merangkum kecenderungan harga saham belakangan ini dengan memperhitungkan alokasi dana di setiap saham."],
  per: ["PER · Harga terhadap laba", "Price to Earnings Ratio (PER)", ""],
  roe: ["ROE · Laba terhadap ekuitas", "Return on Equity (ROE)", ""],
  der: ["DER · Utang terhadap ekuitas", "Debt to Equity Ratio (DER)", ""],
  eps: ["EPS · Laba per lembar saham", "Earnings per Share (EPS)", ""],
  pbv: ["PBV · Harga terhadap nilai buku", "Price to Book Value (PBV)", ""],
};

function rupiah(value: number): string {
  return `Rp${value.toLocaleString("id-ID", { maximumFractionDigits: 2 })}`;
}

/** Illustrations for older snapshots; the actual metric and units stay unchanged. */
export function metricExample(id: string, value: number): string | null {
  if (!Number.isFinite(value)) return null;
  if (id === "max_drawdown" && value >= 0 && value <= 1)
    return `Ilustrasi: jika nilai pernah mencapai Rp1.000.000, penurunan ini setara ${rupiah(value * 1_000_000)}, sehingga tersisa ${rupiah((1 - value) * 1_000_000)}.`;
  if (id === "stock_exposure" && value >= 0 && value <= 1)
    return `Ilustrasi dengan modal Rp1.000.000: bagian yang masuk saham setara ${rupiah(value * 1_000_000)}.`;
  if (id === "per" && value > 0)
    return `Ilustrasi: jika laba per lembar Rp100, harga yang sesuai perbandingan ini adalah ${rupiah(value * 100)} per lembar.`;
  if (id === "roe" && value >= 0)
    return `Ilustrasi dengan modal bersih perusahaan Rp100: perbandingan ini setara laba ${rupiah(value * 100)} pada periode data.`;
  if (id === "der" && value >= 0)
    return `Ilustrasi dengan modal bersih perusahaan Rp100: utang yang diukur dalam perbandingan ini setara ${rupiah(value * 100)}.`;
  if (id === "pbv" && value > 0)
    return `Ilustrasi: jika bagian modal bersih perusahaan untuk setiap lembar saham Rp100, harga pada perbandingan ini adalah ${rupiah(value * 100)} per lembar.`;
  if (id === "dividend_yield" && value >= 0)
    return `Ilustrasi: untuk nilai saham Rp1.000.000 pada harga acuan, dividen yang tercatat setara ${rupiah(value * 1_000_000)}.`;
  if (id === "sharpe")
    return "Ilustrasi: jika return tahunan 12%, tingkat bebas risiko 4%, dan volatilitas tahunan 20%, hasil tambahannya 8 poin persentase. Sharpe Ratio = (12% − 4%) ÷ 20% = 0,40.";
  if (id === "correlation" && value >= 0 && value <= 1) {
    if (value < .5) return "Nilai di bawah 0,5 menunjukkan hubungan pergerakan yang relatif lemah. Ketika satu saham turun, saham lain bisa bergerak dengan pola berbeda.";
    if (value > .5) return "Nilai di atas 0,5 menunjukkan hubungan pergerakan yang relatif kuat. Harga saham bisa cenderung bergerak searah atau berlawanan arah.";
    return "Nilai 0,5 berada di tengah skala kekuatan hubungan pergerakan antarsaham (0–1).";
  }
  if (id === "volatility" && value >= 0) {
    const daily = (value * 100 / Math.sqrt(252)).toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return `Pada data ini, angka tersebut setara dengan simpangan baku return harian sekitar ${daily}% sebelum disetarakan ke skala tahunan (252 hari bursa).`;
  }
  return null;
}

export function presentExplanationMetric(metric: ExplanationMetric, portfolioMetric = false): ExplanationMetric {
  const guide = METRIC_GUIDE[metric.id];
  // Refresh beginner explanations in snapshots whose examples predate these readings.
  const refreshExample = portfolioMetric && (metric.id === "correlation" || metric.id === "volatility" || (metric.id === "sharpe" && metric.example == null));
  return {
    ...metric,
    label: guide?.[0] ?? metric.label,
    full_name: metric.full_name ?? guide?.[1],
    meaning: portfolioMetric && guide?.[2] ? guide[2] : metric.meaning,
    example: refreshExample || metric.example === undefined ? metricExample(metric.id, metric.value) : metric.example,
  };
}

export function formatExplanationMetric(metric: ExplanationMetric): string {
  if (!Number.isFinite(metric.value)) return "—";
  const digits = metric.unit === "ratio" ? 3 : 2;
  const value = metric.unit === "percent" ? metric.value * 100 : metric.value;
  const text = value.toLocaleString("id-ID", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  if (metric.unit === "percent") return `${text}%`;
  if (metric.unit === "multiple") return `${text}×`;
  if (metric.unit === "percentage_point") return `${text} poin persentase`;
  if (metric.unit === "rupiah") return `Rp${text}`;
  return text;
}

export function explanationBody(text: string): string {
  return text.split(/\n\s*\n/).map(paragraph => paragraph.split(/(?<=[.!?])\s+/).filter(sentence =>
    !/\b(bukan|tidak|belum tentu)\b[^.!?;]{0,55}\b(jaminan|menjamin|prediksi|nasihat keuangan)\b/i.test(sentence)
  ).join(" ").trim()).filter(Boolean).join("\n\n");
}

/** Value-specific readings for saved snapshots whose old definitions were static. */
export function stockMetricReading(metric: ExplanationMetric, ticker: string): string {
  const number = formatExplanationMetric(metric);
  if (metric.id === "per") return metric.value > 0
    ? `Harga satu lembar saham ${ticker} setara ${number} laba untuk satu lembar. Ini membantu membaca harga yang dibayar dibandingkan laba perusahaan.`
    : `Perbandingan harga dengan laba ${ticker} tercatat ${number}. Angka nol atau minus dibaca bersama kondisi laba perusahaan, berbeda dari perbandingan dengan laba positif.`;
  if (metric.id === "roe") return `Angka ${number} membandingkan laba ${ticker} dengan modal bersih perusahaan, yaitu harta setelah dikurangi seluruh kewajibannya. Ini membantu melihat kemampuan perusahaan menghasilkan laba.`;
  if (metric.id === "der") {
    if (metric.value === 0) return `Pada data ${ticker}, utang yang diukur dalam perbandingan ini tercatat nol. Angka ini menjelaskan utang tersebut dibandingkan modal bersih perusahaan.`;
    if (metric.value < 0) return `Perbandingan utang dan modal ${ticker} tercatat ${number}. Angka minus perlu dibaca bersama nilai utang dan modal bersihnya untuk memahami penyebabnya.`;
    const relation = metric.value < 1 ? "lebih kecil" : metric.value === 1 ? "setara" : "lebih besar";
    return `Angka ${number} berarti utang ${ticker} yang diukur ${relation} daripada modal bersih perusahaan. Ini menunjukkan besarnya pendanaan dari utang dibandingkan modal perusahaan.`;
  }
  if (metric.id === "dividend_yield") return metric.value > 0
    ? `Dividen ${ticker} yang tercatat setara ${number} dari harga saham acuan. Dividen adalah bagian laba yang dibagikan perusahaan kepada pemegang saham.`
    : `Pada data ${ticker}, dividen dibandingkan harga saham tercatat ${number}. Tidak ada hasil dividen positif yang tercatat dalam angka ini.`;
  if (metric.id === "pbv") return `Pada ${ticker}, harga saham setara ${number} nilai buku per lembar. Nilai buku adalah bagian modal bersih perusahaan untuk setiap lembar saham.`;
  if (metric.id === "eps") return `Setiap lembar saham ${ticker} mewakili ${metric.value > 0 ? "laba" : metric.value < 0 ? "rugi" : "laba bersih nol"} perusahaan sebesar ${rupiah(Math.abs(metric.value))} pada periode data. Angka ini dipakai saat membandingkan harga saham dengan labanya.`;
  return explanationBody(metric.meaning);
}

function metric(id: string, label: string, value: number | null | undefined,
  unit: ExplanationMetric["unit"], meaning: string): ExplanationMetric[] {
  return typeof value === "number" && Number.isFinite(value) ? [{ id, label, value, unit, meaning }] : [];
}

/** Historical text snapshots remain readable without a new LLM request. */
export function legacyExplanationMetrics(portfolio: PortfolioData): ExplanationMetric[] {
  return [
    ...metric("max_drawdown", "Penurunan terbesar · MDD", portfolio.max_drawdown, "percent",
      "Besarnya penurunan nilai dari puncak ke titik terendah berikutnya dalam periode simulasi."),
    ...metric("correlation", "Keterkaitan gerak · Korelasi absolut", portfolio.avg_correlation, "ratio",
      "Skala 0–1. Mendekati nol berarti hubungan linear historis pergerakan antarsaham lebih lemah."),
    ...metric("sharpe", "Hasil dibandingkan fluktuasi · Sharpe", portfolio.sharpe_ratio, "ratio",
      "Membandingkan selisih hasil terhadap tingkat bebas risiko dengan fluktuasi historis."),
  ];
}

export function legacyStockExplanations(portfolio: PortfolioData): StockExplanation[] {
  // Reporting stores the original loader units: ROE is a fraction in live
  // mode and a percentage in backtest. Yield is a fraction in both modes.
  const backtest = portfolio.status_portofolio?.includes("backtest") ?? false;
  return (portfolio.rebalance_diagnostics?.ga_metrics?.fundamentals ?? []).map(row => {
    const metrics = [
      ...metric("per", "PER · Harga dibandingkan laba", row.per, "multiple",
        "Harga per lembar dibandingkan laba per lembar. Baca bersama pertumbuhan dan perusahaan sejenis. PER nol atau negatif tidak berarti saham murah."),
      ...metric("roe", "ROE · Laba terhadap modal", row.roe == null ? null : row.roe / (backtest ? 100 : 1), "percent",
        "Laba dibandingkan ekuitas perusahaan. Periksa laba dan ekuitas negatif secara terpisah. Ini bukan return yang diterima investor."),
      ...metric("dividend_yield", "Dividend yield · Pendapatan dividen", row.dividend_yield, "percent",
        "Dividen historis dibandingkan harga acuan pada input fundamental. Besarnya pembagian berikutnya dapat berbeda."),
      ...metric("der", "DER · Utang terhadap modal", row.der, "multiple",
        "Utang dibandingkan ekuitas. Porsi utang besar bisa menambah tekanan pembayaran saat usaha melemah. Nilai negatif tidak berarti utang rendah."),
      ...metric("pbv", "PBV · Harga dibandingkan nilai buku", row.pbv, "multiple",
        "Harga dibandingkan nilai buku per lembar. Angka kecil tidak otomatis berarti murah."),
    ].map(metric => ({ ...metric, meaning: stockMetricReading(metric, row.ticker) }));
    return {
      ticker: row.ticker, weight: row.weight, weight_basis: "stock_basket",
      description: "Porsinya membantu membaca pengaruh perubahan harga saham ini terhadap keranjang saham.",
      watchout: "", metrics,
    };
  });
}
