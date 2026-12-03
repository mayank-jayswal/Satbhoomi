import { useEffect, useState } from "react";
import { ClipboardCheck, HeartHandshake } from "lucide-react";
import { api } from "../api/client";
import type { AlertRecord } from "../types";

interface PlaybookViewProps {
  token: string;
}

export function PlaybookView({ token }: PlaybookViewProps) {
  const [alerts, setAlerts] = useState<AlertRecord[]>([]);
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [sevFilter, setSevFilter] = useState<string>("all");

  useEffect(() => {
    api.listAlerts(token).then((list) => {
      setAlerts(list.filter((a) => a.alert_type !== "data_gap"));
    }).catch(() => {});
  }, [token]);

  const counts = {
    all: alerts.length,
    crop_health: alerts.filter((a) => a.alert_type === "crop_health").length,
    rainfall_deficit: alerts.filter((a) => a.alert_type === "rainfall_deficit").length,
    market_price: alerts.filter((a) => a.alert_type === "market_price").length,
  };

  const filtered = alerts.filter((a) => {
    const tOk = typeFilter === "all" || a.alert_type === typeFilter;
    const sOk = sevFilter === "all" || a.severity === sevFilter;
    return tOk && sOk;
  });

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Raksha Alert Playbook</h1>
          <p className="page-subtitle">
            Supportive field visit, irrigation verification, PMFBY claim assistance, and APMC advisory prompts — never punitive recovery.
          </p>
        </div>

        <div style={{ display: "flex", gap: "10px" }}>
          <select className="select" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
            <option value="all">All Alert Types ({counts.all})</option>
            <option value="crop_health">Crop Health ({counts.crop_health})</option>
            <option value="rainfall_deficit">Rainfall Deficit ({counts.rainfall_deficit})</option>
            <option value="market_price">Market Price ({counts.market_price})</option>
          </select>
          <select className="select" value={sevFilter} onChange={(e) => setSevFilter(e.target.value)}>
            <option value="all">All Severities</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="card">
          <div style={{ color: "var(--text-muted)", fontSize: "13.5px" }}>
            No {typeFilter === "all" ? "" : `${typeFilter.replace("_", " ")} `}alerts match the selected severity filter.
            {alerts.length === 0
              ? " Trigger Raksha Replay from Monitoring & Replay first."
              : " Try switching the severity filter to All Severities or re-running Raksha Replay."}
          </div>
        </div>
      ) : (
        <div className="grid-2">
          {filtered.slice(0, 100).map((a) => (
            <div className="card" key={a.id}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <span className="mono" style={{ fontWeight: 700 }}>{a.plot_code ?? `#${a.plot_id}`}</span>
                  <span style={{ fontSize: "12px", color: "var(--text-muted)" }}>
                    {a.taluka} &bull; {a.season} &bull; {a.checkpoint_date}
                  </span>
                </div>
                <span className={`badge badge-${a.severity}`}>{a.severity}</span>
              </div>

              <div style={{ fontSize: "13px", color: "var(--text-secondary)", marginBottom: "10px" }}>
                <strong>Signal ({a.alert_type.replace("_", " ")}):</strong> {a.reason}
              </div>

              <div
                style={{
                  background: "#ecfdf5",
                  border: "1px solid #a7f3d0",
                  borderRadius: "8px",
                  padding: "10px 12px",
                  fontSize: "13px",
                  color: "#065f46",
                  display: "flex",
                  gap: "8px",
                  alignItems: "flex-start",
                }}
              >
                <HeartHandshake size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <strong>Supportive Action:</strong> {a.suggested_action}
                </div>
              </div>
              <div style={{ marginTop: "8px", fontSize: "11.5px", color: "var(--text-muted)", display: "flex", alignItems: "center", gap: "6px" }}>
                <ClipboardCheck size={13} /> Log outreach outcome with human credit review.
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
