from datetime import UTC, datetime

from fen_routing.transit import BusPilotDataRepository


def test_bus_data_status_available_for_valid_gtfs_directory(tmp_path) -> None:  # type: ignore[no-untyped-def]
    gtfs_dir = tmp_path / "gtfs"
    gtfs_dir.mkdir()
    for name in [
        "agency.txt",
        "routes.txt",
        "trips.txt",
        "stop_times.txt",
        "stops.txt",
        "calendar_dates.txt",
    ]:
        (gtfs_dir / name).write_text("", encoding="utf-8")
    (tmp_path / "metadata.json").write_text(
        f'{{"retrieved_at":"{datetime.now(UTC).isoformat()}"}}',
        encoding="utf-8",
    )

    status = BusPilotDataRepository(tmp_path).status()

    assert status.loaded is True
    assert status.status == "available"
    assert status.freshness.status == "fresh"
    assert status.warning is not None
    assert "realtime" in status.warning.lower()


def test_bus_data_status_uses_filtered_feed_generated_timestamp(tmp_path) -> None:  # type: ignore[no-untyped-def]
    gtfs_dir = tmp_path / "gtfs"
    gtfs_dir.mkdir()
    for name in ("agency.txt", "routes.txt", "trips.txt", "stop_times.txt", "stops.txt", "calendar.txt"):
        (gtfs_dir / name).write_text("", encoding="utf-8")
    (tmp_path / "metadata.json").write_text(
        f'{{"generated_at":"{datetime.now(UTC).isoformat()}"}}', encoding="utf-8"
    )
    assert BusPilotDataRepository(tmp_path).status().freshness.status == "fresh"


def test_bus_data_status_reports_transxchange_conversion_required(tmp_path) -> None:  # type: ignore[no-untyped-def]
    raw_dir = tmp_path / "raw"
    raw_dir.mkdir()
    (raw_dir / "pilot.xml").write_text("<TransXChange />", encoding="utf-8")

    status = BusPilotDataRepository(tmp_path).status()

    assert status.loaded is False
    assert status.status == "not_loaded"
    assert status.freshness.status == "unknown"
    assert status.warning is not None
    assert "TransXChange conversion is required" in status.warning


def test_bus_data_status_reports_not_loaded_without_data(tmp_path) -> None:  # type: ignore[no-untyped-def]
    status = BusPilotDataRepository(tmp_path).status()

    assert status.loaded is False
    assert status.status == "not_loaded"
    assert status.freshness.status == "not_loaded"
