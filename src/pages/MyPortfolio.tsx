import { portfolioManagementTarget } from "@/lib/portfolioManagement";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { useLocation, useNavigate, useParams, Link } from "react-router-dom";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RupiahInput } from "@/components/ui/rupiah-input";
import { formatRupiahInput, parseRupiahInput } from "@/lib/rupiahInput";
import { groupPortfolioSeries } from "@/lib/portfolioSeries";
import {
  deferredExecutions,
  deferredOrderState,
  rebalanceHoldings,
  groupRebalanceSteps,
  snapshotDay,
} from "@/lib/rebalanceSteps";
import { selectPerformanceWindow } from "@/lib/portfolioPerformanceWindow";
import {
  buildPerformanceChartData,
  type PerformanceChartPoint,
} from "@/lib/portfolioPerformanceChart";
import { performanceReturnMetrics } from "@/lib/portfolioReturnMetrics";
import PortfolioReturnSummary from "@/components/PortfolioReturnSummary";
import PortfolioTradeAccounting from "@/components/PortfolioTradeAccounting";
import PortfolioFitnessMetrics from "@/components/PortfolioFitnessMetrics";
import PortfolioExplanation from "@/components/PortfolioExplanation";
import PortfolioNewsContext from "@/components/PortfolioNewsContext";
import { Label } from "@/components/ui/label";
import BearMarketDialog from "@/components/BearMarketDialog";
import PortfolioProgressDialog from "@/components/PortfolioProgressDialog";
import MarketPreviewStatus from "@/components/MarketPreviewStatus";
import { usePortfolioProgress } from "@/hooks/usePortfolioProgress";
import { isBearPreviewChanged, BEAR_PREVIEW_UPDATED } from "@/lib/bearPreview";
import { executionOptions } from "@/lib/portfolioExecutionPolicy";
import {
  Briefcase,
  Activity,
  AlertCircle,
  Plus,
  Pencil,
  X,
  Check,
  FlaskConical,
  History,
  Repeat,
  ChevronDown,
  Download,
} from "lucide-react";
import {
  PieChart,
  Pie,
  Cell,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Legend,
} from "recharts";
import type {
  FormData,
  RiskProfile,
  HistoricalData,
  PortfolioData,
  PortfolioMode,
  MarketData,
  PortfolioPerformance,
  RebalanceDelta,
  BearChoice,
  BearMarketAssessment,
} from "@/types";
import { portofolioService } from "@/services/portofolioService";
import { loadRiskEvaluation } from "@/services/riskEvaluationService";
import {
  BACKTEST_DATA_MAX,
  BACKTEST_DATA_MIN,
  addMonthsIso,
  defaultBacktestEndDate,
  getBacktestDateRef,
  getPortfolioMode,
  getTodayIsoDate,
  setBacktestDateRef,
  setCachedPortfolio,
  setPortfolioMode,
} from "@/lib/portfolioMode";

function portfolioActionError(error: unknown, fallback: string): string {
  if (axios.isAxiosError(error)) {
    // The backend exception handler wraps HTTPException.detail in message.
    const message = error.response?.data?.message;
    if (typeof message === "string" && message.trim()) return message;
    const detail = error.response?.data?.detail;
    if (typeof detail === "string" && detail.trim()) return detail;
  }
  return error instanceof Error ? error.message : fallback;
}

const COLORS = [
  "#117a58", // emerald
  "#e0a83a", // amber
  "#2b8a9a", // teal
  "#c25b3a", // terracotta
  "#8b5cf6", // violet
  "#2563eb", // blue
  "#d94683", // rose
  "#7c8f31", // olive
  "#754a26", // brown
  "#64748b", // slate
];

/** Badge warna untuk aksi rebalance (BUY / SELL / HOLD) */
function RebalanceActionBadge({
  action,
}: {
  action: RebalanceDelta["action"];
}) {
  const styles: Record<RebalanceDelta["action"], string> = {
    BUY: "bg-emerald-100 text-emerald-800 border-emerald-200",
    SELL: "bg-red-100 text-red-800 border-red-200",
    HOLD: "bg-slate-100 text-slate-700 border-slate-200",
  };
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold border ${styles[action]}`}
    >
      {action}
    </span>
  );
}

interface PortfolioItem {
  name: string;
  value: number;
  lot: number;
  price: number;
  total: number;
}

const mockPortfolioData: PortfolioItem[] = [
  { name: "BBCA", value: 50, lot: 401, price: 6225, total: 249622500 },
  { name: "ICBP", value: 30, lot: 226, price: 6625, total: 149725000 },
  { name: "TLKM", value: 20, lot: 401, price: 2510, total: 100651000 },
];

const mockHistoricalData: HistoricalData[] = [
  { year: "2020", portfolio: 0, ihsg: 0 },
  { year: "2021", portfolio: 8, ihsg: 5 },
  { year: "2022", portfolio: 15, ihsg: 9 },
  { year: "2023", portfolio: 28, ihsg: 14 },
];

/**
 * Chart performa dibungkus `memo`: merender Recharts dengan ratusan titik
 * itu mahal, dan setiap ketikan pada form edit harga beli memicu re-render
 * halaman — dengan memo + data yang stabil (useMemo), chart tidak di-render
 * ulang saat state lain berubah.
 */
const PerformanceChart = memo(function PerformanceChart({
  data,
  portfolioLineColor,
  includeDividends,
}: {
  data: PerformanceChartPoint[];
  portfolioLineColor: string;
  includeDividends: boolean;
}) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart
        data={data}
        margin={{ top: 10, right: 20, bottom: 5, left: 0 }}
      >
        <CartesianGrid
          strokeDasharray="3 3"
          vertical={false}
          stroke="#e7e0d3"
        />
        <XAxis
          dataKey="date"
          axisLine={false}
          tickLine={false}
          tick={{ fill: "#8c8f85", fontSize: 12 }}
          dy={10}
          interval="preserveStartEnd"
          tickFormatter={(val: string) => val.slice(5)} // tampil "MM-DD"
        />
        <YAxis
          axisLine={false}
          tickLine={false}
          tick={{ fill: "#8c8f85" }}
          dx={-10}
          tickFormatter={(val) => `${val}%`}
          domain={["auto", "auto"]}
        />
        <RechartsTooltip
          formatter={(value) =>
            value == null
              ? "Data tidak tersedia"
              : `${Number(value).toFixed(2)}%`
          }
          cursor={{ stroke: "#d8d0bf", strokeWidth: 1, strokeDasharray: "4 4" }}
        />
        <Legend
          verticalAlign="top"
          height={36}
          wrapperStyle={{ paddingBottom: "20px" }}
        />
        {/* Satu sesi perlu marker karena belum membentuk garis. */}
        <Line
          type="monotone"
          dataKey="portfolio"
          name={
            includeDividends
              ? "TWR dengan dividen (%)"
              : "TWR tanpa dividen (%)"
          }
          stroke={portfolioLineColor}
          strokeWidth={3}
          dot={data.length === 1}
          activeDot={{ r: 6 }}
          isAnimationActive={false}
        />
        <Line
          type="monotone"
          dataKey="ihsg"
          name="Return IHSG (%)"
          stroke="#e0a83a"
          strokeWidth={2}
          dot={data.length === 1}
          activeDot={{ r: 5 }}
          isAnimationActive={false}
        />
      </LineChart>
    </ResponsiveContainer>
  );
});

/**
 * Menjalankan satu promise dan mengembalikan hasilnya dalam bentuk
 * "settled" (fulfilled/rejected) sehingga kegagalan satu request tidak
 * membatalkan request lain.
 */
async function settle<T>(
  promise: Promise<T>,
): Promise<PromiseSettledResult<T>> {
  try {
    return { status: "fulfilled", value: await promise };
  } catch (reason) {
    return { status: "rejected", reason };
  }
}

/**
 * true bila `status_portofolio` milik mode tertentu. Dipakai untuk memastikan
 * portofolio yang dipilih dari halaman Riwayat Portofolio memang berasal dari
 * mode yang sedang aktif (live vs backtest tidak pernah tercampur).
 */
function isStatusForMode(status: string, mode: PortfolioMode): boolean {
  if (mode === "backtest") {
    return status === "active_backtest" || status === "replaced_backtest";
  }
  return status === "active" || status === "replaced";
}

export default function MyPortfolio() {
  const analysis = usePortfolioProgress();
  const location = useLocation();
  const navigate = useNavigate();
  const { portfolioId } = useParams<{ portfolioId: string }>();
  const state = location.state as {
    formData: FormData;
    riskProfile: RiskProfile;
    /** Diisi halaman Rekomendasi Baru saat navigasi ke halaman ini. */
    mode?: PortfolioMode;
    dateRef?: string | null;
    portfolio?: PortfolioData | null;
    /**
     * Diisi halaman Riwayat Portofolio (/portfolios) saat user memilih satu
     * portofolio tertentu — menandai agar `portfolio` di atas ditampilkan
     * persis (bukan selalu portofolio terbaru) selama statusnya sesuai mode.
     */
    selectedPortfolioId?: string;
    /** Portofolio awal yang dipilih pada kartu daftar. */
    selectedRootPortfolioId?: string;
  } | null;

  // Mode awal dari navigasi atau preferensi; ID di URL menentukan portofolio.
  const [mode, setMode] = useState<PortfolioMode>(
    () => state?.mode ?? getPortfolioMode(),
  );
  // Tanggal simulasi (date_ref) portofolio backtest yang sedang dilihat
  const [dateRef, setDateRef] = useState<string | null>(
    () => state?.dateRef ?? getBacktestDateRef(),
  );
  // Batas akhir kurva backtest (query `end_date`); default data historis terakhir
  const [endDate, setEndDate] = useState<string>(() =>
    defaultBacktestEndDate(),
  );

  // Detail hanya menampilkan portofolio yang dipilih di URL.
  const [portfolio, setPortfolio] = useState<PortfolioData | null>(null);
  const [performanceView, setPerformanceView] = useState<{
    key: string;
    scope: "period" | "overall";
  }>(() => ({ key: location.key, scope: "period" }));
  const requestedPerformanceScope =
    performanceView.key === location.key ? performanceView.scope : "period";
  const [allSnapshots, setAllSnapshots] = useState<PortfolioData[]>([]);
  const [snapshotHistoryError, setSnapshotHistoryError] = useState(false);
  const [historyRefreshToken, setHistoryRefreshToken] = useState(0);
  const loadedRoute = useRef<{ key: string; mode: PortfolioMode } | null>(null);
  const [marketData, setMarketData] = useState<MarketData | null>(null);
  const [performance, setPerformance] = useState<PortfolioPerformance | null>(
    null,
  );
  const [includeDividends, setIncludeDividends] = useState(true);
  const [performanceSourceKey, setPerformanceSourceKey] = useState<
    string | null
  >(null);
  // ===== State edit harga beli (inline di tabel) =====
  const [editingTicker, setEditingTicker] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [editLots, setEditLots] = useState("");
  const [editInitialTrade, setEditInitialTrade] = useState(false);
  const [holdingsRevision, setHoldingsRevision] = useState(0);
  const [editError, setEditError] = useState<string | null>(null);
  const [savingTicker, setSavingTicker] = useState<string | null>(null);
  // Map item_id -> koreksi harga beli yang baru disimpan, khusus snapshot itu.
  const [hargaBeliMap, setHargaBeliMap] = useState<Record<string, number>>({});
  const [editingIdentity, setEditingIdentity] = useState(false);
  const [identityName, setIdentityName] = useState("");
  const [identityDescription, setIdentityDescription] = useState("");
  const [identityError, setIdentityError] = useState<string | null>(null);
  const [savingIdentity, setSavingIdentity] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [performanceError, setPerformanceError] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfExportError, setPdfExportError] = useState<string | null>(null);
  // ===== Rebalance series (khusus backtest) =====
  // Rebalance berantai melanjutkan snapshot tersimpan tanpa GA awal lagi.
  const [rebalanceEndDate, setRebalanceEndDate] = useState(() =>
    defaultBacktestEndDate(),
  );
  const [rebalanceIntervalMonths, setRebalanceIntervalMonths] = useState(3);
  const [contributionAmountInput, setContributionAmountInput] = useState("");
  const [contributionIntervalMonths, setContributionIntervalMonths] =
    useState(1);
  const [liveDepositAmountInput, setLiveDepositAmountInput] = useState("");
  const [isSavingDeposit, setIsSavingDeposit] = useState(false);
  const [depositMessage, setDepositMessage] = useState<string | null>(null);
  const [depositFailed, setDepositFailed] = useState(false);
  const [isRunningRebalance, setIsRunningRebalance] = useState(false);
  const [isPreviewingBear, setIsPreviewingBear] = useState(false);
  const [liveBearPreview, setLiveBearPreview] =
    useState<BearMarketAssessment | null>(null);
  const [seriesBearPreview, setSeriesBearPreview] = useState<
    BearMarketAssessment[] | null
  >(null);
  const [rebalanceError, setRebalanceError] = useState<string | null>(null);
  const [rebalanceSummary, setRebalanceSummary] = useState<string | null>(null);
  const selectedSeries = useMemo(() => {
    const groups = groupPortfolioSeries(allSnapshots, mode);
    return (
      groups.find((group) =>
        group.snapshots.some((snapshot) => snapshot.id === portfolio?.id),
      ) ?? null
    );
  }, [allSnapshots, mode, portfolio?.id]);
  const rebalanceSteps = useMemo(
    () => groupRebalanceSteps(selectedSeries?.snapshots ?? []),
    [selectedSeries],
  );
  const selectedStep = rebalanceSteps.find((step) =>
    step.snapshots.some((snapshot) => snapshot.id === portfolio?.id),
  );
  const rootSnapshot =
    selectedSeries?.root ??
    (portfolio && !portfolio.parent_portofolio_id ? portfolio : null);
  const minEndDate = rootSnapshot
    ? snapshotDay(rootSnapshot)
    : BACKTEST_DATA_MIN;
  const isEndDateValid = endDate >= minEndDate && endDate <= BACKTEST_DATA_MAX;
  const performanceScope =
    mode === "backtest" &&
    isEndDateValid &&
    selectedStep &&
    endDate < snapshotDay(selectedStep.initial)
      ? "overall"
      : requestedPerformanceScope;
  // A direct link to a delayed fill opens its originating rebalance entry.
  useEffect(() => {
    if (
      performanceScope === "period" &&
      selectedStep &&
      portfolio?.id !== selectedStep.initial.id
    ) {
      setPortfolio(selectedStep.initial);
    }
  }, [selectedStep, portfolio?.id, performanceScope]);
  const seriesName = (() => {
    if (!selectedSeries) return portfolio?.name_portofolio || "Portofolio Saya";
    const latest = selectedSeries.latest;
    const latestDay = (
      latest.execution_date ||
      latest.date_ref ||
      latest.created_at
    ).slice(0, 10);
    const generatedLatest = `Portofolio ${latest.risk_profile} ${latestDay}`;
    if (
      !selectedSeries.root.name_portofolio &&
      latest.name_portofolio === generatedLatest
    ) {
      const root = selectedSeries.root;
      const rootDay = (
        root.execution_date ||
        root.date_ref ||
        root.created_at
      ).slice(0, 10);
      return `Portofolio ${root.risk_profile} ${rootDay}`;
    }
    return (
      latest.name_portofolio || portfolio?.name_portofolio || "Portofolio Saya"
    );
  })();
  const managementPortfolio = portfolioManagementTarget(
    portfolio,
    selectedSeries,
    mode,
  );
  const liveManagementPortfolio = mode === "live" ? managementPortfolio : null;
  const performancePortfolioId =
    selectedSeries?.latest.id ?? (snapshotHistoryError ? portfolio?.id : null);
  const performanceRequestKey = performancePortfolioId
    ? `${mode}:${performancePortfolioId}:${mode === "backtest" ? endDate : "latest"}:${holdingsRevision}`
    : null;
  const effectivePerformance =
    performanceSourceKey === performanceRequestKey ? performance : null;
  const performanceWindow = useMemo(
    () =>
      effectivePerformance && portfolio && selectedSeries
        ? selectPerformanceWindow(
            effectivePerformance,
            selectedSeries.snapshots,
            portfolio.id,
            performanceScope,
          )
        : null,
    [effectivePerformance, portfolio, selectedSeries, performanceScope],
  );
  const displayPerformance = performanceWindow?.data ?? effectivePerformance;
  const holdingsEndDate =
    effectivePerformance?.end_date.slice(0, 10) ?? endDate;
  const selectedHoldingsPortfolio =
    mode === "backtest" && performanceScope === "overall" && isEndDateValid
      ? (selectedSeries?.snapshots.findLast(
          (snapshot) => snapshotDay(snapshot) <= holdingsEndDate,
        ) ?? portfolio)
      : portfolio;
  const holdingsStep = rebalanceSteps.find((step) =>
    step.snapshots.some(
      (snapshot) => snapshot.id === selectedHoldingsPortfolio?.id,
    ),
  );
  const filledHoldings = holdingsStep
    ? rebalanceHoldings(
        holdingsStep,
        mode === "backtest" ? holdingsEndDate : undefined,
      )
    : null;
  const holdingsPortfolio =
    filledHoldings?.snapshot ?? selectedHoldingsPortfolio;
  const holdingsAllocations =
    filledHoldings?.allocations ?? holdingsPortfolio?.allocations ?? [];
  const delayedExecutions = holdingsStep
    ? deferredExecutions(holdingsStep).filter(
        (fill) =>
          mode !== "backtest" || !fill.date || fill.date <= holdingsEndDate,
      )
    : [];
  const orderState = holdingsStep
    ? deferredOrderState(
        holdingsStep,
        mode === "backtest" ? holdingsEndDate : undefined,
      )
    : null;
  const remainingSignals =
    orderState?.signals ?? holdingsPortfolio?.deferred_signals ?? [];
  const returnMetrics = useMemo(
    () =>
      displayPerformance ? performanceReturnMetrics(displayPerformance) : null,
    [displayPerformance],
  );

  useEffect(() => {
    const request = new AbortController();
    const { signal } = request;
    const previousRoute = loadedRoute.current;

    if (previousRoute?.key === location.key) {
      // Refresh after a mutation without resetting the selected snapshot.
      void portofolioService
        .getAllMyPortofolios(
          previousRoute.mode === "backtest",
          signal,
          portfolioId,
        )
        .then((response) => {
          if (signal.aborted) return;
          if (response.status === "success" && Array.isArray(response.data)) {
            setAllSnapshots(response.data);
            setSnapshotHistoryError(false);
          } else {
            setSnapshotHistoryError(true);
          }
        })
        .catch(() => {
          if (!signal.aborted) setSnapshotHistoryError(true);
        });
      return () => request.abort();
    }

    loadedRoute.current = null;
    const loadPortfolio = async () => {
      setIsLoading(true);
      setFetchError(null);
      setSnapshotHistoryError(false);
      setPortfolio(null);
      setMarketData(null);
      try {
        const preferredMode = state?.mode ?? getPortfolioMode();
        const modes: PortfolioMode[] = [
          preferredMode,
          preferredMode === "live" ? "backtest" : "live",
        ];
        let selected: PortfolioData | null = null;
        let selectedMode = preferredMode;
        let snapshots: PortfolioData[] = [];
        let requestFailed = false;

        for (const candidate of modes) {
          const result = await settle(
            portofolioService.getAllMyPortofolios(
              candidate === "backtest",
              signal,
              portfolioId,
            ),
          );
          if (signal.aborted) return;
          if (
            result.status !== "fulfilled" ||
            result.value.status !== "success" ||
            !Array.isArray(result.value.data)
          ) {
            requestFailed = true;
            continue;
          }
          const match = result.value.data.find(
            (snapshot) => snapshot.id === portfolioId,
          );
          if (!match) continue;
          const matchedMode = isStatusForMode(
            match.status_portofolio,
            "backtest",
          )
            ? "backtest"
            : "live";
          const group = groupPortfolioSeries(
            result.value.data,
            matchedMode,
          ).find((item) =>
            item.snapshots.some((snapshot) => snapshot.id === portfolioId),
          );
          if (!group) continue;
          selected = match;
          selectedMode = matchedMode;
          snapshots = result.value.data;
          break;
        }

        // Respons yang baru dibuat tetap dapat dibuka saat daftar gagal dimuat.
        const navigationPortfolio = state?.portfolio;
        if (
          !selected &&
          requestFailed &&
          navigationPortfolio &&
          navigationPortfolio.id === portfolioId &&
          isStatusForMode(navigationPortfolio.status_portofolio, preferredMode)
        ) {
          selected = navigationPortfolio;
          selectedMode = preferredMode;
          snapshots = [navigationPortfolio];
          setSnapshotHistoryError(true);
        }

        if (!selected) {
          setFetchError(
            requestFailed
              ? "Portofolio belum dapat dimuat. Periksa koneksi dan kembali ke daftar."
              : "Portofolio ini tidak ditemukan di akun Anda.",
          );
          return;
        }

        loadedRoute.current = { key: location.key, mode: selectedMode };
        setMode(selectedMode);
        setPortfolioMode(selectedMode);
        setAllSnapshots(snapshots);
        setPortfolio(selected);
        if (selectedMode === "backtest") {
          const selectedDate = selected.date_ref?.slice(0, 10) ?? null;
          setDateRef(selectedDate);
          setBacktestDateRef(selectedDate);
        }
      } catch (err) {
        if (!signal.aborted) {
          console.error("Gagal mengambil portofolio:", err);
          setFetchError(
            "Portofolio belum dapat dimuat. Periksa koneksi dan kembali ke daftar.",
          );
        }
      } finally {
        if (!signal.aborted) setIsLoading(false);
      }
    };

    loadPortfolio();
    return () => request.abort();
  }, [location.key, portfolioId, state, historyRefreshToken]);

  const canLoadLivePrices = mode === "live" && portfolio !== null && !isLoading;
  useEffect(() => {
    if (!canLoadLivePrices || loadedRoute.current?.key !== location.key) return;
    let cancelled = false;
    void settle(portofolioService.priceHistory()).then((result) => {
      if (!cancelled && result.status === "fulfilled") {
        setMarketData(result.value.data ?? null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [canLoadLivePrices, location.key]);

  // ===== Efek 2: muat performa (return portofolio vs IHSG) =====
  // Dipisah dari efek 1 agar mengganti tanggal akhir kurva (end_date) tidak
  // memicu pemuatan ulang portofolio & data pasar.
  useEffect(() => {
    const request = new AbortController();

    const loadPerformance = async () => {
      const portfolioId = performancePortfolioId;
      if (!portfolioId) {
        setPerformance(null);
        setPerformanceSourceKey(null);
        setPerformanceError(null);
        return;
      }
      if (mode === "backtest" && !isEndDateValid) {
        setPerformance(null);
        setPerformanceSourceKey(null);
        setPerformanceError(
          `Pilih tanggal performa antara ${minEndDate} dan ${BACKTEST_DATA_MAX}.`,
        );
        return;
      }

      const res = await settle(
        portofolioService.portfolioPerformance(
          portfolioId,
          {
            endDate: mode === "backtest" ? endDate : getTodayIsoDate(),
            backtest: mode === "backtest",
          },
          request.signal,
        ),
      );
      if (request.signal.aborted) return;

      if (
        res.status === "fulfilled" &&
        res.value.status === "success" &&
        res.value.data
      ) {
        setPerformance(res.value.data);
        setPerformanceSourceKey(performanceRequestKey);
        setPerformanceError(null);
      } else {
        setPerformance(null);
        setPerformanceSourceKey(null);
        const reason =
          res.status === "rejected"
            ? portfolioActionError(
                res.reason,
                "Performa portofolio belum tersedia.",
              )
            : `status="${res.value?.status}" / message="${res.value?.message}"`;
        setPerformanceError(reason);
        console.error("Gagal mengambil data performa:", res);
      }
    };

    loadPerformance();
    return () => request.abort();
  }, [
    mode,
    performancePortfolioId,
    performanceRequestKey,
    endDate,
    isEndDateValid,
    minEndDate,
    holdingsRevision,
  ]);

  // Diagnostik: cek field portofolio yang mungkin tidak dikirim backend
  useEffect(() => {
    if (portfolio && portfolio.max_drawdown == null) {
      console.warn(
        "[MyPortfolio] Field 'max_drawdown' tidak ada/null di response " +
          "GET /my-portofolio. Tile Max Drawdown menampilkan '—'. " +
          `Field yang tersedia: ${Object.keys(portfolio).join(", ")}.`,
      );
    }
  }, [portfolio]);

  const rebalanceIntervalValid =
    Number.isInteger(rebalanceIntervalMonths) &&
    rebalanceIntervalMonths >= 1 &&
    rebalanceIntervalMonths <= 12;
  const rebalanceBaseDate = (
    managementPortfolio?.date_ref ??
    managementPortfolio?.execution_date ??
    managementPortfolio?.created_at ??
    BACKTEST_DATA_MIN
  ).slice(0, 10);
  const minRebalanceEndDate = addMonthsIso(
    rebalanceBaseDate,
    rebalanceIntervalMonths,
  );
  const rebalanceDateRangeValid =
    rebalanceBaseDate >= BACKTEST_DATA_MIN &&
    minRebalanceEndDate <= BACKTEST_DATA_MAX &&
    rebalanceEndDate >= minRebalanceEndDate &&
    rebalanceEndDate <= BACKTEST_DATA_MAX;
  const contributionAmount = parseRupiahInput(contributionAmountInput);
  const liveDepositAmount = parseRupiahInput(liveDepositAmountInput);
  const contributionValid =
    Number.isFinite(contributionAmount) &&
    contributionAmount >= 0 &&
    Number.isInteger(contributionIntervalMonths) &&
    contributionIntervalMonths >= 1 &&
    contributionIntervalMonths <= 12;

  const addLiveCapital = async () => {
    if (
      !liveManagementPortfolio ||
      !Number.isFinite(liveDepositAmount) ||
      liveDepositAmount <= 0
    )
      return;
    setIsSavingDeposit(true);
    setDepositMessage(null);
    setDepositFailed(false);
    try {
      const response = await portofolioService.addLiveCapital(
        liveDepositAmount,
        liveManagementPortfolio.id,
      );
      if (response.status !== "success" || !response.data) {
        throw new Error(response.message || "Setoran tidak berhasil dicatat.");
      }
      setAllSnapshots((snapshots) => [
        ...snapshots.filter((item) => item.id !== response.data.id),
        response.data,
      ]);
      if (portfolio?.id === response.data.id) setPortfolio(response.data);
      setCachedPortfolio("live", response.data);
      setHistoryRefreshToken((token) => token + 1);
      setLiveDepositAmountInput("");
      setDepositMessage(
        "Setoran tercatat. Dana akan menjadi kas pada rebalance live berikutnya.",
      );
    } catch (error) {
      setDepositFailed(true);
      setDepositMessage(portfolioActionError(error, "Gagal mencatat setoran."));
    } finally {
      setIsSavingDeposit(false);
    }
  };

  const runLiveRebalance = async () => {
    if (!liveManagementPortfolio) return;
    analysis.start(true);
    setIsPreviewingBear(true);
    setRebalanceError(null);
    setRebalanceSummary(null);
    try {
      const preview = await portofolioService.previewBearMarket({
        risk_profile: liveManagementPortfolio.risk_profile,
        backtest: false,
      });
      setLiveBearPreview(preview);
    } catch (error) {
      setRebalanceError(
        portfolioActionError(error, "Gagal memeriksa kondisi pasar."),
      );
    } finally {
      setIsPreviewingBear(false);
    }
  };

  const confirmLiveRebalance = async (
    choices: Record<string, BearChoice>,
    generateLlmNarrative: boolean,
  ) => {
    if (!liveManagementPortfolio || !liveBearPreview) return;
    const signal = analysis.start();
    setIsRunningRebalance(true);
    setRebalanceError(null);
    try {
      const response = await portofolioService.stockPortofolioGenerate(
        {
          budget: liveManagementPortfolio.budget,
          risk_profile: liveManagementPortfolio.risk_profile,
          backtest: false,
          rebalance: true,
          generate_llm_narrative: generateLlmNarrative,
          rebalance_portfolio_id: liveManagementPortfolio.id,
          name_portofolio: liveManagementPortfolio.name_portofolio ?? undefined,
          description: liveManagementPortfolio.description ?? null,
          ...executionOptions(),
          bear_management: true,
          bear_choice: choices[liveBearPreview.requested_date],
          bear_preview_as_of: liveBearPreview.as_of,
          bear_preview_fingerprint: liveBearPreview.fingerprint,
        },
        analysis.onProgress,
        signal,
      );
      if (response.status !== "success" || !response.data) {
        throw new Error(response.message || "Rebalance live gagal.");
      }
      setAllSnapshots((snapshots) => [
        ...snapshots.filter((item) => item.id !== response.data.id),
        response.data,
      ]);
      setPortfolio(response.data);
      setCachedPortfolio("live", response.data);
      setDepositMessage(null);
      setHistoryRefreshToken((token) => token + 1);
      setRebalanceSummary(
        "Rebalance live selesai. Setoran yang menunggu sudah masuk perhitungan kas dan NAV.",
      );
      setLiveBearPreview(null);
    } catch (error) {
      if (signal.aborted) {
        setLiveBearPreview(null);
        setRebalanceSummary(
          "Permintaan penghentian sudah dikirim. Periksa riwayat untuk melihat hasil yang sudah tersimpan.",
        );
        setHistoryRefreshToken((token) => token + 1);
        return;
      }
      if (isBearPreviewChanged(error)) {
        try {
          const updated = await portofolioService.previewBearMarket({
            risk_profile: liveManagementPortfolio.risk_profile,
            backtest: false,
          });
          setLiveBearPreview(updated);
          setRebalanceError(BEAR_PREVIEW_UPDATED);
        } catch (refreshError) {
          setLiveBearPreview(null);
          setRebalanceError(
            portfolioActionError(
              refreshError,
              "Gagal memuat ulang pratinjau pasar.",
            ),
          );
        }
      } else {
        setRebalanceError(
          portfolioActionError(error, "Gagal menjalankan rebalance live."),
        );
      }
    } finally {
      setIsRunningRebalance(false);
    }
  };

  const runRebalanceSeries = async () => {
    if (
      !managementPortfolio ||
      !rebalanceIntervalValid ||
      !rebalanceDateRangeValid ||
      !contributionValid
    ) {
      return;
    }

    analysis.start(true);
    setIsPreviewingBear(true);
    setRebalanceError(null);
    setRebalanceSummary(null);
    try {
      const preview = await portofolioService.previewBearSeries({
        base_portfolio_id: managementPortfolio.id,
        budget: managementPortfolio.budget,
        name_portofolio: managementPortfolio.name_portofolio ?? undefined,
        description: managementPortfolio.description ?? null,
        risk_profile: managementPortfolio.risk_profile,
        start_date: rebalanceBaseDate,
        end_date: rebalanceEndDate,
        interval_months: rebalanceIntervalMonths,
        contribution_amount: contributionAmount,
        contribution_interval_months:
          contributionAmount > 0 ? contributionIntervalMonths : undefined,
      });
      setSeriesBearPreview(preview);
    } catch (error) {
      setRebalanceError(
        portfolioActionError(
          error,
          "Gagal memeriksa kondisi pasar untuk series.",
        ),
      );
    } finally {
      setIsPreviewingBear(false);
    }
  };

  const confirmRebalanceSeries = async (
    choices: Record<string, BearChoice>,
    generateLlmNarrative: boolean,
  ) => {
    if (!managementPortfolio || !seriesBearPreview || !rebalanceDateRangeValid)
      return;
    const signal = analysis.start();
    setIsRunningRebalance(true);
    setRebalanceError(null);
    try {
      const response = await portofolioService.generateRebalanceSeries(
        {
          ...executionOptions(),
          generate_llm_narrative: generateLlmNarrative,
          base_portfolio_id: managementPortfolio.id,
          budget: managementPortfolio.budget,
          name_portofolio: managementPortfolio.name_portofolio ?? undefined,
          description: managementPortfolio.description ?? null,
          risk_profile: managementPortfolio.risk_profile,
          start_date: rebalanceBaseDate,
          end_date: rebalanceEndDate,
          interval_months: rebalanceIntervalMonths,
          contribution_amount: contributionAmount,
          contribution_interval_months:
            contributionAmount > 0 ? contributionIntervalMonths : undefined,
          bear_management: true,
          bear_choices: choices,
          bear_preview_dates: Object.fromEntries(
            seriesBearPreview
              .filter((item) => item.as_of)
              .map((item) => [item.scheduled_date!, item.as_of!]),
          ),
          bear_preview_fingerprints: Object.fromEntries(
            seriesBearPreview.map((item) => [
              item.scheduled_date!,
              item.fingerprint,
            ]),
          ),
        },
        analysis.onProgress,
        signal,
      );

      if (response.status !== "success" || !response.data) {
        throw new Error(
          response.message || "Backend tidak mengembalikan hasil rebalance.",
        );
      }

      const latest = response.data.portfolios.at(-1) ?? null;
      if (latest) {
        setPortfolio(latest);
        setCachedPortfolio("backtest", latest);
        setHistoryRefreshToken((token) => token + 1);
        const latestDate = latest.date_ref?.slice(0, 10) ?? rebalanceEndDate;
        setDateRef(latestDate);
        setBacktestDateRef(latestDate);
      }
      setRebalanceSummary(
        `${response.data.scheduled_dates.length - response.data.skipped.length} rebalance berhasil dari ` +
          `${response.data.scheduled_dates.length} tanggal terjadwal` +
          (response.data.skipped.length
            ? `; ${response.data.skipped.length} tanggal dilewati. ` +
              response.data.skipped
                .slice(0, 3)
                .map((step) => `${step.date}: ${step.reason}`)
                .join(" ") +
              (response.data.skipped.length > 3
                ? " Lihat log untuk tanggal lainnya."
                : "")
            : ".") +
          (response.data.evaluation_mode === "what_if"
            ? " Pilihan historis manual ini adalah simulasi what-if."
            : ""),
      );
      setSeriesBearPreview(null);
      const newRoot = response.data.portfolios[0];
      if (newRoot && newRoot.id !== portfolioId) {
        navigate(`/portfolio/${encodeURIComponent(newRoot.id)}`, {
          replace: true,
          state: {
            mode: "backtest",
            portfolio: newRoot,
            selectedPortfolioId: newRoot.id,
          },
        });
      }
    } catch (error) {
      if (signal.aborted) {
        setSeriesBearPreview(null);
        setRebalanceSummary(
          "Permintaan penghentian sudah dikirim. Jadwal yang sudah selesai tetap tersimpan; periksa riwayat sebelum melanjutkan rebalance.",
        );
        setHistoryRefreshToken((token) => token + 1);
        return;
      }
      const message = portfolioActionError(
        error,
        "Gagal menjalankan rebalance series. Coba lagi.",
      );
      setRebalanceError(message);
    } finally {
      setIsRunningRebalance(false);
    }
  };

  // ===== Data tampilan: pakai data asli dari backend, fallback ke mock =====
  const isMock = !portfolio;
  const formData = state?.formData || {
    capital: "500000000",
    dropReaction: "a",
    mainPriority: "a",
  };
  const riskProfile =
    holdingsPortfolio?.risk_profile ?? state?.riskProfile ?? "Konservatif";
  const budget = portfolio?.budget ?? Number(formData.capital);

  const formattedRupiah = (value: number) =>
    new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 2,
    }).format(value);

  // Data untuk pie chart & tabel: dari GA asli, atau mock
  const previousAllocations =
    mode === "live" && portfolio?.status_portofolio === "active"
      ? (allSnapshots.find(
          (snapshot) => snapshot.id === portfolio.parent_portofolio_id,
        )?.allocations ?? [])
      : [];
  const holdings = holdingsPortfolio
    ? [
        ...holdingsAllocations,
        ...previousAllocations
          .filter(
            (old) =>
              old.lots > 0 &&
              !holdingsAllocations.some(
                (current) => current.ticker === old.ticker,
              ),
          )
          .map((old) => ({
            ...old,
            item_id: "",
            lots: 0,
            allocation: 0,
            weight: 0,
            price_per_lot:
              (holdingsPortfolio.execution_prices?.[old.ticker] ??
                old.price_per_lot / 100) * 100,
          })),
      ].map((a) => ({
        name: a.ticker,
        value: Math.round(a.weight * 10000) / 100, // weight -> persen
        lot: a.lots,
        price: a.price_per_lot,
        total: a.allocation,
        itemId: a.item_id, // id item di DB untuk PATCH harga beli
        hargaBeli: a.harga_beli, // per lembar, dari backend
      }))
    : mockPortfolioData.map((m) => ({
        ...m,
        itemId: undefined,
        hargaBeli: undefined,
      }));

  // Map ticker -> daftar harga dari marketData
  const marketPriceMap: Record<string, number[]> = marketData
    ? Object.fromEntries(
        marketData.stocks.map((s) => [s.ticker, s.prices.map((p) => p.close)]),
      )
    : {};

  const formatRupiahAngka = (value: number) =>
    value.toLocaleString("id-ID", { maximumFractionDigits: 2 });

  /**
   * Harga pasar terbaru untuk sebuah ticker:
   * 1. Ambil harga close TERAKHIR dari marketData (apa pun jumlah barisnya,
   *    termasuk jika hanya ada 1 harga = harga pembelian).
   * 2. Jika ticker tidak ada di marketData, fallback ke harga pembelian
   *    (price_per_lot dari GA dibagi 100).
   */
  const getMarketPrice = (ticker: string, buyPricePerShare: number): number => {
    const closes = marketPriceMap[ticker];
    if (closes && closes.length > 0) {
      return closes[closes.length - 1];
    }
    // Diagnostik hanya relevan di mode live: pada mode backtest harga pasar
    // memang tidak diambil (tidak ada data as-of tanggal simulasi).
    if (mode === "live") {
      if (marketData) {
        console.warn(
          `[MyPortfolio] Ticker "${ticker}" tidak ditemukan di market-data. ` +
            `Ticker tersedia: ${Object.keys(marketPriceMap).join(", ")}. ` +
            `Menggunakan harga pembelian sebagai fallback.`,
        );
      } else {
        console.warn(
          `[MyPortfolio] Data market-data tidak tersedia. ` +
            `Menggunakan harga pembelian untuk "${ticker}".`,
        );
      }
    }
    return buyPricePerShare;
  };

  // ===== Handler edit harga beli =====
  const validateHargaBeli = (raw: string): number | null => {
    const hargaBeli = parseRupiahInput(raw);
    if (!raw.trim() || !Number.isFinite(hargaBeli) || hargaBeli <= 0) {
      setEditError("Masukkan harga beli per lembar yang lebih dari Rp 0.");
      return null;
    }
    setEditError(null);
    return hargaBeli;
  };

  const hargaAcuanPerLembar = (item: (typeof holdings)[number]) =>
    Number(item.price) / 100; // price_per_lot dari GA -> per lembar

  const hargaBeliTerpakai = (item: (typeof holdings)[number]) =>
    (item.itemId ? hargaBeliMap[item.itemId] : undefined) ??
    item.hargaBeli ??
    (portfolio ? null : hargaAcuanPerLembar(item));

  const startEdit = (item: (typeof holdings)[number]) => {
    setEditInitialTrade(false);
    setEditingTicker(item.name);
    setEditLots(item.lot.toLocaleString("id-ID"));
    setEditValue(
      formatRupiahInput(
        (hargaBeliTerpakai(item) ?? hargaAcuanPerLembar(item)).toLocaleString(
          "id-ID",
          {
            useGrouping: false,
            maximumFractionDigits: 2,
          },
        ),
      ),
    );
    setEditError(null);
  };

  const cancelEdit = () => {
    setEditingTicker(null);
    setEditInitialTrade(false);
    setEditValue("");
    setEditError(null);
  };

  const saveEdit = async (item: (typeof holdings)[number]) => {
    const hargaBeli = validateHargaBeli(editValue);
    const lots = parseRupiahInput(editLots);
    if (hargaBeli === null) return;
    if (
      (mode === "live" || editInitialTrade) &&
      (!editLots.trim() ||
        !Number.isSafeInteger(lots) ||
        lots < 0 ||
        lots > 2147483647)
    ) {
      setEditError("Jumlah lot harus bilangan bulat, minimal 0.");
      return;
    }
    if (!portfolio) return;
    const savedPrice = editInitialTrade
      ? Number(portfolio.execution_prices?.[item.name])
      : hargaBeliTerpakai(item);
    if (hargaBeli === savedPrice && lots === item.lot) {
      cancelEdit();
      return;
    }
    setSavingTicker(item.name);
    try {
      if (mode === "backtest" && !editInitialTrade) {
        if (!item.itemId)
          throw new Error("Item portofolio simulasi tidak ditemukan.");
        const response = await portofolioService.updateHargaBeli(item.itemId, {
          harga_beli: hargaBeli,
        });
        if (response.status !== "success" || !response.data)
          throw new Error(response.message || "Harga beli belum tersimpan.");
        const corrected = {
          ...portfolio,
          allocations: portfolio.allocations.map((allocation) =>
            allocation.item_id === item.itemId
              ? { ...allocation, harga_beli: response.data.harga_beli }
              : allocation,
          ),
        };
        setPortfolio(corrected);
        setAllSnapshots((snapshots) =>
          snapshots.map((snapshot) =>
            snapshot.id === corrected.id ? corrected : snapshot,
          ),
        );
        setCachedPortfolio("backtest", corrected);
        setHoldingsRevision((value) => value + 1);
        cancelEdit();
        return;
      }
      const response = await portofolioService.updateHolding(
        portfolio.id,
        item.name,
        {
          harga_beli: hargaBeli,
          jumlah_lot: lots,
          expected_lots: item.lot,
          ...(editInitialTrade ? { correct_initial_trade: true } : {}),
        },
      );
      if (response.status !== "success" || !response.data)
        throw new Error(response.message || "Perubahan belum tersimpan.");
      setPortfolio(response.data);
      setAllSnapshots((snapshots) =>
        snapshots.map((snapshot) =>
          snapshot.id === response.data.id ? response.data : snapshot,
        ),
      );
      setCachedPortfolio(mode, response.data);
      setHargaBeliMap({});
      setHoldingsRevision((value) => value + 1);
      cancelEdit();
    } catch (error) {
      const detail = (error as { response?: { data?: { detail?: string } } })
        .response?.data?.detail;
      setEditError(
        detail ||
          (error instanceof Error
            ? error.message
            : "Perubahan gagal disimpan."),
      );
    } finally {
      setSavingTicker(null);
    }
  };

  const saveIdentity = async () => {
    if (!liveManagementPortfolio) return;
    const name = identityName.trim();
    if (!name || name.length > 80 || identityDescription.length > 500) {
      setIdentityError(
        "Nama wajib diisi (maksimal 80 karakter); deskripsi maksimal 500 karakter.",
      );
      return;
    }
    setSavingIdentity(true);
    setIdentityError(null);
    try {
      const response = await portofolioService.updatePortfolioIdentity(
        liveManagementPortfolio.id,
        {
          name_portofolio: name,
          description: identityDescription.trim() || null,
        },
      );
      if (response.status !== "success" || !response.data) {
        throw new Error(
          response.message || "Identitas portofolio belum tersimpan.",
        );
      }
      setAllSnapshots((snapshots) =>
        snapshots.map((snapshot) =>
          selectedSeries?.snapshots.some((item) => item.id === snapshot.id)
            ? {
                ...snapshot,
                name_portofolio: name,
                description: identityDescription.trim() || null,
              }
            : snapshot,
        ),
      );
      setPortfolio((current) =>
        current &&
        selectedSeries?.snapshots.some((item) => item.id === current.id)
          ? {
              ...current,
              name_portofolio: name,
              description: identityDescription.trim() || null,
            }
          : current,
      );
      setCachedPortfolio("live", response.data);
      setEditingIdentity(false);
    } catch (error) {
      setIdentityError(
        portfolioActionError(error, "Gagal menyimpan nama portofolio."),
      );
    } finally {
      setSavingIdentity(false);
    }
  };

  const rebaseChartAtOpening = Boolean(
    performanceWindow?.isSegment && displayPerformance !== effectivePerformance,
  );
  const performanceChartData = useMemo(
    () =>
      buildPerformanceChartData(
        displayPerformance,
        includeDividends,
        rebaseChartAtOpening,
      ),
    [displayPerformance, includeDividends, rebaseChartAtOpening],
  );

  const hasPerformanceData =
    performanceChartData.filter((point) => point.portfolio !== null).length >=
    (mode === "backtest" && performanceChartData.length === 1 ? 1 : 2);
  const lastPoint =
    performanceChartData[performanceChartData.length - 1] ?? null;

  // ===== Warna garis =====
  // Portofolio: dinamis — hijau saat return >= 0, merah saat return < 0.
  // IHSG: SELALU kuning tetap (#e0a83a, didefinisikan di PerformanceChart)
  // sebagai benchmark agar tidak pernah sama dengan garis portofolio.
  const portfolioLineColor =
    lastPoint?.portfolio != null && lastPoint.portfolio < 0
      ? "#dc2626"
      : "#117a58"; // merah / hijau

  // Keuntungan bersih mengeluarkan setoran eksternal dari pertumbuhan NAV.
  const totalPnl =
    displayPerformance?.net_investment_gain !== undefined
      ? displayPerformance.net_investment_gain
      : displayPerformance?.realized_pnl != null &&
          displayPerformance.unrealized_pnl != null
        ? displayPerformance.realized_pnl + displayPerformance.unrealized_pnl
        : null;
  const gainOnPaidCapitalPct = returnMetrics?.cash_return_pct ?? null;
  const latestPerformancePoint = displayPerformance?.series.at(-1) ?? null;
  const chartFinalNav = includeDividends
    ? latestPerformancePoint?.portfolio_value
    : latestPerformancePoint?.portfolio_value_excluding_dividends;

  async function exportPdf() {
    if (!portfolio || !holdingsPortfolio || exportingPdf) return;
    setExportingPdf(true);
    setPdfExportError(null);
    const scope = performanceWindow?.isSegment ? "period" : "overall";
    const initial =
      selectedSeries?.root ??
      (!portfolio.parent_portofolio_id ? portfolio : undefined);
    const evaluationId =
      performanceWindow?.evaluationPortfolioId ??
      displayPerformance?.evaluated_portfolio_id ??
      performancePortfolioId;
    const riskRequest =
      mode === "backtest" && displayPerformance?.series.length && evaluationId
        ? loadRiskEvaluation(
            evaluationId,
            displayPerformance.start_date,
            displayPerformance.end_date,
            true,
            riskProfile,
            "market_history",
            false,
            AbortSignal.timeout(12_000),
          )
            .then(({ risk }) => risk)
            .catch(() => undefined)
        : Promise.resolve(undefined);
    try {
      const [{ downloadPortfolioPdf }, risk] = await Promise.all([
        import("@/lib/portfolioPdf"),
        riskRequest,
      ]);
      downloadPortfolioPdf({
        name: seriesName,
        mode,
        scope,
        portfolio,
        performance: displayPerformance,
        initial:
          scope === "overall" || initial?.id === portfolio.id
            ? (initial ?? undefined)
            : undefined,
        holdingsDate:
          holdingsPortfolio.price_date ?? snapshotDay(holdingsPortfolio),
        holdings: holdings.map((item) => ({
          ticker: item.name,
          lots: item.lot,
          price_per_lot: item.price,
          harga_beli: item.hargaBeli,
          allocation: item.total,
          weight: item.value / 100,
        })),
        returns: returnMetrics,
        risk,
        delayedExecutions,
        remainingSignals,
      });
    } catch {
      setPdfExportError("PDF belum berhasil dibuat. Silakan coba lagi.");
    } finally {
      setExportingPdf(false);
    }
  }

  if (!portfolio) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 rounded-2xl border border-slate-200 bg-card p-8 text-center">
        <h1 className="text-xl font-semibold text-slate-900">
          {isLoading ? "Memuat portofolio..." : "Portofolio tidak tersedia"}
        </h1>
        {!isLoading && (
          <p className="text-sm text-slate-600">
            {fetchError || "Portofolio yang dipilih tidak dapat ditampilkan."}
          </p>
        )}
        <Link to="/portfolios" className="inline-block">
          <Button variant="outline">Kembali ke daftar portofolio</Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6 pb-10 animate-in fade-in duration-500">
      {isPreviewingBear && <MarketPreviewStatus />}
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-primary">
            Portofolio
          </p>
          <h1 className="text-3xl font-semibold text-slate-900 tracking-tight">
            {seriesName}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {selectedSeries?.latest.description ||
              portfolio?.description ||
              "Belum ada deskripsi portofolio."}
          </p>
          {mode === "live" && liveManagementPortfolio && (
            <div className="mt-2">
              {editingIdentity ? (
                <div className="flex max-w-md flex-col gap-2">
                  <Input
                    aria-label="Nama portofolio"
                    maxLength={80}
                    value={identityName}
                    onChange={(event) => setIdentityName(event.target.value)}
                  />
                  <Input
                    aria-label="Deskripsi portofolio"
                    maxLength={500}
                    value={identityDescription}
                    onChange={(event) =>
                      setIdentityDescription(event.target.value)
                    }
                  />
                  {identityError && (
                    <p className="text-xs text-red-600">{identityError}</p>
                  )}
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      onClick={saveIdentity}
                      disabled={savingIdentity}
                    >
                      Simpan
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={savingIdentity}
                      onClick={() => setEditingIdentity(false)}
                    >
                      Batal
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs"
                  onClick={() => {
                    setIdentityName(seriesName);
                    setIdentityDescription(
                      selectedSeries?.latest.description ||
                        portfolio.description ||
                        "",
                    );
                    setIdentityError(null);
                    setEditingIdentity(true);
                  }}
                >
                  <Pencil className="mr-1 h-3 w-3" /> Edit nama & deskripsi
                </Button>
              )}
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-10 gap-2"
            onClick={exportPdf}
            disabled={
              exportingPdf ||
              Boolean(
                performanceRequestKey &&
                !displayPerformance &&
                !performanceError,
              )
            }
            aria-busy={exportingPdf}
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            {exportingPdf ? "Menyiapkan PDF..." : "Unduh PDF"}
          </Button>
          <Link to="/portfolios" className="w-full sm:w-auto">
            <Button variant="outline" className="h-10 gap-2">
              <History className="h-4 w-4" /> Daftar Portofolio
            </Button>
          </Link>
          <Link to="/generate" state={{ mode }} className="w-full sm:w-auto">
            <Button className="h-10 gap-2">
              <Plus className="h-4 w-4" />
              Rekomendasi Baru
            </Button>
          </Link>
        </div>
      </div>
      {pdfExportError && (
        <p role="alert" className="text-sm text-red-700">
          {pdfExportError}
        </p>
      )}

      {/* Mode mengikuti portofolio yang dipilih dari daftar. */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-card px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <span className="rounded-full bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary">
            {mode === "backtest" ? "Backtest" : "Live"}
          </span>
          <span className="text-xs text-slate-500">
            {mode === "backtest"
              ? `Simulasi${dateRef ? ` · ${dateRef}` : ""}`
              : "Data pasar terkini"}
          </span>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          {mode === "backtest" && (
            <div className="space-y-1">
              <Label
                htmlFor="backtest-end-date"
                className="text-xs font-medium text-slate-600"
              >
                Performa sampai
              </Label>
              <Input
                id="backtest-end-date"
                type="date"
                value={endDate}
                min={minEndDate}
                max={BACKTEST_DATA_MAX}
                aria-invalid={!isEndDateValid}
                onChange={(e) => setEndDate(e.target.value)}
                className="h-9 w-44 bg-card"
              />
              {!isEndDateValid && (
                <p className="text-xs text-red-600">
                  Pilih {minEndDate}–{BACKTEST_DATA_MAX}.
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {isLoading && (
        <div className="bg-blue-50 border border-blue-200 p-4 rounded-xl flex items-center gap-3 text-blue-800">
          <Activity className="w-5 h-5 shrink-0 animate-spin" />
          <p className="text-sm">Memuat portofolio dari server...</p>
        </div>
      )}

      {fetchError && (
        <div className="bg-amber-50 border border-amber-200 p-4 rounded-xl flex items-start gap-3 text-amber-800">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <p className="text-sm">{fetchError}</p>
        </div>
      )}

      {/* Mode backtest aktif tetapi belum ada portofolio simulasi tersimpan */}
      {mode === "backtest" && !portfolio && !isLoading && (
        <div className="bg-amber-50 border border-amber-200 p-4 rounded-xl flex items-start gap-3 text-amber-800">
          <FlaskConical className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="text-sm">
            <p className="font-semibold">
              Belum ada portofolio simulasi backtest
            </p>
            <p className="mt-1">
              Jalankan <strong>Rekomendasi Baru</strong> dalam mode Backtest
              untuk membuat portofolio simulasi
              {dateRef ? ` per ${dateRef}` : ""}. Portofolio live Anda tidak
              akan berubah.
            </p>
            <Link to="/generate" state={{ mode: "backtest" }}>
              <Button
                size="sm"
                className="mt-3 bg-amber-600 hover:bg-amber-700 h-8"
              >
                <FlaskConical className="w-4 h-4 mr-1.5" />
                Jalankan Simulasi Backtest
              </Button>
            </Link>
          </div>
        </div>
      )}

      {portfolio && selectedSeries && (
        <section
          className="rounded-2xl border border-slate-200 bg-card p-4 sm:p-5"
          aria-label="Riwayat rebalance portofolio"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Riwayat rebalance
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Portofolio awal dan setiap rebalance menampilkan periodenya
                sendiri. Pilih Keseluruhan untuk melihat semua periode.
              </p>
            </div>
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-600">
              {rebalanceSteps.length - 1} rebalance
            </span>
          </div>
          <div
            className="mt-4 flex gap-2 overflow-x-auto pb-1"
            role="group"
            aria-label="Pilih snapshot portofolio"
          >
            <button
              type="button"
              aria-pressed={performanceScope === "overall"}
              onClick={() => {
                setPerformanceView({ key: location.key, scope: "overall" });
                const latest = selectedSeries.latest;
                setPortfolio(latest);
                if (mode === "backtest") {
                  const latestDate = latest.date_ref?.slice(0, 10) ?? null;
                  setDateRef(latestDate);
                }
              }}
              className={`min-w-36 shrink-0 rounded-xl border px-3 py-2 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${performanceScope === "overall" ? "border-primary bg-primary/5 text-primary" : "border-slate-200 text-slate-700 hover:border-primary/40"}`}
            >
              <span className="block text-xs font-semibold">Keseluruhan</span>
              <span className="mt-0.5 block text-xs opacity-75">
                {mode === "backtest"
                  ? "Awal hingga tanggal pilihan"
                  : "Awal hingga data terakhir"}
              </span>
            </button>
            {rebalanceSteps.map(({ initial: snapshot }, index) => (
              <button
                key={snapshot.id}
                type="button"
                disabled={
                  mode === "backtest" &&
                  isEndDateValid &&
                  snapshotDay(snapshot) > endDate
                }
                aria-pressed={
                  performanceScope === "period" && portfolio.id === snapshot.id
                }
                onClick={() => {
                  setPerformanceView({ key: location.key, scope: "period" });
                  setPortfolio(snapshot);
                  if (mode === "backtest") {
                    const snapshotDate =
                      snapshot.date_ref?.slice(0, 10) ?? null;
                    setDateRef(snapshotDate);
                  }
                }}
                className={`min-w-36 shrink-0 rounded-xl border px-3 py-2 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50 ${performanceScope === "period" && portfolio.id === snapshot.id ? "border-primary bg-primary/5 text-primary" : "border-slate-200 text-slate-700 hover:border-primary/40"}`}
              >
                <span className="block text-xs font-semibold">
                  {index === 0 ? "Portofolio awal" : `Rebalance ${index}`}
                </span>
                <span className="mt-0.5 block text-xs opacity-75">
                  {(mode === "backtest"
                    ? snapshot.execution_date || snapshot.date_ref
                    : snapshot.execution_date ||
                      snapshot.date_ref ||
                      snapshot.created_at
                  )?.slice(0, 10) ?? "Tanggal tidak tersedia"}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
      {portfolio && snapshotHistoryError && (
        <p
          role="status"
          className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800"
        >
          Riwayat rebalance belum dapat dimuat. Data portofolio saat ini tetap
          tersedia.
        </p>
      )}

      {mode === "live" && portfolio && liveManagementPortfolio && (
        <details
          open
          className="group rounded-2xl border border-slate-200 bg-card px-4 py-3 sm:px-5"
        >
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
            <div className="flex items-center gap-3">
              <span className="rounded-lg bg-primary/10 p-2 text-primary">
                <Plus className="h-4 w-4" />
              </span>
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  Kelola modal & rebalance
                </p>
                <p className="text-xs text-slate-500">
                  Setor dana atau jalankan rebalance satu kali
                  {(liveManagementPortfolio.pending_deposit ?? 0) > 0
                    ? ` · ${formattedRupiah(liveManagementPortfolio.pending_deposit ?? 0)} menunggu`
                    : ""}
                </p>
              </div>
            </div>
            <ChevronDown className="h-4 w-4 shrink-0 text-slate-500 transition-transform group-open:rotate-180" />
          </summary>
          <div className="pt-4">
            <Card className="overflow-hidden border-primary/20 shadow-sm">
              <CardHeader className="border-b border-primary/10 bg-gradient-to-r from-primary/10 via-primary/5 to-transparent pb-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-primary">
                      Kelola modal · Live
                    </p>
                    <CardTitle className="flex items-center gap-2 text-xl text-slate-900">
                      <span className="rounded-xl bg-primary p-2 text-primary-foreground">
                        <Plus className="h-4 w-4" />
                      </span>
                      Tambah Dana Portofolio
                    </CardTitle>
                  </div>
                  <span className="rounded-full border border-primary/20 bg-card px-3 py-1 text-xs font-medium text-primary">
                    Aktif
                  </span>
                </div>
                <CardDescription className="max-w-2xl pt-1 leading-relaxed">
                  Mengelola posisi terbaru dari portofolio yang dipilih. Catat
                  setoran sekarang. Dana baru akan masuk ke kas dan perhitungan
                  NAV ketika rebalance dijalankan.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5 pt-5">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-2xl border border-primary/15 bg-primary/5 p-4">
                    <p className="text-xs font-medium text-slate-600">
                      Menunggu rebalance
                    </p>
                    <p className="mt-1 text-xl font-semibold tabular-nums text-primary">
                      {formattedRupiah(
                        liveManagementPortfolio.pending_deposit ?? 0,
                      )}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Belum termasuk NAV saat ini
                    </p>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                    <p className="text-xs font-medium text-slate-600">
                      Kas portofolio saat ini
                    </p>
                    <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">
                      {formattedRupiah(liveManagementPortfolio.sisa_budget)}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Dana yang sudah tersedia
                    </p>
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-card p-4 sm:p-5">
                  <div className="flex flex-wrap items-end gap-3">
                    <div className="min-w-0 flex-1 space-y-2 sm:min-w-64">
                      <Label
                        htmlFor="live-deposit-amount"
                        className="text-sm font-medium"
                      >
                        Nominal setoran baru
                      </Label>
                      <div className="relative">
                        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-slate-500">
                          Rp
                        </span>
                        <RupiahInput
                          id="live-deposit-amount"
                          aria-label="Nominal setoran baru dalam rupiah"
                          placeholder="Contoh: 1.500.000,50"
                          className="h-11 pl-10 text-base font-medium tabular-nums md:text-base"
                          value={liveDepositAmountInput}
                          disabled={isSavingDeposit || isRunningRebalance}
                          onValueChange={setLiveDepositAmountInput}
                        />
                      </div>
                    </div>
                    <Button
                      type="button"
                      className="h-11 gap-2 px-5"
                      onClick={addLiveCapital}
                      disabled={
                        isSavingDeposit ||
                        isRunningRebalance ||
                        !Number.isFinite(liveDepositAmount) ||
                        liveDepositAmount <= 0
                      }
                    >
                      <Plus className="h-4 w-4" />{" "}
                      {isSavingDeposit ? "Menyimpan..." : "Catat Setoran"}
                    </Button>
                  </div>
                  <p className="mt-2 text-xs text-slate-500">
                    Gunakan titik untuk ribuan dan koma untuk desimal. Contoh:
                    1.500.000,50.
                  </p>
                </div>

                {depositMessage && (
                  <p
                    role={depositFailed ? "alert" : "status"}
                    className={`rounded-xl border px-4 py-3 text-sm ${depositFailed ? "border-red-200 bg-red-50 text-red-700" : "border-primary/20 bg-primary/5 text-primary"}`}
                  >
                    {depositMessage}
                  </p>
                )}
                {rebalanceError && (
                  <p
                    role="alert"
                    className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
                  >
                    {rebalanceError}
                  </p>
                )}
                {rebalanceSummary && (
                  <p
                    role="status"
                    className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
                  >
                    {rebalanceSummary}
                  </p>
                )}

                <div className="flex flex-col gap-3 border-t border-slate-200 pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <p className="max-w-lg text-xs leading-relaxed text-slate-500">
                    Rebalance langsung mengikuti hasil GA. Saham yang tidak
                    dapat diperdagangkan tetap dimiliki; lot dan average beli
                    bisa Anda sesuaikan.
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-10 shrink-0 gap-2"
                    onClick={runLiveRebalance}
                    disabled={
                      isRunningRebalance || isSavingDeposit || isPreviewingBear
                    }
                  >
                    <Repeat className="h-4 w-4" />
                    {isRunningRebalance
                      ? "Menjalankan Rebalance..."
                      : isPreviewingBear
                        ? "Memeriksa pasar..."
                        : "Jalankan Rebalance Live"}
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        </details>
      )}

      {/* ===== Rebalance series (khusus mode backtest) ===== */}
      {mode === "backtest" && portfolio && managementPortfolio && (
        <details
          open
          className="group rounded-2xl border border-slate-200 bg-card px-4 py-3 sm:px-5"
        >
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
            <div className="flex items-center gap-3">
              <span className="rounded-lg bg-primary/10 p-2 text-primary">
                <Repeat className="h-4 w-4" />
              </span>
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  Atur rebalance backtest
                </p>
                <p className="text-xs text-slate-500">
                  Jadwal rebalance dan setoran berkala
                </p>
              </div>
            </div>
            <ChevronDown className="h-4 w-4 shrink-0 text-slate-500 transition-transform group-open:rotate-180" />
          </summary>
          <div className="pt-4">
            <Card className="overflow-hidden border-primary/20 shadow-sm">
              <CardHeader className="border-b border-primary/10 bg-gradient-to-r from-primary/10 via-primary/5 to-transparent pb-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-primary">
                      Simulasi historis
                    </p>
                    <CardTitle className="flex items-center gap-2 text-xl text-slate-900">
                      <span className="rounded-xl bg-primary p-2 text-primary-foreground">
                        <Repeat className="h-4 w-4" />
                      </span>
                      Rebalance Berkala
                    </CardTitle>
                  </div>
                  <span className="rounded-full border border-primary/20 bg-card px-3 py-1 text-xs font-medium text-primary">
                    Backtest
                  </span>
                </div>
                <CardDescription className="max-w-2xl pt-1 leading-relaxed">
                  Komposisi portofolio awal yang tersimpan dipakai langsung. GA
                  hanya dijalankan pada tanggal rebalance berikutnya.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5 pt-5">
                <div className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/60 p-4 sm:p-5">
                  <div className="flex items-center gap-2">
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                      1
                    </span>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Periode & jadwal rebalance
                    </h3>
                  </div>
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                    <div className="space-y-1">
                      <Label
                        htmlFor="rebalance-start-date"
                        className="text-xs font-medium text-slate-600"
                      >
                        Snapshot terakhir
                      </Label>
                      <Input
                        id="rebalance-start-date"
                        type="date"
                        value={rebalanceBaseDate}
                        disabled
                        className="h-10 bg-card"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label
                        htmlFor="rebalance-end-date"
                        className="text-xs font-medium text-slate-600"
                      >
                        Tanggal Akhir
                      </Label>
                      <Input
                        id="rebalance-end-date"
                        type="date"
                        min={minRebalanceEndDate}
                        max={BACKTEST_DATA_MAX}
                        value={rebalanceEndDate}
                        disabled={isRunningRebalance}
                        onChange={(e) => setRebalanceEndDate(e.target.value)}
                        className="h-10 bg-card"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label
                        htmlFor="rebalance-interval"
                        className="text-xs font-medium text-slate-600"
                      >
                        Rebalance Setiap (bulan)
                      </Label>
                      <Input
                        id="rebalance-interval"
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={12}
                        value={rebalanceIntervalMonths}
                        disabled={isRunningRebalance}
                        aria-invalid={!rebalanceIntervalValid}
                        onChange={(e) =>
                          setRebalanceIntervalMonths(
                            e.target.value === "" ? 0 : Number(e.target.value),
                          )
                        }
                        className="h-10 bg-card"
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-4 rounded-2xl border border-slate-200 bg-card p-4 sm:p-5">
                  <div className="flex items-center gap-2">
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                      2
                    </span>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Setoran tambahan{" "}
                      <span className="font-normal text-slate-500">
                        (opsional)
                      </span>
                    </h3>
                  </div>
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="space-y-1">
                      <Label
                        htmlFor="contribution-amount"
                        className="text-xs font-medium text-slate-600"
                      >
                        Nominal setiap setoran
                      </Label>
                      <div className="relative">
                        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-slate-500">
                          Rp
                        </span>
                        <RupiahInput
                          id="contribution-amount"
                          placeholder="Contoh: 1.000.000"
                          value={contributionAmountInput}
                          disabled={isRunningRebalance}
                          onValueChange={setContributionAmountInput}
                          className="h-10 bg-card pl-10 font-medium tabular-nums"
                        />
                      </div>
                    </div>
                    <div className="space-y-1">
                      <Label
                        htmlFor="contribution-interval"
                        className="text-xs font-medium text-slate-600"
                      >
                        Setor Setiap (bulan)
                      </Label>
                      <Input
                        id="contribution-interval"
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={12}
                        value={contributionIntervalMonths}
                        disabled={isRunningRebalance || contributionAmount <= 0}
                        onChange={(event) =>
                          setContributionIntervalMonths(
                            Number(event.target.value),
                          )
                        }
                        className="h-10 bg-card"
                      />
                    </div>
                  </div>
                  <p className="text-xs leading-relaxed text-slate-500">
                    Contoh: setor Rp1.000.000 setiap 1 bulan. Setoran pertama
                    jatuh tempo setelah interval dari tanggal mulai; dana yang
                    terkumpul digunakan pada rebalance berikutnya.
                  </p>
                </div>

                {!rebalanceDateRangeValid && (
                  <p className="text-xs text-red-600">
                    Tanggal akhir harus mencakup rebalance pertama pada{" "}
                    {minRebalanceEndDate}
                    dan tidak melewati {BACKTEST_DATA_MAX}.
                  </p>
                )}
                {!rebalanceIntervalValid && (
                  <p className="text-xs text-red-600">
                    Interval harus berupa bilangan bulat antara 1 dan 12 bulan.
                  </p>
                )}
                {!contributionValid && (
                  <p className="text-xs text-red-600">
                    Setoran harus nol atau lebih; interval setoran 1–12 bulan.
                  </p>
                )}

                <div className="rounded-2xl border border-primary/15 bg-primary/5 p-4 sm:p-5">
                  <div className="mb-4 flex items-center gap-2">
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                      3
                    </span>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Tinjau simulasi
                    </h3>
                  </div>
                  <div className="grid gap-3 text-sm sm:grid-cols-3">
                    <div>
                      <p className="text-xs text-slate-500">Modal awal</p>
                      <p className="mt-1 font-semibold tabular-nums text-slate-900">
                        {formattedRupiah(
                          effectivePerformance?.initial_capital ??
                            portfolio.budget,
                        )}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Setoran berkala</p>
                      <p className="mt-1 font-semibold tabular-nums text-slate-900">
                        {contributionAmount > 0
                          ? `${formattedRupiah(contributionAmount)} / ${contributionIntervalMonths} bulan`
                          : "Tidak ada"}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Profil risiko</p>
                      <p className="mt-1 font-semibold text-slate-900">
                        {portfolio.risk_profile}
                      </p>
                    </div>
                  </div>
                  <p className="mt-4 text-xs leading-relaxed text-slate-600">
                    GA dijalankan untuk setiap periode rebalance. Proses mungkin
                    memakan waktu beberapa menit.
                  </p>
                </div>

                {rebalanceError && (
                  <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-700">
                    <strong>Rebalance gagal:</strong> {rebalanceError}
                  </div>
                )}
                {rebalanceSummary && (
                  <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-sm text-emerald-800">
                    <strong>Rebalance series selesai.</strong>{" "}
                    {rebalanceSummary}
                  </div>
                )}

                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                  <Button
                    type="button"
                    className="h-10 gap-2"
                    onClick={runRebalanceSeries}
                    disabled={
                      isRunningRebalance ||
                      isPreviewingBear ||
                      !rebalanceIntervalValid ||
                      !rebalanceDateRangeValid ||
                      !contributionValid
                    }
                  >
                    {isRunningRebalance ? (
                      <>
                        <Activity className="w-4 h-4" /> Menjalankan
                        Rebalance...
                      </>
                    ) : isPreviewingBear ? (
                      <>
                        <Activity className="w-4 h-4 animate-spin" /> Memeriksa
                        pasar...
                      </>
                    ) : (
                      <>
                        <Repeat className="w-4 h-4" /> Jalankan Rebalance Series
                      </>
                    )}
                  </Button>
                  <p className="text-xs text-slate-500">
                    Hasil terakhir akan langsung ditampilkan di halaman ini.
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>
        </details>
      )}

      {isMock && mode === "live" && !fetchError && !isLoading && (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-card px-6 py-12 text-center">
          <Briefcase className="mx-auto mb-3 h-7 w-7 text-primary" />
          <h2 className="font-semibold text-slate-900">
            Belum ada portofolio live
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Buat rekomendasi untuk mulai memantau investasi Anda.
          </p>
          <Link to="/generate" state={{ mode: "live" }}>
            <Button className="mt-5">Buat Rekomendasi</Button>
          </Link>
        </div>
      )}

      {portfolio && (
        <>
          <div className="grid min-w-0 gap-3 md:grid-cols-3 [&>*]:min-w-0 [&_p]:[overflow-wrap:anywhere]">
            <Card className="border-primary/20 bg-primary/5 shadow-sm md:col-span-1">
              <CardContent className="p-5">
                <p className="text-xs font-medium text-slate-600">
                  {performanceWindow?.isSegment
                    ? "Nilai akhir periode"
                    : "Nilai portofolio"}
                </p>
                <p className="mt-2 text-xl font-semibold leading-snug tabular-nums text-slate-900 xl:text-2xl">
                  {displayPerformance?.final_nav != null
                    ? formattedRupiah(displayPerformance.final_nav)
                    : displayPerformance
                      ? "Belum tersedia"
                      : formattedRupiah(portfolio?.budget ?? budget)}
                </p>
                <p className="mt-2 text-xs text-slate-500">
                  {performanceWindow?.isSegment
                    ? "Nilai awal periode"
                    : "Modal awal"}{" "}
                  {displayPerformance?.initial_capital != null
                    ? formattedRupiah(displayPerformance.initial_capital)
                    : performanceWindow?.isSegment
                      ? "—"
                      : formattedRupiah(budget)}
                  {(displayPerformance?.total_contributions ?? 0) > 0
                    ? ` · Setoran ${formattedRupiah(displayPerformance?.total_contributions ?? 0)}`
                    : ""}
                </p>
              </CardContent>
            </Card>
            <Card className="border-slate-200 shadow-sm">
              <CardContent className="p-5">
                <p className="text-xs font-medium text-slate-600">
                  {performanceWindow?.isSegment
                    ? "Hasil periode"
                    : "Hasil investasi"}
                </p>
                <p
                  className={`mt-2 text-2xl font-semibold tabular-nums ${totalPnl == null ? "text-slate-400" : totalPnl >= 0 ? "text-emerald-700" : "text-red-600"}`}
                >
                  {totalPnl == null
                    ? "Belum tersedia"
                    : `${totalPnl >= 0 ? "+" : "−"}${formattedRupiah(Math.abs(totalPnl))}`}
                </p>
                <p className="mt-2 text-xs text-slate-500">
                  {gainOnPaidCapitalPct != null
                    ? `Return atas dana masuk ${gainOnPaidCapitalPct.toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`
                    : "Menunggu data harga terbaru"}
                </p>
              </CardContent>
            </Card>
            <Card className="border-slate-200 shadow-sm">
              <CardContent className="p-5">
                <p className="text-xs font-medium text-slate-600">
                  Profil risiko
                </p>
                <p className="mt-2 text-2xl font-semibold text-slate-900">
                  {riskProfile}
                </p>
                <p className="mt-2 text-xs text-slate-500">
                  {holdingsPortfolio?.n_active ?? holdings.length} saham
                  {displayPerformance
                    ? ` · Data s.d. ${displayPerformance.end_date.slice(0, 10)}`
                    : ""}
                </p>
              </CardContent>
            </Card>
          </div>
          <PortfolioReturnSummary metrics={returnMetrics} />
          {displayPerformance && (
            <PortfolioTradeAccounting
              key={`${performanceRequestKey}:${performanceScope}:${portfolio.id}`}
              performance={displayPerformance}
              period={performanceWindow?.isSegment ?? false}
            />
          )}

          {/* {mode === "backtest" &&
            displayPerformance &&
            performancePortfolioId && (
              <RiskEvaluationPanel
                key={`${performanceRequestKey}:${portfolio.id}:${displayPerformance.start_date}:${displayPerformance.end_date}:${displayPerformance.final_nav}:${performanceScope}`}
                portfolioId={
                  performanceWindow?.evaluationPortfolioId ??
                  performancePortfolioId
                }
                profile={riskProfile}
                startDate={displayPerformance.start_date}
                endDate={displayPerformance.end_date}
                overallPortfolioId={
                  effectivePerformance?.evaluated_portfolio_id ??
                  performancePortfolioId
                }
                overallStartDate={effectivePerformance?.start_date}
                overallEndDate={effectivePerformance?.end_date}
                backtest={true}
              />
            )} */}

          <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-3 [&>div]:min-w-0">
            {/* Pie Chart & Allocation */}
            <Card className="order-2 border-slate-200 shadow-sm lg:order-1 lg:col-span-1">
              <CardHeader>
                <CardTitle className="text-lg">Alokasi Saham</CardTitle>
                <CardDescription>
                  {performanceScope === "overall"
                    ? mode === "backtest"
                      ? "Komposisi saham pada akhir rentang performa"
                      : "Komposisi saham pada snapshot terakhir"
                    : "Proporsi saham pada periode yang dipilih"}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="h-[280px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={holdings.filter((item) => item.lot > 0)}
                        cx="50%"
                        cy="50%"
                        innerRadius={70}
                        outerRadius={95}
                        paddingAngle={3}
                        dataKey="value"
                        nameKey="name"
                      >
                        {holdings
                          .filter((item) => item.lot > 0)
                          .map((_, index) => (
                            <Cell
                              key={`cell-${index}`}
                              fill={COLORS[index % COLORS.length]}
                            />
                          ))}
                      </Pie>
                      <RechartsTooltip
                        formatter={(value) => `${Number(value).toFixed(2)}%`}
                      />
                      <Legend verticalAlign="bottom" height={36} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>

            {/* Historical Performance (hanya mode demo) / Ringkasan GA (data asli) */}
            {portfolio ? (
              <Card className="order-1 border-slate-200 shadow-sm lg:order-2 lg:col-span-2">
                <CardHeader>
                  <CardTitle className="text-lg">Performa</CardTitle>
                  <CardDescription>
                    {performanceWindow?.isSegment
                      ? portfolio.id === selectedSeries?.root.id
                        ? "Periode portofolio awal"
                        : "Periode rebalance"
                      : "Keseluruhan portofolio"}{" "}
                    dibandingkan dengan IHSG ·{" "}
                    {displayPerformance?.start_date?.slice(0, 10) ?? "—"}–
                    {displayPerformance?.end_date?.slice(0, 10) ?? "—"}
                  </CardDescription>
                  <div
                    role="group"
                    aria-label="Perhitungan dividen pada grafik"
                    className="mt-2 inline-flex w-fit max-w-full flex-wrap gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1"
                  >
                    <button
                      type="button"
                      aria-pressed={includeDividends}
                      onClick={() => setIncludeDividends(true)}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary ${includeDividends ? "bg-primary text-primary-foreground shadow-sm" : "text-slate-600 hover:bg-slate-100"}`}
                    >
                      Dengan dividen
                    </button>
                    <button
                      type="button"
                      aria-pressed={!includeDividends}
                      onClick={() => setIncludeDividends(false)}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary ${!includeDividends ? "bg-primary text-primary-foreground shadow-sm" : "text-slate-600 hover:bg-slate-100"}`}
                    >
                      Tanpa dividen
                    </button>
                  </div>
                </CardHeader>
                <CardContent>
                  {displayPerformance && (
                    <div className="mb-2 space-y-1 text-xs text-slate-500">
                      <p className="flex flex-wrap gap-x-3 gap-y-1">
                        <span>
                          Nilai akhir{" "}
                          {includeDividends
                            ? "dengan dividen"
                            : "tanpa dividen"}{" "}
                          <strong className="font-semibold text-slate-800 tabular-nums">
                            {chartFinalNav != null
                              ? formattedRupiah(chartFinalNav)
                              : "—"}
                          </strong>
                        </span>
                        <span>
                          TWR{" "}
                          <strong className="font-semibold text-slate-800 tabular-nums">
                            {lastPoint?.portfolio != null
                              ? `${lastPoint.portfolio.toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`
                              : "—"}
                          </strong>
                        </span>
                      </p>
                      <p>
                        Saham{" "}
                        {latestPerformancePoint?.holdings_market_value != null
                          ? formattedRupiah(
                              latestPerformancePoint.holdings_market_value,
                            )
                          : "—"}
                        {" · "}Kas{" "}
                        {latestPerformancePoint?.cash_balance != null
                          ? formattedRupiah(latestPerformancePoint.cash_balance)
                          : "—"}
                        {includeDividends &&
                          ` · Piutang dividen ${latestPerformancePoint?.dividend_receivable != null ? formattedRupiah(latestPerformancePoint.dividend_receivable) : "—"}`}
                      </p>
                    </div>
                  )}
                  {hasPerformanceData ? (
                    <div className="h-[280px] w-full">
                      <PerformanceChart
                        data={performanceChartData}
                        portfolioLineColor={portfolioLineColor}
                        includeDividends={includeDividends}
                      />
                    </div>
                  ) : (
                    <div className="h-[280px] flex items-center justify-center bg-amber-50/50 border border-amber-200 rounded-xl">
                      <div className="text-center px-6">
                        <AlertCircle className="w-8 h-8 text-amber-500 mx-auto mb-3" />
                        <p className="text-sm font-medium text-amber-800 mb-1">
                          Data performa belum tersedia
                        </p>
                        <p className="text-xs text-amber-700">
                          {performanceError
                            ? `Endpoint performance gagal: ${performanceError}`
                            : includeDividends
                              ? "Data harga atau dividen belum cukup untuk menampilkan grafik."
                              : "Data NAV tanpa dividen belum cukup untuk menampilkan grafik."}
                        </p>
                      </div>
                    </div>
                  )}
                  {displayPerformance && (
                    <div className="mt-4 space-y-2 text-xs">
                      <p className="text-slate-600">
                        {includeDividends
                          ? "TWR memasukkan piutang dividen bruto yang tercatat."
                          : "TWR dihitung dari nilai saham dan kas tanpa piutang dividen."}{" "}
                        IHSG memakai return harga.
                      </p>
                      {performanceWindow?.isSegment &&
                        performanceWindow.nextExecutionDate && (
                          <p className="text-slate-600">
                            Periode ini berakhir sebelum rebalance berikutnya
                            pada {performanceWindow.nextExecutionDate}.
                          </p>
                        )}
                      {displayPerformance.start_date_adjusted && (
                        <p className="text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2">
                          Perhitungan dimulai pada{" "}
                          {displayPerformance.start_date.slice(0, 10)} karena
                          tanggal portofolio yang diminta (
                          {displayPerformance.requested_start_date.slice(0, 10)}
                          ) bukan hari harga yang tersedia.
                        </p>
                      )}
                      {displayPerformance.missing_price_tickers.length > 0 && (
                        <p className="text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2">
                          Harga valuasi sempat tidak tersedia untuk{" "}
                          {displayPerformance.missing_price_tickers.join(", ")}.
                        </p>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            ) : (
              <Card className="lg:col-span-2 shadow-sm border-slate-200">
                <CardHeader>
                  <CardTitle className="text-lg">
                    Performa Historis: IHSG vs Portofolio
                  </CardTitle>
                  <CardDescription>
                    Simulasi backtesting pertumbuhan kumulatif
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="h-[280px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart
                        data={mockHistoricalData}
                        margin={{ top: 10, right: 20, bottom: 5, left: 0 }}
                      >
                        <CartesianGrid
                          strokeDasharray="3 3"
                          vertical={false}
                          stroke="#e7e0d3"
                        />
                        <XAxis
                          dataKey="year"
                          axisLine={false}
                          tickLine={false}
                          tick={{ fill: "#8c8f85" }}
                          dy={10}
                        />
                        <YAxis
                          axisLine={false}
                          tickLine={false}
                          tick={{ fill: "#8c8f85" }}
                          dx={-10}
                          tickFormatter={(val) => `${val}%`}
                        />
                        <RechartsTooltip
                          cursor={{
                            stroke: "#d8d0bf",
                            strokeWidth: 1,
                            strokeDasharray: "4 4",
                          }}
                        />
                        <Legend
                          verticalAlign="top"
                          height={36}
                          wrapperStyle={{ paddingBottom: "20px" }}
                        />
                        <Line
                          type="monotone"
                          dataKey="portfolio"
                          name="Portofolio GA"
                          stroke="#117a58"
                          strokeWidth={3}
                          dot={{ r: 4, strokeWidth: 2 }}
                          activeDot={{ r: 6 }}
                        />
                        <Line
                          type="monotone"
                          dataKey="ihsg"
                          name="IHSG"
                          stroke="#e0a83a"
                          strokeWidth={2}
                          dot={{ r: 3 }}
                          activeDot={{ r: 5 }}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </CardContent>
              </Card>
            )}
          </div>

          <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-3 [&>div]:min-w-0">
            <div className="lg:col-span-3 space-y-8">
              {/* Detailed Holding Table */}
              <Card className="shadow-sm border-slate-200">
                <CardHeader>
                  <CardTitle className="text-lg flex items-center gap-2">
                    <Briefcase className="w-5 h-5 text-slate-500" /> Saham yang
                    Dimiliki
                  </CardTitle>
                  {mode === "live" &&
                    portfolio.status_portofolio === "active" && (
                      <p className="text-xs leading-relaxed text-slate-500">
                        Tanpa perubahan, posisi mengikuti GA. Edit lot dan
                        average beli sesuai catatan Anda. Lot 0 berarti tidak
                        dimiliki; kas mengikuti harga acuan.
                      </p>
                    )}
                  {mode === "live" &&
                    portfolio.status_portofolio !== "active" &&
                    selectedSeries?.latest.status_portofolio === "active" && (
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <span>
                          Posisi historis hanya dapat dilihat. Lot dan harga
                          beli dapat diedit pada posisi terbaru.
                        </span>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setPerformanceView({
                              key: location.key,
                              scope: "period",
                            });
                            setPortfolio(selectedSeries.latest);
                          }}
                        >
                          Lihat posisi terbaru
                        </Button>
                      </div>
                    )}
                  {mode === "backtest" &&
                    portfolio.status_portofolio === "active_backtest" && (
                      <p className="text-xs text-slate-500">
                        Koreksi average beli memperbarui basis biaya posisi.
                        {!portfolio.parent_portofolio_id &&
                          " Pilih Koreksi transaksi awal untuk mengubah harga eksekusi dan lot serta menghitung ulang sisa modal."}
                      </p>
                    )}
                  {portfolio.holdings_edited && (
                    <p className="text-xs text-slate-500">
                      Posisi telah disesuaikan. Skor GA mengacu pada rekomendasi
                      awal.
                    </p>
                  )}
                  <CardDescription>
                    Harga per lembar. Acuan memakai Close sesi
                    {holdingsPortfolio?.price_date ||
                    holdingsPortfolio?.execution_date
                      ? ` ${(holdingsPortfolio.price_date || holdingsPortfolio.execution_date)!.slice(0, 10)}`
                      : ""}
                    ; average beli dihitung dari riwayat lot dan harga eksekusi.
                    Data lama memakai harga acuan yang tercatat saat pembelian.
                    Riwayat yang tidak lengkap ditandai belum diketahui.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow className="hover:bg-transparent">
                          <TableHead className="w-[110px] whitespace-nowrap">
                            Saham
                          </TableHead>
                          {/* Harga pasar harian hanya bermakna di mode live */}
                          {mode === "live" && (
                            <TableHead className="whitespace-nowrap">
                              Harga pasar
                            </TableHead>
                          )}
                          <TableHead className="whitespace-nowrap">
                            Harga acuan
                          </TableHead>
                          <TableHead className="whitespace-nowrap">
                            Average beli
                          </TableHead>
                          <TableHead className="whitespace-nowrap">
                            Lot
                          </TableHead>
                          <TableHead className="text-right whitespace-nowrap">
                            Nilai
                          </TableHead>
                          {delayedExecutions.length > 0 && (
                            <TableHead>Transaksi terlambat</TableHead>
                          )}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {holdings.map((item) => {
                          const acuan = hargaAcuanPerLembar(item);
                          const averageBeli = hargaBeliTerpakai(item);
                          const isSaving = savingTicker === item.name;
                          const canEdit =
                            mode === "live"
                              ? portfolio.status_portofolio === "active"
                              : holdingsPortfolio?.id === portfolio.id &&
                                portfolio.status_portofolio ===
                                  "active_backtest" &&
                                !!item.itemId;
                          const isEditing =
                            canEdit && editingTicker === item.name;
                          return (
                            <TableRow key={item.name}>
                              <TableCell className="font-bold text-slate-900 whitespace-nowrap">
                                {item.name}
                                {item.lot === 0 &&
                                  delayedExecutions.some(
                                    (fill) => fill.ticker === item.name,
                                  ) && (
                                    <span className="mt-1 block text-xs font-normal text-slate-500">
                                      Terjual habis
                                    </span>
                                  )}
                              </TableCell>
                              {mode === "live" && (
                                <TableCell className="text-slate-600 whitespace-nowrap">
                                  Rp{" "}
                                  {formatRupiahAngka(
                                    getMarketPrice(item.name, acuan),
                                  )}
                                </TableCell>
                              )}
                              <TableCell className="text-slate-600 whitespace-nowrap">
                                Rp {formatRupiahAngka(acuan)}
                              </TableCell>
                              <TableCell>
                                {isEditing ? (
                                  <div className="flex flex-col gap-1">
                                    {mode === "backtest" &&
                                      !portfolio.parent_portofolio_id && (
                                        <label className="flex items-center gap-2 whitespace-nowrap text-xs">
                                          <input
                                            type="checkbox"
                                            checked={editInitialTrade}
                                            disabled={isSaving}
                                            onChange={(event) => {
                                              const correctTrade =
                                                event.target.checked;
                                              const price = correctTrade
                                                ? Number(
                                                    portfolio
                                                      .execution_prices?.[
                                                      item.name
                                                    ] ??
                                                      hargaAcuanPerLembar(item),
                                                  )
                                                : (hargaBeliTerpakai(item) ??
                                                  hargaAcuanPerLembar(item));
                                              setEditInitialTrade(correctTrade);
                                              setEditLots(
                                                item.lot.toLocaleString(
                                                  "id-ID",
                                                ),
                                              );
                                              setEditValue(
                                                formatRupiahInput(
                                                  price.toLocaleString(
                                                    "id-ID",
                                                    { useGrouping: false },
                                                  ),
                                                ),
                                              );
                                              setEditError(null);
                                            }}
                                          />
                                          Koreksi transaksi awal
                                        </label>
                                      )}
                                    <div className="flex items-center gap-2">
                                      <RupiahInput
                                        autoFocus
                                        aria-label={`${editInitialTrade ? "Harga eksekusi awal" : "Average beli"} ${item.name}`}
                                        aria-invalid={!!editError}
                                        value={editValue}
                                        onValueChange={(value) => {
                                          setEditValue(value);
                                          if (editError) setEditError(null);
                                        }}
                                        onKeyDown={(e) => {
                                          if (e.key === "Enter") saveEdit(item);
                                          if (e.key === "Escape") cancelEdit();
                                        }}
                                        className={`h-9 w-32 bg-card ${
                                          editError
                                            ? "border-red-400 focus-visible:ring-red-300"
                                            : ""
                                        }`}
                                        disabled={isSaving}
                                      />
                                      <Button
                                        size="icon"
                                        onClick={() => saveEdit(item)}
                                        disabled={
                                          isSaving || !editValue || !editLots
                                        }
                                        className="h-9 w-9 bg-emerald-600 hover:bg-emerald-700"
                                      >
                                        {isSaving ? (
                                          <Activity className="w-4 h-4 animate-spin" />
                                        ) : (
                                          <Check className="w-4 h-4" />
                                        )}
                                      </Button>
                                      <Button
                                        size="icon"
                                        variant="outline"
                                        onClick={cancelEdit}
                                        disabled={isSaving}
                                        className="h-9 w-9"
                                      >
                                        <X className="w-4 h-4" />
                                      </Button>
                                    </div>
                                    {editError && (
                                      <p className="text-xs text-red-600 max-w-[220px]">
                                        {editError}
                                      </p>
                                    )}
                                  </div>
                                ) : (
                                  <div className="flex items-center gap-2">
                                    <span className="text-slate-600">
                                      {averageBeli === null
                                        ? "Belum diketahui"
                                        : `Rp ${formatRupiahAngka(averageBeli)}`}
                                    </span>
                                    <Button
                                      size="icon"
                                      variant="ghost"
                                      onClick={() => startEdit(item)}
                                      disabled={!canEdit}
                                      title={
                                        canEdit
                                          ? mode === "backtest"
                                            ? "Koreksi average beli"
                                            : "Edit lot dan average beli"
                                          : "Koreksi harga beli tersedia untuk posisi aktif"
                                      }
                                      className="h-8 w-8 text-slate-400 hover:text-blue-600"
                                    >
                                      <Pencil className="w-4 h-4" />
                                    </Button>
                                  </div>
                                )}
                              </TableCell>
                              <TableCell className="font-medium text-slate-700 whitespace-nowrap">
                                {isEditing &&
                                (mode === "live" || editInitialTrade) ? (
                                  <RupiahInput
                                    aria-label={`Jumlah lot ${item.name}`}
                                    value={editLots}
                                    onValueChange={(value) => {
                                      setEditLots(value);
                                      setEditError(null);
                                    }}
                                    onKeyDown={(event) => {
                                      if (event.key === "Enter") saveEdit(item);
                                      if (event.key === "Escape") cancelEdit();
                                    }}
                                    disabled={isSaving}
                                    className="h-9 w-28 bg-card"
                                  />
                                ) : (
                                  `${item.lot.toLocaleString("id-ID")} Lot`
                                )}
                              </TableCell>
                              <TableCell className="text-right font-semibold text-slate-900 whitespace-nowrap">
                                Rp {item.total.toLocaleString("id-ID")}
                              </TableCell>
                              {delayedExecutions.length > 0 && (
                                <TableCell className="min-w-52 text-xs text-slate-600">
                                  {delayedExecutions
                                    .filter((fill) => fill.ticker === item.name)
                                    .map((fill) => (
                                      <p key={fill.key}>
                                        {fill.lots.toLocaleString("id-ID")} lot{" "}
                                        {fill.action}
                                        {fill.date ? ` pada ${fill.date}` : ""}
                                        {fill.price !== null &&
                                        Number.isFinite(fill.price) &&
                                        fill.price > 0
                                          ? ` · ${formattedRupiah(fill.price)} per lembar`
                                          : " · Harga belum tersedia"}
                                      </p>
                                    ))}
                                  {!delayedExecutions.some(
                                    (fill) => fill.ticker === item.name,
                                  ) && "—"}
                                </TableCell>
                              )}
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                  {delayedExecutions.length > 0 && (
                    <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-sm text-slate-700">
                      <p className="font-semibold text-slate-900">
                        Transaksi tertunda dari rebalance ini
                      </p>
                      <p className="mt-1 text-xs text-slate-600">
                        Kepemilikan pada tabel sudah mencakup transaksi
                        terlambat yang terlaksana sampai tanggal tampilan. Saham
                        yang terjual habis tetap ditampilkan dengan 0 lot dan
                        nilai Rp0. Transaksi berikut termasuk dalam rebalance
                        yang sama.
                      </p>
                      <ul className="mt-2 space-y-1">
                        {delayedExecutions.map((fill) => (
                          <li key={fill.key}>
                            <strong>{fill.ticker}</strong> ·{" "}
                            {fill.lots.toLocaleString("id-ID")} lot{" "}
                            {fill.action}
                            {fill.date
                              ? ` pada ${fill.date}`
                              : " pada tanggal yang belum tersedia"}
                            {fill.price !== null &&
                            Number.isFinite(fill.price) &&
                            fill.price > 0
                              ? ` dengan harga ${formattedRupiah(fill.price)} per lembar.`
                              : "; harga eksekusi belum tersedia."}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Rincian Rebalance (hanya bila portofolio dibuat dengan rebalance) */}
              {!!remainingSignals.length && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
                  <p className="font-semibold">Order rebalance belum terisi</p>
                  <p className="mt-1 text-xs text-amber-800">
                    {mode === "backtest"
                      ? "Pada backtest, order dicoba pada sesi yang memiliki volume positif dan harga Close valid hingga H-1 jadwal rebalance berikutnya, atau tanggal akhir simulasi untuk langkah terakhir. Eksekusi mengikuti kas, biaya, dan batas komposisi. Sisa order lama berakhir saat rebalance berikutnya; GA menentukan target baru dari kepemilikan dan kas aktual."
                      : "Sisa target ini belum menjadi transaksi. Pada mode live, transaksi perlu dilakukan saat saham dapat diperdagangkan."}
                    {orderState &&
                      ` Jadwal rebalance: ${orderState.decisionDate}.`}
                    {orderState?.expiresBefore &&
                      ` Batas pengisian sebelum ${orderState.expiresBefore}.`}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {remainingSignals.map((signal) => (
                      <span
                        key={signal.ticker}
                        className="rounded-md border border-amber-200 bg-white px-2 py-1 text-xs"
                      >
                        <strong>{signal.ticker}</strong> ·{" "}
                        {signal.action === "BUY"
                          ? "Sinyal beli"
                          : "Sinyal jual"}{" "}
                        · {signal.held_lots} → {signal.target_lots} lot
                        <span className="mt-1 block text-amber-800">
                          {signal.reason}
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {portfolio?.rebalance_deltas &&
                portfolio.rebalance_deltas.length > 0 && (
                  <details className="rounded-2xl border border-slate-200 bg-card px-4 py-3">
                    <summary className="cursor-pointer text-sm font-semibold text-slate-800">
                      Perubahan pada rebalance terakhir ·{" "}
                      {portfolio.rebalance_deltas.length} saham
                    </summary>
                    <div className="pt-3">
                      <Card className="shadow-sm border-slate-200">
                        <CardHeader>
                          <CardTitle className="text-lg flex items-center gap-2">
                            <Repeat className="w-5 h-5 text-slate-500" />{" "}
                            Rincian Rebalance
                          </CardTitle>
                          <CardDescription>
                            Perubahan posisi (Buy/Sell/Hold) hasil rebalance
                            terakhir
                            {mode === "backtest" && dateRef
                              ? ` — simulasi per ${dateRef}`
                              : ""}
                            . Kurva performa di halaman ini sudah
                            memperhitungkan hasil rebalance.
                          </CardDescription>
                        </CardHeader>
                        <CardContent className="overflow-x-auto">
                          <Table>
                            <TableHeader>
                              <TableRow className="hover:bg-transparent">
                                <TableHead className="whitespace-nowrap">
                                  Kode Emiten
                                </TableHead>
                                <TableHead className="whitespace-nowrap">
                                  Aksi
                                </TableHead>
                                <TableHead className="text-right whitespace-nowrap">
                                  Lot Lama
                                </TableHead>
                                <TableHead className="text-right whitespace-nowrap">
                                  Lot Baru
                                </TableHead>
                                <TableHead className="text-right whitespace-nowrap">
                                  Selisih Lot
                                </TableHead>
                                <TableHead className="whitespace-nowrap">
                                  Alasan
                                </TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {portfolio.rebalance_deltas.map((delta) => (
                                <TableRow key={delta.kode}>
                                  <TableCell className="font-bold text-slate-900 whitespace-nowrap">
                                    {delta.kode}
                                  </TableCell>
                                  <TableCell className="whitespace-nowrap">
                                    <RebalanceActionBadge
                                      action={delta.action}
                                    />
                                  </TableCell>
                                  <TableCell className="text-right text-slate-600 whitespace-nowrap">
                                    {delta.old_lot} Lot
                                  </TableCell>
                                  <TableCell className="text-right text-slate-600 whitespace-nowrap">
                                    {delta.new_lot} Lot
                                  </TableCell>
                                  <TableCell
                                    className={`text-right font-semibold whitespace-nowrap ${
                                      delta.action === "BUY"
                                        ? "text-emerald-600"
                                        : delta.action === "SELL"
                                          ? "text-red-600"
                                          : "text-slate-500"
                                    }`}
                                  >
                                    {delta.action === "BUY"
                                      ? "+"
                                      : delta.action === "SELL"
                                        ? "-"
                                        : ""}
                                    {delta.delta_lot} Lot
                                  </TableCell>
                                  <TableCell className="text-slate-600 text-sm">
                                    {delta.reason}
                                  </TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </CardContent>
                      </Card>
                    </div>
                  </details>
                )}

              {/* Fitness Metrics */}
              <details className="rounded-2xl border border-slate-200 bg-card px-4 py-3">
                <summary className="cursor-pointer text-sm font-semibold text-slate-800">
                  Metrik analisis lanjutan
                </summary>
                <div className="pt-3">
                  <Card className="shadow-sm border-slate-200">
                    <CardHeader>
                      <CardTitle className="text-lg flex items-center gap-2">
                        <Activity className="w-5 h-5 text-slate-500" />{" "}
                        Ringkasan & Komponen Evaluasi (GA)
                      </CardTitle>
                      <CardDescription>
                        Hasil Algoritma Genetika untuk profil risiko{" "}
                        {riskProfile}
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      <PortfolioFitnessMetrics portfolio={portfolio} />
                    </CardContent>
                  </Card>
                </div>
              </details>
            </div>

            {/* Portfolio-level reasoning stays visible; stock metrics are optional. */}
            <div className="lg:col-span-3">
              <Card className="border-border bg-card shadow-sm">
                <CardHeader>
                  <CardTitle className="text-xl text-foreground">
                    Memahami pilihan portofolio
                  </CardTitle>
                  <CardDescription>
                    Pertimbangan kombinasi saham, arti metrik, dan risiko yang
                    perlu Anda pahami.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-6">
                  {portfolio ? (
                    <PortfolioExplanation portfolio={portfolio}>
                      <PortfolioNewsContext
                        key={portfolio.id}
                        portfolioId={portfolio.id}
                        news={
                          portfolio.rebalance_diagnostics?.news_context
                            ?.status === "unavailable"
                            ? undefined
                            : portfolio.rebalance_diagnostics?.news_context
                        }
                      />
                    </PortfolioExplanation>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      Analisis tersedia setelah portofolio selesai dibuat.
                    </p>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        </>
      )}
      {isRunningRebalance && (
        <PortfolioProgressDialog
          store={analysis.store}
          rebalance
          onCancel={analysis.cancel}
        />
      )}
      {liveBearPreview && (
        <BearMarketDialog
          key={liveBearPreview.fingerprint}
          assessments={[liveBearPreview]}
          showNarrativeToggle
          capital={displayPerformance?.final_nav ?? portfolio?.budget}
          busy={isRunningRebalance}
          hidden={isRunningRebalance}
          error={rebalanceError}
          onClose={() => {
            setLiveBearPreview(null);
            setRebalanceError(null);
          }}
          onConfirm={confirmLiveRebalance}
        />
      )}
      {seriesBearPreview && (
        <BearMarketDialog
          key={seriesBearPreview.map((item) => item.fingerprint).join(":")}
          assessments={seriesBearPreview}
          backtest
          showNarrativeToggle
          capital={effectivePerformance?.initial_capital ?? portfolio?.budget}
          busy={isRunningRebalance}
          hidden={isRunningRebalance}
          error={rebalanceError}
          onClose={() => {
            setSeriesBearPreview(null);
            setRebalanceError(null);
          }}
          onConfirm={confirmRebalanceSeries}
        />
      )}
    </div>
  );
}
