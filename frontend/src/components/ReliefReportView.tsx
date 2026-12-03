import { useEffect, useMemo, useState } from "react";
import { Download, Printer } from "lucide-react";
import { api } from "../api/client";
import type { AlertRecord, AssessmentResponse, PlotPortfolioSummary } from "../types";

const SEASONS = ["2020-21", "2021-22", "2022-23", "2023-24", "2024-25"];

interface ReliefReportViewProps {
  token: string;
  plots: PlotPortfolioSummary[];
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function ReliefReportView({ token, plots }: ReliefReportViewProps) {
  const [plotId, setPlotId] = useState<number>(plots[0]?.id ?? 1);
  const [season, setSeason] = useState<string>("2024-25");
  const [assessment, setAssessment] = useState<AssessmentResponse | null>(null);
  const [alerts, setAlerts] = useState<AlertRecord[]>([]);

  const selectedPlot = plots.find((p) => p.id === plotId) ?? plots[0];

  useEffect(() => {
    if (!plotId) return;
    api
      .listAssessments(token, plotId, season)
      .then((list) => setAssessment(list.find((a) => !a.is_what_if) ?? null))
      .catch(() => setAssessment(null));
    api
      .listAlerts(token, season, plotId)
      .then((list) => setAlerts(list.filter((a) => a.alert_type !== "data_gap")))
      .catch(() => setAlerts([]));
  }, [token, plotId, season]);

  const reportHtml = useMemo(() => {
    if (!selectedPlot) return "";
    const reasonsHtml = (assessment?.reasons ?? ["No baseline assessment run yet for this season."])
      .map((r) => `<li>${escapeHtml(r)}</li>`)
      .join("");
    const alertRows =
      alerts.length > 0
        ? alerts
            .map(
              (a) =>
                `<tr><td>${escapeHtml(a.checkpoint_date)}</td><td>${escapeHtml(a.alert_type)}</td><td>${escapeHtml(a.severity)}</td><td>${escapeHtml(a.reason)}</td><td>${escapeHtml(a.suggested_action)}</td></tr>`
            )
            .join("")
        : `<tr><td colspan="5">No active Raksha stress alerts recorded for this plot-season.</td></tr>`;

    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>SatBhoomi Relief Context Report — ${escapeHtml(selectedPlot.plot_code)} (${escapeHtml(season)})</title>
<style>
  body { font-family: Arial, sans-serif; margin: 26px; color: #10241d; line-height: 1.5; }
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
  <p><strong>District:</strong> Anand, Gujarat | <strong>Crop:</strong> Rabi Wheat | <strong>Season:</strong> ${escapeHtml(season)}</p>
  <div class="banner">
    <strong>RBI 33% Crop-Loss Threshold Context Notice:</strong> Official RBI natural-calamity relief
    frameworks reference a <strong>33% crop-loss threshold</strong>. That threshold is cited here
    <strong>strictly as regulatory background</strong> and is <strong>NOT</strong> a crop-loss determination,
    yield audit, or automated credit restructuring/approval/rejection decision. Satellite NDVI declines measure
    vegetation proxy signals only.
  </div>
  <div class="grid">
    <div class="box"><strong>Plot Code (Synthetic)</strong><br/>${escapeHtml(selectedPlot.plot_code)}</div>
    <div class="box"><strong>Taluka / Irrigation</strong><br/>${escapeHtml(selectedPlot.taluka)} / ${escapeHtml(selectedPlot.irrigation_category)}</div>
    <div class="box"><strong>Coordinates / Area</strong><br/>${selectedPlot.latitude.toFixed(4)}°N, ${selectedPlot.longitude.toFixed(4)}°E (${selectedPlot.plot_area_ha} ha)</div>
  </div>
  <h2>SatBhoomi Score v2.0 Summary</h2>
  <p><strong>Risk Band:</strong> ${escapeHtml((assessment?.risk_band ?? "not_assessed").toUpperCase())} | <strong>Heuristic Score:</strong> ${assessment?.score ?? "N/A"} <em>(not a calibrated probability)</em></p>
  <ul>${reasonsHtml}</ul>
  <h2>Raksha Checkpoint Alerts</h2>
  <table>
    <thead><tr><th>Checkpoint</th><th>Type</th><th>Severity</th><th>Reason</th><th>Supportive Action</th></tr></thead>
    <tbody>${alertRows}</tbody>
  </table>
</body>
</html>`;
  }, [selectedPlot, season, assessment, alerts]);

  const handleDownload = () => {
    if (!selectedPlot) return;
    const blob = new Blob([reportHtml], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `satbhoomi_relief_${selectedPlot.plot_code}_${season}.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePrint = () => {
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
          <h1 className="page-title">Relief Report View (Printable HTML)</h1>
          <p className="page-subtitle">
            Generates a print-ready officer briefing referencing the RBI 33% crop-loss threshold strictly as context.
          </p>
        </div>

        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
          <select
            className="select"
            value={plotId}
            onChange={(e) => setPlotId(Number(e.target.value))}
            style={{ width: "220px" }}
          >
            {plots.map((p) => (
              <option key={p.id} value={p.id}>{p.plot_code} ({p.taluka})</option>
            ))}
          </select>
          <select
            className="select"
            value={season}
            onChange={(e) => setSeason(e.target.value)}
            style={{ width: "130px" }}
          >
            {SEASONS.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <button className="btn btn-secondary" onClick={handleDownload}>
            <Download size={15} /> Download HTML
          </button>
          <button className="btn btn-primary" onClick={handlePrint}>
            <Printer size={15} /> Print Report
          </button>
        </div>
      </div>

      <div className="card" style={{ padding: 0, overflow: "hidden" }}>
        <iframe
          title="Relief Report Preview"
          srcDoc={reportHtml}
          style={{ width: "100%", height: "620px", border: "none" }}
        />
      </div>
    </div>
  );
}
