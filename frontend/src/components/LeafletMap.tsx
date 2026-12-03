import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { AlertRecord, PlotPortfolioSummary } from "../types";

interface LeafletMapProps {
  plots: PlotPortfolioSummary[];
  alerts?: AlertRecord[];
  mode: "portfolio" | "alerts";
  selectedPlotId?: number | null;
  onSelectPlot?: (plot: PlotPortfolioSummary) => void;
  height?: number;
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
      zoom: 10,
      scrollWheelZoom: true,
    });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 18,
    }).addTo(map);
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
      let color = "#10b981"; // low / clear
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
        radius: isSelected ? 10 : 7,
        color: isSelected ? "#10241d" : "#ffffff",
        weight: isSelected ? 3 : 2,
        fillColor: color,
        fillOpacity: 0.9,
      });

      const plotAlerts = activeAlertsByPlot.get(plot.id)?.length ?? plot.alert_count;
      marker.bindPopup(
        `<div style="font-family:Inter,sans-serif;font-size:12px;line-height:1.45">
          <strong>${plot.plot_code}</strong> (${plot.taluka})<br/>
          Irrigation: <b>${plot.irrigation_category}</b> | Area: ${plot.plot_area_ha} ha<br/>
          Risk Band: <b>${(plot.latest_risk_band ?? "not assessed").toUpperCase()}</b><br/>
          Active Alerts: <b>${plotAlerts}</b>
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
