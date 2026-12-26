import json
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from fen_routing.models.sources import DataFreshness


@dataclass(frozen=True)
class PublicTransportDataStatus:
    loaded: bool
    status: str
    freshness: DataFreshness
    warning: str | None = None
    metadata: dict[str, Any] | None = None


class PublicTransportPilotGraphRepository:
    def __init__(self, graph_dir: str | Path) -> None:
        self._graph_dir = Path(graph_dir)

    @property
    def graph_dir(self) -> Path:
        return self._graph_dir

    @property
    def graph_path(self) -> Path:
        return self._graph_dir / "data" / "graph" / "graph.obj"

    @property
    def metadata_path(self) -> Path:
        return self._graph_dir / "build-metadata.json"

    def status(self) -> PublicTransportDataStatus:
        metadata = self._read_metadata()
        timestamp = self._metadata_timestamp(metadata)
        freshness = DataFreshness(
            status=self._freshness_status(timestamp),
            source_timestamp=timestamp,
            retrieved_at=timestamp,
            warning=None if timestamp else "Public-transport pilot build timestamp is missing.",
        )

        if metadata.get("status") == "success" and self.graph_path.exists():
            return PublicTransportDataStatus(
                loaded=True,
                status="available",
                freshness=freshness,
                warning=(
                    "Public transport routing uses scheduled BODS bus and rail "
                    "timetable data from the combined pilot graph. Realtime/Darwin and fares "
                    "are not included."
                ),
                metadata=metadata,
            )

        return PublicTransportDataStatus(
            loaded=False,
            status="not_loaded",
            freshness=DataFreshness(status="not_loaded"),
            warning=(
                "Combined public-transport pilot OTP graph is not loaded. Run "
                "scripts/build-otp-public-transport-pilot-graph.ps1."
            ),
            metadata=metadata,
        )

    def _read_metadata(self) -> dict[str, Any]:
        if not self.metadata_path.exists():
            return {}
        try:
            return json.loads(self.metadata_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return {}

    def _metadata_timestamp(self, metadata: dict[str, Any]) -> datetime | None:
        value = metadata.get("build_completed_at") or metadata.get("build_started_at")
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
        return "stale"
