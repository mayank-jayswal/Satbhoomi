import { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  BellRing,
  CheckSquare,
  Download,
  FileText,
  HeartHandshake,
  Printer,
  RefreshCw,
  Square,
} from "lucide-react";
import { api, ApiError } from "../api/client";
import type {
  AlertRecord,
  AssessmentResponse,
  PlotPortfolioSummary,
  RoleType,
} from "../types";
import { GovernanceView } from "./GovernanceView";
import { LeafletMap } from "./LeafletMap";
import { TechnicalExpander } from "./TechnicalExpander";

const SEASONS = ["ALL", "2020-21", "2021-22", "2022-23", "2023-24", "2024-25"];
const REPORT_SEASONS = ["2020-21", "2021-22", "2022-23", "2023-24", "2024-25"];
const CHECKLIST_KEY = "satbhoomi_outreach_done_v1";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function loadCheckedMap(): Record<number, boolean> {
  try {
    const raw = localStorage.getItem(CHECKLIST_KEY);
    return raw ? (JSON.parse(raw) as Record<number, boolean>) : {};
  } catch {
    return {};
  }
}

interface AlertsReliefPageProps {
  token: string;
  currentRole: RoleType;
  plots: PlotPortfolioSummary[];
  initialPlotId?: number | null;
  onReplayed: () => void;
}

export function AlertsReliefPage({
  token,
  currentRole,
  plots,
  initialPlotId,
  onReplayed,
}: AlertsReliefPageProps) {
  const [seasonFilter, setSeasonFilter] = useState<string>("ALL");
  const [typeFilter, setTypeFilter] = useState<string>("all_stress");
  const [sevFilter, setSevFilter] = useState<string>("all");
  const [alerts, setAlerts] = useState<AlertRecord[]>([]);
  const [running, setRunning] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Supportive checklist state
  const [checkedOutreach, setCheckedOutreach] = useState<Record<number, boolean>>(() =>
    loadCheckedMap()
  );

  // 1-Click RBI 33% Relief Report state
  const [reportPlotId, setReportPlotId] = useState<number>(initialPlotId ?? plots[0]?.id ?? 1);
  const [reportSeason, setReportSeason] = useState<string>("2024-25");
  const [reportAssessment, setReportAssessment] = useState<AssessmentResponse | null>(null);
  const [reportAlerts, setReportAlerts] = useState<AlertRecord[]>([]);
  const [showReportPreview, setShowReportPreview] = useState<boolean>(true);

  useEffect(() => {
    if (initialPlotId) setReportPlotId(initialPlotId);
  }, [initialPlotId]);

  useEffect(() => {
    if (plots.length > 0 && !plots.some((p) => p.id === reportPlotId)) {
      setReportPlotId(plots[0].id);
    }
  }, [plots, reportPlotId]);

  const loadAlerts = async (seasonVal: string) => {
    try {
      const list = await api.listAlerts(
        token,
        seasonVal === "ALL" ? undefined : seasonVal
      );
      setAlerts(list);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load alerts.");
    }
  };

  useEffect(() => {
    loadAlerts(seasonFilter);
  }, [token, seasonFilter]);

  useEffect(() => {
    if (!reportPlotId) return;
    api
      .listAssessments(token, reportPlotId, reportSeason)
      .then((list) => setReportAssessment(list.find((a) => !a.is_what_if) ?? null))
      .catch(() => setReportAssessment(null));
    api
      .listAlerts(token, reportSeason, reportPlotId)
      .then((list) => setReportAlerts(list.filter((a) => a.alert_type !== "data_gap")))
      .catch(() => setReportAlerts([]));
  }, [token, reportPlotId, reportSeason]);

  const handleRunReplay = async () => {
    setError(null);
    setBanner(null);
    setRunning(true);
    try {
      const summary = await api.runRakshaReplay(token, {
        season: seasonFilter === "ALL" ? undefined : seasonFilter,
        replace_existing: true,
      });
      const cropCnt = summary.counts_by_type.crop_health ?? 0;
      const rainCnt = summary.counts_by_type.rainfall_deficit ?? 0;
      const priceCnt = summary.counts_by_type.market_price ?? 0;
      setBanner(
        `Alert check updated across ${summary.plots_evaluated} farms: ` +
          `${cropCnt} crop stress, ${rainCnt} rainfall deficit, and ${priceCnt} market price alerts.`
      );
      setAlerts(summary.alerts);
      onReplayed();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Alert check failed.");
    } finally {
      setRunning(false);
    }
  };

  const toggleOutreach = (id: number) => {
    setCheckedOutreach((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try {
        localStorage.setItem(CHECKLIST_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota
      }
      return next;
    });
  };

  const stressAlerts = useMemo(
    () => alerts.filter((a) => a.alert_type !== "data_gap"),
    [alerts]
  );

  const highAlertCount = stressAlerts.filter((a) => a.severity === "high").length;
  const medAlertCount = stressAlerts.filter((a) => a.severity === "medium").length;
  const plotsWithStress = new Set(stressAlerts.map((a) => a.plot_id));
  const clearPlotsCount = Math.max(0, plots.length - plotsWithStress.size);
  const completedCount = stressAlerts.filter((a) => checkedOutreach[a.id]).length;

  const chartData = useMemo(() => {
    const counts: Record<string, number> = {
      crop_health: 0,
      rainfall_deficit: 0,
      market_price: 0,
      data_gap: 0,
    };
    for (const a of alerts) {
      counts[a.alert_type] = (counts[a.alert_type] ?? 0) + 1;
    }
    return [
      { type: "Crop Health", count: counts.crop_health },
      { type: "Rainfall Deficit", count: counts.rainfall_deficit },
      { type: "Market Price", count: counts.market_price },
      { type: "Data Gap", count: counts.data_gap },
    ];
  }, [alerts]);

  const displayedAlerts = useMemo(() => {
    return alerts.filter((a) => {
      const typeOk =
        typeFilter === "all_stress"
          ? a.alert_type !== "data_gap"
          : typeFilter === "everything"
          ? true
          : a.alert_type === typeFilter;
      const sevOk = sevFilter === "all" || a.severity === sevFilter;
      return typeOk && sevOk;
    });
  }, [alerts, typeFilter, sevFilter]);

  const playbookAlerts = useMemo(() => {
    return stressAlerts.filter((a) => {
      const tOk =
        typeFilter === "all_stress" || typeFilter === "everything" || typeFilter === "data_gap"
          ? true
          : a.alert_type === typeFilter;
      const sOk = sevFilter === "all" || a.severity === sevFilter;
      return tOk && sOk;
    });
  }, [stressAlerts, typeFilter, sevFilter]);

  // Relief Report HTML
  const selectedReportPlot = plots.find((p) => p.id === reportPlotId) ?? plots[0];
  const reportHtml = useMemo(() => {
    if (!selectedReportPlot) return "";
    const reasonsHtml = (
      reportAssessment?.reasons ?? ["No seasonal assessment run yet for this farm."]
    )
      .map((r) => `<li>${escapeHtml(r)}</li>`)
      .join("");
    const alertRows =
      reportAlerts.length > 0
        ? reportAlerts
            .map(
              (a) =>
                `<tr><td>${escapeHtml(a.checkpoint_date)}</td><td>${escapeHtml(a.alert_type.replace("_", " "))}</td><td>${escapeHtml(a.severity)}</td><td>${escapeHtml(a.reason)}</td><td>${escapeHtml(a.suggested_action)}</td></tr>`
            )
            .join("")
        : `<tr><td colspan="5">No active crop stress alerts recorded for this plot-season.</td></tr>`;

    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>SatBhoomi Relief Context Report — ${escapeHtml(selectedReportPlot.plot_code)} (${escapeHtml(reportSeason)})</title>
<style>
  body { font-family: Arial, sans-serif; margin: 24px; color: #10241d; line-height: 1.5; }
  h1, h2 { color: #0b3b2e; }
  .banner { background: #fffbeb; border-left: 4px solid #d97706; padding: 12px 14px; margin: 14px 0; font-size: 13px; }
  .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin: 14px 0; }
  .box { border: 1px solid #d1d5db; border-radius: 6px; padding: 10px; background: #f9fafb; }
  table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 13px; }
  th, td { border: 1px solid #d1d5db; padding: 8px; text-align: left; vertical-align: top; }
  th { background: #e5e7eb; }
  @media print { body { margin: 10mm; } }
</style>
</head>
<body>
  <h1>SatBhoomi Score + Raksha — Officer Relief Context Brief</h1>
  <p><strong>District:</strong> Anand, Gujarat | <strong>Crop:</strong> Rabi Wheat | <strong>Season:</strong> ${escapeHtml(reportSeason)}</p>
  <div class="banner">
    <strong>RBI 33% Crop-Loss Threshold Context Notice:</strong> Official RBI natural-calamity relief
    frameworks reference a <strong>33% crop-loss threshold</strong>. That threshold is cited here
    <strong>strictly as regulatory background</strong> and is <strong>NOT</strong> a crop-loss determination,
    yield audit, or automated credit restructuring/approval/rejection decision.
  </div>
  <div class="grid">
    <div class="box"><strong>Plot Code</strong><br/>${escapeHtml(selectedReportPlot.plot_code)}</div>
    <div class="box"><strong>Taluka / Irrigation</strong><br/>${escapeHtml(selectedReportPlot.taluka)} / ${escapeHtml(selectedReportPlot.irrigation_category)}</div>
    <div class="box"><strong>Location / Area</strong><br/>${selectedReportPlot.latitude.toFixed(4)}°N, ${selectedReportPlot.longitude.toFixed(4)}°E (${selectedReportPlot.plot_area_ha} ha)</div>
  </div>
  <h2>Crop &amp; Credit Risk Summary</h2>
  <p><strong>Risk Level:</strong> ${escapeHtml((reportAssessment?.risk_band ?? "not_assessed").toUpperCase())} | <strong>Indicator Score:</strong> ${reportAssessment?.score ?? "N/A"}</p>
  <ul>${reasonsHtml}</ul>
  <h2>Crop Alerts &amp; Supportive Actions</h2>
  <table>
    <thead><tr><th>Date</th><th>Type</th><th>Severity</th><th>Reason</th><th>Supportive Action</th></tr></thead>
    <tbody>${alertRows}</tbody>
  </table>
</body>
</html>`;
  }, [selectedReportPlot, reportSeason, reportAssessment, reportAlerts]);

  const handleDownloadReport = () => {
    if (!selectedReportPlot) return;
    const blob = new Blob([reportHtml], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `satbhoomi_relief_${selectedReportPlot.plot_code}_${reportSeason}.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePrintReport = () => {
    const win = window.open("", "_blank");
    if (!win) return;
    win.document.write(reportHtml);
    win.document.close();
    win.focus();
    win.print();
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Crop Alerts &amp; Relief</h1>
          <p className="page-subtitle">
            Traffic-light crop stress alerts, supportive farmer outreach checklist, and 1-click RBI 33% relief briefing.
          </p>
        </div>

        <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
          <select
            className="select"
            value={seasonFilter}
            onChange={(e) => setSeasonFilter(e.target.value)}
            style={{ width: "160px" }}
          >
            {SEASONS.map((s) => (
              <option key={s} value={s}>
                {s === "ALL" ? "All 5 Seasons" : s}
              </option>
            ))}
          </select>
          <button className="btn btn-primary" onClick={handleRunReplay} disabled={running}>
            <RefreshCw size={15} /> {running ? "Checking..." : "Refresh Crop Alerts"}
          </button>
        </div>
      </div>

      {banner && <div className="banner banner-success">{banner}</div>}
      {error && <div className="banner banner-error">{error}</div>}

      {/* Traffic-Light KPI Strip */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Red — High Priority Alerts</div>
          <div className="kpi-value" style={{ color: "var(--brand-red)" }}>{highAlertCount}</div>
          <div className="kpi-meta">Immediate supportive field visit / PMFBY check</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Amber — Moderate Watch</div>
          <div className="kpi-value" style={{ color: "var(--brand-amber)" }}>{medAlertCount}</div>
          <div className="kpi-meta">Irrigation or mandi price advisory outreach</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Green — Clear Farms</div>
          <div className="kpi-value" style={{ color: "#16a34a" }}>{clearPlotsCount}</div>
          <div className="kpi-meta">No active stress signals in selected season(s)</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Outreach Checklist Progress</div>
          <div className="kpi-value" style={{ color: "var(--brand-emerald)" }}>
            {completedCount}/{stressAlerts.length}
          </div>
          <div className="kpi-meta">Supportive officer actions marked complete</div>
        </div>
      </div>

      {/* Satellite Alert Map + Breakdown Chart */}
      <div className="grid-2" style={{ marginBottom: "20px" }}>
        <div className="card">
          <h3 className="card-title"><BellRing size={16} /> Satellite Alert Map</h3>
          <LeafletMap
            plots={plots}
            alerts={alerts}
            mode="alerts"
            onSelectPlot={(p) => setReportPlotId(p.id)}
            height={300}
          />
          <div style={{ fontSize: "12px", color: "var(--text-muted)", marginTop: "8px", display: "flex", gap: "12px", flexWrap: "wrap" }}>
            <span><strong style={{ color: "#dc2626" }}>● Red:</strong> High Alert</span>
            <span><strong style={{ color: "#d97706" }}>● Amber:</strong> Moderate</span>
            <span><strong style={{ color: "#16a34a" }}>● Green:</strong> Clear</span>
          </div>
        </div>

        <div className="card">
          <h3 className="card-title">Alerts by Signal Type</h3>
          <div style={{ height: 280 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5ece8" />
                <XAxis dataKey="type" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="count" fill="#0f6b4e" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Supportive Action Checklist (Alert Playbook) */}
      <div className="card" style={{ marginBottom: "20px" }}>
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
          <div>
            <h3 className="card-title" style={{ margin: 0 }}>
              <HeartHandshake size={16} /> Supportive Action Checklist (Never Punitive)
            </h3>
            <div style={{ fontSize: "12.5px", color: "var(--text-muted)", marginTop: "2px" }}>
              Field visits, irrigation checks, PMFBY insurance assistance, and mandi price guidance.
            </div>
          </div>

          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
            <select
              className="select"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              style={{ width: "200px" }}
            >
              <option value="all_stress">Active Stress Alerts ({stressAlerts.length})</option>
              <option value="crop_health">Crop Health Only</option>
              <option value="rainfall_deficit">Rainfall Deficit Only</option>
              <option value="market_price">Market Price Only</option>
              <option value="data_gap">Data Gaps Only</option>
              <option value="everything">All Records (incl. Gaps)</option>
            </select>
            <select
              className="select"
              value={sevFilter}
              onChange={(e) => setSevFilter(e.target.value)}
              style={{ width: "150px" }}
            >
              <option value="all">All Severities</option>
              <option value="high">Red (High)</option>
              <option value="medium">Amber (Medium)</option>
              <option value="low">Low</option>
            </select>
          </div>
        </div>

        {playbookAlerts.length === 0 ? (
          <div style={{ color: "var(--text-muted)", fontSize: "13.5px", padding: "12px 0" }}>
            No supportive outreach alerts match the selected filters.
          </div>
        ) : (
          <div className="grid-2" style={{ maxHeight: "480px", overflowY: "auto", paddingRight: "4px" }}>
            {playbookAlerts.slice(0, 60).map((a) => {
              const isDone = Boolean(checkedOutreach[a.id]);
              return (
                <div
                  key={a.id}
                  style={{
                    border: "1px solid var(--border-subtle)",
                    borderRadius: "10px",
                    padding: "14px",
                    background: isDone ? "#f8faf9" : "#ffffff",
                    opacity: isDone ? 0.85 : 1,
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <span style={{ fontWeight: 700 }}>{a.taluka ?? "Anand"}</span>
                      <span className="mono" style={{ fontSize: "12px", color: "var(--text-muted)" }}>
                        {a.plot_code ?? `#${a.plot_id}`} &bull; {a.season} &bull; {a.checkpoint_date}
                      </span>
                    </div>
                    <span className={`badge badge-${a.severity}`}>{a.severity}</span>
                  </div>

                  <div style={{ fontSize: "13px", color: "var(--text-secondary)", marginBottom: "10px" }}>
                    <strong>{a.alert_type.replace("_", " ")}:</strong> {a.reason}
                  </div>

                  <div
                    style={{
                      background: "#ecfdf5",
                      border: "1px solid #a7f3d0",
                      borderRadius: "8px",
                      padding: "9px 11px",
                      fontSize: "12.5px",
                      color: "#065f46",
                      marginBottom: "10px",
                    }}
                  >
                    <strong>Supportive Action:</strong> {a.suggested_action}
                  </div>

                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ padding: "5px 10px", fontSize: "12px", width: "100%", justifyContent: "flex-start" }}
                    onClick={() => toggleOutreach(a.id)}
                  >
                    {isDone ? (
                      <CheckSquare size={15} color="#16a34a" />
                    ) : (
                      <Square size={15} color="#6c7d76" />
                    )}
                    <span>{isDone ? "Outreach completed" : "Mark farmer outreach completed"}</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Traffic-Light Alert Feed Table */}
      <div className="card" style={{ marginBottom: "20px" }}>
        <h3 className="card-title">Alert Log ({displayedAlerts.length} records)</h3>
        <div className="table-wrap" style={{ maxHeight: "320px", overflowY: "auto" }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Farm</th>
                <th>Season</th>
                <th>Date</th>
                <th>Signal</th>
                <th>Severity</th>
                <th>Plain-English Reason</th>
              </tr>
            </thead>
            <tbody>
              {displayedAlerts.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: "center", padding: "20px", color: "var(--text-muted)" }}>
                    No alerts match the current filter.
                  </td>
                </tr>
              ) : (
                displayedAlerts.slice(0, 200).map((a) => (
                  <tr key={a.id}>
                    <td className="mono" style={{ fontWeight: 600 }}>{a.plot_code ?? `#${a.plot_id}`}</td>
                    <td className="mono">{a.season}</td>
                    <td className="mono">{a.checkpoint_date}</td>
                    <td>{a.alert_type.replace("_", " ")}</td>
                    <td>
                      <span className={`badge badge-${a.severity}`}>{a.severity}</span>
                    </td>
                    <td style={{ fontSize: "12.5px" }}>{a.reason}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 1-Click RBI 33% Relief Report */}
      <div className="card">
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
          <div>
            <h3 className="card-title" style={{ margin: 0 }}>
              <FileText size={16} /> 1-Click RBI 33% Relief Report
            </h3>
            <div style={{ fontSize: "12.5px", color: "var(--text-muted)", marginTop: "2px" }}>
              Print-ready officer briefing for crop-loss relief support (references RBI 33% guideline).
            </div>
          </div>

          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <select
              className="select"
              value={reportPlotId}
              onChange={(e) => setReportPlotId(Number(e.target.value))}
              style={{ width: "210px" }}
            >
              {plots.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.plot_code} ({p.taluka})
                </option>
              ))}
            </select>
            <select
              className="select"
              value={reportSeason}
              onChange={(e) => setReportSeason(e.target.value)}
              style={{ width: "120px" }}
            >
              {REPORT_SEASONS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setShowReportPreview((v) => !v)}
            >
              {showReportPreview ? "Hide Preview" : "Preview Report"}
            </button>
            <button type="button" className="btn btn-secondary" onClick={handleDownloadReport}>
              <Download size={15} /> Download HTML
            </button>
            <button type="button" className="btn btn-primary" onClick={handlePrintReport}>
              <Printer size={15} /> 1-Click Print Relief Report
            </button>
          </div>
        </div>

        {showReportPreview && (
          <div style={{ border: "1px solid var(--border-subtle)", borderRadius: "8px", overflow: "hidden" }}>
            <iframe
              title="RBI 33% Relief Report Preview"
              srcDoc={reportHtml}
              style={{ width: "100%", height: "460px", border: "none" }}
            />
          </div>
        )}
      </div>

      {/* Collapsed Technical & Compliance Info (includes Audit Ledger & Governance!) */}
      <TechnicalExpander title="Technical, Audit Ledger & Compliance Info">
        <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          <div className="banner banner-info" style={{ marginBottom: 0 }}>
            <div>
              <strong>Checkpoint Engine &amp; Regulatory Context:</strong> Alerts evaluate{" "}
              <code>December 15</code>, <code>January 15</code>, and <code>January 31</code> checkpoints
              (NDVI decline &ge; 15%, rainfall deficit &ge; 30%, APMC modal price drop &ge; 20%, plus{" "}
              <code>data_gap</code> notices). The RBI 33% natural-calamity crop-loss threshold is cited strictly
              as regulatory background and never emits automated loan decisions.
            </div>
          </div>

          <GovernanceView token={token} currentRole={currentRole} />
        </div>
      </TechnicalExpander>
    </div>
  );
}
