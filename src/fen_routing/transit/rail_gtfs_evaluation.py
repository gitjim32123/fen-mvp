import argparse
import csv
import hashlib
import json
import shutil
import zipfile
from collections.abc import Iterable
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
}


def find_rscript(command: str = "Rscript") -> str | None:
    return shutil.which(command)


def sha256_file(path: str | Path) -> str:
    digest = hashlib.sha256()
    with Path(path).open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def validate_gtfs(path: str | Path) -> dict[str, Any]:
    gtfs_path = Path(path)
    report: dict[str, Any] = {
        "input_path": str(gtfs_path),
        "generated_at": _utc_now(),
        "fatal_errors": [],
        "warnings": [],
        "files": {},
        "graph_build_eligible": False,
    }

    if not gtfs_path.exists():
        report["fatal_errors"].append(
            {"code": "input_not_found", "message": f"GTFS input not found: {gtfs_path}"}
        )
        return report

    try:
        names = set(_gtfs_names(gtfs_path))
        _validate_file_set(names, report)
        for name in sorted(names.intersection(REQUIRED_COLUMNS)):
            header, row_count = _read_header_and_count(gtfs_path, name)
            missing = sorted(REQUIRED_COLUMNS[name] - set(header))
            report["files"][name] = {
                "rows": row_count,
                "columns": header,
                "missing_required_columns": missing,
            }
            if missing:
                report["fatal_errors"].append(
                    {"code": "missing_required_columns", "file": name, "columns": missing}
                )
            if row_count == 0:
                report["fatal_errors"].append({"code": "empty_required_file", "file": name})
    except zipfile.BadZipFile as exc:
        report["fatal_errors"].append({"code": "bad_zip", "message": str(exc)})
    except OSError as exc:
        report["fatal_errors"].append({"code": "read_error", "message": str(exc)})

    report["graph_build_eligible"] = not report["fatal_errors"]
    return report


def write_json(path: str | Path, data: dict[str, Any]) -> None:
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(data, indent=2), encoding="utf-8")


def _validate_file_set(names: set[str], report: dict[str, Any]) -> None:
    missing_files = sorted(REQUIRED_FILES - names)
    if missing_files:
        report["fatal_errors"].append({"code": "missing_required_files", "files": missing_files})
    if not names.intersection(CALENDAR_FILES):
        report["fatal_errors"].append(
            {
                "code": "missing_calendar",
                "files": sorted(CALENDAR_FILES),
                "message": "GTFS must include calendar.txt or calendar_dates.txt.",
            }
        )


def _gtfs_names(path: Path) -> Iterable[str]:
    if path.is_dir():
        return [item.name for item in path.iterdir() if item.is_file()]
    with zipfile.ZipFile(path) as archive:
        return [Path(name).name for name in archive.namelist() if Path(name).name]


def _read_header_and_count(path: Path, name: str) -> tuple[list[str], int]:
    with _open_gtfs_text(path, name) as handle:
        reader = csv.reader(handle)
        header = next(reader, [])
        return header, sum(1 for _ in reader)


@contextmanager
def _open_gtfs_text(path: Path, name: str):
    if path.is_dir():
        with (path / name).open("r", encoding="utf-8-sig", newline="") as handle:
            yield handle
        return
    with zipfile.ZipFile(path) as archive:
        member = next(
            archive_name
            for archive_name in archive.namelist()
            if Path(archive_name).name == name
        )
        with archive.open(member) as binary_handle:
            yield TextIOWrapper(binary_handle, encoding="utf-8-sig", newline="")


def _utc_now() -> str:
    return datetime.now(UTC).isoformat()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Validate Phase 5B rail GTFS evaluation output.")
    subparsers = parser.add_subparsers(dest="command", required=True)

    validate_parser = subparsers.add_parser("validate")
    validate_parser.add_argument("--input", required=True)
    validate_parser.add_argument("--report", required=True)

    args = parser.parse_args(argv)
    if args.command == "validate":
        report = validate_gtfs(args.input)
        write_json(args.report, report)
        return 0 if report["graph_build_eligible"] else 2
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
