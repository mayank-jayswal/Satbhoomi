import { useEffect, useState } from "react";
import { Shield, UserPlus } from "lucide-react";
import { api, ApiError } from "../api/client";
import type { AuditEntry, RoleType, UserRecord } from "../types";

interface GovernanceViewProps {
  token: string;
  currentRole: RoleType;
}

export function GovernanceView({ token, currentRole }: GovernanceViewProps) {
  const [auditRows, setAuditRows] = useState<AuditEntry[]>([]);
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [username, setUsername] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<RoleType>("officer");
  const [msg, setMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const loadData = async () => {
    api.listAuditLedger(token, 100).then(setAuditRows).catch(() => {});
    if (currentRole === "admin") {
      api.listUsers(token).then(setUsers).catch(() => {});
    }
  };

  useEffect(() => {
    loadData();
  }, [token, currentRole]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      const created = await api.createUser(token, {
        username: username.trim(),
        full_name: fullName.trim(),
        password,
        role,
      });
      setMsg({ type: "success", text: `Created ${created.role} account '${created.username}'.` });
      setUsername("");
      setFullName("");
      setPassword("");
      await loadData();
    } catch (err) {
      setMsg({ type: "error", text: err instanceof ApiError ? err.message : "Failed to create user." });
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Audit Ledger &amp; Access Governance</h1>
          <p className="page-subtitle">
            Insert-only `audit_ledger` protected by SQLite triggers (`BEFORE UPDATE` / `BEFORE DELETE` abort).
          </p>
        </div>
      </div>

      {currentRole === "admin" && (
        <div className="grid-2" style={{ marginBottom: "20px" }}>
          <div className="card">
            <h3 className="card-title"><UserPlus size={16} /> Create Officer / Admin User</h3>
            {msg && (
              <div className={`banner ${msg.type === "success" ? "banner-success" : "banner-error"}`}>
                {msg.text}
              </div>
            )}
            <form onSubmit={handleCreateUser} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <div className="form-grid">
                <div className="field">
                  <label>Username</label>
                  <input className="input" value={username} onChange={(e) => setUsername(e.target.value)} required />
                </div>
                <div className="field">
                  <label>Full Name</label>
                  <input className="input" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
                </div>
                <div className="field">
                  <label>Password (min 8 chars)</label>
                  <input type="password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} />
                </div>
                <div className="field">
                  <label>Role</label>
                  <select className="select" value={role} onChange={(e) => setRole(e.target.value as RoleType)}>
                    <option value="officer">Officer</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>
              </div>
              <button type="submit" className="btn btn-primary">Create User</button>
            </form>
          </div>

          <div className="card">
            <h3 className="card-title"><Shield size={16} /> Registered Accounts</h3>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Username</th>
                  <th>Role</th>
                  <th>Failed Logins</th>
                  <th>Active</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="mono" style={{ fontWeight: 600 }}>{u.username}</td>
                    <td><span className="badge badge-info">{u.role}</span></td>
                    <td className="mono">{u.failed_login_attempts}</td>
                    <td>{u.is_active ? "Yes" : "No"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="card">
        <h3 className="card-title">Immutable Audit Ledger (Latest 100 Events)</h3>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Timestamp (UTC)</th>
                <th>Action</th>
                <th>Entity</th>
                <th>User ID</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {auditRows.map((r) => (
                <tr key={r.id}>
                  <td className="mono">{r.id}</td>
                  <td className="mono" style={{ fontSize: "11.5px" }}>{r.timestamp.slice(0, 19)}</td>
                  <td><span className="badge badge-neutral">{r.action}</span></td>
                  <td className="mono" style={{ fontSize: "12px" }}>{r.entity_type}:{r.entity_id}</td>
                  <td className="mono">{r.user_id ?? "anon"}</td>
                  <td className="mono" style={{ fontSize: "11.5px" }}>{JSON.stringify(r.details)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
