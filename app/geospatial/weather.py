"""NASA POWER daily precipitation connector with local JSON caching.

Note on spatial resolution:
    NASA POWER returns gridded meteorological estimates at ~0.5° x 0.5°
    (~55 km x 55 km at Anand's latitude). All 21 Anand district plots share
    this district-centroid precipitation series, which cannot capture
    sub-grid convective rainfall variability.
"""

from __future__ import annotations

import json
import logging
from datetime import date
from pathlib import Path

import httpx
import pandas as pd

from app.core.config import get_settings
from app.geospatial.seasons import parse_season_window

logger = logging.getLogger(__name__)

NASA_POWER_URL = "https://power.larc.nasa.gov/api/temporal/daily/point"
ANAND_CENTROID_LAT = 22.56
ANAND_CENTROID_LON = 72.95
MISSING_SENTINEL = -999.0


class WeatherConnector:
    """Fetches and caches daily PRECTOTCORR precipitation from NASA POWER."""

    def __init__(self, cache_dir: Path | None = None) -> None:
        settings = get_settings()
        self.cache_dir = cache_dir or settings.WEATHER_CACHE_DIR
        self.cache_dir.mkdir(parents=True, exist_ok=True)

    def _cache_path(self, season: str, lat: float, lon: float) -> Path:
        return self.cache_dir / f"nasa_power_{season}_{lat:.2f}_{lon:.2f}.json"

    async def fetch_season_precipitation(
        self,
        season: str,
        lat: float = ANAND_CENTROID_LAT,
        lon: float = ANAND_CENTROID_LON,
        force_refresh: bool = False,
    ) -> pd.DataFrame:
        """Fetch daily PRECTOTCORR (mm/day) for a Rabi season (Nov 1 - Apr 15).

        Returns a DataFrame with columns: ['date', 'prectotcorr_mm'].
        Uses local JSON cache when available to avoid repeated API calls.
        """
        window = parse_season_window(season)
        cache_file = self._cache_path(season, lat, lon)

        if cache_file.exists() and not force_refresh:
            payload = json.loads(cache_file.read_text(encoding="utf-8"))
            return self._parse_payload(payload)

        params = {
            "parameters": "PRECTOTCORR",
            "community": "AG",
            "longitude": lon,
            "latitude": lat,
            "start": window.start_date.strftime("%Y%m%d"),
            "end": window.end_date.strftime("%Y%m%d"),
            "format": "JSON",
        }
        try:
            async with httpx.AsyncClient(timeout=25.0) as client:
                resp = await client.get(NASA_POWER_URL, params=params)
                resp.raise_for_status()
                payload = resp.json()
            cache_file.write_text(json.dumps(payload, indent=2), encoding="utf-8")
            logger.info("Cached NASA POWER precipitation for season %s to %s", season, cache_file)
            return self._parse_payload(payload)
        except Exception as exc:
            logger.warning("NASA POWER request failed for season %s (%s); checking cache.", season, exc)
            if cache_file.exists():
                payload = json.loads(cache_file.read_text(encoding="utf-8"))
                return self._parse_payload(payload)
            raise

    @staticmethod
    def _parse_payload(payload: dict) -> pd.DataFrame:
        """Convert NASA POWER JSON response into a clean date-sorted DataFrame."""
        raw_series = (
            payload.get("properties", {})
            .get("parameter", {})
            .get("PRECTOTCORR", {})
        )
        records = []
        for ymd, val in sorted(raw_series.items()):
            dt = date(int(ymd[0:4]), int(ymd[4:6]), int(ymd[6:8]))
            precip = 0.0 if val is None or float(val) <= MISSING_SENTINEL else max(0.0, float(val))
            records.append({"date": dt, "prectotcorr_mm": precip})
        df = pd.DataFrame(records)
        if df.empty:
            return pd.DataFrame(columns=["date", "prectotcorr_mm"])
        return df.sort_values("date").reset_index(drop=True)
