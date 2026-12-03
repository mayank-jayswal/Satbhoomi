import { useEffect, useState } from "react";
import { Copy, Languages } from "lucide-react";
import { api } from "../api/client";
import type { AssessmentResponse, PlotPortfolioSummary } from "../types";

const SEASONS = ["2020-21", "2021-22", "2022-23", "2023-24", "2024-25"];

interface FarmerSummaryViewProps {
  token: string;
  plots: PlotPortfolioSummary[];
}

export function FarmerSummaryView({ token, plots }: FarmerSummaryViewProps) {
  const [plotId, setPlotId] = useState<number>(plots[0]?.id ?? 1);
  const [season, setSeason] = useState<string>("2024-25");
  const [assessment, setAssessment] = useState<AssessmentResponse | null>(null);
  const [copiedLang, setCopiedLang] = useState<string | null>(null);

  const plot = plots.find((p) => p.id === plotId) ?? plots[0];

  useEffect(() => {
    if (!plotId) return;
    api
      .listAssessments(token, plotId, season)
      .then((list) => setAssessment(list.find((a) => !a.is_what_if) ?? null))
      .catch(() => setAssessment(null));
  }, [token, plotId, season]);

  const band = assessment?.risk_band ?? "insufficient_data";
  const reasons = assessment?.reasons.join("; ") || "No assessment run yet.";

  const bandGu: Record<string, string> = {
    low: "ઓછું જોખમ (Low)",
    medium: "મધ્યમ જોખમ (Medium)",
    high: "વધુ જોખમ (High)",
    insufficient_data: "અપૂરતો ડેટા (Insufficient Data)",
  };
  const bandHi: Record<string, string> = {
    low: "कम जोखिम (Low)",
    medium: "मध्यम जोखिम (Medium)",
    high: "उच्च जोखिम (High)",
    insufficient_data: "अपर्याप्त डेटा (Insufficient Data)",
  };

  const gujaratiText = plot
    ? `સતભૂમિ ખેડૂત સારાંશ (પ્રોટોટાઇપ ટેમ્પલેટ)\nપ્લોટ કોડ: ${plot.plot_code} | તાલુકો: ${plot.taluka} | રવિ મોસમ: ${season}\nપાક સ્થિતિ સૂચક: ${bandGu[band] ?? band}\nમુખ્ય અવલોકન: ${reasons}\nસૂચન: આ માત્ર સહાયક માહિતી છે. કોઈ પણ લોન નિર્ણય બેંક અધિકારી દ્વારા રૂબરૂ તપાસ બાદ જ લેવામાં આવશે. સિંચાઈ અને PMFBY વીમા સહાય માટે બેંક અધિકારીનો સંપર્ક કરો.`
    : "";

  const hindiText = plot
    ? `सतभूमि किसान सारांश (प्रोटोटाइप टेम्पलेट)\nप्लॉट कोड: ${plot.plot_code} | तालुका: ${plot.taluka} | रबी मौसम: ${season}\nफसल स्थिति संकेतक: ${bandHi[band] ?? band}\nमुख्य अवलोकन: ${reasons}\nसुझाव: यह केवल सहायक निर्णय-समर्थन जानकारी है। कोई भी ऋण निर्णय बैंक अधिकारी द्वारा सत्यापन के बाद ही लिया जाएगा। सिंचाई जांच और PMFBY फसल बीमा सहायता के लिए बैंक अधिकारी से संपर्क करें।`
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
          <h1 className="page-title">Farmer Summary Preview (Gujarati &amp; Hindi)</h1>
          <p className="page-subtitle">
            Template-based vernacular communication preview for supportive officer outreach.
          </p>
        </div>

        <div style={{ display: "flex", gap: "10px" }}>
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
        </div>
      </div>

      <div className="banner banner-info">
        <Languages size={18} style={{ flexShrink: 0, marginTop: 2 }} />
        <div>
          <strong>Prototype Template Disclosure:</strong> These Gujarati and Hindi summaries are
          hard-coded deterministic templates for demonstration and have <strong>not yet undergone formal user or linguistic review</strong> with Anand district farmers.
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
            <h3 className="card-title" style={{ margin: 0 }}>ગુજરાતી (Gujarati Template)</h3>
            <button className="btn btn-secondary" style={{ padding: "5px 10px", fontSize: "12px" }} onClick={() => copyText("gu", gujaratiText)}>
              <Copy size={13} /> {copiedLang === "gu" ? "Copied" : "Copy"}
            </button>
          </div>
          <textarea className="textarea" rows={9} readOnly value={gujaratiText} />
        </div>

        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
            <h3 className="card-title" style={{ margin: 0 }}>हिन्दी (Hindi Template)</h3>
            <button className="btn btn-secondary" style={{ padding: "5px 10px", fontSize: "12px" }} onClick={() => copyText("hi", hindiText)}>
              <Copy size={13} /> {copiedLang === "hi" ? "Copied" : "Copy"}
            </button>
          </div>
          <textarea className="textarea" rows={9} readOnly value={hindiText} />
        </div>
      </div>
    </div>
  );
}
