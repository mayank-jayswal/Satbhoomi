"""Connectors for synthetic APMC wheat price records and district yield context."""

from __future__ import annotations

from datetime import date
from pathlib import Path

import pandas as pd

from app.core.config import get_settings


class MarketDataConnector:
    """Loads synthetic APMC wheat modal prices and district-level aggregate yield CSVs."""

    def __init__(self, data_dir: Path | None = None) -> None:
        settings = get_settings()
        self.data_dir = data_dir or settings.DATA_DIR

    def load_apmc_prices(
        self,
        csv_path: Path | None = None,
        market: str | None = None,
    ) -> pd.DataFrame:
        """Load APMC wheat price series with columns: date, market, commodity, modal_price, min_price, max_price."""
        path = csv_path or (self.data_dir / "apmc_prices.csv")
        df = pd.read_csv(path)
        df["date"] = pd.to_datetime(df["date"]).dt.date
        for col in ("modal_price", "min_price", "max_price"):
            df[col] = pd.to_numeric(df[col], errors="coerce")
        if market:
            df = df[df["market"].str.lower() == market.lower()]
        return df.sort_values("date").reset_index(drop=True)

    def load_district_yield(self, csv_path: Path | None = None) -> pd.DataFrame:
        """Load aggregate synthetic Anand district wheat yield (context only, never plot ground truth)."""
        path = csv_path or (self.data_dir / "district_yield.csv")
        df = pd.read_csv(path)
        df["yield_kg_ha"] = pd.to_numeric(df["yield_kg_ha"], errors="coerce")
        return df

    @staticmethod
    def filter_prices_window(
        prices_df: pd.DataFrame,
        start_date: date,
        end_date: date,
    ) -> pd.DataFrame:
        """Return price records strictly inside [start_date, end_date]."""
        if prices_df.empty:
            return prices_df.copy()
        mask = (prices_df["date"] >= start_date) & (prices_df["date"] <= end_date)
        return prices_df.loc[mask].copy()
