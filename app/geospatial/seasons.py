"""Rabi season calendar utilities and temporal cut-off definitions."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

RABI_SEASONS: tuple[str, ...] = (
    "2020-21",
    "2021-22",
    "2022-23",
    "2023-24",
    "2024-25",
)


@dataclass(frozen=True)
class SeasonWindow:
    """Canonical date boundaries for an Indian Rabi wheat season (Nov 1 - Apr 15)."""

    season: str
    start_date: date
    early_end_date: date
    cutoff_date: date
    end_date: date
    checkpoints: tuple[date, date, date]

    @property
    def utc_start(self) -> str:
        """Return UTC ISO start boundary for STAC queries."""
        return f"{self.start_date.isoformat()}T00:00:00Z"

    @property
    def utc_end(self) -> str:
        """Return UTC ISO end boundary for STAC queries."""
        return f"{self.end_date.isoformat()}T23:59:59Z"


def parse_season_window(season: str) -> SeasonWindow:
    """Parse a 'YYYY-YY' Rabi season label into exact calendar boundaries.

    Rabi season runs from November 1 of the start year through April 15 of the
    following year. In-season credit assessment features are strictly capped at
    January 31 (cutoff_date), and Raksha checkpoints occur on Dec 15, Jan 15,
    and Jan 31.
    """
    parts = season.strip().split("-")
    if len(parts) != 2 or len(parts[0]) != 4 or len(parts[1]) != 2:
        raise ValueError(f"Invalid Rabi season format '{season}'. Expected 'YYYY-YY', e.g. '2023-24'.")
    start_year = int(parts[0])
    end_year = start_year + 1
    expected_suffix = str(end_year)[-2:]
    if parts[1] != expected_suffix:
        raise ValueError(
            f"Season '{season}' has inconsistent year suffix; expected '{start_year}-{expected_suffix}'."
        )
    return SeasonWindow(
        season=season,
        start_date=date(start_year, 11, 1),
        early_end_date=date(start_year, 12, 15),
        cutoff_date=date(end_year, 1, 31),
        end_date=date(end_year, 4, 15),
        checkpoints=(
            date(start_year, 12, 15),
            date(end_year, 1, 15),
            date(end_year, 1, 31),
        ),
    )


def prior_seasons_for(season: str, available_seasons: list[str] | tuple[str, ...] = RABI_SEASONS) -> list[str]:
    """Return chronologically earlier seasons strictly before `season`."""
    target_start = int(season.split("-")[0])
    earlier = [s for s in available_seasons if int(s.split("-")[0]) < target_start]
    return sorted(earlier, key=lambda s: int(s.split("-")[0]))
