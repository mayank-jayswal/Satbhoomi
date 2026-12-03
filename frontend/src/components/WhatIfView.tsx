import { useEffect, useState } from "react";
import { AlertTriangle, Sliders } from "lucide-react";
import { api, ApiError } from "../api/client";
import type { AssessmentResponse, IrrigationType, PlotPortfolioSummary } from "../types";

const SEASONS = ["2021-22", "2022-23", "2023-24", "2024-25"];

interface WhatIfViewProps {
  token: string;
  plots: PlotPortfolioSummary[];
}

export function WhatIfView({ token, plots }: WhatIfViewProps) {
  const [plotId, setPlotId] = useState<number>(plots[0]?.id ?? 1);
  const [season, setSeason] = useState<string>("2024-25");

  const [observed, setObserved] = useState<Record<string, string | number | null>>({});
  const [ndviMean, setNdviMean] = useState<number>(0.42);
  const [rainTotal, setRainTotal] = useState<number>(5.0);
  const [rainDeficit, setRainDeficit] = useState<number>(8.0);
  const [priceVol, setPriceVol] = useState<number>(40.0);
  const [irrigation, setIrrigation] = useState<IrrigationType>("rainfed");

  const [scenarioResult, setScenarioResult] = useState<AssessmentResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!plotId) return;
    api
      .getSnapshot(token, plotId, season)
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
          setIrrigation(snap.features.irrigation_category as IrrigationType);
        }
      })
      .catch(() => setObserved({}));
  }, [token, plotId, season]);

  const handleSimulate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.runWhatIf(token, {
        plot_id: plotId,
        season,
        overrides: {
          pre_cutoff_ndvi_mean: ndviMean,
          pre_cutoff_rainfall_total: rainTotal,
          pre_cutoff_rainfall_deficit: rainDeficit,
          pre_cutoff_price_volatility: priceVol,
          irrigation_category: irrigation,
        },
      });
      setScenarioResult(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "What-If run failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">What-If Scenario Explorer</h1>
          <p className="page-subtitle">
            Re-evaluate deterministic rules under hypothetical NDVI, rainfall, price, or irrigation assumptions.
          </p>
        </div>
      </div>

      <div className="banner banner-warn">
        <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
        <div>
          <strong>Non-Causal Counterfactual Notice:</strong> Adjusting inputs re-evaluates
          deterministic rules under user-supplied scenario assumptions. Differences from the observed
          baseline are <strong>NOT causal estimates</strong> of crop yield or credit outcomes.
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <h3 className="card-title"><Sliders size={16} /> Scenario Inputs</h3>
          <form onSubmit={handleSimulate} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            <div className="form-grid">
              <div className="field">
                <label>Plot</label>
                <select
                  className="select"
                  value={plotId}
                  onChange={(e) => setPlotId(Number(e.target.value))}
                >
                  {plots.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.plot_code} ({p.irrigation_category})
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Season</label>
                <select className="select" value={season} onChange={(e) => setSeason(e.target.value)}>
                  {SEASONS.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
            </div>

            <div
              style={{
                background: "var(--bg-subtle)",
                borderRadius: "8px",
                padding: "10px 12px",
                fontSize: "12.5px",
              }}
            >
              <strong>Direct Observed Snapshot:</strong>{" "}
              NDVI={String(observed.pre_cutoff_ndvi_mean ?? "N/A")} | Rain={String(observed.pre_cutoff_rainfall_total ?? "N/A")} mm | Irrigation={String(observed.irrigation_category ?? "N/A")}
            </div>

            <div className="field">
              <label>Assumed Pre-Cut-Off NDVI Mean: <span className="mono">{ndviMean.toFixed(3)}</span></label>
              <input
                type="range"
                min="0.05"
                max="0.85"
                step="0.01"
                value={ndviMean}
                onChange={(e) => setNdviMean(Number(e.target.value))}
              />
            </div>

            <div className="form-grid">
              <div className="field">
                <label>Assumed Rainfall Total (mm)</label>
                <input
                  type="number"
                  step="0.5"
                  className="input mono"
                  value={rainTotal}
                  onChange={(e) => setRainTotal(Number(e.target.value))}
                />
              </div>
              <div className="field">
                <label>Assumed Rainfall Deficit (mm)</label>
                <input
                  type="number"
                  step="0.5"
                  className="input mono"
                  value={rainDeficit}
                  onChange={(e) => setRainDeficit(Number(e.target.value))}
                />
              </div>
              <div className="field">
                <label>Assumed APMC Price Volatility</label>
                <input
                  type="number"
                  step="1"
                  className="input mono"
                  value={priceVol}
                  onChange={(e) => setPriceVol(Number(e.target.value))}
                />
              </div>
              <div className="field">
                <label>Assumed Irrigation Category</label>
                <select
                  className="select"
                  value={irrigation}
                  onChange={(e) => setIrrigation(e.target.value as IrrigationType)}
                >
                  <option value="rainfed">Rainfed</option>
                  <option value="tube_well">Tube Well</option>
                  <option value="canal">Canal</option>
                </select>
              </div>
            </div>

            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? "Simulating..." : "Run What-If Scenario"}
            </button>
          </form>
        </div>

        <div className="card">
          <h3 className="card-title">Scenario Output vs. Observed Assumptions</h3>
          {error && <div className="banner banner-error">{error}</div>}
          {!scenarioResult ? (
            <div style={{ fontSize: "13.5px", color: "var(--text-muted)", padding: "36px 0" }}>
              Adjust scenario assumptions and click <strong>Run What-If Scenario</strong> to compare rule evaluation.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
              <div className="banner banner-info" style={{ marginBottom: 0 }}>
                {scenarioResult.non_causal_notice}
              </div>

              <div className="grid-2">
                <div className="kpi-card">
                  <div className="kpi-label">Scenario Risk Band</div>
                  <span className={`badge badge-${scenarioResult.risk_band}`} style={{ fontSize: "14px", padding: "5px 12px" }}>
                    {scenarioResult.risk_band}
                  </span>
                </div>
                <div className="kpi-card">
                  <div className="kpi-label">Scenario Score</div>
                  <div className="kpi-value mono">{scenarioResult.score ?? "N/A"}</div>
                </div>
              </div>

              <div>
                <div style={{ fontSize: "12.5px", fontWeight: 600, marginBottom: "6px" }}>Triggered Rule Reasons</div>
                <ul style={{ margin: 0, paddingLeft: "18px", fontSize: "13px", lineHeight: 1.5 }}>
                  {scenarioResult.reasons.map((r, idx) => (
                    <li key={idx}>{r}</li>
                  ))}
                </ul>
              </div>

              <div>
                <div style={{ fontSize: "12.5px", fontWeight: 600, marginBottom: "6px" }}>User-Supplied Scenario Assumptions</div>
                <pre
                  className="mono"
                  style={{
                    background: "var(--bg-canvas)",
                    padding: "10px 12px",
                    borderRadius: "8px",
                    fontSize: "12px",
                    overflowX: "auto",
                    margin: 0,
                  }}
                >
                  {JSON.stringify(scenarioResult.scenario_overrides, null, 2)}
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
