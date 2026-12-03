export type RoleType = "admin" | "officer";
export type IrrigationType = "rainfed" | "tube_well" | "canal";

export interface AuthSession {
  access_token: string;
  token_type: string;
  expires_in_minutes: number;
  username: string;
  role: RoleType;
}

export interface UserRecord {
  id: number;
  username: string;
  full_name: string;
  role: RoleType;
  is_active: boolean;
  failed_login_attempts: number;
  locked_until: string | null;
  created_at: string;
}

export interface PlotPortfolioSummary {
  id: number;
  plot_code: string;
  taluka: string;
  latitude: number;
  longitude: number;
  plot_area_ha: number;
  irrigation_category: IrrigationType;
  insurance_indicator: number;
  is_synthetic: boolean;
  external_identifier: string | null;
  created_at: string;
  latest_risk_band: "low" | "medium" | "high" | "insufficient_data" | null;
  latest_score: number | null;
  alert_count: number;
  last_assessment_at: string | null;
}

export interface AssessmentResponse {
  id: number;
  plot_id: number;
  season: string;
  model_version: string;
  score: number | null;
  risk_band: "low" | "medium" | "high" | "insufficient_data";
  reasons: string[];
  features: Record<string, string | number | null>;
  is_what_if: boolean;
  scenario_overrides: Record<string, string | number | null> | null;
  decision_support_notice: string;
  non_causal_notice: string | null;
  created_at: string;
}

export interface AlertRecord {
  id: number;
  plot_id: number;
  plot_code: string | null;
  taluka: string | null;
  latitude: number | null;
  longitude: number | null;
  season: string;
  checkpoint_date: string;
  alert_type: "crop_health" | "rainfall_deficit" | "market_price" | "data_gap";
  severity: "high" | "medium" | "low" | "info";
  reason: string;
  suggested_action: string;
  created_at: string;
}

export interface RakshaReplaySummary {
  seasons_evaluated: string[];
  plots_evaluated: number;
  total_alerts: number;
  counts_by_type: Record<string, number>;
  alerts: AlertRecord[];
}

export interface PlotTimeseriesResponse {
  plot_id: number;
  plot_code: string;
  season: string;
  cutoff_date: string;
  ndvi: { date: string; ndvi_mean: number }[];
  rainfall: { date: string; prectotcorr_mm: number }[];
}

export interface AuditEntry {
  id: number;
  timestamp: string;
  user_id: number | null;
  action: string;
  entity_type: string;
  entity_id: string;
  details: Record<string, unknown>;
}

export interface ConsentRecord {
  id: number;
  plot_id: number;
  consent_status: "granted" | "revoked" | "pending";
  consent_scope: string;
  recorded_by_user_id: number | null;
  recorded_at: string;
  notes: string | null;
}
