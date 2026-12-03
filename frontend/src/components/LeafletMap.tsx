import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { AlertRecord, PlotPortfolioSummary } from "../types";
import {
  calculateSuggestedLoanLimit,
  formatINR,
  formatIrrigationLabel,
  getRiskDisplay,
  haToAcres,
} from "../utils/credit";

interface LeafletMapProps {
  plots: PlotPortfolioSummary[];
  alerts?: AlertRecord[];
  mode: "portfolio" | "alerts";
  selectedPlotId?: number | null;
  onSelectPlot?: (plot: PlotPortfolioSummary) => void;
  height?: number;
}

export function addSatelliteLayerControl(map: L.Map): void {
  const satelliteHybrid = L.tileLayer(
    "https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}",
    {
      attribution: "Satellite Hybrid",
      maxZoom: 20,
    }
  );
  const esriSatellite = L.tileLayer(
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    {
      attribution: "Esri World Imagery",
      maxZoom: 19,
    }
  );
  const streetMap = L.tileLayer(
    "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
    {
      attribution: "&copy; OpenStreetMap",
      maxZoom: 19,
    }
  );

  satelliteHybrid.addTo(map);
  L.control
    .layers(
      {
        "Satellite Hybrid": satelliteHybrid,
        "Esri Satellite": esriSatellite,
        "Street Map": streetMap,
      },
      undefined,
      { position: "topright" }
    )
    .addTo(map);
}

export function LeafletMap({
  plots,
  alerts = [],
  mode,
  selectedPlotId,
  onSelectPlot,
  height = 380,
}: LeafletMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [22.55, 72.93],
      zoom: 11,
      scrollWheelZoom: true,
    });
    addSatelliteLayerControl(map);
    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const group = layerRef.current;
    if (!group) return;
    group.clearLayers();

    const activeAlertsByPlot = new Map<number, AlertRecord[]>();
    for (const a of alerts) {
      if (a.alert_type === "data_gap") continue;
      const list = activeAlertsByPlot.get(a.plot_id) ?? [];
      list.push(a);
      activeAlertsByPlot.set(a.plot_id, list);
    }

    const sevWeight: Record<string, number> = { high: 3, medium: 2, low: 1, info: 0 };

    for (const plot of plots) {
      let color = "#16a34a"; // Green (Low Risk / Clear)
      if (mode === "portfolio") {
        if (plot.latest_risk_band === "high") color = "#dc2626";
        else if (plot.latest_risk_band === "medium") color = "#d97706";
        else if (plot.latest_risk_band === "insufficient_data" || !plot.latest_risk_band)
          color = "#64748b";
      } else {
        const pAlerts = activeAlertsByPlot.get(plot.id) ?? [];
        const maxSev = pAlerts.reduce((acc, a) => Math.max(acc, sevWeight[a.severity] ?? 0), 0);
        if (maxSev >= 3) color = "#dc2626";
        else if (maxSev === 2) color = "#d97706";
        else if (maxSev === 1) color = "#2563eb";
      }

      const isSelected = selectedPlotId === plot.id;
      const marker = L.circleMarker([plot.latitude, plot.longitude], {
        radius: isSelected ? 11 : 8,
        color: isSelected ? "#fef08a" : "#ffffff",
        weight: isSelected ? 3 : 2,
        fillColor: color,
        fillOpacity: 0.95,
      });

      const plotAlerts = activeAlertsByPlot.get(plot.id)?.length ?? plot.alert_count;
      const credit = calculateSuggestedLoanLimit({
        plotAreaHa: plot.plot_area_ha,
        riskBand: plot.latest_risk_band,
        irrigation: plot.irrigation_category,
        insured: plot.insurance_indicator === 1,
      });
      const riskDisp = getRiskDisplay(plot.latest_risk_band);
      const acres = haToAcres(plot.plot_area_ha).toFixed(1);

      marker.bindPopup(
        `<div style="font-family:Inter,sans-serif;font-size:12.5px;line-height:1.5;min-width:190px">
          <div style="font-weight:700;font-size:13px;margin-bottom:2px">${plot.taluka} — ${plot.plot_code}</div>
          <div>Area: <b>${acres} acres</b> &bull; ${formatIrrigationLabel(plot.irrigation_category)}</div>
          <div>PMFBY Insurance: <b>${plot.insurance_indicator ? "Yes" : "No"}</b></div>
          <div>Risk Level: <b style="color:${riskDisp.color}">${riskDisp.shortLabel}</b></div>
          <div>Suggested Limit: <b>${formatINR(credit.limitInr)}</b></div>
          <div>Active Alerts: <b>${plotAlerts}</b></div>
        </div>`
      );
      if (onSelectPlot) {
        marker.on("click", () => onSelectPlot(plot));
      }
      marker.addTo(group);
    }
  }, [plots, alerts, mode, selectedPlotId, onSelectPlot]);

  return (
    <div
      ref={containerRef}
      style={{
        height: `${height}px`,
        width: "100%",
        borderRadius: "10px",
        border: "1px solid var(--border-subtle)",
        zIndex: 1,
      }}
    />
  );
}
