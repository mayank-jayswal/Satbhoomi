import { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  CheckCircle2,
  FileCheck2,
  MapPin,
  Plus,
  Search,
  Sprout,
  X,
} from "lucide-react";
import { api, ApiError } from "../api/client";
import type { ConsentRecord, IrrigationType, PlotPortfolioSummary } from "../types";
import {
  acresToHa,
  calculateSuggestedLoanLimit,
  formatINR,
  formatINRLakhs,
  formatIrrigationLabel,
  getRiskDisplay,
  haToAcres,
} from "../utils/credit";
import { LeafletMap } from "./LeafletMap";
import { SatellitePlotPicker } from "./SatellitePlotPicker";
import { TechnicalExpander } from "./TechnicalExpander";

const TALUKA_CENTERS: Record<string, [number, number]> = {
  Anand: [22.5645, 72.9289],
  Umreth: [22.6994, 73.1167],
  Petlad: [22.4756, 72.8017],
  Borsad: [22.4106, 72.9006],
  Sojitra: [22.5419, 72.7208],
};

interface PortfolioMapPageProps {
  token: string;
  plots: PlotPortfolioSummary[];
  onRefreshPlots: () => void;
  onInspectPlot: (plotId: number) => void;
}

export function PortfolioMapPage({
  token,
  plots,
  onRefreshPlots,
  onInspectPlot,
}: PortfolioMapPageProps) {
  // Portfolio filters & context datasets
  const [search, setSearch] = useState("");
  const [irrFilter, setIrrFilter] = useState<string>("all");
  const [bandFilter, setBandFilter] = useState<string>("all");
  const [yieldRows, setYieldRows] = useState<
    { season: string; yield_kg_ha: number; source_note: string }[]
  >([]);
  const [apmcRows, setApmcRows] = useState<
    { date: string; market: string; modal_price: number }[]
  >([]);

  // Add Plot & Consent drawer
  const [showAddPanel, setShowAddPanel] = useState(false);
  const [addSubTab, setAddSubTab] = useState<"plot" | "consent">("plot");
  const [taluka, setTaluka] = useState("Anand");
  const [acres, setAcres] = useState(3.0);
  const [irrigation, setIrrigation] = useState<IrrigationType>("tube_well");
  const [insured, setInsured] = useState(true);
  const [latitude, setLatitude] = useState(22.5645);
  const [longitude, setLongitude] = useState(72.9289);
  const [plotCode, setPlotCode] = useState(
    `ANAND-SYN-${String(plots.length + 1).padStart(2, "0")}`
  );
  const [externalId, setExternalId] = useState("");
  const [msg, setMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Consent state
  const [consentPlotId, setConsentPlotId] = useState<number>(plots[0]?.id ?? 1);
  const [consentStatus, setConsentStatus] = useState<"granted" | "revoked" | "pending">("granted");
  const [consentNotes, setConsentNotes] = useState("Farmer consent verified for satellite review");
  const [consentHistory, setConsentHistory] = useState<ConsentRecord[]>([]);
  const [consentMsg, setConsentMsg] = useState<string | null>(null);

  useEffect(() => {
    setPlotCode(`ANAND-SYN-${String(plots.length + 1).padStart(2, "0")}`);
    if (plots.length > 0 && !plots.some((p) => p.id === consentPlotId)) {
      setConsentPlotId(plots[0].id);
    }
  }, [plots, consentPlotId]);

  useEffect(() => {
    api.getDistrictYield(token).then((d) => setYieldRows(d.records)).catch(() => {});
    api.getApmcPrices(token, 100).then((d) => setApmcRows(d.records)).catch(() => {});
  }, [token]);

  useEffect(() => {
    if (!showAddPanel || addSubTab !== "consent" || !consentPlotId) return;
    api.listConsent(token, consentPlotId).then(setConsentHistory).catch(() => {});
  }, [token, showAddPanel, addSubTab, consentPlotId]);

  const handleTalukaChange = (nextTaluka: string) => {
    setTaluka(nextTaluka);
    const center = TALUKA_CENTERS[nextTaluka];
    if (center) {
      setLatitude(center[0]);
      setLongitude(center[1]);
    }
    const prefix = nextTaluka.toUpperCase().slice(0, 6);
    setPlotCode(`${prefix}-SYN-${String(plots.length + 1).padStart(2, "0")}`);
  };

  const handleCreatePlot = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setSubmitting(true);
    try {
      const created = await api.createPlot(token, {
        plot_code: plotCode.trim(),
        taluka,
        latitude,
        longitude,
        plot_area_ha: Number(acresToHa(acres).toFixed(2)),
        irrigation_category: irrigation,
        insurance_indicator: insured ? 1 : 0,
        is_synthetic: true,
        ...(externalId.trim() ? { external_identifier: externalId.trim() } : {}),
      });
      setMsg({
        type: "success",
        text: `Farm ${created.taluka} (${created.plot_code}) registered! Click "Review Loan" in the table to assess risk & limit.`,
      });
      setConsentPlotId(created.id);
      onRefreshPlots();
    } catch (err) {
      setMsg({
        type: "error",
        text: err instanceof ApiError ? err.message : "Failed to register plot.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecordConsent = async (e: React.FormEvent) => {
    e.preventDefault();
    setConsentMsg(null);
    try {
      const rec = await api.recordConsent(token, {
        plot_id: consentPlotId,
        consent_status: consentStatus,
        notes: consentNotes,
      });
      setConsentMsg(`Consent '${rec.consent_status}' logged for plot #${rec.plot_id}.`);
      const updated = await api.listConsent(token, consentPlotId);
      setConsentHistory(updated);
    } catch (err) {
      setConsentMsg(err instanceof ApiError ? err.message : "Failed to record consent.");
    }
  };

  const enrichedPlots = useMemo(() => {
    return plots.map((p) => {
      const credit = calculateSuggestedLoanLimit({
        plotAreaHa: p.plot_area_ha,
        riskBand: p.latest_risk_band,
        irrigation: p.irrigation_category,
        insured: p.insurance_indicator === 1,
      });
      return { ...p, credit };
    });
  }, [plots]);

  const filtered = useMemo(() => {
    return enrichedPlots.filter((p) => {
      const matchesSearch =
        p.plot_code.toLowerCase().includes(search.toLowerCase()) ||
        p.taluka.toLowerCase().includes(search.toLowerCase());
      const matchesIrr = irrFilter === "all" || p.irrigation_category === irrFilter;
      const matchesBand = bandFilter === "all" || (p.latest_risk_band ?? "none") === bandFilter;
      return matchesSearch && matchesIrr && matchesBand;
    });
  }, [enrichedPlots, search, irrFilter, bandFilter]);

  const portfolioExposureInr = useMemo(
    () => enrichedPlots.reduce((sum, p) => sum + p.credit.limitInr, 0),
    [enrichedPlots]
  );
  const lowCount = plots.filter((p) => p.latest_risk_band === "low").length;
  const supportCount = plots.filter(
    (p) => p.latest_risk_band === "medium" || p.latest_risk_band === "high"
  ).length;
  const highCount = plots.filter((p) => p.latest_risk_band === "high").length;
  const medCount = plots.filter((p) => p.latest_risk_band === "medium").length;
  const insuredCount = plots.filter((p) => p.insurance_indicator === 1).length;
  const insuredPct = plots.length > 0 ? Math.round((insuredCount / plots.length) * 100) : 0;
  const totalAlerts = plots.reduce((sum, p) => sum + p.alert_count, 0);

  const bandSummary = useMemo(() => {
    const counts = { low: 0, medium: 0, high: 0, insufficient_data: 0 };
    for (const p of plots) {
      if (p.latest_risk_band && p.latest_risk_band in counts) {
        counts[p.latest_risk_band] += 1;
      }
    }
    return [
      { band: "Low Risk", count: counts.low, color: "#16a34a" },
      { band: "Moderate", count: counts.medium, color: "#d97706" },
      { band: "High Risk", count: counts.high, color: "#dc2626" },
      { band: "Pending", count: counts.insufficient_data, color: "#64748b" },
    ];
  }, [plots]);

  const apmcChartData = useMemo(() => {
    const byDate = new Map<string, { date: string; Anand?: number; Umreth?: number }>();
    for (const r of apmcRows) {
      const entry = byDate.get(r.date) ?? { date: r.date };
      if (r.market === "Anand") entry.Anand = r.modal_price;
      if (r.market === "Umreth") entry.Umreth = r.modal_price;
      byDate.set(r.date, entry);
    }
    return Array.from(byDate.values()).slice(-28);
  }, [apmcRows]);

  const previewLimit = calculateSuggestedLoanLimit({
    plotAreaHa: acresToHa(acres),
    riskBand: "low",
    irrigation,
    insured,
  });

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Financial &amp; Risk Overview Dashboard</h1>
          <p className="page-subtitle">
            Anand District Rabi Wheat Portfolio &bull; Credit exposure, risk pins on satellite imagery, and farmer support status.
          </p>
        </div>

        <button
          className={`btn ${showAddPanel ? "btn-secondary" : "btn-primary"}`}
          onClick={() => setShowAddPanel((prev) => !prev)}
        >
          {showAddPanel ? <X size={16} /> : <Plus size={16} />}
          {showAddPanel ? "Close Add Plot" : "+ Add Plot"}
        </button>
      </div>

      {/* 4 Big KPI Cards */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Total Portfolio Exposure</div>
          <div className="kpi-value" style={{ color: "var(--brand-emerald)" }}>
            {formatINRLakhs(portfolioExposureInr)}
          </div>
          <div className="kpi-meta">
            Suggested credit across {plots.length} registered farms
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">Plots at Low Risk (Green)</div>
          <div className="kpi-value" style={{ color: "#16a34a" }}>
            {lowCount}
          </div>
          <div className="kpi-meta">
            Healthy crop signal — ready for standard review
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">Need Support / Alert (Amber/Red)</div>
          <div className="kpi-value" style={{ color: highCount > 0 ? "var(--brand-red)" : "var(--brand-amber)" }}>
            {supportCount}
          </div>
          <div className="kpi-meta">
            {highCount} high &bull; {medCount} moderate &bull; {totalAlerts} active alerts
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">Insured Coverage (PMFBY)</div>
          <div className="kpi-value" style={{ color: "var(--brand-blue)" }}>
            {insuredPct}%
          </div>
          <div className="kpi-meta">
            {insuredCount} of {plots.length} plots covered by crop insurance
          </div>
        </div>
      </div>

      {/* Click-on-Map Add Plot & Consent Drawer */}
      {showAddPanel && (
        <div className="card" style={{ marginBottom: "20px", border: "1.5px solid #a7f3d0" }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "12px",
              marginBottom: "14px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <MapPin size={18} color="#0f6b4e" />
              <h3 className="card-title" style={{ margin: 0 }}>
                Register Farm on Satellite Map
              </h3>
            </div>
            <div style={{ display: "flex", gap: "8px" }}>
              <button
                type="button"
                className={`btn ${addSubTab === "plot" ? "btn-primary" : "btn-secondary"}`}
                style={{ padding: "6px 12px", fontSize: "12.5px" }}
                onClick={() => setAddSubTab("plot")}
              >
                <MapPin size={14} /> Farm &amp; Map Picker
              </button>
              <button
                type="button"
                className={`btn ${addSubTab === "consent" ? "btn-primary" : "btn-secondary"}`}
                style={{ padding: "6px 12px", fontSize: "12.5px" }}
                onClick={() => setAddSubTab("consent")}
              >
                <FileCheck2 size={14} /> Farmer Consent Log
              </button>
            </div>
          </div>

          {addSubTab === "plot" ? (
            <div className="grid-2">
              <div>
                <div style={{ fontSize: "13px", fontWeight: 600, marginBottom: "8px", color: "var(--text-secondary)" }}>
                  1. Click anywhere on the farm to drop a pin (auto-fills location)
                </div>
                <SatellitePlotPicker
                  latitude={latitude}
                  longitude={longitude}
                  acres={acres}
                  onChange={(lat, lng) => {
                    setLatitude(lat);
                    setLongitude(lng);
                  }}
                  height={300}
                />
                <div style={{ display: "flex", justifyContent: "space-between", marginTop: "8px", fontSize: "12px", color: "var(--text-muted)" }}>
                  <span>Pin placed at {latitude.toFixed(4)}°N, {longitude.toFixed(4)}°E</span>
                  <span>Est. Wheat Limit: <strong style={{ color: "var(--brand-emerald)" }}>{formatINR(previewLimit.limitInr)}</strong></span>
                </div>
              </div>

              <form onSubmit={handleCreatePlot} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                {msg && (
                  <div className={`banner ${msg.type === "success" ? "banner-success" : "banner-error"}`} style={{ marginBottom: 0 }}>
                    <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
                    <span>{msg.text}</span>
                  </div>
                )}

                <div className="form-grid">
                  <div className="field">
                    <label>Village / Taluka</label>
                    <select
                      className="select"
                      value={taluka}
                      onChange={(e) => handleTalukaChange(e.target.value)}
                    >
                      <option value="Anand">Anand</option>
                      <option value="Umreth">Umreth</option>
                      <option value="Petlad">Petlad</option>
                      <option value="Borsad">Borsad</option>
                      <option value="Sojitra">Sojitra</option>
                    </select>
                  </div>

                  <div className="field">
                    <label>Farm Size (Acres)</label>
                    <input
                      type="number"
                      step="0.25"
                      min="0.25"
                      max="50"
                      className="input"
                      value={acres}
                      onChange={(e) => setAcres(Number(e.target.value))}
                      required
                    />
                  </div>
                </div>

                <div className="form-grid">
                  <div className="field">
                    <label>Irrigation Source</label>
                    <select
                      className="select"
                      value={irrigation}
                      onChange={(e) => setIrrigation(e.target.value as IrrigationType)}
                    >
                      <option value="rainfed">Rainfed (Monsoon Dependent)</option>
                      <option value="tube_well">Tube Well</option>
                      <option value="canal">Canal Irrigated</option>
                    </select>
                  </div>

                  <div className="field">
                    <label>PMFBY Crop Insurance</label>
                    <div style={{ display: "flex", gap: "8px" }}>
                      <button
                        type="button"
                        className={`btn ${insured ? "btn-primary" : "btn-secondary"}`}
                        style={{ flex: 1, padding: "8px" }}
                        onClick={() => setInsured(true)}
                      >
                        Yes (Insured)
                      </button>
                      <button
                        type="button"
                        className={`btn ${!insured ? "btn-primary" : "btn-secondary"}`}
                        style={{ flex: 1, padding: "8px" }}
                        onClick={() => setInsured(false)}
                      >
                        No
                      </button>
                    </div>
                  </div>
                </div>

                <details className="sub-details">
                  <summary>Advanced Defaults (Plot Code, Crop, Coordinates)</summary>
                  <div className="form-grid" style={{ marginTop: "10px" }}>
                    <div className="field">
                      <label>Farmer / Plot Display Code</label>
                      <input
                        className="input mono"
                        value={plotCode}
                        onChange={(e) => setPlotCode(e.target.value)}
                        required
                      />
                    </div>
                    <div className="field">
                      <label>Target Crop</label>
                      <input className="input" value="Rabi Wheat" disabled />
                    </div>
                    <div className="field">
                      <label>Latitude (°N)</label>
                      <input
                        type="number"
                        step="0.0001"
                        className="input mono"
                        value={latitude}
                        onChange={(e) => setLatitude(Number(e.target.value))}
                      />
                    </div>
                    <div className="field">
                      <label>Longitude (°E)</label>
                      <input
                        type="number"
                        step="0.0001"
                        className="input mono"
                        value={longitude}
                        onChange={(e) => setLongitude(Number(e.target.value))}
                      />
                    </div>
                    <div className="field" style={{ gridColumn: "1 / -1" }}>
                      <label>Internal Farmer Reference ID (Blocked in Demo Mode)</label>
                      <input
                        className="input"
                        placeholder="Leave blank in demo mode"
                        value={externalId}
                        onChange={(e) => setExternalId(e.target.value)}
                      />
                    </div>
                  </div>
                </details>

                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  {submitting ? "Saving Farm..." : "Save Farm to Portfolio"}
                </button>
              </form>
            </div>
          ) : (
            <div className="grid-2">
              <form onSubmit={handleRecordConsent} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                {consentMsg && <div className="banner banner-success">{consentMsg}</div>}
                <div className="form-grid">
                  <div className="field">
                    <label>Select Farm</label>
                    <select
                      className="select"
                      value={consentPlotId}
                      onChange={(e) => setConsentPlotId(Number(e.target.value))}
                    >
                      {plots.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.plot_code} ({p.taluka})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>Consent Status</label>
                    <select
                      className="select"
                      value={consentStatus}
                      onChange={(e) => setConsentStatus(e.target.value as "granted" | "revoked" | "pending")}
                    >
                      <option value="granted">Granted</option>
                      <option value="pending">Pending</option>
                      <option value="revoked">Revoked</option>
                    </select>
                  </div>
                </div>
                <div className="field">
                  <label>Officer Notes</label>
                  <input
                    className="input"
                    value={consentNotes}
                    onChange={(e) => setConsentNotes(e.target.value)}
                  />
                </div>
                <button type="submit" className="btn btn-secondary">
                  Record Consent Event
                </button>
              </form>

              <div>
                <div style={{ fontSize: "12.5px", fontWeight: 600, marginBottom: "8px", color: "var(--text-secondary)" }}>
                  Recorded Consent History
                </div>
                {consentHistory.length === 0 ? (
                  <div style={{ fontSize: "12.5px", color: "var(--text-muted)" }}>
                    No consent records logged yet for this farm.
                  </div>
                ) : (
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Status</th>
                        <th>Scope</th>
                        <th>Timestamp</th>
                      </tr>
                    </thead>
                    <tbody>
                      {consentHistory.map((c) => (
                        <tr key={c.id}>
                          <td><span className="badge badge-info">{c.consent_status}</span></td>
                          <td style={{ fontSize: "12px" }}>{c.consent_scope}</td>
                          <td className="mono" style={{ fontSize: "11.5px" }}>{c.recorded_at.slice(0, 19)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Interactive Satellite Map right next to Portfolio Table */}
      <div className="portfolio-split" style={{ marginBottom: "20px" }}>
        <div className="card">
          <h3 className="card-title">
            <Sprout size={16} /> Satellite Map of Registered Farms
          </h3>
          <LeafletMap
            plots={filtered}
            mode="portfolio"
            onSelectPlot={(p) => onInspectPlot(p.id)}
            height={420}
          />
          <div style={{ marginTop: "10px", fontSize: "12px", color: "var(--text-muted)", display: "flex", gap: "14px", flexWrap: "wrap" }}>
            <span><strong style={{ color: "#16a34a" }}>● Green:</strong> Low Risk</span>
            <span><strong style={{ color: "#d97706" }}>● Amber:</strong> Moderate (Needs Support)</span>
            <span><strong style={{ color: "#dc2626" }}>● Red:</strong> High Risk (Priority)</span>
            <span>Click any farm pin to open Loan Decision.</span>
          </div>
        </div>

        <div className="card" style={{ display: "flex", flexDirection: "column" }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "10px",
              marginBottom: "12px",
            }}
          >
            <h3 className="card-title" style={{ margin: 0 }}>Registered Plots ({filtered.length})</h3>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <div style={{ position: "relative" }}>
                <Search
                  size={14}
                  style={{ position: "absolute", left: 9, top: 10, color: "var(--text-muted)" }}
                />
                <input
                  className="input"
                  placeholder="Search village or code..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  style={{ paddingLeft: "28px", width: "170px", paddingTop: "7px", paddingBottom: "7px" }}
                />
              </div>
              <select
                className="select"
                value={irrFilter}
                onChange={(e) => setIrrFilter(e.target.value)}
                style={{ width: "130px", paddingTop: "7px", paddingBottom: "7px" }}
              >
                <option value="all">All Irrigation</option>
                <option value="rainfed">Rainfed</option>
                <option value="tube_well">Tube Well</option>
                <option value="canal">Canal</option>
              </select>
              <select
                className="select"
                value={bandFilter}
                onChange={(e) => setBandFilter(e.target.value)}
                style={{ width: "130px", paddingTop: "7px", paddingBottom: "7px" }}
              >
                <option value="all">All Risk</option>
                <option value="low">Low Risk</option>
                <option value="medium">Moderate</option>
                <option value="high">High Risk</option>
              </select>
            </div>
          </div>

          <div className="table-wrap" style={{ maxHeight: "410px", overflowY: "auto" }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Village / Farm</th>
                  <th>Acres</th>
                  <th>Irrigation</th>
                  <th>PMFBY</th>
                  <th>Risk</th>
                  <th>Suggested Limit</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((p) => {
                  const riskDisp = getRiskDisplay(p.latest_risk_band);
                  return (
                    <tr key={p.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{p.taluka}</div>
                        <div className="mono" style={{ fontSize: "11px", color: "var(--text-muted)" }}>
                          {p.plot_code}
                        </div>
                      </td>
                      <td>{haToAcres(p.plot_area_ha).toFixed(1)} ac</td>
                      <td>{formatIrrigationLabel(p.irrigation_category)}</td>
                      <td>
                        <span className={`badge ${p.insurance_indicator ? "badge-low" : "badge-neutral"}`}>
                          {p.insurance_indicator ? "Insured" : "No"}
                        </span>
                      </td>
                      <td>
                        <span className={`badge ${riskDisp.badgeClass}`}>
                          {riskDisp.shortLabel}
                        </span>
                      </td>
                      <td style={{ fontWeight: 700, color: "var(--brand-emerald)" }}>
                        {formatINR(p.credit.limitInr)}
                      </td>
                      <td>
                        <button
                          className="btn btn-secondary"
                          style={{ padding: "5px 10px", fontSize: "12px" }}
                          onClick={() => onInspectPlot(p.id)}
                        >
                          Review
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Market & District Context Row (preserved from original portfolio) */}
      <div className="grid-3">
        <div className="card">
          <h3 className="card-title">Portfolio Risk Breakdown</h3>
          <div style={{ height: 200 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={bandSummary} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5ece8" />
                <XAxis dataKey="band" tick={{ fontSize: 11.5 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11.5 }} />
                <Tooltip />
                <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                  {bandSummary.map((entry) => (
                    <Cell key={entry.band} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card">
          <h3 className="card-title">Mandi Wheat Prices (₹/Quintal)</h3>
          <div style={{ height: 200 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={apmcChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5ece8" />
                <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                <YAxis domain={["auto", "auto"]} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Line type="monotone" dataKey="Anand" stroke="#0f6b4e" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="Umreth" stroke="#2563eb" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card">
          <h3 className="card-title">District Wheat Yield History</h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Season</th>
                  <th>Yield (kg/ha)</th>
                </tr>
              </thead>
              <tbody>
                {yieldRows.map((y) => (
                  <tr key={y.season}>
                    <td className="mono">{y.season}</td>
                    <td className="mono" style={{ fontWeight: 600 }}>{y.yield_kg_ha}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Collapsed Technical & Compliance Info */}
      <TechnicalExpander>
        <div className="grid-2">
          <div>
            <strong>Credit Heuristic &amp; Guardrails</strong>
            <ul style={{ margin: "6px 0 0", paddingLeft: "18px", lineHeight: 1.6 }}>
              <li>
                <strong>Suggested Credit Limit:</strong> Based on ₹25,000/acre Rabi wheat scale of finance
                adjusted by risk band (Low 100%, Moderate 75%, High 50%), irrigation access (+10%), and PMFBY coverage (+5% / -5%).
              </li>
              <li>
                <strong>ALLOW_REAL_DATA=false:</strong> Backend Pydantic validation blocks real farmer PII
                (`is_synthetic=false`, `external_identifier`, Aadhaar/PAN/KCC codes).
              </li>
            </ul>
          </div>
          <div>
            <strong>Model &amp; Sample Data Scope</strong>
            <ul style={{ margin: "6px 0 0", paddingLeft: "18px", lineHeight: 1.6 }}>
              <li>
                <strong>Scoring Engine:</strong> Deterministic <code>satbhoomi-rules-v2.0-relative-20261114</code>{" "}
                with heuristic encodings (<code>10 / 45 / 85</code>), not calibrated default probabilities.
              </li>
              <li>
                <strong>Context Datasets:</strong> Synthetic Anand/Umreth APMC prices (<code>app/data/apmc_prices.csv</code>)
                and aggregate district yields (<code>app/data/district_yield.csv</code>) are for context only.
              </li>
            </ul>
          </div>
        </div>
      </TechnicalExpander>
    </div>
  );
}
