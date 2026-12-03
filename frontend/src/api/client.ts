import type {
  AlertRecord,
  AssessmentResponse,
  AuditEntry,
  AuthSession,
  ConsentRecord,
  IrrigationType,
  PlotPortfolioSummary,
  PlotTimeseriesResponse,
  RakshaReplaySummary,
  RoleType,
  UserRecord,
} from "../types";

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");
const STORAGE_KEY = "satbhoomi_auth_session";

export function loadSession(): AuthSession | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as AuthSession) : null;
  } catch {
    return null;
  }
}

export function saveSession(session: AuthSession | null): void {
  if (!session) {
    sessionStorage.removeItem(STORAGE_KEY);
  } else {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  }
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  token?: string
): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const resp = await fetch(`${API_BASE}${path}`, { ...options, headers });
  if (!resp.ok) {
    let msg = `HTTP ${resp.status}`;
    try {
      const data = await resp.json();
      if (typeof data.detail === "string") {
        msg = data.detail;
      } else if (Array.isArray(data.detail)) {
        msg = data.detail.map((d: { msg?: string }) => d.msg ?? JSON.stringify(d)).join("; ");
      }
    } catch {
      msg = await resp.text();
    }
    throw new ApiError(resp.status, msg);
  }
  return (await resp.json()) as T;
}

export const api = {
  login: (username: string, password: string) =>
    request<AuthSession>("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    }),

  listUsers: (token: string) => request<UserRecord[]>("/api/v1/auth/users", {}, token),

  createUser: (
    token: string,
    body: { username: string; full_name: string; password: string; role: RoleType }
  ) =>
    request<UserRecord>(
      "/api/v1/auth/users",
      { method: "POST", body: JSON.stringify(body) },
      token
    ),

  listPlots: (token: string) => request<PlotPortfolioSummary[]>("/api/v1/plots", {}, token),

  createPlot: (
    token: string,
    body: {
      plot_code: string;
      taluka: string;
      latitude: number;
      longitude: number;
      plot_area_ha: number;
      irrigation_category: IrrigationType;
      insurance_indicator: number;
      is_synthetic: boolean;
      external_identifier?: string;
    }
  ) =>
    request<PlotPortfolioSummary>(
      "/api/v1/plots",
      { method: "POST", body: JSON.stringify(body) },
      token
    ),

  getTimeseries: (token: string, plotId: number, season: string) =>
    request<PlotTimeseriesResponse>(`/api/v1/plots/${plotId}/timeseries/${season}`, {}, token),

  getDistrictYield: (token: string) =>
    request<{
      notice: string;
      records: { season: string; district: string; crop: string; yield_kg_ha: number; source_note: string }[];
    }>("/api/v1/plots/context/district-yield", {}, token),

  getApmcPrices: (token: string, limit = 120) =>
    request<{
      notice: string;
      records: { date: string; market: string; commodity: string; modal_price: number; min_price: number; max_price: number }[];
    }>(`/api/v1/plots/context/apmc-prices?limit=${limit}`, {}, token),

  recordConsent: (
    token: string,
    body: { plot_id: number; consent_status: "granted" | "revoked" | "pending"; notes?: string }
  ) =>
    request<ConsentRecord>(
      "/api/v1/plots/consent",
      { method: "POST", body: JSON.stringify(body) },
      token
    ),

  listConsent: (token: string, plotId: number) =>
    request<ConsentRecord[]>(`/api/v1/plots/${plotId}/consent`, {}, token),

  runAssessment: (
    token: string,
    body: { plot_id: number; season: string; use_live_connectors: boolean }
  ) =>
    request<AssessmentResponse>(
      "/api/v1/assessments/run",
      { method: "POST", body: JSON.stringify(body) },
      token
    ),

  runWhatIf: (
    token: string,
    body: {
      plot_id: number;
      season: string;
      overrides: Record<string, string | number>;
    }
  ) =>
    request<AssessmentResponse>(
      "/api/v1/assessments/what-if",
      { method: "POST", body: JSON.stringify(body) },
      token
    ),

  listAssessments: (token: string, plotId?: number, season?: string) => {
    const qs = new URLSearchParams();
    if (plotId !== undefined) qs.set("plot_id", String(plotId));
    if (season) qs.set("season", season);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<AssessmentResponse[]>(`/api/v1/assessments${suffix}`, {}, token);
  },

  getSnapshot: (token: string, plotId: number, season: string) =>
    request<{
      id: number;
      plot_id: number;
      season: string;
      cutoff_date: string;
      proxy_label: string;
      seasonal_peak_ndvi: number | null;
      prior_peak_baseline: number | null;
      features: Record<string, string | number | null>;
    }>(`/api/v1/assessments/${plotId}/snapshot/${season}`, {}, token),

  runRakshaReplay: (
    token: string,
    body: { season?: string; plot_id?: number; replace_existing?: boolean }
  ) =>
    request<RakshaReplaySummary>(
      "/api/v1/raksha/replay",
      { method: "POST", body: JSON.stringify(body) },
      token
    ),

  listAlerts: (token: string, season?: string, plotId?: number) => {
    const qs = new URLSearchParams();
    if (season) qs.set("season", season);
    if (plotId !== undefined) qs.set("plot_id", String(plotId));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<AlertRecord[]>(`/api/v1/raksha/alerts${suffix}`, {}, token);
  },

  listAuditLedger: (token: string, limit = 100) =>
    request<AuditEntry[]>(`/api/v1/audit/ledger?limit=${limit}`, {}, token),
};
