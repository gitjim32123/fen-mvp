import argparse
import csv
import hashlib
import json
import sys
import zipfile
from collections.abc import Iterable, Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from io import TextIOWrapper
from pathlib import Path
from typing import Any

REQUIRED_FILES = {"agency.txt", "stops.txt", "routes.txt", "trips.txt", "stop_times.txt"}
CALENDAR_FILES = {"calendar.txt", "calendar_dates.txt"}
REQUIRED_COLUMNS = {
    "agency.txt": {"agency_name", "agency_url", "agency_timezone"},
    "stops.txt": {"stop_id", "stop_name", "stop_lat", "stop_lon"},
    "routes.txt": {"route_id", "route_type"},
    "trips.txt": {"route_id", "service_id", "trip_id"},
    "stop_times.txt": {
        "trip_id",
        "arrival_time",
        "departure_time",
        "stop_id",
        "stop_sequence",
    },
    "calendar.txt": {
        "service_id",
        "monday",
        "tuesday",
        "wednesday",
        "thursday",
        "friday",
        "saturday",
        "sunday",
        "start_date",
        "end_date",
    },
    "calendar_dates.txt": {"service_id", "date", "exception_type"},
    "shapes.txt": {"shape_id", "shape_pt_lat", "shape_pt_lon", "shape_pt_sequence"},
    "frequencies.txt": {"trip_id", "start_time", "end_time", "headway_secs"},
    "transfers.txt": {"from_stop_id", "to_stop_id", "transfer_type"},
}

PASS_THROUGH_FILES = {"feed_info.txt", "attributions.txt"}
OPTIONAL_FILTERED_FILES = [
    "shapes.txt",
    "frequencies.txt",
    "transfers.txt",
    "feed_info.txt",
    "attributions.txt",
]

PILOT_REGIONS = {
    "South Yorkshire": {
        "min_lat": 53.20,
        "max_lat": 53.75,
        "min_lon": -1.90,
        "max_lon": -0.75,
    },
    "Nottinghamshire": {
        "min_lat": 52.75,
        "max_lat": 53.60,
        "min_lon": -1.40,
        "max_lon": -0.60,
    },
    "Derbyshire": {
        "min_lat": 52.65,
        "max_lat": 53.60,
        "min_lon": -2.10,
        "max_lon": -1.05,
    },
}


class GtfsPipelineError(RuntimeError):
    pass


def sha256_file(path: str | Path) -> str:
    digest = hashlib.sha256()
    with Path(path).open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def validate_gtfs_zip(path: str | Path, *, lightweight: bool = False) -> dict[str, Any]:
    gtfs_path = Path(path)
    report: dict[str, Any] = {
        "input_path": str(gtfs_path),
        "generated_at": _utc_now(),
        "mode": "lightweight" if lightweight else "full",
        "fatal_errors": [],
        "warnings": [],
        "files": {},
        "referential_integrity": {},
        "graph_build_eligible": False,
    }

    try:
        with zipfile.ZipFile(gtfs_path) as archive:
            names = _gtfs_name_map(archive)
            _validate_required_files(names, report)
            headers = _headers_for_names(archive, names, report)
            row_counts = _count_rows_for_names(archive, names, report)
            for name, header in headers.items():
                missing_columns = sorted(REQUIRED_COLUMNS.get(name, set()) - set(header))
                report["files"].setdefault(name, {})
                report["files"][name].update(
                    {
                        "rows": row_counts.get(name, 0),
                        "columns": header,
                        "missing_required_columns": missing_columns,
                    }
                )
                if missing_columns:
                    report["fatal_errors"].append(
                        {
                            "code": "missing_required_columns",
                            "file": name,
                            "columns": missing_columns,
                        }
                    )
            _validate_minimum_rows(row_counts, report)
            if lightweight:
                report["warnings"].append(
                    {
                        "code": "lightweight_validation",
                        "message": "Referential integrity was skipped for large source GTFS validation.",
                    }
                )
            else:
                _validate_references_streaming(archive, names, report)
                _validate_route_names_streaming(archive, names, report)
    except zipfile.BadZipFile as exc:
        report["fatal_errors"].append({"code": "bad_zip", "message": str(exc)})
    except FileNotFoundError as exc:
        report["fatal_errors"].append({"code": "file_not_found", "message": str(exc)})

    report["graph_build_eligible"] = not report["fatal_errors"]
    return report


def filter_pilot_gtfs(
    input_path: str | Path,
    output_path: str | Path,
    *,
    regions: dict[str, dict[str, float]] | None = None,
) -> dict[str, Any]:
    source_path = Path(input_path)
    target_path = Path(output_path)
    target_path.parent.mkdir(parents=True, exist_ok=True)
    temp_path = target_path.with_name(f"{target_path.stem}.tmp{target_path.suffix}")
    regions = regions or PILOT_REGIONS

    if temp_path.exists():
        temp_path.unlink()

    with zipfile.ZipFile(source_path) as source:
        names = _gtfs_name_map(source)
        source_report = validate_gtfs_zip(source_path, lightweight=True)
        if _has_missing_structure(source_report):
            raise GtfsPipelineError(
                "Source GTFS is missing required files or columns. See source validation report."
            )

        headers = _headers_for_names(source, names, {"fatal_errors": [], "files": {}})
        input_counts: dict[str, int] = {}

        selected_stop_ids, invalid_stop_count, invalid_stop_sample, stop_count = (
            _stream_selected_pilot_stops(source, names, regions)
        )
        input_counts["stops.txt"] = stop_count

        selected_trip_ids, stop_time_count = _stream_selected_trip_ids(
            source, names, selected_stop_ids
        )
        input_counts["stop_times.txt"] = stop_time_count

        selected_route_ids: set[str] = set()
        selected_service_ids: set[str] = set()
        selected_shape_ids: set[str] = set()
        selected_agency_ids: set[str] = set()
        output_stop_ids: set[str] = set()
        output_counts: dict[str, int] = {}

        with zipfile.ZipFile(temp_path, "w", compression=zipfile.ZIP_DEFLATED) as output:
            output_counts["stop_times.txt"] = _write_filtered_rows(
                source,
                output,
                names,
                headers,
                "stop_times.txt",
                lambda row: row.get("trip_id") in selected_trip_ids,
                collect=lambda row: output_stop_ids.add(row.get("stop_id", "")),
            )
            filtered_trip_count, selected_route_ids, selected_service_ids, selected_shape_ids = (
                _write_filtered_trips(source, output, names, headers, selected_trip_ids)
            )
            output_counts["trips.txt"] = filtered_trip_count
            filtered_route_count, selected_agency_ids = _write_filtered_routes(
                source, output, names, headers, selected_route_ids
            )
            output_counts["routes.txt"] = filtered_route_count

            # Railway boarding points refer to parent stations used by interchange rules.
            parents = {
                row["stop_id"]: row.get("parent_station", "")
                for row in _iter_rows(source, names, "stops.txt")
            }
            pending_stops = list(output_stop_ids)
            while pending_stops:
                parent = parents.get(pending_stops.pop(), "")
                if parent and parent in parents and parent not in output_stop_ids:
                    output_stop_ids.add(parent)
                    pending_stops.append(parent)

            output_counts["stops.txt"] = _write_filtered_rows(
                source,
                output,
                names,
                headers,
                "stops.txt",
                lambda row: row.get("stop_id") in output_stop_ids,
            )
            output_counts["agency.txt"] = _write_filtered_agencies(
                source, output, names, headers, selected_agency_ids
            )
            if "calendar.txt" in names:
                output_counts["calendar.txt"] = _write_filtered_rows(
                    source,
                    output,
                    names,
                    headers,
                    "calendar.txt",
                    lambda row: row.get("service_id") in selected_service_ids,
                )
            if "calendar_dates.txt" in names:
                output_counts["calendar_dates.txt"] = _write_filtered_rows(
                    source,
                    output,
                    names,
                    headers,
                    "calendar_dates.txt",
                    lambda row: row.get("service_id") in selected_service_ids,
                )
            if "shapes.txt" in names:
                output_counts["shapes.txt"] = _write_filtered_rows(
                    source,
                    output,
                    names,
                    headers,
                    "shapes.txt",
                    lambda row: row.get("shape_id") in selected_shape_ids,
                )
            if "frequencies.txt" in names:
                output_counts["frequencies.txt"] = _write_filtered_rows(
                    source,
                    output,
                    names,
                    headers,
                    "frequencies.txt",
                    lambda row: row.get("trip_id") in selected_trip_ids,
                )
            if "transfers.txt" in names:
                output_counts["transfers.txt"] = _write_filtered_rows(
                    source,
                    output,
                    names,
                    headers,
                    "transfers.txt",
                    lambda row: row.get("from_stop_id") in output_stop_ids
                    and row.get("to_stop_id") in output_stop_ids
                    and all(
                        not row.get(field) or row[field] in selected
                        for field, selected in (
                            ("from_trip_id", selected_trip_ids),
                            ("to_trip_id", selected_trip_ids),
                            ("from_route_id", selected_route_ids),
                            ("to_route_id", selected_route_ids),
                        )
                    ),
                )
            for name in PASS_THROUGH_FILES:
                if name in names:
                    output_counts[name] = _write_filtered_rows(
                        source,
                        output,
                        names,
                        headers,
                        name,
                        lambda row: True,
                    )

    temp_path.replace(target_path)
    validation = validate_gtfs_zip(target_path)
    metadata: dict[str, Any] = {
        "generated_at": _utc_now(),
        "source_path": str(source_path),
        "source_sha256": sha256_file(source_path),
        "output_path": str(target_path),
        "output_sha256": sha256_file(target_path),
        "regions": list(regions),
        "selection_rule": "Trip is included when any stop in its stop sequence is inside a pilot region; full selected trip stop sequences are preserved.",
        "source_validation_mode": "lightweight",
        "source_validation": source_report,
        "input_counts": input_counts,
        "output_counts": output_counts,
        "selected_inside_pilot_stop_count": len(selected_stop_ids),
        "selected_full_sequence_stop_count": len(output_stop_ids),
        "selected_trip_count": len(selected_trip_ids),
        "selected_route_count": len(selected_route_ids),
        "selected_service_count": len(selected_service_ids),
        "selected_shape_count": len(selected_shape_ids),
        "invalid_stop_coordinate_count": invalid_stop_count,
        "invalid_stop_coordinate_sample": invalid_stop_sample,
        "validation": validation,
        "graph_build_eligible": validation["graph_build_eligible"],
    }
    return metadata


def normalize_rail_boarding_points(input_path: str | Path, output_path: str | Path) -> dict[str, Any]:
    source_path, target = Path(input_path), Path(output_path)
    temporary = target.with_name(f"{target.stem}.tmp{target.suffix}")
    if source_path.resolve() in {target.resolve(), temporary.resolve()}:
        raise GtfsPipelineError("Normalized output must not overwrite its source feed.")
    target.parent.mkdir(parents=True, exist_ok=True)
    mapping: dict[str, str] = {}
    canonical_rows: list[dict[str, str]] = []
    skipped_groups = 0
    with zipfile.ZipFile(source_path) as source:
        names = _gtfs_name_map(source)
        if set(names).intersection({"pathways.txt", "stop_areas.txt", "fare_rules.txt"}):
            raise GtfsPipelineError("Normalize the filtered rail feed, without unsupported stop-reference tables.")
        stops = {row["stop_id"]: row for row in _iter_rows(source, names, "stops.txt")}
        groups: dict[str, list[dict[str, str]]] = {}
        for row in stops.values():
            if row.get("parent_station") and row.get("location_type", "0") in {"", "0"}:
                groups.setdefault(row["parent_station"], []).append(row)
        for parent_id, children in groups.items():
            if len(children) < 2 or parent_id not in stops:
                continue
            parent = stops[parent_id]
            try:
                position = (float(parent["stop_lat"]), float(parent["stop_lon"]))
                same_position = position != (0, 0) and all(
                    (float(child["stop_lat"]), float(child["stop_lon"])) == position
                    for child in children
                )
            except (KeyError, ValueError):
                same_position = False
            if not same_position:
                skipped_groups += 1
                continue
            canonical_id = f"fen-station-{parent_id}"
            if canonical_id in stops:
                raise GtfsPipelineError(f"Canonical stop ID already exists: {canonical_id}")
            canonical = {**children[0], **parent}
            canonical.update(
                stop_id=canonical_id,
                parent_station=parent_id,
                location_type="0",
                platform_code="",
            )
            canonical_rows.append(canonical)
            mapping.update({child["stop_id"]: canonical_id for child in children})

        # Only IDs and platform labels change: times, calendars, shapes and transfer rules do not.
        with zipfile.ZipFile(temporary, "w", compression=zipfile.ZIP_DEFLATED) as output:
            for name, archive_name in names.items():
                if name not in {"stops.txt", "stop_times.txt", "transfers.txt"}:
                    output.writestr(name, source.read(archive_name))
                    continue
                header = _read_header(source, names, name)
                with _zip_text_writer(output, name, header) as writer:
                    rows: Iterable[dict[str, str]]
                    if name == "stops.txt":
                        rows = [
                            row for row in stops.values() if row["stop_id"] not in mapping
                        ] + canonical_rows
                    else:
                        rows = _iter_rows(source, names, name)
                    for row in rows:
                        fields = ("stop_id",) if name == "stop_times.txt" else (
                            ("from_stop_id", "to_stop_id") if name == "transfers.txt" else ("parent_station",)
                        )
                        for field in fields:
                            if row.get(field) in mapping:
                                row[field] = mapping[row[field]]
                        writer.writerow({column: row.get(column, "") for column in header})
    validation = validate_gtfs_zip(temporary)
    if not validation["graph_build_eligible"]:
        raise GtfsPipelineError("Station-level rail feed failed validation; source feed preserved.")
    temporary.replace(target)
    validation["input_path"] = str(target)
    return {
        "generated_at": _utc_now(), "source_path": str(source_path), "output_path": str(target),
        "source_sha256": sha256_file(source_path), "output_sha256": sha256_file(target),
        "normalized_stations": len(canonical_rows), "remapped_boarding_points": len(mapping),
        "skipped_coordinate_groups": skipped_groups, "validation": validation,
        "graph_build_eligible": True,
        "scope": "Station-level estimates; identical-coordinate platforms only. Published times and minimum interchange times unchanged. No platform guidance.",
    }


def write_json_report(path: str | Path, report: dict[str, Any]) -> None:
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(report, indent=2), encoding="utf-8")


def _validate_required_files(names: dict[str, str], report: dict[str, Any]) -> None:
    missing = sorted(REQUIRED_FILES - set(names))
    if missing:
        report["fatal_errors"].append({"code": "missing_required_files", "files": missing})
    if not set(names).intersection(CALENDAR_FILES):
        report["fatal_errors"].append(
            {
                "code": "missing_calendar",
                "message": "calendar.txt or calendar_dates.txt is required.",
            }
        )


def _headers_for_names(
    archive: zipfile.ZipFile,
    names: dict[str, str],
    report: dict[str, Any],
) -> dict[str, list[str]]:
    headers: dict[str, list[str]] = {}
    for name in sorted(names):
        if not name.endswith(".txt"):
            continue
        try:
            headers[name] = _read_header(archive, names, name)
        except UnicodeDecodeError as exc:
            report["fatal_errors"].append(
                {"code": "csv_decode_error", "file": name, "message": str(exc)}
            )
    return headers


def _count_rows_for_names(
    archive: zipfile.ZipFile,
    names: dict[str, str],
    report: dict[str, Any],
) -> dict[str, int]:
    counts: dict[str, int] = {}
    for name in sorted(names):
        if not name.endswith(".txt"):
            continue
        try:
            counts[name] = sum(1 for _ in _iter_rows(archive, names, name))
        except UnicodeDecodeError as exc:
            report["fatal_errors"].append(
                {"code": "csv_decode_error", "file": name, "message": str(exc)}
            )
    return counts


def _validate_minimum_rows(row_counts: dict[str, int], report: dict[str, Any]) -> None:
    for name in ["agency.txt", "stops.txt", "routes.txt", "trips.txt", "stop_times.txt"]:
        if name in row_counts and row_counts[name] == 0:
            report["fatal_errors"].append({"code": "empty_required_file", "file": name})


def _has_missing_structure(report: dict[str, Any]) -> bool:
    structural_codes = {
        "missing_required_files",
        "missing_calendar",
        "missing_required_columns",
        "bad_zip",
        "file_not_found",
        "csv_decode_error",
    }
    return any(error.get("code") in structural_codes for error in report["fatal_errors"])


def _validate_references_streaming(
    archive: zipfile.ZipFile,
    names: dict[str, str],
    report: dict[str, Any],
) -> None:
    agency_ids = {
        row.get("agency_id", "")
        for row in _safe_iter_rows(archive, names, "agency.txt")
        if row.get("agency_id")
    }
    stop_ids = {
        row.get("stop_id", "") for row in _safe_iter_rows(archive, names, "stops.txt")
    }
    route_ids = {
        row.get("route_id", "") for row in _safe_iter_rows(archive, names, "routes.txt")
    }
    trip_ids = {
        row.get("trip_id", "") for row in _safe_iter_rows(archive, names, "trips.txt")
    }
    service_ids = {
        row.get("service_id", "")
        for row in _safe_iter_rows(archive, names, "calendar.txt")
    }
    service_ids.update(
        row.get("service_id", "")
        for row in _safe_iter_rows(archive, names, "calendar_dates.txt")
    )

    missing_stop_refs: set[str] = set()
    missing_trip_refs: set[str] = set()
    for row in _safe_iter_rows(archive, names, "stop_times.txt"):
        stop_id = row.get("stop_id", "")
        trip_id = row.get("trip_id", "")
        if stop_id and stop_id not in stop_ids:
            missing_stop_refs.add(stop_id)
        if trip_id and trip_id not in trip_ids:
            missing_trip_refs.add(trip_id)

    missing_route_refs = {
        row.get("route_id", "")
        for row in _safe_iter_rows(archive, names, "trips.txt")
        if row.get("route_id") and row.get("route_id") not in route_ids
    }
    missing_service_refs = {
        row.get("service_id", "")
        for row in _safe_iter_rows(archive, names, "trips.txt")
        if row.get("service_id") and row.get("service_id") not in service_ids
    }
    missing_agency_refs: set[str] = set()
    if agency_ids:
        missing_agency_refs = {
            row.get("agency_id", "")
            for row in _safe_iter_rows(archive, names, "routes.txt")
            if row.get("agency_id") and row.get("agency_id") not in agency_ids
        }

    checks = {
        "stop_times_missing_stops": sorted(missing_stop_refs),
        "stop_times_missing_trips": sorted(missing_trip_refs),
        "trips_missing_routes": sorted(missing_route_refs),
        "trips_missing_services": sorted(missing_service_refs),
        "routes_missing_agencies": sorted(missing_agency_refs),
    }
    report["referential_integrity"] = checks
    for code, values in checks.items():
        if values:
            report["fatal_errors"].append(
                {"code": code, "count": len(values), "sample": values[:20]}
            )


def _validate_route_names_streaming(
    archive: zipfile.ZipFile,
    names: dict[str, str],
    report: dict[str, Any],
) -> None:
    missing_count = 0
    sample: list[str] = []
    for row in _safe_iter_rows(archive, names, "routes.txt"):
        if not row.get("route_short_name") and not row.get("route_long_name"):
            missing_count += 1
            if len(sample) < 20:
                sample.append(row.get("route_id", ""))
    if missing_count:
        report["warnings"].append(
            {
                "code": "routes_without_public_name",
                "count": missing_count,
                "sample": sample,
            }
        )


def _stream_selected_pilot_stops(
    archive: zipfile.ZipFile,
    names: dict[str, str],
    regions: dict[str, dict[str, float]],
) -> tuple[set[str], int, list[dict[str, str]], int]:
    selected: set[str] = set()
    invalid_count = 0
    invalid_sample: list[dict[str, str]] = []
    row_count = 0
    for row in _iter_rows(archive, names, "stops.txt"):
        row_count += 1
        stop_id = row.get("stop_id", "")
        try:
            lat = float(row.get("stop_lat", ""))
            lon = float(row.get("stop_lon", ""))
        except ValueError:
            invalid_count += 1
            if len(invalid_sample) < 20:
                invalid_sample.append({"stop_id": stop_id, "reason": "invalid_coordinate"})
            continue
        if any(_in_bounds(lat, lon, bounds) for bounds in regions.values()):
            selected.add(stop_id)
    return selected, invalid_count, invalid_sample, row_count


def _stream_selected_trip_ids(
    archive: zipfile.ZipFile,
    names: dict[str, str],
    selected_stop_ids: set[str],
) -> tuple[set[str], int]:
    selected: set[str] = set()
    row_count = 0
    for row in _iter_rows(archive, names, "stop_times.txt"):
        row_count += 1
        if row.get("stop_id") in selected_stop_ids and row.get("trip_id"):
            selected.add(row["trip_id"])
    return selected, row_count


def _write_filtered_trips(
    source: zipfile.ZipFile,
    output: zipfile.ZipFile,
    names: dict[str, str],
    headers: dict[str, list[str]],
    selected_trip_ids: set[str],
) -> tuple[int, set[str], set[str], set[str]]:
    route_ids: set[str] = set()
    service_ids: set[str] = set()
    shape_ids: set[str] = set()

    def collect(row: dict[str, str]) -> None:
        if row.get("route_id"):
            route_ids.add(row["route_id"])
        if row.get("service_id"):
            service_ids.add(row["service_id"])
        if row.get("shape_id"):
            shape_ids.add(row["shape_id"])

    count = _write_filtered_rows(
        source,
        output,
        names,
        headers,
        "trips.txt",
        lambda row: row.get("trip_id") in selected_trip_ids,
        collect=collect,
    )
    return count, route_ids, service_ids, shape_ids


def _write_filtered_routes(
    source: zipfile.ZipFile,
    output: zipfile.ZipFile,
    names: dict[str, str],
    headers: dict[str, list[str]],
    selected_route_ids: set[str],
) -> tuple[int, set[str]]:
    agency_ids: set[str] = set()

    def collect(row: dict[str, str]) -> None:
        if row.get("agency_id"):
            agency_ids.add(row["agency_id"])

    count = _write_filtered_rows(
        source,
        output,
        names,
        headers,
        "routes.txt",
        lambda row: row.get("route_id") in selected_route_ids,
        collect=collect,
    )
    return count, agency_ids


def _write_filtered_agencies(
    source: zipfile.ZipFile,
    output: zipfile.ZipFile,
    names: dict[str, str],
    headers: dict[str, list[str]],
    selected_agency_ids: set[str],
) -> int:
    if selected_agency_ids:
        return _write_filtered_rows(
            source,
            output,
            names,
            headers,
            "agency.txt",
            lambda row: row.get("agency_id") in selected_agency_ids,
        )
    return _write_filtered_rows(
        source,
        output,
        names,
        headers,
        "agency.txt",
        lambda row: True,
    )


def _write_filtered_rows(
    source: zipfile.ZipFile,
    output: zipfile.ZipFile,
    names: dict[str, str],
    headers: dict[str, list[str]],
    name: str,
    include: Any,
    *,
    collect: Any | None = None,
) -> int:
    if name not in names:
        return 0
    header = headers[name]
    count = 0
    with _zip_text_writer(output, name, header) as writer:
        for row in _iter_rows(source, names, name):
            if include(row):
                writer.writerow({column: row.get(column, "") for column in header})
                count += 1
                if collect is not None:
                    collect(row)
    return count


def _in_bounds(lat: float, lon: float, bounds: dict[str, float]) -> bool:
    return (
        bounds["min_lat"] <= lat <= bounds["max_lat"]
        and bounds["min_lon"] <= lon <= bounds["max_lon"]
    )


def _gtfs_name_map(archive: zipfile.ZipFile) -> dict[str, str]:
    names: dict[str, str] = {}
    for archive_name in archive.namelist():
        basename = Path(archive_name).name
        if basename and not archive_name.endswith("/"):
            names.setdefault(basename, archive_name)
    return names


def _read_header(
    archive: zipfile.ZipFile,
    names: dict[str, str],
    name: str,
) -> list[str]:
    with archive.open(names[name]) as raw:
        text = TextIOWrapper(raw, encoding="utf-8-sig", newline="")
        try:
            reader = csv.reader(text)
            return list(next(reader, []))
        finally:
            text.detach()


def _safe_iter_rows(
    archive: zipfile.ZipFile,
    names: dict[str, str],
    name: str,
) -> Iterator[dict[str, str]]:
    if name not in names:
        return iter(())
    return _iter_rows(archive, names, name)


def _iter_rows(
    archive: zipfile.ZipFile,
    names: dict[str, str],
    name: str,
) -> Iterator[dict[str, str]]:
    with archive.open(names[name]) as raw:
        text = TextIOWrapper(raw, encoding="utf-8-sig", newline="")
        try:
            reader = csv.DictReader(text)
            for row in reader:
                yield dict(row)
        finally:
            text.detach()


@contextmanager
def _zip_text_writer(
    archive: zipfile.ZipFile,
    name: str,
    header: list[str],
) -> Iterator[csv.DictWriter]:
    with archive.open(name, "w") as raw:
        text = TextIOWrapper(raw, encoding="utf-8", newline="")
        writer = csv.DictWriter(text, fieldnames=header, lineterminator="\n")
        writer.writeheader()
        try:
            yield writer
        finally:
            text.flush()
            text.detach()


def _utc_now() -> str:
    return datetime.now(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def main(argv: Iterable[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Validate and filter pilot GTFS data.")
    subparsers = parser.add_subparsers(dest="command", required=True)

    validate_parser = subparsers.add_parser("validate")
    validate_parser.add_argument("--input", required=True)
    validate_parser.add_argument("--report", required=True)
    validate_parser.add_argument(
        "--lightweight",
        action="store_true",
        help="Validate required files, columns, and row counts without full referential checks.",
    )

    filter_parser = subparsers.add_parser("filter")
    filter_parser.add_argument("--input", required=True)
    filter_parser.add_argument("--output", required=True)
    filter_parser.add_argument("--metadata", required=True)
    filter_parser.add_argument("--validation-report", required=True)

    station_parser = subparsers.add_parser("stationize")
    station_parser.add_argument("--input", required=True)
    station_parser.add_argument("--output", required=True)
    station_parser.add_argument("--report", required=True)

    args = parser.parse_args(list(argv) if argv is not None else None)

    try:
        if args.command == "stationize":
            report = normalize_rail_boarding_points(args.input, args.output)
            write_json_report(args.report, report)
            return 0
        if args.command == "validate":
            report = validate_gtfs_zip(args.input, lightweight=args.lightweight)
            write_json_report(args.report, report)
            return 0 if report["graph_build_eligible"] else 2

        metadata = filter_pilot_gtfs(args.input, args.output)
        write_json_report(args.metadata, metadata)
        write_json_report(args.validation_report, metadata["validation"])
        return 0 if metadata["graph_build_eligible"] else 2
    except (GtfsPipelineError, MemoryError, OSError, zipfile.BadZipFile) as exc:
        print(f"GTFS pipeline failed: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
