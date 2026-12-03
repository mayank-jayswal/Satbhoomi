import { useState } from "react";
import { Lock, Satellite, ShieldCheck } from "lucide-react";
import { api, ApiError } from "../api/client";
import type { AuthSession } from "../types";

interface LoginViewProps {
  onSuccess: (session: AuthSession) => void;
}

export function LoginView({ onSuccess }: LoginViewProps) {
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const session = await api.login(username.trim(), password);
      onSuccess(session);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Unable to reach SatBhoomi API server.");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-shell">
      <div className="login-hero">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "28px" }}>
            <div className="brand-mark" style={{ width: 44, height: 44 }}>
              <Satellite size={22} />
            </div>
            <div>
              <div style={{ fontSize: "20px", fontWeight: 700 }}>SatBhoomi Score + Raksha</div>
              <div style={{ fontSize: "13px", color: "#a7f3d0" }}>
                Anand District Rabi Wheat Credit Decision-Support
              </div>
            </div>
          </div>

          <h1 style={{ fontSize: "34px", lineHeight: 1.2, margin: "0 0 18px", fontWeight: 700 }}>
            Explainable Earth Observation for Agricultural Credit Officers
          </h1>
          <p style={{ fontSize: "15px", lineHeight: 1.6, color: "#d1fae5", maxWidth: "520px" }}>
            Combines Sentinel-2 PB 04.00 radiometrically corrected NDVI, NASA POWER precipitation,
            and synthetic Anand/Umreth mandi context up to the strict January 31 cut-off with
            Raksha checkpoint monitoring (Dec 15, Jan 15, Jan 31).
          </p>
        </div>

        <div
          style={{
            background: "rgba(255,255,255,0.08)",
            border: "1px solid rgba(255,255,255,0.16)",
            borderRadius: "12px",
            padding: "16px 18px",
            fontSize: "13px",
            lineHeight: 1.5,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: 600, marginBottom: "6px" }}>
            <ShieldCheck size={16} /> Human-in-the-Loop Guardrail
          </div>
          SatBhoomi never issues automated loan approval, rejection, or recovery decisions. All
          scores are heuristic band indicators supporting human officer review.
        </div>
      </div>

      <div className="login-panel">
        <div className="login-card">
          <div style={{ marginBottom: "22px" }}>
            <h2 style={{ margin: "0 0 6px", fontSize: "22px" }}>Officer Sign In</h2>
            <p style={{ margin: 0, fontSize: "13.5px", color: "var(--text-secondary)" }}>
              Authenticate with Argon2id + HS256 JWT (30-minute session).
            </p>
          </div>

          {error && (
            <div className="banner banner-error" role="alert">
              <Lock size={16} style={{ flexShrink: 0, marginTop: "2px" }} />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            <div className="field">
              <label htmlFor="username">Username</label>
              <input
                id="username"
                className="input"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                required
              />
            </div>

            <div className="field">
              <label htmlFor="password">Password</label>
              <input
                id="password"
                type="password"
                className="input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                placeholder="Enter password"
                required
              />
            </div>

            <button type="submit" className="btn btn-primary" disabled={loading} style={{ marginTop: "6px" }}>
              {loading ? "Authenticating..." : "Sign In to Workbench"}
            </button>
          </form>

          <div
            style={{
              marginTop: "20px",
              paddingTop: "14px",
              borderTop: "1px solid var(--border-subtle)",
              fontSize: "12px",
              color: "var(--text-muted)",
            }}
          >
            <strong>Prototype Seeded Accounts:</strong>{" "}
            <span className="mono">admin / Admin@123</span> or{" "}
            <span className="mono">officer1 / Officer@123</span> (5 failed attempts lock account for 15 min).
          </div>
        </div>
      </div>
    </div>
  );
}
