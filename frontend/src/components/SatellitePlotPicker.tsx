import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { addSatelliteLayerControl } from "./LeafletMap";
import { acresToHa } from "../utils/credit";

interface SatellitePlotPickerProps {
  latitude: number;
  longitude: number;
  acres: number;
  onChange: (lat: number, lng: number) => void;
  height?: number;
}

export function SatellitePlotPicker({
  latitude,
  longitude,
  acres,
  onChange,
  height = 310,
}: SatellitePlotPickerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);
  const boundaryRef = useRef<L.Circle | null>(null);
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [latitude, longitude],
      zoom: 14,
      scrollWheelZoom: true,
    });
    addSatelliteLayerControl(map);

    // Approximate farm radius in meters from area in acres
    const areaSqM = Math.max(0.25, acresToHa(acres)) * 10000;
    const radiusMeters = Math.sqrt(areaSqM / Math.PI);

    const boundary = L.circle([latitude, longitude], {
      radius: radiusMeters,
      color: "#34d399",
      weight: 2,
      fillColor: "#10b981",
      fillOpacity: 0.25,
    }).addTo(map);

    const marker = L.circleMarker([latitude, longitude], {
      radius: 9,
      color: "#ffffff",
      weight: 3,
      fillColor: "#10b981",
      fillOpacity: 1,
    }).addTo(map);

    map.on("click", (e: L.LeafletMouseEvent) => {
      const nextLat = Number(e.latlng.lat.toFixed(5));
      const nextLng = Number(e.latlng.lng.toFixed(5));
      onChangeRef.current(nextLat, nextLng);
    });

    mapRef.current = map;
    markerRef.current = marker;
    boundaryRef.current = boundary;

    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
      boundaryRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const marker = markerRef.current;
    const boundary = boundaryRef.current;
    if (!map || !marker || !boundary) return;

    marker.setLatLng([latitude, longitude]);
    boundary.setLatLng([latitude, longitude]);

    const areaSqM = Math.max(0.25, acresToHa(acres)) * 10000;
    boundary.setRadius(Math.sqrt(areaSqM / Math.PI));

    if (!map.getBounds().contains([latitude, longitude])) {
      map.panTo([latitude, longitude]);
    }
  }, [latitude, longitude, acres]);

  return (
    <div
      ref={containerRef}
      style={{
        height: `${height}px`,
        width: "100%",
        borderRadius: "10px",
        border: "2px solid #a7f3d0",
        cursor: "crosshair",
        zIndex: 1,
      }}
    />
  );
}
