import type { IrrigationType } from "../types";

// Scale of Finance heuristic for Rabi Wheat in Anand, Gujarat (INR per acre).
const BASE_LIMIT_PER_ACRE_INR = 25000;
const HA_TO_ACRES = 2.47105;
const ACRES_TO_HA = 0.404686;

export function haToAcres(ha: number): number {
  return ha * HA_TO_ACRES;
}

export function acresToHa(acres: number): number {
  return acres * ACRES_TO_HA;
}

export function calculateSuggestedLoanLimit(params: {
  plotAreaHa: number;
  riskBand: string | null | undefined;
  irrigation: IrrigationType | string;
  insured: boolean;
}): {
  limitInr: number;
  baseInr: number;
  acres: number;
  riskMultiplier: number;
  protectionMultiplier: number;
} {
  const acres = Math.max(0.1, haToAcres(params.plotAreaHa));
  const baseInr = acres * BASE_LIMIT_PER_ACRE_INR;

  let riskMultiplier = 0.8; // provisional when unassessed
  if (params.riskBand === "low") riskMultiplier = 1.0;
  else if (params.riskBand === "medium") riskMultiplier = 0.75;
  else if (params.riskBand === "high") riskMultiplier = 0.5;

  const irr = String(params.irrigation).toLowerCase();
  const irrFactor = irr === "canal" || irr === "tube_well" ? 1.1 : 1.0;
  const insFactor = params.insured ? 1.05 : 0.95;
  const protectionMultiplier = irrFactor * insFactor;

  const rawLimit = baseInr * riskMultiplier * protectionMultiplier;
  const limitInr = Math.max(5000, Math.round(rawLimit / 500) * 500);

  return {
    limitInr,
    baseInr: Math.round(baseInr / 500) * 500,
    acres,
    riskMultiplier,
    protectionMultiplier,
  };
}

export function formatINR(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatINRLakhs(amount: number): string {
  if (amount >= 100000) {
    return `₹${(amount / 100000).toFixed(2)} Lakhs`;
  }
  return formatINR(amount);
}

export function getRiskDisplay(band: string | null | undefined): {
  label: string;
  shortLabel: string;
  badgeClass: string;
  color: string;
} {
  if (band === "low") {
    return {
      label: "Low Risk",
      shortLabel: "Low",
      badgeClass: "badge-low",
      color: "#16a34a",
    };
  }
  if (band === "medium") {
    return {
      label: "Moderate — Support Needed",
      shortLabel: "Medium",
      badgeClass: "badge-medium",
      color: "#d97706",
    };
  }
  if (band === "high") {
    return {
      label: "High Risk — Priority Support",
      shortLabel: "High",
      badgeClass: "badge-high",
      color: "#dc2626",
    };
  }
  return {
    label: "Pending Review",
    shortLabel: "Pending",
    badgeClass: "badge-neutral",
    color: "#64748b",
  };
}

export function formatIrrigationLabel(irr: string): string {
  if (irr === "tube_well") return "Tube Well";
  if (irr === "canal") return "Canal";
  if (irr === "rainfed") return "Rainfed";
  return irr.replace("_", " ");
}
