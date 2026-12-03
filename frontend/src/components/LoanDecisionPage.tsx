import { useEffect, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Copy,
  IndianRupee,
  Languages,
  Play,
  Sliders,
} from "lucide-react";
import { api, ApiError } from "../api/client";
import type {
  AssessmentResponse,
  IrrigationType,
  PlotPortfolioSummary,
  PlotTimeseriesResponse,
} from "../types";
import {
  calculateSuggestedLoanLimit,
  formatINR,
  formatIrrigationLabel,
  getRiskDisplay,
  haToAcres,
} from "../utils/credit";
import { RiskGauge } from "./RiskGauge";
import { TechnicalExpander } from "./TechnicalExpander";

const SEASONS = ["2020-21", "2021-22", "2022-23", "2023-24", "2024-25"];
const WHATIF_SEASONS = ["2021-22", "2022-23", "2023-24", "2024-25"];

interface LoanDecisionPageProps {
  token: string;
  plots: PlotPortfolioSummary[];
  initialPlotId?: number | null;
  onAssessed: () => void;
}

export function LoanDecisionPage({
  token,
  plots,
  initialPlotId,
  onAssessed,
}: LoanDecisionPageProps) {
  const [plotId, setPlotId] = useState<number>(initialPlotId ?? plots[0]?.id ?? 1);
  const [season, setSeason] = useState<string>("2024-25");
  const [useLive, setUseLive] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AssessmentResponse | null>(null);
  const [series, setSeries] = useState<PlotTimeseriesResponse | null>(null);

  // What-If state
  const [observed, setObserved] = useState<Record<string, string | number | null>>({});
  const [ndviMean, setNdviMean] = useState<number>(0.42);
  const [rainTotal, setRainTotal] = useState<number>(5.0);
  const [rainDeficit, setRainDeficit] = useState<number>(8.0);
  const [priceVol, setPriceVol] = useState<number>(40.0);
  const [whatIfIrrigation, setWhatIfIrrigation] = useState<IrrigationType>("tube_well");
  const [whatIfInsured, setWhatIfInsured] = useState<boolean>(true);
  const [scenarioResult, setScenarioResult] = useState<AssessmentResponse | null>(null);
  const [whatIfError, setWhatIfError] = useState<string | null>(null);
  const [simulating, setSimulating] = useState(false);

  // Vernacular summary state
  const [copiedLang, setCopiedLang] = useState<string | null>(null);

  const selectedPlot = plots.find((p) => p.id === plotId) ?? plots[0];

  useEffect(() => {
    if (initialPlotId) setPlotId(initialPlotId);
  }, [initialPlotId]);

  useEffect(() => {
    if (selectedPlot) {
      setWhatIfInsured(selectedPlot.insurance_indicator === 1);
      setWhatIfIrrigation(selectedPlot.irrigation_category);
    }
  }, [selectedPlot?.id]);

  useEffect(() => {
    if (!plotId) return;
    setScenarioResult(null);
    setWhatIfError(null);
    api.getTimeseries(token, plotId, season).then(setSeries).catch(() => setSeries(null));
    api
      .listAssessments(token, plotId, season)
      .then((list) => {
        const direct = list.find((a) => !a.is_what_if) ?? null;
        setResult(direct);
      })
      .catch(() => {});

    const snapSeason = WHATIF_SEASONS.includes(season) ? season : "2024-25";
    api
      .getSnapshot(token, plotId, snapSeason)
      .then((snap) => {
        setObserved(snap.features);
        if (typeof snap.features.pre_cutoff_ndvi_mean === "number") {
          setNdviMean(Number(snap.features.pre_cutoff_ndvi_mean.toFixed(3)));
        }
        if (typeof snap.features.pre_cutoff_rainfall_total === "number") {
          setRainTotal(Number(snap.features.pre_cutoff_rainfall_total.toFixed(2)));
        }
        if (typeof snap.features.pre_cutoff_rainfall_deficit === "number") {
          setRainDeficit(Number(snap.features.pre_cutoff_rainfall_deficit.toFixed(2)));
        }
        if (typeof snap.features.pre_cutoff_price_volatility === "number") {
          setPriceVol(Number(snap.features.pre_cutoff_price_volatility.toFixed(2)));
        }
        if (typeof snap.features.irrigation_category === "string") {
          setWhatIfIrrigation(snap.features.irrigation_category as IrrigationType);
        }
      })
      .catch(() => setObserved({}));
  }, [token, plotId, season]);

  const handleRunAssessment = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await api.runAssessment(token, {
        plot_id: plotId,
        season,
        use_live_connectors: useLive,
      });
      setResult(res);
      const ts = await api.getTimeseries(token, plotId, season);
      setSeries(ts);
      onAssessed();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Assessment failed.");
    } finally {
      setLoading(false);
    }
  };

  const handleSimulate = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setWhatIfError(null);
    setSimulating(true);
    const simSeason = WHATIF_SEASONS.includes(season) ? season : "2024-25";
    try {
      const res = await api.runWhatIf(token, {
        plot_id: plotId,
        season: simSeason,
        overrides: {
          pre_cutoff_ndvi_mean: ndviMean,
          pre_cutoff_rainfall_total: rainTotal,
          pre_cutoff_rainfall_deficit: rainDeficit,
          pre_cutoff_price_volatility: priceVol,
          irrigation_category: whatIfIrrigation,
        },
      });
      setScenarioResult(res);
    } catch (err) {
      setWhatIfError(err instanceof ApiError ? err.message : "What-If simulation failed.");
    } finally {
      setSimulating(false);
    }
  };

  const currentCredit = selectedPlot
    ? calculateSuggestedLoanLimit({
        plotAreaHa: selectedPlot.plot_area_ha,
        riskBand: result?.risk_band ?? selectedPlot.latest_risk_band,
        irrigation: selectedPlot.irrigation_category,
        insured: selectedPlot.insurance_indicator === 1,
      })
    : null;

  const scenarioRiskBand = scenarioResult?.risk_band ?? result?.risk_band ?? selectedPlot?.latest_risk_band;
  const scenarioCredit = selectedPlot
    ? calculateSuggestedLoanLimit({
        plotAreaHa: selectedPlot.plot_area_ha,
        riskBand: scenarioRiskBand,
        irrigation: whatIfIrrigation,
        insured: whatIfInsured,
      })
    : null;

  const limitDelta =
    currentCredit && scenarioCredit ? scenarioCredit.limitInr - currentCredit.limitInr : 0;

  // Vernacular summaries
  const activeBand = result?.risk_band ?? selectedPlot?.latest_risk_band ?? "insufficient_data";
  const reasonsSummary = result?.reasons.join("; ") || "Run crop risk check for seasonal details.";
  const limitDisplay = currentCredit ? formatINR(currentCredit.limitInr) : "N/A";

  const bandGu: Record<string, string> = {
    low: "ઓછું જોખમ (Low Risk)",
    medium: "મધ્યમ જોખમ — સહાય જરૂરી (Moderate)",
    high: "વધુ જોખમ — તાત્કાલિક સહાય (High Risk)",
    insufficient_data: "અપૂરતો ડેટા (Pending)",
  };
  const bandHi: Record<string, string> = {
    low: "कम जोखिम (Low Risk)",
    medium: "मध्यम जोखिम — सहायता आवश्यक (Moderate)",
    high: "उच्च जोखिम — प्राथमिकता सहायता (High Risk)",
    insufficient_data: "अपर्याप्त डेटा (Pending)",
  };

  const gujaratiText = selectedPlot
    ? `સતભૂમિ ખેડૂત લોન અને પાક સારાંશ\nફાર્મ: ${selectedPlot.taluka} (${selectedPlot.plot_code}) | મોસમ: ${season}\nપાક જોખમ સ્તર: ${bandGu[activeBand] ?? activeBand}\nસૂચિત લોન મર્યાદા: ${limitDisplay}\nમુખ્ય કારણો: ${reasonsSummary}\nસૂચન: આ માત્ર સહાયક માહિતી છે. અંતિમ લોન નિર્ણય બેંક અધિકારી દ્વારા રૂબરૂ તપાસ બાદ લેવામાં આવશે. સિંચાઈ અને PMFBY વીમા સહાય માટે બેંક અધિકારીનો સંપર્ક કરો.`
    : "";

  const hindiText = selectedPlot
    ? `सतभूमि किसान ऋण और फसल सारांश\nफार्म: ${selectedPlot.taluka} (${selectedPlot.plot_code}) | रबी मौसम: ${season}\nफसल जोखिम स्तर: ${bandHi[activeBand] ?? activeBand}\nसुझावित ऋण सीमा: ${limitDisplay}\nमुख्य कारण: ${reasonsSummary}\nसुझाव: यह केवल सहायक जानकारी है। अंतिम ऋण निर्णय बैंक अधिकारी द्वारा सत्यापन के बाद ही लिया जाएगा। सिंचाई जांच और PMFBY फसल बीमा सहायता के लिए बैंक अधिकारी से संपर्क करें।`
    : "";

  const copyText = (lang: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedLang(lang);
    setTimeout(() => setCopiedLang(null), 1800);
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Loan Decision &amp; What-If</h1>
          <p className="page-subtitle">
            Review farm crop health, suggested ₹ credit limit, plain-English reasons, and supportive what-if scenarios.
          </p>
        </div>

        <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
          <select
            className="select"
            value={plotId}
            onChange={(e) => setPlotId(Number(e.target.value))}
            style={{ width: "240px" }}
          >
            {plots.map((p) => (
              <option key={p.id} value={p.id}>
                {p.taluka} — {p.plot_code} ({haToAcres(p.plot_area_ha).toFixed(1)} ac)
              </option>
            ))}
          </select>

          <select
            className="select"
            value={season}
            onChange={(e) => setSeason(e.target.value)}
            style={{ width: "130px" }}
          >
            {SEASONS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <button className="btn btn-primary" onClick={handleRunAssessment} disabled={loading}>
            <Play size={15} /> {loading ? "Checking..." : "Check Crop & Loan Risk"}
          </button>
        </div>
      </div>

      {error && (
        <div className="banner banner-error">
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      {/* Hero Decision Row: Gauge + Suggested ₹ Limit + Top 3 Reasons */}
      <div className="grid-3" style={{ marginBottom: "20px" }}>
        <div className="card" style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
          <div className="kpi-label" style={{ alignSelf: "flex-start" }}>
            Crop &amp; Repayment Risk Gauge
          </div>
          <RiskGauge
            score={result?.score ?? selectedPlot?.latest_score ?? null}
            riskBand={result?.risk_band ?? selectedPlot?.latest_risk_band}
          />
        </div>

        <div className="card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div>
            <div className="kpi-label">Suggested Loan Limit (Rabi Wheat)</div>
            <div
              className="kpi-value"
              style={{ color: "var(--brand-emerald)", fontSize: "32px", display: "flex", alignItems: "center", gap: "4px", marginTop: "6px" }}
            >
              <IndianRupee size={26} />
              {currentCredit ? currentCredit.limitInr.toLocaleString("en-IN") : "—"}
            </div>
            {selectedPlot && currentCredit && (
              <div style={{ marginTop: "10px", fontSize: "13px", color: "var(--text-secondary)", lineHeight: 1.55 }}>
                <div>
                  <strong>{currentCredit.acres.toFixed(1)} acres</strong> in {selectedPlot.taluka} &bull;{" "}
                  {formatIrrigationLabel(selectedPlot.irrigation_category)}
                </div>
                <div>
                  PMFBY Insurance:{" "}
                  <strong>{selectedPlot.insurance_indicator ? "Yes (Covered)" : "No (Uninsured)"}</strong>
                </div>
              </div>
            )}
          </div>
          <div
            style={{
              marginTop: "12px",
              padding: "8px 10px",
              borderRadius: "8px",
              background: "#ecfdf5",
              color: "#065f46",
              fontSize: "12px",
              fontWeight: 500,
            }}
          >
            Advisory guideline only — bank officer makes final credit approval.
          </div>
        </div>

        <div className="card">
          <div className="kpi-label">Top Plain-English Reasons</div>
          {result && result.reasons.length > 0 ? (
            <ul style={{ margin: "10px 0 0", paddingLeft: "18px", fontSize: "13.5px", lineHeight: 1.6 }}>
              {result.reasons.map((r, i) => (
                <li key={i} style={{ marginBottom: "6px" }}>
                  {r}
                </li>
              ))}
            </ul>
          ) : (
            <div style={{ fontSize: "13px", color: "var(--text-muted)", marginTop: "14px" }}>
              Click <strong>Check Crop &amp; Loan Risk</strong> above to generate explainable reasons for {season}.
            </div>
          )}
        </div>
      </div>

      {/* Interactive What-If Scenario Explorer */}
      <div className="card" style={{ marginBottom: "20px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px", marginBottom: "14px" }}>
          <h3 className="card-title" style={{ margin: 0 }}>
            <Sliders size={16} /> What-If Simulator: &ldquo;What if we add irrigation or crop insurance?&rdquo;
          </h3>
          <span style={{ fontSize: "12px", color: "var(--text-muted)" }}>
            Test supportive improvements before recommending a loan limit
          </span>
        </div>

        <div className="grid-2">
          <form onSubmit={handleSimulate} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            <div className="form-grid">
              <div className="field">
                <label>What if Irrigation is:</label>
                <select
                  className="select"
                  value={whatIfIrrigation}
                  onChange={(e) => setWhatIfIrrigation(e.target.value as IrrigationType)}
                >
                  <option value="rainfed">Rainfed</option>
                  <option value="tube_well">Tube Well (+10% stability)</option>
                  <option value="canal">Canal Irrigated (+10% stability)</option>
                </select>
              </div>

              <div className="field">
                <label>What if PMFBY Insurance is:</label>
                <div style={{ display: "flex", gap: "8px" }}>
                  <button
                    type="button"
                    className={`btn ${whatIfInsured ? "btn-primary" : "btn-secondary"}`}
                    style={{ flex: 1, padding: "8px" }}
                    onClick={() => setWhatIfInsured(true)}
                  >
                    Insured (Yes)
                  </button>
                  <button
                    type="button"
                    className={`btn ${!whatIfInsured ? "btn-primary" : "btn-secondary"}`}
                    style={{ flex: 1, padding: "8px" }}
                    onClick={() => setWhatIfInsured(false)}
                  >
                    Uninsured (No)
                  </button>
                </div>
              </div>
            </div>

            <div className="field">
              <label>
                Crop Greenness (NDVI): <span className="mono">{ndviMean.toFixed(2)}</span>
              </label>
              <input
                type="range"
                min="0.10"
                max="0.85"
                step="0.01"
                value={ndviMean}
                onChange={(e) => setNdviMean(Number(e.target.value))}
              />
            </div>

            <div className="grid-3">
              <div className="field">
                <label>Rainfall (mm)</label>
                <input
                  type="number"
                  step="0.5"
                  className="input mono"
                  value={rainTotal}
                  onChange={(e) => setRainTotal(Number(e.target.value))}
                />
              </div>
              <div className="field">
                <label>Rain Deficit (mm)</label>
                <input
                  type="number"
                  step="0.5"
                  className="input mono"
                  value={rainDeficit}
                  onChange={(e) => setRainDeficit(Number(e.target.value))}
                />
              </div>
              <div className="field">
                <label>Price Volatility</label>
                <input
                  type="number"
                  step="1"
                  className="input mono"
                  value={priceVol}
                  onChange={(e) => setPriceVol(Number(e.target.value))}
                />
              </div>
            </div>

            <button type="submit" className="btn btn-primary" disabled={simulating}>
              {simulating ? "Simulating..." : "Run What-If Scenario"}
            </button>
          </form>

          <div
            style={{
              background: "var(--bg-canvas)",
              borderRadius: "10px",
              padding: "16px",
              border: "1px solid var(--border-subtle)",
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              gap: "12px",
            }}
          >
            {whatIfError && <div className="banner banner-error">{whatIfError}</div>}

            <div className="grid-2">
              <div className="kpi-card">
                <div className="kpi-label">Simulated Risk Level</div>
                <span className={`badge ${getRiskDisplay(scenarioRiskBand).badgeClass}`} style={{ fontSize: "13px", padding: "5px 10px" }}>
                  {getRiskDisplay(scenarioRiskBand).shortLabel}
                </span>
                <div className="kpi-meta" style={{ marginTop: "6px" }}>
                  Score: {scenarioResult?.score ?? result?.score ?? "—"}
                </div>
              </div>

              <div className="kpi-card">
                <div className="kpi-label">Simulated Loan Limit</div>
                <div className="kpi-value" style={{ fontSize: "22px", color: "var(--brand-emerald)" }}>
                  {scenarioCredit ? formatINR(scenarioCredit.limitInr) : "—"}
                </div>
                <div className="kpi-meta" style={{ color: limitDelta >= 0 ? "#16a34a" : "#dc2626", fontWeight: 600 }}>
                  {limitDelta === 0
                    ? "No change vs current"
                    : `${limitDelta > 0 ? "+" : ""}${formatINR(limitDelta)} vs current`}
                </div>
              </div>
            </div>

            {scenarioResult ? (
              <div>
                <div style={{ fontSize: "12.5px", fontWeight: 600, marginBottom: "6px" }}>
                  Scenario Explanation
                </div>
                <ul style={{ margin: 0, paddingLeft: "18px", fontSize: "13px", lineHeight: 1.55 }}>
                  {scenarioResult.reasons.map((r, idx) => (
                    <li key={idx}>{r}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <div style={{ fontSize: "13px", color: "var(--text-muted)" }}>
                Toggle irrigation, PMFBY insurance, or crop greenness and click <strong>Run What-If Scenario</strong> to see how supportive interventions impact risk and ₹ credit eligibility.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 1-Click Gujarati & Hindi Farmer Summary */}
      <div className="card" style={{ marginBottom: "20px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px", flexWrap: "wrap", gap: "10px" }}>
          <h3 className="card-title" style={{ margin: 0 }}>
            <Languages size={16} /> 1-Click Farmer Summary (Gujarati &amp; Hindi)
          </h3>
          <span style={{ fontSize: "12px", color: "var(--text-muted)" }}>
            Share clear risk status and ₹ limit guidance with the farmer
          </span>
        </div>

        <div className="grid-2">
          <div style={{ background: "var(--bg-canvas)", padding: "14px", borderRadius: "10px", border: "1px solid var(--border-subtle)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
              <strong style={{ fontSize: "13.5px" }}>ગુજરાતી (Gujarati)</strong>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: "5px 10px", fontSize: "12px" }}
                onClick={() => copyText("gu", gujaratiText)}
              >
                {copiedLang === "gu" ? <CheckCircle2 size={13} color="#16a34a" /> : <Copy size={13} />}
                {copiedLang === "gu" ? "Copied!" : "1-Click Copy"}
              </button>
            </div>
            <textarea className="textarea" rows={6} readOnly value={gujaratiText} />
          </div>

          <div style={{ background: "var(--bg-canvas)", padding: "14px", borderRadius: "10px", border: "1px solid var(--border-subtle)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
              <strong style={{ fontSize: "13.5px" }}>हिन्दी (Hindi)</strong>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: "5px 10px", fontSize: "12px" }}
                onClick={() => copyText("hi", hindiText)}
              >
                {copiedLang === "hi" ? <CheckCircle2 size={13} color="#16a34a" /> : <Copy size={13} />}
                {copiedLang === "hi" ? "Copied!" : "1-Click Copy"}
              </button>
            </div>
            <textarea className="textarea" rows={6} readOnly value={hindiText} />
          </div>
        </div>
      </div>

      {/* Satellite Greenness & Seasonal Rainfall Charts */}
      <div className="grid-2">
        <div className="card">
          <h3 className="card-title">
            <Activity size={16} /> Seasonal Crop Greenness (Satellite NDVI)
          </h3>
          {series && series.ndvi.length > 0 ? (
            <div style={{ height: 210 }}>
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={series.ndvi}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5ece8" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis domain={[0, 0.9]} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Area type="monotone" dataKey="ndvi_mean" stroke="#0f6b4e" fill="#a7f3d0" strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div style={{ fontSize: "13px", color: "var(--text-muted)", padding: "30px 0" }}>
              No cached satellite observations for this plot-season yet.
            </div>
          )}
        </div>

        <div className="card">
          <h3 className="card-title">Seasonal Rainfall Trend (mm/day)</h3>
          {series && series.rainfall.length > 0 ? (
            <div style={{ height: 210 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={
                    series.rainfall.filter((r) => r.prectotcorr_mm > 0).length > 0
                      ? series.rainfall
                      : series.rainfall.slice(0, 30)
                  }
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5ece8" />
                  <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="prectotcorr_mm" fill="#2563eb" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div style={{ fontSize: "13px", color: "var(--text-muted)", padding: "30px 0" }}>
              No cached rainfall series loaded.
            </div>
          )}
        </div>
      </div>

      {/* Collapsed Technical & Compliance Info */}
      <TechnicalExpander>
        <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
            <div>
              <strong>Engine Version:</strong>{" "}
              <code>{result?.model_version ?? "satbhoomi-rules-v2.0-relative-20261114"}</code> &bull;{" "}
              <strong>Strict Cut-Off:</strong> <code>Jan 31</code> (Nov 1 – Jan 31 features only)
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: "7px", fontSize: "12.5px" }}>
              <input
                type="checkbox"
                checked={useLive}
                onChange={(e) => setUseLive(e.target.checked)}
              />
              Query live Planetary Computer STAC if uncached
            </label>
          </div>

          <div className="banner banner-warn" style={{ marginBottom: 0 }}>
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong>Compliance &amp; Non-Causal Notice:</strong>{" "}
              {result?.decision_support_notice ??
                "Heuristic decision-support indicator only (Low=10, Medium=45, High=85; not a calibrated probability or automated loan decision)."}{" "}
              What-If runs re-evaluate deterministic rules under user-supplied assumptions and are{" "}
              <strong>NOT causal estimates</strong> of yield or credit outcomes. Gujarati &amp; Hindi summaries are
              prototype templates pending formal linguistic review.
            </div>
          </div>

          <div>
            <strong>Observed Snapshot Baseline:</strong>{" "}
            <code>
              NDVI={String(observed.pre_cutoff_ndvi_mean ?? "N/A")} | Rain=
              {String(observed.pre_cutoff_rainfall_total ?? "N/A")} mm | Irrigation=
              {String(observed.irrigation_category ?? "N/A")}
            </code>
          </div>

          {result && (
            <div>
              <div style={{ fontWeight: 600, marginBottom: "8px" }}>
                Frozen 12-Feature Pre-Cut-Off Snapshot (&le; Jan 31)
              </div>
              <div className="grid-3">
                {Object.entries(result.features).map(([k, v]) => (
                  <div
                    key={k}
                    style={{
                      background: "var(--bg-canvas)",
                      border: "1px solid var(--border-subtle)",
                      borderRadius: "8px",
                      padding: "8px 10px",
                    }}
                  >
                    <div style={{ fontSize: "11px", color: "var(--text-muted)" }}>{k}</div>
                    <div className="mono" style={{ fontSize: "13px", fontWeight: 600, marginTop: "2px" }}>
                      {v !== null && v !== undefined ? String(v) : "null"}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </TechnicalExpander>
    </div>
  );
}
