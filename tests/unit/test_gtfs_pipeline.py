import csv
import zipfile
from io import StringIO

from fen_routing.transit.gtfs_pipeline import (
    filter_pilot_gtfs,
    normalize_rail_boarding_points,
    validate_gtfs_zip,
)


def test_validate_gtfs_reports_required_files_columns_and_references(tmp_path) -> None:  # type: ignore[no-untyped-def]
    gtfs_path = tmp_path / "valid.zip"
    _write_gtfs_zip(gtfs_path, _base_gtfs_tables())

    report = validate_gtfs_zip(gtfs_path)

    assert report["graph_build_eligible"] is True
    assert report["fatal_errors"] == []
    assert report["files"]["stop_times.txt"]["rows"] == 4


def test_validate_gtfs_blocks_graph_build_for_missing_columns(tmp_path) -> None:  # type: ignore[no-untyped-def]
    tables = _base_gtfs_tables()
    tables["stops.txt"] = (
        ["stop_id", "stop_name", "stop_lat"],
        [{"stop_id": "inside", "stop_name": "Inside", "stop_lat": "53.40"}],
    )
    gtfs_path = tmp_path / "invalid.zip"
    _write_gtfs_zip(gtfs_path, tables)

    report = validate_gtfs_zip(gtfs_path)

    assert report["graph_build_eligible"] is False
    assert any(error["code"] == "missing_required_columns" for error in report["fatal_errors"])


def test_lightweight_validation_skips_referential_integrity_for_large_sources(tmp_path) -> None:  # type: ignore[no-untyped-def]
    tables = _base_gtfs_tables()
    tables["stop_times.txt"][1][0]["trip_id"] = "missing-trip"
    gtfs_path = tmp_path / "source.zip"
    _write_gtfs_zip(gtfs_path, tables)

    report = validate_gtfs_zip(gtfs_path, lightweight=True)

    assert report["graph_build_eligible"] is True
    assert report["referential_integrity"] == {}
    assert any(warning["code"] == "lightweight_validation" for warning in report["warnings"])


def test_filter_pilot_gtfs_selects_trips_by_any_pilot_stop_and_preserves_full_sequence(
    tmp_path,
) -> None:  # type: ignore[no-untyped-def]
    source = tmp_path / "source.zip"
    output = tmp_path / "filtered.zip"
    _write_gtfs_zip(source, _base_gtfs_tables())

    metadata = filter_pilot_gtfs(source, output)

    assert metadata["graph_build_eligible"] is True
    assert metadata["selected_trip_count"] == 1
    assert metadata["selected_inside_pilot_stop_count"] == 1
    assert metadata["selected_full_sequence_stop_count"] == 2

    with zipfile.ZipFile(output) as archive:
        stops = _read_table(archive, "stops.txt")
        stop_times = _read_table(archive, "stop_times.txt")
        trips = _read_table(archive, "trips.txt")
        shapes = _read_table(archive, "shapes.txt")

    assert {row["stop_id"] for row in stops} == {"inside", "outside_sequence"}
    assert {row["trip_id"] for row in stop_times} == {"selected_trip"}
    assert [row["stop_id"] for row in stop_times] == ["inside", "outside_sequence"]
    assert {row["trip_id"] for row in trips} == {"selected_trip"}
    assert {row["shape_id"] for row in shapes} == {"shape-selected"}


def test_rail_filter_preserves_parent_stations_and_only_selected_trip_transfers(tmp_path) -> None:  # type: ignore[no-untyped-def]
    tables = _base_gtfs_tables()
    tables["stops.txt"][0].append("parent_station")
    tables["stops.txt"][1][1]["parent_station"] = "parent-outside"
    tables["stops.txt"][1].append({
        "stop_id": "parent-outside", "stop_name": "Parent Station",
        "stop_lat": "54.10", "stop_lon": "-1.20",
    })
    tables["transfers.txt"] = (
        ["from_stop_id", "to_stop_id", "transfer_type", "from_trip_id", "to_trip_id"],
        [
            {"from_stop_id": "inside", "to_stop_id": "parent-outside", "transfer_type": "2"},
            {"from_stop_id": "inside", "to_stop_id": "outside_sequence", "transfer_type": "2",
             "from_trip_id": "selected_trip", "to_trip_id": "selected_trip"},
            {"from_stop_id": "inside", "to_stop_id": "outside_sequence", "transfer_type": "2",
             "from_trip_id": "dropped_trip", "to_trip_id": "selected_trip"},
        ],
    )
    source, output = tmp_path / "rail.zip", tmp_path / "pilot.zip"
    _write_gtfs_zip(source, tables)
    metadata = filter_pilot_gtfs(source, output)
    assert metadata["graph_build_eligible"] is True
    with zipfile.ZipFile(output) as archive:
        assert "parent-outside" in {row["stop_id"] for row in _read_table(archive, "stops.txt")}
        transfers = _read_table(archive, "transfers.txt")
    assert len(transfers) == 2
    assert all(row.get("from_trip_id") != "dropped_trip" for row in transfers)


def test_station_normalization_preserves_times_coordinates_and_transfer_rules(tmp_path) -> None:  # type: ignore[no-untyped-def]
    source, target = tmp_path / "rail.zip", tmp_path / "station-rail.zip"
    _write_gtfs_zip(source, _rail_platform_tables())
    report = normalize_rail_boarding_points(source, target)
    assert report["normalized_stations"] == 1
    assert report["validation"]["input_path"] == str(target)
    assert report["remapped_boarding_points"] == 2
    with zipfile.ZipFile(source) as before, zipfile.ZipFile(target) as after:
        for name in ("trips.txt", "calendar.txt", "shapes.txt"):
            assert before.read(name) == after.read(name)
        original_times = _read_table(before, "stop_times.txt")
        normalized_times = _read_table(after, "stop_times.txt")
        assert [{k: v for k, v in r.items() if k != "stop_id"} for r in original_times] == [
            {k: v for k, v in r.items() if k != "stop_id"} for r in normalized_times
        ]
        stations = [r for r in _read_table(after, "stops.txt") if r.get("parent_station") == "station"]
        assert len(stations) == 1
        assert stations[0]["stop_lat"] == "53.40"
        assert stations[0]["stop_lon"] == "-1.20"
        assert stations[0]["platform_code"] == ""
        transfers = _read_table(after, "transfers.txt")
        assert transfers[0]["min_transfer_time"] == "300"
        assert transfers[0]["from_stop_id"] == transfers[0]["to_stop_id"] == "station"
        assert transfers[1]["from_stop_id"] == transfers[1]["to_stop_id"] == stations[0]["stop_id"]
        assert transfers[1]["transfer_type"] == "4"
    assert validate_gtfs_zip(target)["graph_build_eligible"] is True


def test_station_normalization_does_not_move_platforms_with_different_coordinates(tmp_path) -> None:  # type: ignore[no-untyped-def]
    tables = _rail_platform_tables()
    next(row for row in tables["stops.txt"][1] if row["stop_id"] == "platform-two")["stop_lat"] = "53.4001"
    source, target = tmp_path / "rail.zip", tmp_path / "station-rail.zip"
    _write_gtfs_zip(source, tables)
    report = normalize_rail_boarding_points(source, target)
    assert report["normalized_stations"] == 0
    assert report["skipped_coordinate_groups"] == 1
    with zipfile.ZipFile(source) as before, zipfile.ZipFile(target) as after:
        assert _read_table(before, "stop_times.txt") == _read_table(after, "stop_times.txt")


def _rail_platform_tables() -> dict[str, tuple[list[str], list[dict[str, str]]]]:
    tables = _base_gtfs_tables()
    tables["stops.txt"][0].extend(["parent_station", "location_type", "platform_code"])
    first = tables["stops.txt"][1][0]
    first.update(parent_station="station", location_type="0", platform_code="1")
    tables["stops.txt"][1].extend([
        {**first, "stop_id": "platform-two", "platform_code": "2"},
        {**first, "stop_id": "station", "stop_name": "Inside Station", "location_type": "1",
         "parent_station": "", "platform_code": ""},
    ])
    tables["trips.txt"][1].append({**tables["trips.txt"][1][0], "trip_id": "platform-trip"})
    tables["stop_times.txt"][1].extend([
        {**tables["stop_times.txt"][1][0], "trip_id": "platform-trip", "stop_id": "platform-two"},
        {**tables["stop_times.txt"][1][1], "trip_id": "platform-trip"},
    ])
    tables["transfers.txt"] = (
        ["from_stop_id", "to_stop_id", "from_trip_id", "to_trip_id", "transfer_type", "min_transfer_time"],
        [
            {"from_stop_id": "station", "to_stop_id": "station", "transfer_type": "2", "min_transfer_time": "300"},
            {"from_stop_id": "inside", "to_stop_id": "platform-two", "from_trip_id": "selected_trip",
             "to_trip_id": "platform-trip", "transfer_type": "4"},
        ],
    )
    return tables


def _base_gtfs_tables() -> dict[str, tuple[list[str], list[dict[str, str]]]]:
    return {
        "agency.txt": (
            ["agency_id", "agency_name", "agency_url", "agency_timezone"],
            [
                {
                    "agency_id": "agency-a",
                    "agency_name": "Pilot Operator",
                    "agency_url": "https://example.com",
                    "agency_timezone": "Europe/London",
                }
            ],
        ),
        "stops.txt": (
            ["stop_id", "stop_name", "stop_lat", "stop_lon"],
            [
                {
                    "stop_id": "inside",
                    "stop_name": "Inside Pilot",
                    "stop_lat": "53.40",
                    "stop_lon": "-1.20",
                },
                {
                    "stop_id": "outside_sequence",
                    "stop_name": "Outside But On Selected Trip",
                    "stop_lat": "54.10",
                    "stop_lon": "-1.20",
                },
                {
                    "stop_id": "outside_only",
                    "stop_name": "Outside Only",
                    "stop_lat": "54.20",
                    "stop_lon": "-1.20",
                },
            ],
        ),
        "routes.txt": (
            ["route_id", "agency_id", "route_short_name", "route_type"],
            [
                {
                    "route_id": "selected_route",
                    "agency_id": "agency-a",
                    "route_short_name": "1",
                    "route_type": "3",
                },
                {
                    "route_id": "dropped_route",
                    "agency_id": "agency-a",
                    "route_short_name": "2",
                    "route_type": "3",
                },
            ],
        ),
        "trips.txt": (
            ["route_id", "service_id", "trip_id", "shape_id"],
            [
                {
                    "route_id": "selected_route",
                    "service_id": "weekday",
                    "trip_id": "selected_trip",
                    "shape_id": "shape-selected",
                },
                {
                    "route_id": "dropped_route",
                    "service_id": "weekday",
                    "trip_id": "dropped_trip",
                    "shape_id": "shape-dropped",
                },
            ],
        ),
        "stop_times.txt": (
            ["trip_id", "arrival_time", "departure_time", "stop_id", "stop_sequence"],
            [
                {
                    "trip_id": "selected_trip",
                    "arrival_time": "08:00:00",
                    "departure_time": "08:00:00",
                    "stop_id": "inside",
                    "stop_sequence": "1",
                },
                {
                    "trip_id": "selected_trip",
                    "arrival_time": "08:10:00",
                    "departure_time": "08:10:00",
                    "stop_id": "outside_sequence",
                    "stop_sequence": "2",
                },
                {
                    "trip_id": "dropped_trip",
                    "arrival_time": "09:00:00",
                    "departure_time": "09:00:00",
                    "stop_id": "outside_only",
                    "stop_sequence": "1",
                },
                {
                    "trip_id": "dropped_trip",
                    "arrival_time": "09:10:00",
                    "departure_time": "09:10:00",
                    "stop_id": "outside_sequence",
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
        "shapes.txt": (
            ["shape_id", "shape_pt_lat", "shape_pt_lon", "shape_pt_sequence"],
            [
                {
                    "shape_id": "shape-selected",
                    "shape_pt_lat": "53.40",
                    "shape_pt_lon": "-1.20",
                    "shape_pt_sequence": "1",
                },
                {
                    "shape_id": "shape-dropped",
                    "shape_pt_lat": "54.20",
                    "shape_pt_lon": "-1.20",
                    "shape_pt_sequence": "1",
                },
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


def _read_table(archive: zipfile.ZipFile, name: str) -> list[dict[str, str]]:
    with archive.open(name) as handle:
        text = handle.read().decode("utf-8")
    return list(csv.DictReader(StringIO(text)))
