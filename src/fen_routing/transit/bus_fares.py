import json
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from fen_routing.models.cost import FareMetadata, FareQuote, FareSource
from fen_routing.models.route import RouteLeg, RouteOption
from fen_routing.models.sources import DataFreshness, VerifiedDataSource


@dataclass(frozen=True)
class BusFareDataStatus:
    loaded: bool
    status: str
    freshness: DataFreshness
    warning: str | None = None
    metadata: dict[str, Any] | None = None
    validation_status: str | None = None


@dataclass(frozen=True)
class BusFareRecord:
    fare_id: str
    amount_pence: float
    currency: str
    fare_product: str
    product_name: str | None
    product_type: str | None
    operator: str | None
    route_id: str | None
    route_short_name: str | None
    route_long_name: str | None
    origin_stop_id: str | None
    origin_stop_name: str | None
    destination_stop_id: str | None
    destination_stop_name: str | None
    valid_from: datetime | None
    valid_until: datetime | None
    source_dataset_id: str | None
    source_file: str | None


class BusFareRepository:
    def __init__(self, data_dir: str | Path) -> None:
        self._data_dir = Path(data_dir)

    @property
    def data_dir(self) -> Path:
        return self._data_dir

    @property
    def index_path(self) -> Path:
        return self._data_dir / "fares-index.json"

    @property
    def metadata_path(self) -> Path:
        return self._data_dir / "metadata.json"

    def status(self) -> BusFareDataStatus:
        metadata = self._read_metadata()
        timestamp = self._metadata_timestamp(metadata)
        freshness = DataFreshness(
            status=self._freshness_status(timestamp),
            source_timestamp=timestamp,
            retrieved_at=timestamp,
            warning=None if timestamp else "BODS fare dataset timestamp is missing.",
        )
        validation_status = _optional_str(metadata.get("validation_status"))

        if self.index_path.exists() and metadata.get("status") == "available":
            return BusFareDataStatus(
                loaded=True,
                status="available",
                freshness=freshness,
                warning=None,
                metadata=metadata,
                validation_status=validation_status,
            )

        if self.index_path.exists():
            return BusFareDataStatus(
                loaded=False,
                status="partial",
                freshness=freshness,
                warning="BODS fare index exists, but metadata does not mark it available.",
                metadata=metadata,
                validation_status=validation_status,
            )

        return BusFareDataStatus(
            loaded=False,
            status="not_loaded",
            freshness=DataFreshness(status="not_loaded"),
            warning="BODS bus fare data is not loaded.",
            metadata=metadata,
            validation_status=validation_status,
        )

    def quote_for_route(self, route: RouteOption) -> FareQuote:
        if route.mode != "bus":
            return FareQuote(
                status="not_applicable",
                confidence="HIGH",
                source="not_applicable",
                reason="Bus fare data applies only to bus routes.",
                freshness=DataFreshness(status="fresh"),
            )

        status = self.status()
        if not status.loaded:
            return self._unavailable_quote(
                status="not_loaded",
                reason=status.warning or "BODS bus fare data is not loaded.",
                freshness=status.freshness,
                source_status=status.status,
            )

        bus_legs = [leg for leg in route.legs if leg.mode == "BUS"]
        if len(bus_legs) != 1:
            return self._unavailable_quote(
                status="unavailable",
                reason="Exact fare matching currently requires exactly one BUS leg.",
                freshness=status.freshness,
            )

        leg = bus_legs[0]
        matches = self._matching_records(leg)
        if len(matches) == 1:
            return self._available_quote(matches[0], leg, status)
        if len(matches) > 1:
            return self._unavailable_quote(
                status="unavailable",
                reason="Multiple matching fare products found; exact fare is ambiguous.",
                freshness=status.freshness,
            )
        return self._unavailable_quote(
            status="unavailable",
            reason="No matching fare product found.",
            freshness=status.freshness,
        )

    def _matching_records(self, leg: RouteLeg) -> list[BusFareRecord]:
        return [
            record
            for record in self._records()
            if self._record_matches(record, leg)
        ]

    def _record_matches(self, record: BusFareRecord, leg: RouteLeg) -> bool:
        if (record.product_type or "").lower() not in {"single", "adult_single"}:
            return False
        if record.operator and _norm(record.operator) != _norm(leg.operator):
            return False
        if not self._route_matches(record, leg):
            return False
        return self._stops_match(record, leg)

    def _route_matches(self, record: BusFareRecord, leg: RouteLeg) -> bool:
        if record.route_short_name and _norm(record.route_short_name) == _norm(
            leg.route_short_name
        ):
            return True
        if record.route_long_name and _norm(record.route_long_name) == _norm(leg.route_long_name):
            return True
        return bool(record.route_id and _norm(record.route_id) == _norm(leg.route_id))

    def _stops_match(self, record: BusFareRecord, leg: RouteLeg) -> bool:
        has_stop_pair = bool(
            record.origin_stop_id
            or record.destination_stop_id
            or record.origin_stop_name
            or record.destination_stop_name
        )
        if not has_stop_pair:
            return True
        origin_matches = (
            record.origin_stop_id
            and _norm(record.origin_stop_id) == _norm(leg.from_stop_id)
        ) or (
            record.origin_stop_name
            and _norm(record.origin_stop_name) == _norm(leg.from_stop_name)
        )
        destination_matches = (
            record.destination_stop_id
            and _norm(record.destination_stop_id) == _norm(leg.to_stop_id)
        ) or (
            record.destination_stop_name
            and _norm(record.destination_stop_name) == _norm(leg.to_stop_name)
        )
        return bool(origin_matches and destination_matches)

    def _available_quote(
        self,
        record: BusFareRecord,
        leg: RouteLeg,
        status: BusFareDataStatus,
    ) -> FareQuote:
        return FareQuote(
            status="available",
            amount_pence=record.amount_pence,
            currency=record.currency,
            confidence="HIGH",
            source="bods_fares",
            freshness=status.freshness,
            fare_source=FareSource(
                dataset_id=record.source_dataset_id,
                dataset_path=str(self.index_path),
                source_url=_optional_str((status.metadata or {}).get("source_url")),
                source_sha256=_optional_str((status.metadata or {}).get("source_sha256")),
                licence=_optional_str((status.metadata or {}).get("licence")),
            ),
            metadata=FareMetadata(
                fare_id=record.fare_id,
                operator=record.operator or leg.operator,
                route_id=record.route_id or leg.route_id,
                route_short_name=record.route_short_name or leg.route_short_name,
                route_long_name=record.route_long_name or leg.route_long_name,
                origin_stop_id=record.origin_stop_id or leg.from_stop_id,
                origin_stop_name=record.origin_stop_name or leg.from_stop_name,
                destination_stop_id=record.destination_stop_id or leg.to_stop_id,
                destination_stop_name=record.destination_stop_name or leg.to_stop_name,
                fare_product=record.fare_product,
                product_name=record.product_name,
                product_type=record.product_type,
                valid_from=record.valid_from,
                valid_until=record.valid_until,
                matched_criteria=self._matched_criteria(record),
                validation_status=status.validation_status,
            ),
            source_metadata=[
                self._source_metadata(
                    status="available",
                    confidence="HIGH",
                    freshness=status.freshness,
                    warning=None,
                )
            ],
        )

    def _unavailable_quote(
        self,
        *,
        status: str,
        reason: str,
        freshness: DataFreshness,
        source_status: str = "available",
    ) -> FareQuote:
        return FareQuote(
            status=status,  # type: ignore[arg-type]
            confidence="UNAVAILABLE",
            source="bods_fares",
            reason=reason,
            warning=reason,
            freshness=freshness,
            source_metadata=[
                self._source_metadata(
                    status=source_status,
                    confidence="UNAVAILABLE" if source_status != "available" else "HIGH",
                    freshness=freshness,
                    warning=reason,
                )
            ],
        )

    def _source_metadata(
        self,
        *,
        status: str,
        confidence: str,
        freshness: DataFreshness,
        warning: str | None,
    ) -> VerifiedDataSource:
        return VerifiedDataSource(
            name="BODS bus fares",
            kind="bus_fares",
            status=status,  # type: ignore[arg-type]
            confidence=confidence,  # type: ignore[arg-type]
            freshness=freshness,
            warning=warning,
        )

    def _matched_criteria(self, record: BusFareRecord) -> list[str]:
        criteria = ["operator", "route", "fare_product"]
        if record.origin_stop_id or record.origin_stop_name:
            criteria.append("origin_stop")
        if record.destination_stop_id or record.destination_stop_name:
            criteria.append("destination_stop")
        return criteria

    def _records(self) -> list[BusFareRecord]:
        try:
            payload = json.loads(self.index_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return []
        rows = payload.get("fares") if isinstance(payload, dict) else None
        if not isinstance(rows, list):
            return []
        return [record for row in rows if (record := _record_from_mapping(row)) is not None]

    def _read_metadata(self) -> dict[str, Any]:
        if not self.metadata_path.exists():
            return {}
        try:
            return json.loads(self.metadata_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return {}

    def _metadata_timestamp(self, metadata: dict[str, Any]) -> datetime | None:
        value = (
            metadata.get("dataset_timestamp")
            or metadata.get("retrieved_at")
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
        if age_seconds <= 7 * 24 * 60 * 60:
            return "fresh"
        if age_seconds <= 31 * 24 * 60 * 60:
            return "stale"
        return "stale"


def _record_from_mapping(row: Any) -> BusFareRecord | None:
    if not isinstance(row, dict):
        return None
    try:
        return BusFareRecord(
            fare_id=str(row["fare_id"]),
            amount_pence=float(row["amount_pence"]),
            currency=str(row.get("currency") or "GBP"),
            fare_product=str(row["fare_product"]),
            product_name=_optional_str(row.get("product_name")),
            product_type=_optional_str(row.get("product_type")),
            operator=_optional_str(row.get("operator")),
            route_id=_optional_str(row.get("route_id")),
            route_short_name=_optional_str(row.get("route_short_name")),
            route_long_name=_optional_str(row.get("route_long_name")),
            origin_stop_id=_optional_str(row.get("origin_stop_id")),
            origin_stop_name=_optional_str(row.get("origin_stop_name")),
            destination_stop_id=_optional_str(row.get("destination_stop_id")),
            destination_stop_name=_optional_str(row.get("destination_stop_name")),
            valid_from=_parse_datetime(row.get("valid_from")),
            valid_until=_parse_datetime(row.get("valid_until")),
            source_dataset_id=_optional_str(row.get("source_dataset_id")),
            source_file=_optional_str(row.get("source_file")),
        )
    except (KeyError, TypeError, ValueError):
        return None


def _parse_datetime(value: Any) -> datetime | None:
    if not isinstance(value, str) or not value:
        return None
    try:
        return datetime.fromisoformat(value)
    except ValueError:
        return None


def _optional_str(value: Any) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _norm(value: str | None) -> str:
    return " ".join((value or "").casefold().split())
