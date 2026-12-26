import argparse
import hashlib
import json
import sys
import zipfile
from collections.abc import Iterable, Iterator
from dataclasses import asdict, dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from xml.etree import ElementTree

REQUIRED_INDEX_FIELDS = {
    "fare_id",
    "amount_pence",
    "currency",
    "fare_product",
    "product_type",
}


class BusFaresPipelineError(RuntimeError):
    pass


@dataclass(frozen=True)
class NormalizedFareRecord:
    fare_id: str
    amount_pence: float
    currency: str
    fare_product: str
    product_name: str | None = None
    product_type: str | None = None
    operator: str | None = None
    route_id: str | None = None
    route_short_name: str | None = None
    route_long_name: str | None = None
    origin_stop_id: str | None = None
    origin_stop_name: str | None = None
    destination_stop_id: str | None = None
    destination_stop_name: str | None = None
    valid_from: str | None = None
    valid_until: str | None = None
    source_dataset_id: str | None = None
    source_file: str | None = None


def sha256_file(path: str | Path) -> str:
    digest = hashlib.sha256()
    with Path(path).open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def validate_fares_dataset(path: str | Path) -> dict[str, Any]:
    source_path = Path(path)
    report: dict[str, Any] = {
        "input_path": str(source_path),
        "generated_at": _utc_now(),
        "fatal_errors": [],
        "warnings": [],
        "files": {},
        "validation_status": "unavailable",
    }

    try:
        for name, content in _iter_input_files(source_path):
            file_report = _validate_one_file(name, content)
            report["files"][name] = file_report
            for error in file_report["fatal_errors"]:
                report["fatal_errors"].append({"file": name, **error})
    except (FileNotFoundError, zipfile.BadZipFile, ElementTree.ParseError) as exc:
        report["fatal_errors"].append({"code": "dataset_read_error", "message": str(exc)})

    if not report["files"] and not report["fatal_errors"]:
        report["fatal_errors"].append({"code": "empty_dataset", "message": "No fare files found."})

    report["validation_status"] = "available" if not report["fatal_errors"] else "unavailable"
    return report


def build_fares_index(
    input_path: str | Path,
    output_path: str | Path,
    metadata_path: str | Path,
    *,
    source_url: str | None = None,
) -> dict[str, Any]:
    source_path = Path(input_path)
    target = Path(output_path)
    metadata_target = Path(metadata_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    metadata_target.parent.mkdir(parents=True, exist_ok=True)

    validation = validate_fares_dataset(source_path)
    if validation["fatal_errors"]:
        raise BusFaresPipelineError("BODS fares dataset validation failed.")

    records = list(_extract_records(source_path))
    if not records:
        raise BusFaresPipelineError("No exact-match fare records could be extracted.")

    metadata: dict[str, Any] = {
        "source": "BODS fares",
        "source_url": source_url,
        "source_path": str(source_path),
        "source_sha256": sha256_file(source_path),
        "retrieved_at": _utc_now(),
        "dataset_timestamp": _metadata_timestamp(source_path),
        "licence": "UK Open Government Licence",
        "validation_status": validation["validation_status"],
        "validation": validation,
        "record_count": len(records),
        "status": "available",
    }
    index = {
        "schema_version": "phase-5f-bods-fares-v1",
        "generated_at": _utc_now(),
        "source_metadata": metadata,
        "fares": [asdict(record) for record in records],
    }
    target.write_text(json.dumps(index, indent=2), encoding="utf-8")
    metadata_target.write_text(json.dumps(metadata, indent=2), encoding="utf-8")
    return index


def _validate_one_file(name: str, content: bytes) -> dict[str, Any]:
    report: dict[str, Any] = {"fatal_errors": [], "warnings": []}
    suffix = Path(name).suffix.lower()
    if suffix == ".json":
        try:
            payload = json.loads(content.decode("utf-8-sig"))
        except json.JSONDecodeError as exc:
            report["fatal_errors"].append({"code": "json_decode_error", "message": str(exc)})
            return report
        records = _records_from_json(payload)
        report["record_count"] = len(records)
        missing = sorted(REQUIRED_INDEX_FIELDS - set(records[0] if records else []))
        if records and missing:
            report["fatal_errors"].append({"code": "missing_index_fields", "fields": missing})
        return report

    if suffix != ".xml":
        report["warnings"].append({"code": "unsupported_file_skipped", "file": name})
        return report

    root = ElementTree.fromstring(content)
    elements = [_local_name(element.tag) for element in root.iter()]
    has_publication = any(name in {"PublicationDelivery", "NeTExPublication"} for name in elements)
    has_fares = any(name.endswith("FareProduct") or name == "FarePrice" for name in elements)
    if not has_publication:
        report["fatal_errors"].append(
            {"code": "missing_publication_root", "message": "Expected NeTEx publication XML."}
        )
    if not has_fares:
        report["fatal_errors"].append(
            {"code": "missing_fare_elements", "message": "No fare products or prices found."}
        )
    return report


def _extract_records(path: Path) -> Iterator[NormalizedFareRecord]:
    for name, content in _iter_input_files(path):
        suffix = Path(name).suffix.lower()
        if suffix == ".json":
            payload = json.loads(content.decode("utf-8-sig"))
            for record in _records_from_json(payload):
                yield _record_from_mapping(record, source_file=name)
        elif suffix == ".xml":
            yield from _records_from_xml(name, content)


def _records_from_xml(name: str, content: bytes) -> Iterator[NormalizedFareRecord]:
    root = ElementTree.fromstring(content)
    product_names = _product_names(root)
    for element in root.iter():
        if _local_name(element.tag) != "FarePrice":
            continue
        amount = _amount_pence(element)
        if amount is None:
            continue
        fare_id = element.attrib.get("id") or _child_text(element, "PrivateCode")
        product_ref = _ref_value(element, "PriceableObjectRef") or _child_text(element, "PrivateCode")
        if not fare_id or not product_ref:
            continue

        operator = _field_value(element, "OperatorName", "OperatorRef")
        route_id = _field_value(element, "LineRef", "RouteRef")
        route_short_name = _field_value(element, "RouteShortName", "LineName")
        route_long_name = _field_value(element, "RouteLongName")
        origin_stop_id = _field_value(element, "OriginStopRef", "FromStopPointRef")
        destination_stop_id = _field_value(element, "DestinationStopRef", "ToStopPointRef")
        origin_stop_name = _field_value(element, "OriginStopName")
        destination_stop_name = _field_value(element, "DestinationStopName")

        if not _has_exact_scope(operator, route_id, route_short_name, route_long_name):
            continue

        yield NormalizedFareRecord(
            fare_id=fare_id,
            amount_pence=amount,
            currency=_currency(element),
            fare_product=product_ref,
            product_name=product_names.get(product_ref),
            product_type=_product_type(product_names.get(product_ref), product_ref),
            operator=operator,
            route_id=route_id,
            route_short_name=route_short_name,
            route_long_name=route_long_name,
            origin_stop_id=origin_stop_id,
            origin_stop_name=origin_stop_name,
            destination_stop_id=destination_stop_id,
            destination_stop_name=destination_stop_name,
            valid_from=_field_value(element, "ValidFrom"),
            valid_until=_field_value(element, "ValidUntil"),
            source_dataset_id=root.attrib.get("id"),
            source_file=name,
        )


def _has_exact_scope(
    operator: str | None,
    route_id: str | None,
    route_short_name: str | None,
    route_long_name: str | None,
) -> bool:
    return bool(operator and (route_id or route_short_name or route_long_name))


def _records_from_json(payload: Any) -> list[dict[str, Any]]:
    if isinstance(payload, dict) and isinstance(payload.get("fares"), list):
        return [record for record in payload["fares"] if isinstance(record, dict)]
    if isinstance(payload, list):
        return [record for record in payload if isinstance(record, dict)]
    return []


def _record_from_mapping(record: dict[str, Any], *, source_file: str) -> NormalizedFareRecord:
    amount = record.get("amount_pence")
    if amount is None and record.get("amount") is not None:
        amount = round(float(record["amount"]) * 100, 2)
    return NormalizedFareRecord(
        fare_id=str(record.get("fare_id") or record.get("id")),
        amount_pence=float(amount),
        currency=str(record.get("currency") or "GBP"),
        fare_product=str(record.get("fare_product") or record.get("product_id")),
        product_name=_optional_str(record.get("product_name")),
        product_type=_optional_str(record.get("product_type")) or "single",
        operator=_optional_str(record.get("operator")),
        route_id=_optional_str(record.get("route_id")),
        route_short_name=_optional_str(record.get("route_short_name")),
        route_long_name=_optional_str(record.get("route_long_name")),
        origin_stop_id=_optional_str(record.get("origin_stop_id")),
        origin_stop_name=_optional_str(record.get("origin_stop_name")),
        destination_stop_id=_optional_str(record.get("destination_stop_id")),
        destination_stop_name=_optional_str(record.get("destination_stop_name")),
        valid_from=_optional_str(record.get("valid_from")),
        valid_until=_optional_str(record.get("valid_until")),
        source_dataset_id=_optional_str(record.get("source_dataset_id")),
        source_file=_optional_str(record.get("source_file")) or source_file,
    )


def _iter_input_files(path: Path) -> Iterator[tuple[str, bytes]]:
    if path.suffix.lower() == ".zip":
        with zipfile.ZipFile(path) as archive:
            for name in archive.namelist():
                if name.endswith("/"):
                    continue
                suffix = Path(name).suffix.lower()
                if suffix in {".xml", ".json"}:
                    yield name, archive.read(name)
        return
    yield path.name, path.read_bytes()


def _product_names(root: ElementTree.Element) -> dict[str, str]:
    products: dict[str, str] = {}
    for element in root.iter():
        if _local_name(element.tag).endswith("FareProduct"):
            product_id = element.attrib.get("id")
            name = _child_text(element, "Name")
            if product_id and name:
                products[product_id] = name
    return products


def _amount_pence(element: ElementTree.Element) -> float | None:
    value = _child_text(element, "Amount") or _child_text(element, "Price")
    if value is None:
        return None
    try:
        return round(float(value) * 100, 2)
    except ValueError:
        return None


def _currency(element: ElementTree.Element) -> str:
    for child in element.iter():
        if _local_name(child.tag) == "Amount":
            return child.attrib.get("currency") or child.attrib.get("Currency") or "GBP"
    return "GBP"


def _product_type(product_name: str | None, product_ref: str) -> str:
    text = f"{product_name or ''} {product_ref}".lower()
    if "single" in text:
        return "single"
    if "return" in text:
        return "return"
    return "unknown"


def _field_value(element: ElementTree.Element, *names: str) -> str | None:
    for name in names:
        value = _child_text(element, name)
        if value:
            return value
        value = _ref_value(element, name)
        if value:
            return value
    return None


def _ref_value(element: ElementTree.Element, name: str) -> str | None:
    for child in element.iter():
        if _local_name(child.tag) == name:
            return child.attrib.get("ref") or child.attrib.get("id") or _normalized(child.text)
    return None


def _child_text(element: ElementTree.Element, name: str) -> str | None:
    for child in element.iter():
        if _local_name(child.tag) == name:
            return _normalized(child.text)
    return None


def _local_name(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def _normalized(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned or None


def _optional_str(value: Any) -> str | None:
    if value is None:
        return None
    return str(value)


def _metadata_timestamp(path: Path) -> str | None:
    timestamp = datetime.fromtimestamp(path.stat().st_mtime, tz=UTC)
    return timestamp.replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _utc_now() -> str:
    return datetime.now(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def main(argv: Iterable[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Validate and index BODS fare data.")
    subparsers = parser.add_subparsers(dest="command", required=True)

    validate_parser = subparsers.add_parser("validate")
    validate_parser.add_argument("--input", required=True)
    validate_parser.add_argument("--report", required=True)

    index_parser = subparsers.add_parser("index")
    index_parser.add_argument("--input", required=True)
    index_parser.add_argument("--output", required=True)
    index_parser.add_argument("--metadata", required=True)
    index_parser.add_argument("--source-url")

    args = parser.parse_args(list(argv) if argv is not None else None)
    try:
        if args.command == "validate":
            report = validate_fares_dataset(args.input)
            Path(args.report).write_text(json.dumps(report, indent=2), encoding="utf-8")
            return 0 if not report["fatal_errors"] else 2
        build_fares_index(
            args.input,
            args.output,
            args.metadata,
            source_url=args.source_url,
        )
        return 0
    except (BusFaresPipelineError, OSError, zipfile.BadZipFile, ElementTree.ParseError) as exc:
        print(f"BODS fares pipeline failed: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
