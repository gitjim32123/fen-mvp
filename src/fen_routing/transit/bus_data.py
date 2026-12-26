import json
import zipfile
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from fen_routing.models.sources import DataFreshness

REQUIRED_GTFS_FILES = {
    "agency.txt",
    "routes.txt",
    "trips.txt",
    "stop_times.txt",
    "stops.txt",
}
CALENDAR_GTFS_FILES = {"calendar.txt", "calendar_dates.txt"}


@dataclass(frozen=True)
class BusDataStatus:
    loaded: bool
    status: str
    freshness: DataFreshness
    warning: str | None = None
    metadata: dict[str, Any] | None = None


class BusPilotDataRepository:
    def __init__(self, data_dir: str | Path) -> None:
        self._data_dir = Path(data_dir)

    @property
    def data_dir(self) -> Path:
        return self._data_dir

    @property
    def raw_dir(self) -> Path:
        return self._data_dir / "raw"

    @property
    def gtfs_dir(self) -> Path:
        return self._data_dir / "gtfs"

    @property
    def metadata_path(self) -> Path:
        return self._data_dir / "metadata.json"

    def status(self) -> BusDataStatus:
        metadata = self._read_metadata()
        timestamp = self._metadata_timestamp(metadata)
        freshness = DataFreshness(
            status=self._freshness_status(timestamp),
            source_timestamp=timestamp,
            retrieved_at=timestamp,
            warning=None if timestamp else "Bus data metadata timestamp is missing.",
        )

        if self._has_valid_gtfs():
            return BusDataStatus(
                loaded=True,
                status="available",
                freshness=freshness,
                warning="Bus routing uses scheduled BODS timetable data; realtime is not included.",
                metadata=metadata,
            )

        if self._has_raw_transxchange():
            return BusDataStatus(
                loaded=False,
                status="not_loaded",
                freshness=freshness,
                warning=(
                    "Raw TransXChange files are present, but validated GTFS is not available. "
                    "TransXChange conversion is required before OTP bus routing can be enabled."
                ),
                metadata=metadata,
            )

        return BusDataStatus(
            loaded=False,
            status="not_loaded",
            freshness=DataFreshness(status="not_loaded"),
            warning="BODS pilot GTFS timetable data is not loaded.",
            metadata=metadata,
        )

    def _has_valid_gtfs(self) -> bool:
        if not self.gtfs_dir.exists():
            return False
        files = {path.name for path in self.gtfs_dir.glob("*.txt")}
        if REQUIRED_GTFS_FILES.issubset(files) and files.intersection(CALENDAR_GTFS_FILES):
            return True
        return any(self._zip_has_required_gtfs(path) for path in self.gtfs_dir.glob("*.zip"))

    def _zip_has_required_gtfs(self, path: Path) -> bool:
        try:
            with zipfile.ZipFile(path) as archive:
                names = {Path(name).name for name in archive.namelist()}
        except zipfile.BadZipFile:
            return False
        return REQUIRED_GTFS_FILES.issubset(names) and bool(names.intersection(CALENDAR_GTFS_FILES))

    def _has_raw_transxchange(self) -> bool:
        if not self.raw_dir.exists():
            return False
        return any(path.suffix.lower() in {".xml", ".zip"} for path in self.raw_dir.iterdir())

    def _read_metadata(self) -> dict[str, Any]:
        if not self.metadata_path.exists():
            return {}
        try:
            return json.loads(self.metadata_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return {}

    def _metadata_timestamp(self, metadata: dict[str, Any]) -> datetime | None:
        value = (
            metadata.get("retrieved_at")
            or metadata.get("source_timestamp")
            or metadata.get("generated_at")
        )
        if not isinstance(value, str):
            return None
        try:
            return datetime.fromisoformat(value)
        except ValueError:
            return None

    def _freshness_status(self, timestamp: datetime | None) -> str:
        if timestamp is None:
            return "unknown"
        now = datetime.now(UTC)
        age_seconds = (now - timestamp.astimezone(UTC)).total_seconds()
        if age_seconds <= 24 * 60 * 60:
            return "fresh"
        if age_seconds <= 48 * 60 * 60:
            return "stale"
        return "stale"
