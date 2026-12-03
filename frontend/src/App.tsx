import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  BellRing,
  ClipboardList,
  FileText,
  Languages,
  LayoutDashboard,
  LogOut,
  MapPinPlus,
  Satellite,
  ShieldCheck,
  Sliders,
} from "lucide-react";
import { api, ApiError, loadSession, saveSession } from "./api/client";
import type { AuthSession, PlotPortfolioSummary } from "./types";
import { AssessmentView } from "./components/AssessmentView";
import { FarmerSummaryView } from "./components/FarmerSummaryView";
import { GovernanceView } from "./components/GovernanceView";
import { LoginView } from "./components/LoginView";
import { MonitoringReplayView } from "./components/MonitoringReplayView";
import { PlaybookView } from "./components/PlaybookView";
import { PlotCreateView } from "./components/PlotCreateView";
import { PortfolioView } from "./components/PortfolioView";
import { ReliefReportView } from "./components/ReliefReportView";
import { WhatIfView } from "./components/WhatIfView";

type WorkflowKey =
  | "portfolio"
  | "create_plot"
  | "assessment"
  | "what_if"
  | "monitoring"
  | "playbook"
  | "relief"
  | "farmer"
  | "governance";

export function App() {
  const [session, setSession] = useState<AuthSession | null>(() => loadSession());
  const [activeTab, setActiveTab] = useState<WorkflowKey>("portfolio");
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

  const navItems: { section: string; items: { key: WorkflowKey; label: string; icon: React.ReactNode }[] }[] = [
    {
      section: "Portfolio & Scoring",
      items: [
        { key: "portfolio", label: "Portfolio Dashboard", icon: <LayoutDashboard size={16} /> },
        { key: "create_plot", label: "Plot Creation & Consent", icon: <MapPinPlus size={16} /> },
        { key: "assessment", label: "Score Assessment", icon: <Activity size={16} /> },
        { key: "what_if", label: "What-If Analysis", icon: <Sliders size={16} /> },
      ],
    },
    {
      section: "Raksha Monitoring",
      items: [
        { key: "monitoring", label: "Monitoring & Replay", icon: <BellRing size={16} /> },
        { key: "playbook", label: "Alert Playbook", icon: <ClipboardList size={16} /> },
      ],
    },
    {
      section: "Officer Reporting",
      items: [
        { key: "relief", label: "Relief Report (HTML)", icon: <FileText size={16} /> },
        { key: "farmer", label: "Farmer Summary (GU/HI)", icon: <Languages size={16} /> },
        { key: "governance", label: "Audit & Governance", icon: <ShieldCheck size={16} /> },
      ],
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
            <div className="brand-title">SatBhoomi v2.0</div>
            <div className="brand-sub">Score + Raksha</div>
          </div>
        </div>

        {navItems.map((group) => (
          <div key={group.section}>
            <div className="nav-section-label">{group.section}</div>
            {group.items.map((item) => (
              <button
                key={item.key}
                className={`nav-btn ${activeTab === item.key ? "active" : ""}`}
                onClick={() => setActiveTab(item.key)}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        ))}

        <div className="sidebar-footer">
          <div className="user-chip">
            <div>
              <div style={{ fontSize: "13px", fontWeight: 600 }}>{session.username}</div>
              <div style={{ fontSize: "11px", color: "#a7f3d0", textTransform: "uppercase" }}>
                {session.role}
              </div>
            </div>
            <span className="badge badge-low" style={{ fontSize: "10px" }}>JWT</span>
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
          <div style={{ fontSize: "13px", color: "var(--text-secondary)" }}>
            <strong>Anand District, Gujarat</strong> &bull; Rabi Wheat &bull; Cut-Off:{" "}
            <span className="mono">Jan 31</span>
          </div>
          <div className="guardrail-pill">
            <ShieldCheck size={14} />
            Decision-Support Only — No Automated Approve / Reject
          </div>
        </header>

        <main className="content-container">
          {activeTab === "portfolio" && (
            <PortfolioView
              token={session.access_token}
              plots={plots}
              onInspectPlot={(pid) => {
                setSelectedPlotId(pid);
                setActiveTab("assessment");
              }}
            />
          )}
          {activeTab === "create_plot" && (
            <PlotCreateView
              token={session.access_token}
              plots={plots}
              onCreated={refreshPlots}
            />
          )}
          {activeTab === "assessment" && (
            <AssessmentView
              token={session.access_token}
              plots={plots}
              initialPlotId={selectedPlotId}
              onAssessed={refreshPlots}
            />
          )}
          {activeTab === "what_if" && (
            <WhatIfView token={session.access_token} plots={plots} />
          )}
          {activeTab === "monitoring" && (
            <MonitoringReplayView
              token={session.access_token}
              plots={plots}
              onReplayed={refreshPlots}
            />
          )}
          {activeTab === "playbook" && (
            <PlaybookView token={session.access_token} />
          )}
          {activeTab === "relief" && (
            <ReliefReportView token={session.access_token} plots={plots} />
          )}
          {activeTab === "farmer" && (
            <FarmerSummaryView token={session.access_token} plots={plots} />
          )}
          {activeTab === "governance" && (
            <GovernanceView token={session.access_token} currentRole={session.role} />
          )}
        </main>
      </div>
    </div>
  );
}

export default App;
