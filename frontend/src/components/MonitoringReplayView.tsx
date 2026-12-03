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
import { BellRing, RefreshCw } from "lucide-react";
import { api, ApiError } from "../api/client";
import type { AlertRecord, PlotPortfolioSummary } from "../types";
import { LeafletMap } from "./LeafletMap";

const SEASONS = ["ALL", "2020-21", "2021-22", "2022-23", "2023-24", "2024-25"];

interface MonitoringReplayViewProps {
  token: string;
  plots: PlotPortfolioSummary[];
  onReplayed: () => void;
}

export function MonitoringReplayView({
  token,
  plots,
  onReplayed,
}: MonitoringReplayViewProps) {
  const [seasonFilter, setSeasonFilter] = useState<string>("ALL");
  const [typeFilter, setTypeFilter] = useState<string>("all_stress");
  const [alerts, setAlerts] = useState<AlertRecord[]>([]);
  const [running, setRunning] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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
      const gapCnt = summary.counts_by_type.data_gap ?? 0;
      setBanner(
        `Replay completed across ${summary.plots_evaluated} plots (${summary.seasons_evaluated.join(", ")}): ` +
          `${cropCnt} crop-health, ${rainCnt} rainfall-deficit, ${priceCnt} market-price alerts, and ${gapCnt} data-gap notices.`
      );
      setAlerts(summary.alerts);
      onReplayed();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Replay failed.");
    } finally {
      setRunning(false);
    }
  };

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
      if (typeFilter === "all_stress") return a.alert_type !== "data_gap";
      if (typeFilter === "everything") return true;
      return a.alert_type === typeFilter;
    });
  }, [alerts, typeFilter]);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Raksha Monitoring &amp; Checkpoint Replay</h1>
          <p className="page-subtitle">
            Historical &amp; in-season checkpoint engine evaluated at December 15, January 15, and January 31.
          </p>
        </div>

        <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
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
            <RefreshCw size={15} /> {running ? "Replaying..." : "Run Raksha Replay"}
          </button>
        </div>
      </div>

      {banner && <div className="banner banner-success">{banner}</div>}
      {error && <div className="banner banner-error">{error}</div>}

      <div className="grid-2" style={{ marginBottom: "20px" }}>
        <div className="card">
          <h3 className="card-title"><BellRing size={16} /> Anand Spatial Alert Map</h3>
          <LeafletMap plots={plots} alerts={alerts} mode="alerts" height={310} />
          <div style={{ fontSize: "12px", color: "var(--text-muted)", marginTop: "8px" }}>
            Red = High severity alert, Amber = Medium, Blue = Low, Green = No active stress alerts.
          </div>
        </div>

        <div className="card">
          <h3 className="card-title">Checkpoint Alert Counts by Type</h3>
          <div style={{ height: 290 }}>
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

      <div className="card">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: "14px",
            gap: "12px",
          }}
        >
          <h3 className="card-title" style={{ margin: 0 }}>
            Checkpoint Alert Feed ({displayedAlerts.length} records)
          </h3>
          <select
            className="select"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            style={{ width: "210px" }}
          >
            <option value="all_stress">Active Stress Alerts Only</option>
            <option value="crop_health">Crop Health Only</option>
            <option value="rainfall_deficit">Rainfall Deficit Only</option>
            <option value="market_price">Market Price Only</option>
            <option value="data_gap">Data Gaps Only</option>
            <option value="everything">All Records (incl. Gaps)</option>
          </select>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Plot</th>
                <th>Season</th>
                <th>Checkpoint</th>
                <th>Alert Type</th>
                <th>Severity</th>
                <th>Reason</th>
              </tr>
            </thead>
            <tbody>
              {displayedAlerts.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: "center", padding: "24px", color: "var(--text-muted)" }}>
                    {alerts.length > 0
                      ? `No active stress alerts for ${seasonFilter === "ALL" ? "selected seasons" : seasonFilter} (${alerts.length} data-gap baseline notice(s) exist — switch filter to "All Records (incl. Gaps)" to view them).`
                      : `All checkpoints passed with zero stress alerts or gaps for ${seasonFilter === "ALL" ? "selected seasons" : seasonFilter}.`}
                  </td>
                </tr>
              ) : (
                displayedAlerts.slice(0, 300).map((a) => (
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
    </div>
  );
}
