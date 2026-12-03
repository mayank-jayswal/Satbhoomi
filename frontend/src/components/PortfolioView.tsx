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
import { Search, Sprout } from "lucide-react";
import { api } from "../api/client";
import type { PlotPortfolioSummary } from "../types";
import { LeafletMap } from "./LeafletMap";

interface PortfolioViewProps {
  token: string;
  plots: PlotPortfolioSummary[];
  onInspectPlot: (plotId: number) => void;
}

export function PortfolioView({ token, plots, onInspectPlot }: PortfolioViewProps) {
  const [search, setSearch] = useState("");
  const [irrFilter, setIrrFilter] = useState<string>("all");
  const [bandFilter, setBandFilter] = useState<string>("all");
  const [yieldRows, setYieldRows] = useState<
    { season: string; yield_kg_ha: number; source_note: string }[]
  >([]);
  const [apmcRows, setApmcRows] = useState<
    { date: string; market: string; modal_price: number }[]
  >([]);

  useEffect(() => {
    api.getDistrictYield(token).then((d) => setYieldRows(d.records)).catch(() => {});
    api.getApmcPrices(token, 100).then((d) => setApmcRows(d.records)).catch(() => {});
  }, [token]);

  const filtered = useMemo(() => {
    return plots.filter((p) => {
      const matchesSearch =
        p.plot_code.toLowerCase().includes(search.toLowerCase()) ||
        p.taluka.toLowerCase().includes(search.toLowerCase());
      const matchesIrr = irrFilter === "all" || p.irrigation_category === irrFilter;
      const matchesBand = bandFilter === "all" || (p.latest_risk_band ?? "none") === bandFilter;
      return matchesSearch && matchesIrr && matchesBand;
    });
  }, [plots, search, irrFilter, bandFilter]);

  const bandSummary = useMemo(() => {
    const counts = { low: 0, medium: 0, high: 0, insufficient_data: 0 };
    for (const p of plots) {
      if (p.latest_risk_band && p.latest_risk_band in counts) {
        counts[p.latest_risk_band] += 1;
      }
    }
    return [
      { band: "Low (0-34)", count: counts.low, color: "#16a34a" },
      { band: "Medium (35-69)", count: counts.medium, color: "#d97706" },
      { band: "High (70-100)", count: counts.high, color: "#dc2626" },
      { band: "Insufficient", count: counts.insufficient_data, color: "#64748b" },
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

  const totalAlerts = plots.reduce((sum, p) => sum + p.alert_count, 0);
  const highCount = plots.filter((p) => p.latest_risk_band === "high").length;
  const medCount = plots.filter((p) => p.latest_risk_band === "medium").length;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Portfolio Dashboard</h1>
          <p className="page-subtitle">
            21 synthetic Anand district Rabi wheat plot centroids with latest pre-cutoff risk band &amp; Raksha alert counts.
          </p>
        </div>
      </div>

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Monitored Plots (Synthetic)</div>
          <div className="kpi-value">{plots.length}</div>
          <div className="kpi-meta">Across 5 Anand district talukas</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">High-Risk Band Plots</div>
          <div className="kpi-value" style={{ color: "var(--brand-red)" }}>{highCount}</div>
          <div className="kpi-meta">Heuristic score = 85 (priority check-in)</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Medium-Risk Band Plots</div>
          <div className="kpi-value" style={{ color: "var(--brand-amber)" }}>{medCount}</div>
          <div className="kpi-meta">Heuristic score = 45 (supportive follow-up)</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Active Raksha Alerts</div>
          <div className="kpi-value" style={{ color: "var(--brand-emerald)" }}>{totalAlerts}</div>
          <div className="kpi-meta">Across 5 Rabi seasons (excl. data gaps)</div>
        </div>
      </div>

      <div className="grid-2" style={{ marginBottom: "20px" }}>
        <div className="card">
          <h3 className="card-title">
            <Sprout size={16} /> Anand District Spatial Portfolio
          </h3>
          <LeafletMap
            plots={filtered}
            mode="portfolio"
            onSelectPlot={(p) => onInspectPlot(p.id)}
            height={300}
          />
          <div style={{ marginTop: "10px", fontSize: "12px", color: "var(--text-muted)" }}>
            Click any plot marker to inspect details or jump to Assessment. Colors: Green = Low, Amber = Medium, Red = High.
          </div>
        </div>

        <div className="card">
          <h3 className="card-title">Latest Risk Band Distribution</h3>
          <div style={{ height: 220 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={bandSummary} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5ece8" />
                <XAxis dataKey="band" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                  {bandSummary.map((entry) => (
                    <Cell key={entry.band} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div style={{ fontSize: "12px", color: "var(--text-muted)", marginTop: "8px" }}>
            Scores are deterministic band encodings (`10` / `45` / `85`), not calibrated probabilities.
          </div>
        </div>
      </div>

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
          <h3 className="card-title" style={{ margin: 0 }}>Plot Portfolio Register</h3>
          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
            <div style={{ position: "relative" }}>
              <Search
                size={14}
                style={{ position: "absolute", left: 10, top: 11, color: "var(--text-muted)" }}
              />
              <input
                className="input"
                placeholder="Search code or taluka..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{ paddingLeft: "30px", width: "210px" }}
              />
            </div>
            <select
              className="select"
              value={irrFilter}
              onChange={(e) => setIrrFilter(e.target.value)}
              style={{ width: "150px" }}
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
              style={{ width: "160px" }}
            >
              <option value="all">All Risk Bands</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
              <option value="insufficient_data">Insufficient Data</option>
            </select>
          </div>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Plot Code</th>
                <th>Taluka</th>
                <th>Irrigation</th>
                <th>Area (ha)</th>
                <th>PMFBY</th>
                <th>Latest Band</th>
                <th>Score</th>
                <th>Raksha Alerts</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((p) => (
                <tr key={p.id}>
                  <td className="mono" style={{ fontWeight: 600 }}>{p.plot_code}</td>
                  <td>{p.taluka}</td>
                  <td>{p.irrigation_category.replace("_", " ")}</td>
                  <td>{p.plot_area_ha.toFixed(2)}</td>
                  <td>{p.insurance_indicator ? "Insured" : "Uninsured"}</td>
                  <td>
                    <span className={`badge badge-${p.latest_risk_band ?? "neutral"}`}>
                      {p.latest_risk_band ? p.latest_risk_band.replace("_", " ") : "NOT ASSESSED"}
                    </span>
                  </td>
                  <td className="mono">{p.latest_score ?? "—"}</td>
                  <td className="mono">{p.alert_count}</td>
                  <td>
                    <button
                      className="btn btn-secondary"
                      style={{ padding: "5px 10px", fontSize: "12px" }}
                      onClick={() => onInspectPlot(p.id)}
                    >
                      Assess
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <h3 className="card-title">Synthetic APMC Wheat Modal Prices (INR/Quintal)</h3>
          <div style={{ height: 210 }}>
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
          <div style={{ fontSize: "11.5px", color: "var(--text-muted)", marginTop: "6px" }}>
            Synthetic sample data (`app/data/apmc_prices.csv`) used for pre-cutoff price volatility context.
          </div>
        </div>

        <div className="card">
          <h3 className="card-title">Anand District Aggregate Wheat Yield Context (Synthetic)</h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Season</th>
                  <th>Yield (kg/ha)</th>
                  <th>Scope Note</th>
                </tr>
              </thead>
              <tbody>
                {yieldRows.map((y) => (
                  <tr key={y.season}>
                    <td className="mono">{y.season}</td>
                    <td className="mono" style={{ fontWeight: 600 }}>{y.yield_kg_ha}</td>
                    <td style={{ fontSize: "12px", color: "var(--text-secondary)" }}>
                      Aggregate context only (never plot ground truth)
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
