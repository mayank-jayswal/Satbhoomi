import { useCallback, useEffect, useState } from "react";
import { LogOut, Satellite, ShieldCheck } from "lucide-react";
import { api, ApiError, loadSession, saveSession } from "./api/client";
import type { AuthSession, PlotPortfolioSummary } from "./types";
import { AlertsReliefPage } from "./components/AlertsReliefPage";
import { LoanDecisionPage } from "./components/LoanDecisionPage";
import { LoginView } from "./components/LoginView";
import { PortfolioMapPage } from "./components/PortfolioMapPage";

type StoryPageKey = "portfolio" | "decision" | "alerts_relief";

export function App() {
  const [session, setSession] = useState<AuthSession | null>(() => loadSession());
  const [activeTab, setActiveTab] = useState<StoryPageKey>("portfolio");
  const [plots, setPlots] = useState<PlotPortfolioSummary[]>([]);
  const [selectedPlotId, setSelectedPlotId] = useState<number | null>(null);

  const refreshPlots = useCallback(async () => {
    if (!session) return;
    try {
      const list = await api.listPlots(session.access_token);
      setPlots(list);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        saveSession(null);
        setSession(null);
      }
    }
  }, [session]);

  useEffect(() => {
    refreshPlots();
  }, [refreshPlots]);

  const handleLogin = (newSession: AuthSession) => {
    saveSession(newSession);
    setSession(newSession);
  };

  const handleLogout = () => {
    saveSession(null);
    setSession(null);
    setPlots([]);
  };

  if (!session) {
    return <LoginView onSuccess={handleLogin} />;
  }

  const storyPages: { key: StoryPageKey; emoji: string; label: string; sub: string }[] = [
    {
      key: "portfolio",
      emoji: "🏠",
      label: "Portfolio & Map",
      sub: "Exposure KPIs, Satellite Map & + Add Plot",
    },
    {
      key: "decision",
      emoji: "💳",
      label: "Loan Decision & What-If",
      sub: "Risk Gauge, ₹ Limit & Farmer Summary",
    },
    {
      key: "alerts_relief",
      emoji: "🛡️",
      label: "Crop Alerts & Relief",
      sub: "Traffic-Light Alerts & RBI 33% Report",
    },
  ];

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <div className="brand-mark">
            <Satellite size={18} />
          </div>
          <div>
            <div className="brand-title">SatBhoomi</div>
            <div className="brand-sub">Farmer Credit &amp; Crop Support</div>
          </div>
        </div>

        <div className="nav-section-label">Officer Workflow</div>
        <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
          {storyPages.map((page) => (
            <button
              key={page.key}
              className={`nav-btn nav-story-btn ${activeTab === page.key ? "active" : ""}`}
              onClick={() => setActiveTab(page.key)}
            >
              <span style={{ fontSize: "17px", lineHeight: 1 }}>{page.emoji}</span>
              <span style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                <span style={{ fontWeight: 600, fontSize: "13.5px" }}>{page.label}</span>
                <span style={{ fontSize: "11px", opacity: 0.78, fontWeight: 400 }}>{page.sub}</span>
              </span>
            </button>
          ))}
        </div>

        <div className="sidebar-footer">
          <div className="user-chip">
            <div>
              <div style={{ fontSize: "13px", fontWeight: 600 }}>{session.username}</div>
              <div style={{ fontSize: "11px", color: "#a7f3d0", textTransform: "uppercase" }}>
                {session.role}
              </div>
            </div>
          </div>
          <button
            className="nav-btn"
            onClick={handleLogout}
            style={{ color: "#fecaca" }}
          >
            <LogOut size={16} />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div style={{ fontSize: "13.5px", color: "var(--text-secondary)" }}>
            <strong>Anand District, Gujarat</strong> &bull; Rabi Wheat Credit Support
          </div>
          <div className="guardrail-pill">
            <ShieldCheck size={14} />
            Human Officer Decides — Advisory Only
          </div>
        </header>

        <main className="content-container">
          {activeTab === "portfolio" && (
            <PortfolioMapPage
              token={session.access_token}
              plots={plots}
              onRefreshPlots={refreshPlots}
              onInspectPlot={(pid) => {
                setSelectedPlotId(pid);
                setActiveTab("decision");
              }}
            />
          )}
          {activeTab === "decision" && (
            <LoanDecisionPage
              token={session.access_token}
              plots={plots}
              initialPlotId={selectedPlotId}
              onAssessed={refreshPlots}
            />
          )}
          {activeTab === "alerts_relief" && (
            <AlertsReliefPage
              token={session.access_token}
              currentRole={session.role}
              plots={plots}
              initialPlotId={selectedPlotId}
              onReplayed={refreshPlots}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export default App;
