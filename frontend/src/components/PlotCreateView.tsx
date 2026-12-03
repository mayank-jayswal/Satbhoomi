import { useEffect, useState } from "react";
import { CheckCircle2, FileCheck2, MapPin, ShieldAlert } from "lucide-react";
import { api, ApiError } from "../api/client";
import type { ConsentRecord, IrrigationType, PlotPortfolioSummary } from "../types";

interface PlotCreateViewProps {
  token: string;
  plots: PlotPortfolioSummary[];
  onCreated: () => void;
}

export function PlotCreateView({ token, plots, onCreated }: PlotCreateViewProps) {
  const [plotCode, setPlotCode] = useState(`ANAND-SYN-${String(plots.length + 1).padStart(2, "0")}`);
  const [taluka, setTaluka] = useState("Anand");
  const [latitude, setLatitude] = useState(22.56);
  const [longitude, setLongitude] = useState(72.95);
  const [areaHa, setAreaHa] = useState(1.25);
  const [irrigation, setIrrigation] = useState<IrrigationType>("tube_well");
  const [insured, setInsured] = useState(true);
  const [msg, setMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Consent state
  const [consentPlotId, setConsentPlotId] = useState<number>(plots[0]?.id ?? 1);
  const [consentStatus, setConsentStatus] = useState<"granted" | "revoked" | "pending">("granted");
  const [consentNotes, setConsentNotes] = useState("Prototype synthetic farmer consent recorded");
  const [consentHistory, setConsentHistory] = useState<ConsentRecord[]>([]);
  const [consentMsg, setConsentMsg] = useState<string | null>(null);

  useEffect(() => {
    if (plots.length > 0 && !plots.some((p) => p.id === consentPlotId)) {
      setConsentPlotId(plots[0].id);
    }
  }, [plots, consentPlotId]);

  useEffect(() => {
    if (!consentPlotId) return;
    api.listConsent(token, consentPlotId).then(setConsentHistory).catch(() => {});
  }, [token, consentPlotId]);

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
        plot_area_ha: areaHa,
        irrigation_category: irrigation,
        insurance_indicator: insured ? 1 : 0,
        is_synthetic: true,
      });
      setMsg({ type: "success", text: `Created synthetic plot ${created.plot_code} (ID #${created.id}).` });
      onCreated();
    } catch (err) {
      setMsg({ type: "error", text: err instanceof ApiError ? err.message : "Failed to create plot." });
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

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Plot Registration &amp; Consent Lifecycle</h1>
          <p className="page-subtitle">
            Register synthetic Anand district centroids (`ALLOW_REAL_DATA=false` blocks farmer PII) and log prototype consent.
          </p>
        </div>
      </div>

      <div className="banner banner-info">
        <ShieldAlert size={18} style={{ flexShrink: 0, marginTop: 2 }} />
        <div>
          <strong>ALLOW_REAL_DATA=false Guardrail Active:</strong> Backend Pydantic validation rejects
          non-synthetic records (`is_synthetic=false`), `external_identifier` values, and Aadhaar/KCC/PAN-like codes.
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <h3 className="card-title"><MapPin size={16} /> Register New Synthetic Plot</h3>
          {msg && (
            <div className={`banner ${msg.type === "success" ? "banner-success" : "banner-error"}`}>
              <CheckCircle2 size={16} />
              <span>{msg.text}</span>
            </div>
          )}

          <form onSubmit={handleCreatePlot} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            <div className="form-grid">
              <div className="field">
                <label>Plot Code (Synthetic)</label>
                <input
                  className="input mono"
                  value={plotCode}
                  onChange={(e) => setPlotCode(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label>Taluka</label>
                <select className="select" value={taluka} onChange={(e) => setTaluka(e.target.value)}>
                  <option value="Anand">Anand</option>
                  <option value="Umreth">Umreth</option>
                  <option value="Petlad">Petlad</option>
                  <option value="Borsad">Borsad</option>
                  <option value="Sojitra">Sojitra</option>
                </select>
              </div>
              <div className="field">
                <label>Latitude (°N, 21.5–23.5)</label>
                <input
                  type="number"
                  step="0.0001"
                  className="input mono"
                  value={latitude}
                  onChange={(e) => setLatitude(Number(e.target.value))}
                  required
                />
              </div>
              <div className="field">
                <label>Longitude (°E, 72.0–74.0)</label>
                <input
                  type="number"
                  step="0.0001"
                  className="input mono"
                  value={longitude}
                  onChange={(e) => setLongitude(Number(e.target.value))}
                  required
                />
              </div>
              <div className="field">
                <label>Plot Area (ha)</label>
                <input
                  type="number"
                  step="0.05"
                  min="0.1"
                  max="20"
                  className="input mono"
                  value={areaHa}
                  onChange={(e) => setAreaHa(Number(e.target.value))}
                  required
                />
              </div>
              <div className="field">
                <label>Irrigation Category</label>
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

            <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "13.5px" }}>
              <input
                type="checkbox"
                checked={insured}
                onChange={(e) => setInsured(e.target.checked)}
              />
              PMFBY Crop Insurance Active (`insurance_indicator = 1`)
            </label>

            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? "Creating Plot..." : "Create Synthetic Plot"}
            </button>
          </form>
        </div>

        <div className="card">
          <h3 className="card-title"><FileCheck2 size={16} /> Consent Lifecycle (Prototype Minimal UI)</h3>
          {consentMsg && <div className="banner banner-success">{consentMsg}</div>}
          <form onSubmit={handleRecordConsent} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            <div className="form-grid">
              <div className="field">
                <label>Select Plot</label>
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

          <div style={{ marginTop: "18px" }}>
            <div style={{ fontSize: "12.5px", fontWeight: 600, marginBottom: "8px", color: "var(--text-secondary)" }}>
              Recorded Consent History
            </div>
            {consentHistory.length === 0 ? (
              <div style={{ fontSize: "12.5px", color: "var(--text-muted)" }}>
                No consent records logged yet for this plot.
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
      </div>
    </div>
  );
}
