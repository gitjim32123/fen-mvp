import csv
import zipfile
from io import StringIO

from fen_routing.transit.rail_gtfs_evaluation import find_rscript, validate_gtfs


def test_rail_gtfs_validation_accepts_minimal_valid_zip(tmp_path) -> None:  # type: ignore[no-untyped-def]
    gtfs_path = tmp_path / "rail.zip"
    _write_gtfs_zip(gtfs_path, _minimal_gtfs_tables())

    report = validate_gtfs(gtfs_path)

    assert report["graph_build_eligible"] is True
    assert report["fatal_errors"] == []
    assert report["files"]["stop_times.txt"]["rows"] == 2


def test_rail_gtfs_validation_requires_calendar_file(tmp_path) -> None:  # type: ignore[no-untyped-def]
    tables = _minimal_gtfs_tables()
    del tables["calendar.txt"]
    gtfs_path = tmp_path / "missing-calendar.zip"
    _write_gtfs_zip(gtfs_path, tables)

    report = validate_gtfs(gtfs_path)

    assert report["graph_build_eligible"] is False
    assert any(error["code"] == "missing_calendar" for error in report["fatal_errors"])


def test_rail_gtfs_validation_reports_missing_required_columns(tmp_path) -> None:  # type: ignore[no-untyped-def]
    tables = _minimal_gtfs_tables()
    tables["routes.txt"] = (
        ["route_id", "route_short_name"],
        [{"route_id": "rail-route", "route_short_name": "ECML"}],
    )
    gtfs_path = tmp_path / "missing-columns.zip"
    _write_gtfs_zip(gtfs_path, tables)

    report = validate_gtfs(gtfs_path)

    assert report["graph_build_eligible"] is False
    assert any(error["code"] == "missing_required_columns" for error in report["fatal_errors"])


def test_find_rscript_returns_none_for_missing_command() -> None:
    assert find_rscript("definitely-not-rscript-for-fen-tests") is None


def _minimal_gtfs_tables() -> dict[str, tuple[list[str], list[dict[str, str]]]]:
    return {
        "agency.txt": (
            ["agency_id", "agency_name", "agency_url", "agency_timezone"],
            [
                {
                    "agency_id": "nr",
                    "agency_name": "Network Rail sample",
                    "agency_url": "https://www.networkrail.co.uk/",
                    "agency_timezone": "Europe/London",
                }
            ],
        ),
        "stops.txt": (
            ["stop_id", "stop_name", "stop_lat", "stop_lon"],
            [
                {
                    "stop_id": "AAA",
                    "stop_name": "Alpha",
                    "stop_lat": "53.3811",
                    "stop_lon": "-1.4701",
                },
                {
                    "stop_id": "BBB",
                    "stop_name": "Beta",
                    "stop_lat": "53.5228",
                    "stop_lon": "-1.1285",
                },
            ],
        ),
        "routes.txt": (
            ["route_id", "agency_id", "route_short_name", "route_type"],
            [
                {
                    "route_id": "rail-route",
                    "agency_id": "nr",
                    "route_short_name": "ECML",
                    "route_type": "2",
                }
            ],
        ),
        "trips.txt": (
            ["route_id", "service_id", "trip_id"],
            [{"route_id": "rail-route", "service_id": "weekday", "trip_id": "trip-1"}],
        ),
        "stop_times.txt": (
            ["trip_id", "arrival_time", "departure_time", "stop_id", "stop_sequence"],
            [
                {
                    "trip_id": "trip-1",
                    "arrival_time": "08:00:00",
                    "departure_time": "08:00:00",
                    "stop_id": "AAA",
                    "stop_sequence": "1",
                },
                {
                    "trip_id": "trip-1",
                    "arrival_time": "08:30:00",
                    "departure_time": "08:30:00",
                    "stop_id": "BBB",
                    "stop_sequence": "2",
                },
            ],
        ),
        "calendar.txt": (
            [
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
            ],
            [
                {
                    "service_id": "weekday",
                    "monday": "1",
                    "tuesday": "1",
                    "wednesday": "1",
                    "thursday": "1",
                    "friday": "1",
                    "saturday": "0",
                    "sunday": "0",
                    "start_date": "20260601",
                    "end_date": "20260901",
                }
            ],
        ),
    }


def _write_gtfs_zip(
    path,
    tables: dict[str, tuple[list[str], list[dict[str, str]]]],
) -> None:  # type: ignore[no-untyped-def]
    with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for name, (header, rows) in tables.items():
            buffer = StringIO()
            writer = csv.DictWriter(buffer, fieldnames=header, lineterminator="\n")
            writer.writeheader()
            writer.writerows(rows)
            archive.writestr(name, buffer.getvalue())
