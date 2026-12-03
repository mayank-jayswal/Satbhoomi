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
import { Activity, AlertCircle, Play } from "lucide-react";
import { api, ApiError } from "../api/client";
import type {
  AssessmentResponse,
  PlotPortfolioSummary,
  PlotTimeseriesResponse,
} from "../types";

const SEASONS = ["2020-21", "2021-22", "2022-23", "2023-24", "2024-25"];

interface AssessmentViewProps {
  token: string;
  plots: PlotPortfolioSummary[];
  initialPlotId?: number | null;
  onAssessed: () => void;
}

export function AssessmentView({
  token,
  plots,
  initialPlotId,
  onAssessed,
}: AssessmentViewProps) {
  const [plotId, setPlotId] = useState<number>(initialPlotId ?? plots[0]?.id ?? 1);
  const [season, setSeason] = useState<string>("2024-25");
  const [useLive, setUseLive] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AssessmentResponse | null>(null);
  const [series, setSeries] = useState<PlotTimeseriesResponse | null>(null);

  useEffect(() => {
    if (initialPlotId) setPlotId(initialPlotId);
  }, [initialPlotId]);

  useEffect(() => {
    if (!plotId) return;
    api.getTimeseries(token, plotId, season).then(setSeries).catch(() => setSeries(null));
    api
      .listAssessments(token, plotId, season)
      .then((list) => {
        const direct = list.find((a) => !a.is_what_if) ?? null;
        setResult(direct);
      })
      .catch(() => {});
  }, [token, plotId, season]);

  const handleRun = async () => {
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

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">SatBhoomi Score v2.0 Assessment</h1>
          <p className="page-subtitle">
            Deterministic rules engine (<span className="mono">satbhoomi-rules-v2.0-relative-20261114</span>) using strictly pre-January 31 features.
          </p>
        </div>
      </div>

      <div className="card" style={{ marginBottom: "20px" }}>
        <div style={{ display: "flex", gap: "14px", alignItems: "flex-end", flexWrap: "wrap" }}>
          <div className="field" style={{ minWidth: "260px", flex: 1 }}>
            <label>Select Plot</label>
            <select
              className="select"
              value={plotId}
              onChange={(e) => setPlotId(Number(e.target.value))}
            >
              {plots.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.plot_code} — {p.taluka} ({p.irrigation_category.replace("_", " ")})
                </option>
              ))}
            </select>
          </div>

          <div className="field" style={{ width: "160px" }}>
            <label>Rabi Season</label>
            <select className="select" value={season} onChange={(e) => setSeason(e.target.value)}>
              {SEASONS.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>

          <label style={{ display: "flex", alignItems: "center", gap: "7px", fontSize: "13px", paddingBottom: "9px" }}>
            <input
              type="checkbox"
              checked={useLive}
              onChange={(e) => setUseLive(e.target.checked)}
            />
            Query live STAC if uncached
          </label>

          <button className="btn btn-primary" onClick={handleRun} disabled={loading}>
            <Play size={15} /> {loading ? "Scoring..." : "Run Assessment"}
          </button>
        </div>
      </div>

      {error && (
        <div className="banner banner-error">
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      {result && (
        <>
          <div className="banner banner-warn">
            <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{result.decision_support_notice}</span>
          </div>

          <div className="grid-3" style={{ marginBottom: "20px" }}>
            <div className="kpi-card">
              <div className="kpi-label">Risk Band</div>
              <div style={{ marginTop: "6px" }}>
                <span className={`badge badge-${result.risk_band}`} style={{ fontSize: "15px", padding: "6px 14px" }}>
                  {result.risk_band.replace("_", " ")}
                </span>
              </div>
              <div className="kpi-meta">Bands: Low (0–34), Medium (35–69), High (70–100)</div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">Heuristic Score</div>
              <div className="kpi-value mono">{result.score !== null ? result.score : "N/A"}</div>
              <div className="kpi-meta">Uncalibrated encoding (Low=10, Med=45, High=85)</div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">Explainable Reasons (Top 3)</div>
              <ul style={{ margin: "4px 0 0", paddingLeft: "18px", fontSize: "13px", lineHeight: 1.5 }}>
                {result.reasons.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </div>
          </div>
        </>
      )}

      <div className="grid-2" style={{ marginBottom: "20px" }}>
        <div className="card">
          <h3 className="card-title"><Activity size={16} /> Pre-Cut-Off Sentinel-2 NDVI (Nov 1 – Jan 31)</h3>
          {series && series.ndvi.length > 0 ? (
            <div style={{ height: 220 }}>
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={series.ndvi}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5ece8" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis domain={[0, 0.9]} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Area
                    type="monotone"
                    dataKey="ndvi_mean"
                    stroke="#0f6b4e"
                    fill="#a7f3d0"
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div style={{ fontSize: "13px", color: "var(--text-muted)", padding: "30px 0" }}>
              No cached NDVI observations for this plot-season yet.
            </div>
          )}
        </div>

        <div className="card">
          <h3 className="card-title">NASA POWER Pre-Cut-Off Rainfall (mm/day)</h3>
          {series && series.rainfall.length > 0 ? (
            <div style={{ height: 220 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={series.rainfall.filter((r) => r.prectotcorr_mm > 0).length > 0 ? series.rainfall : series.rainfall.slice(0, 30)}>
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
              No cached NASA POWER rainfall series loaded.
            </div>
          )}
        </div>
      </div>

      {result && (
        <div className="card">
          <h3 className="card-title">Frozen 12-Feature Pre-Cut-Off Snapshot (&le; Jan 31)</h3>
          <div className="grid-3">
            {Object.entries(result.features).map(([k, v]) => (
              <div
                key={k}
                style={{
                  background: "var(--bg-canvas)",
                  border: "1px solid var(--border-subtle)",
                  borderRadius: "8px",
                  padding: "10px 12px",
                }}
              >
                <div style={{ fontSize: "11.5px", color: "var(--text-muted)" }}>{k}</div>
                <div className="mono" style={{ fontSize: "14px", fontWeight: 600, marginTop: "3px" }}>
                  {v !== null && v !== undefined ? String(v) : "null"}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
