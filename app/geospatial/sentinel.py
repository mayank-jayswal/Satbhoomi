"""Sentinel-2 Level-2A geospatial processor via Microsoft Planetary Computer STAC.

Implements:
- UTC-bounded STAC catalog search around plot centroids (100 m buffer)
- Scene Classification Layer (SCL) cloud/shadow/cirrus/snow/invalid pixel masking
- Processing Baseline (PB) 04.00 BOA_ADD_OFFSET (-1000) radiometric correction
- NDVI calculation and per-date spatial aggregation with local Parquet/JSON caching
"""

from __future__ import annotations

import json
import logging
import math
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import odc.stac
import pandas as pd
import planetary_computer
import pystac_client

from app.core.config import get_settings
from app.geospatial.seasons import parse_season_window

logger = logging.getLogger(__name__)

STAC_API_URL = "https://planetarycomputer.microsoft.com/api/stac/v1"
SENTINEL2_COLLECTION = "sentinel-2-l2a"

# SCL classes to exclude per Sentinel-2 L2A specification:
# 0: NO_DATA, 3: CLOUD_SHADOWS, 8: CLOUD_MEDIUM_PROBABILITY,
# 9: CLOUD_HIGH_PROBABILITY, 10: THIN_CIRRUS, 11: SNOW_ICE
EXCLUDED_SCL_CLASSES = frozenset({0, 3, 8, 9, 10, 11})

QUANTIFICATION_VALUE = 10000.0
PB04_BOA_ADD_OFFSET = -1000.0
PB04_TRANSITION_DATE = date(2022, 1, 25)


def build_plot_bbox(latitude: float, longitude: float, buffer_meters: float = 100.0) -> list[float]:
    """Build [min_lon, min_lat, max_lon, max_lat] bounding box around a centroid."""
    lat_rad = math.radians(latitude)
    dlat = buffer_meters / 111320.0
    cos_lat = max(math.cos(lat_rad), 1e-6)
    dlon = buffer_meters / (111320.0 * cos_lat)
    return [longitude - dlon, latitude - dlat, longitude + dlon, latitude + dlat]


def _parse_processing_version(properties: dict[str, Any]) -> float | None:
    """Extract numeric processing baseline version from STAC item properties."""
    for key in ("processing:version", "s2:processing_baseline"):
        raw = properties.get(key)
        if raw is None:
            continue
        try:
            return float(str(raw).strip())
        except ValueError:
            continue
    return None


def requires_pb04_offset(properties: dict[str, Any], scene_date: date) -> bool:
    """Return True if Sentinel-2 PB 04.00 BOA_ADD_OFFSET (-1000) must be applied.

    ESA introduced a +1000 DN radiometric offset in Processing Baseline 04.00
    (rolled out operationally on 2022-01-25 and backfilled onto reprocessed
    Planetary Computer scenes). Failing to add BOA_ADD_OFFSET = -1000 inflates
    B04/B08 reflectance by +0.10 and systematically depresses NDVI.
    """
    version = _parse_processing_version(properties)
    if version is not None and version >= 4.0:
        return True
    return scene_date >= PB04_TRANSITION_DATE


def compute_ndvi_from_arrays(
    b04_dn: np.ndarray,
    b08_dn: np.ndarray,
    scl: np.ndarray,
    boa_add_offset: float = 0.0,
    quantification_value: float = QUANTIFICATION_VALUE,
) -> tuple[float | None, int]:
    """Compute mean NDVI and valid pixel count from B04, B08, and SCL pixel arrays.

    Rules enforced:
    1. Exclude DN == 0 (no-data) in B04 or B08 and any non-finite pixels.
    2. Exclude SCL classes {0, 3, 8, 9, 10, 11}.
    3. Apply radiometric formula: reflectance = (DN + BOA_ADD_OFFSET) / QUANTIFICATION_VALUE.
    4. Exclude pixels where (rho_B08 + rho_B04) <= 0.
    5. Compute NDVI = (rho_B08 - rho_B04) / (rho_B08 + rho_B04).
    """
    b04 = np.asarray(b04_dn, dtype=np.float64)
    b08 = np.asarray(b08_dn, dtype=np.float64)
    scl_arr = np.asarray(scl)

    valid_mask = (
        np.isfinite(b04)
        & np.isfinite(b08)
        & np.isfinite(scl_arr)
        & (b04 != 0.0)
        & (b08 != 0.0)
        & (~np.isin(scl_arr.astype(np.int64, copy=False), list(EXCLUDED_SCL_CLASSES)))
    )
    if not np.any(valid_mask):
        return None, 0

    # Radiometric scaling with PB 04.00 BOA_ADD_OFFSET (-1000 when applicable).
    rho_b04 = (b04[valid_mask] + boa_add_offset) / quantification_value
    rho_b08 = (b08[valid_mask] + boa_add_offset) / quantification_value

    denom = rho_b08 + rho_b04
    positive_denom = denom > 0.0
    if not np.any(positive_denom):
        return None, 0

    ndvi_vals = (rho_b08[positive_denom] - rho_b04[positive_denom]) / denom[positive_denom]
    ndvi_vals = np.clip(ndvi_vals, -1.0, 1.0)
    return float(np.mean(ndvi_vals)), int(ndvi_vals.size)


class Sentinel2Processor:
    """Queries Planetary Computer STAC for Sentinel-2 L2A and computes plot NDVI series."""

    def __init__(self, cache_dir: Path | None = None, stac_url: str = STAC_API_URL) -> None:
        settings = get_settings()
        self.cache_dir = cache_dir or settings.STAC_CACHE_DIR
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self.stac_url = stac_url

    def _cache_file(
        self,
        plot_code: str,
        start_date: date,
        end_date: date,
        apply_pb04_correction: bool,
    ) -> Path:
        tag = "pb04" if apply_pb04_correction else "raw"
        return self.cache_dir / f"{plot_code}_{start_date.isoformat()}_{end_date.isoformat()}_{tag}.parquet"

    def search_items(
        self,
        latitude: float,
        longitude: float,
        start_date: date,
        end_date: date,
        buffer_meters: float = 100.0,
        max_cloud_cover: float = 85.0,
    ) -> list[Any]:
        """Search Planetary Computer STAC using UTC timestamps for Sentinel-2 L2A scenes."""
        bbox = build_plot_bbox(latitude, longitude, buffer_meters=buffer_meters)
        utc_range = f"{start_date.isoformat()}T00:00:00Z/{end_date.isoformat()}T23:59:59Z"
        catalog = pystac_client.Client.open(
            self.stac_url,
            modifier=planetary_computer.sign_inplace,
        )
        search = catalog.search(
            collections=[SENTINEL2_COLLECTION],
            bbox=bbox,
            datetime=utc_range,
            query={"eo:cloud_cover": {"lt": max_cloud_cover}},
        )
        return list(search.items())

    def fetch_ndvi_timeseries(
        self,
        plot_code: str,
        latitude: float,
        longitude: float,
        start_date: date,
        end_date: date,
        buffer_meters: float = 100.0,
        apply_pb04_correction: bool = True,
        use_cache: bool = True,
    ) -> pd.DataFrame:
        """Fetch and aggregate per-date Sentinel-2 NDVI for a plot centroid.

        Returns a DataFrame with columns: ['date', 'ndvi_mean', 'valid_pixel_count'].
        """
        cache_path = self._cache_file(plot_code, start_date, end_date, apply_pb04_correction)
        if use_cache and cache_path.exists():
            df = pd.read_parquet(cache_path)
            if not df.empty:
                df["date"] = pd.to_datetime(df["date"]).dt.date
            return df

        bbox = build_plot_bbox(latitude, longitude, buffer_meters=buffer_meters)
        items = self.search_items(
            latitude=latitude,
            longitude=longitude,
            start_date=start_date,
            end_date=end_date,
            buffer_meters=buffer_meters,
        )
        if not items:
            empty_df = pd.DataFrame(columns=["date", "ndvi_mean", "valid_pixel_count"])
            if use_cache:
                empty_df.to_parquet(cache_path, index=False)
            return empty_df

        # Persist STAC search metadata snapshot for geospatial provenance.
        meta_path = cache_path.with_suffix(".geojson")
        meta_payload = {
            "type": "FeatureCollection",
            "features": [
                {
                    "type": "Feature",
                    "id": item.id,
                    "geometry": item.geometry,
                    "properties": {
                        "datetime": item.properties.get("datetime"),
                        "s2:processing_baseline": item.properties.get("s2:processing_baseline"),
                        "processing:version": item.properties.get("processing:version"),
                        "eo:cloud_cover": item.properties.get("eo:cloud_cover"),
                    },
                }
                for item in items
            ],
        }
        meta_path.write_text(json.dumps(meta_payload, indent=2), encoding="utf-8")

        # Load B04 (10m), B08 (10m), and SCL (20m -> nearest-neighbor resampled to 10m).
        ds = odc.stac.load(
            items,
            bands=["B04", "B08", "SCL"],
            bbox=bbox,
            resolution=10,
            resampling={"SCL": "nearest", "*": "bilinear"},
            groupby="solar_day",
        )

        # Map acquisition date -> item properties for PB 04.00 determination.
        date_props: dict[date, dict[str, Any]] = {}
        for item in items:
            dt_str = item.properties.get("datetime") or ""
            if dt_str:
                dt_utc = datetime.fromisoformat(dt_str.replace("Z", "+00:00")).astimezone(timezone.utc)
                date_props.setdefault(dt_utc.date(), item.properties)

        rows: list[dict[str, Any]] = []
        for idx, t_val in enumerate(ds["time"].values):
            obs_date = pd.Timestamp(t_val).date()
            props = date_props.get(obs_date, {})
            offset = (
                PB04_BOA_ADD_OFFSET
                if (apply_pb04_correction and requires_pb04_offset(props, obs_date))
                else 0.0
            )
            b04_arr = ds["B04"].isel(time=idx).values
            b08_arr = ds["B08"].isel(time=idx).values
            scl_arr = ds["SCL"].isel(time=idx).values
            ndvi_mean, valid_px = compute_ndvi_from_arrays(
                b04_dn=b04_arr,
                b08_dn=b08_arr,
                scl=scl_arr,
                boa_add_offset=offset,
            )
            if ndvi_mean is not None and valid_px > 0:
                rows.append(
                    {
                        "date": obs_date,
                        "ndvi_mean": round(ndvi_mean, 6),
                        "valid_pixel_count": valid_px,
                    }
                )

        result_df = (
            pd.DataFrame(rows, columns=["date", "ndvi_mean", "valid_pixel_count"])
            .sort_values("date")
            .reset_index(drop=True)
        )
        if use_cache:
            result_df.to_parquet(cache_path, index=False)
        return result_df

    def compare_pb04_correction(
        self,
        plot_code: str,
        latitude: float,
        longitude: float,
        seasons: list[str] | tuple[str, ...],
        buffer_meters: float = 100.0,
        max_cloud_cover: float = 35.0,
        max_items_per_season: int | None = None,
    ) -> pd.DataFrame:
        """Compare seasonal peak NDVI before vs. after PB 04.00 BOA_ADD_OFFSET correction.

        Loads each season's STAC pixel cube once and computes both raw (offset=0)
        and PB 04.00 corrected (offset=-1000) NDVI on the identical valid pixel mask.
        """
        bbox = build_plot_bbox(latitude, longitude, buffer_meters=buffer_meters)
        report_rows: list[dict[str, Any]] = []
        for season in seasons:
            win = parse_season_window(season)
            items = self.search_items(
                latitude=latitude,
                longitude=longitude,
                start_date=win.start_date,
                end_date=win.end_date,
                buffer_meters=buffer_meters,
                max_cloud_cover=max_cloud_cover,
            )
            if max_items_per_season is not None and len(items) > max_items_per_season:
                # Sample evenly across the season window so peak vegetative dates are included.
                step = max(1, len(items) // max_items_per_season)
                items = items[::step][:max_items_per_season]
            if not items:
                report_rows.append(
                    {
                        "season": season,
                        "raw_peak_ndvi": None,
                        "pb04_corrected_peak_ndvi": None,
                        "peak_shift": None,
                        "observations": 0,
                    }
                )
                continue

            ds = odc.stac.load(
                items,
                bands=["B04", "B08", "SCL"],
                bbox=bbox,
                resolution=10,
                resampling={"SCL": "nearest", "*": "bilinear"},
                groupby="solar_day",
            )
            date_props: dict[date, dict[str, Any]] = {}
            for item in items:
                dt_str = item.properties.get("datetime") or ""
                if dt_str:
                    dt_utc = datetime.fromisoformat(dt_str.replace("Z", "+00:00")).astimezone(timezone.utc)
                    date_props.setdefault(dt_utc.date(), item.properties)

            raw_vals: list[float] = []
            corr_vals: list[float] = []
            for idx, t_val in enumerate(ds["time"].values):
                obs_date = pd.Timestamp(t_val).date()
                props = date_props.get(obs_date, {})
                b04_arr = ds["B04"].isel(time=idx).values
                b08_arr = ds["B08"].isel(time=idx).values
                scl_arr = ds["SCL"].isel(time=idx).values

                raw_ndvi, raw_px = compute_ndvi_from_arrays(b04_arr, b08_arr, scl_arr, boa_add_offset=0.0)
                offset = PB04_BOA_ADD_OFFSET if requires_pb04_offset(props, obs_date) else 0.0
                corr_ndvi, corr_px = compute_ndvi_from_arrays(b04_arr, b08_arr, scl_arr, boa_add_offset=offset)
                if raw_ndvi is not None and raw_px > 0:
                    raw_vals.append(raw_ndvi)
                if corr_ndvi is not None and corr_px > 0:
                    corr_vals.append(corr_ndvi)

            raw_peak = round(float(max(raw_vals)), 6) if raw_vals else None
            corr_peak = round(float(max(corr_vals)), 6) if corr_vals else None
            delta = (
                round(corr_peak - raw_peak, 6)
                if raw_peak is not None and corr_peak is not None
                else None
            )
            report_rows.append(
                {
                    "season": season,
                    "raw_peak_ndvi": raw_peak,
                    "pb04_corrected_peak_ndvi": corr_peak,
                    "peak_shift": delta,
                    "observations": len(corr_vals),
                }
            )
        return pd.DataFrame(report_rows)
