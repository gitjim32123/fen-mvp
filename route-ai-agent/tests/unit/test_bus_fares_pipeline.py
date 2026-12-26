import json
import zipfile

from fen_routing.transit.bus_fares_pipeline import build_fares_index, validate_fares_dataset


def test_bods_fares_pipeline_validates_and_indexes_netex_fare(tmp_path) -> None:  # type: ignore[no-untyped-def]
    source = tmp_path / "bods-fares.zip"
    index = tmp_path / "fares-index.json"
    metadata = tmp_path / "metadata.json"
    with zipfile.ZipFile(source, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("fare.xml", _fare_xml())

    validation = validate_fares_dataset(source)
    built = build_fares_index(source, index, metadata, source_url="https://data.bus-data.dft.gov.uk/fares/download/")

    assert validation["validation_status"] == "available"
    assert validation["fatal_errors"] == []
    assert built["source_metadata"]["source"] == "BODS fares"
    assert built["source_metadata"]["validation_status"] == "available"
    assert built["fares"][0]["amount_pence"] == 250
    assert built["fares"][0]["operator"] == "Pilot Operator"
    assert json.loads(index.read_text(encoding="utf-8"))["fares"][0]["fare_id"] == "fare-22-a-b"


def test_bods_fares_pipeline_rejects_non_fare_xml(tmp_path) -> None:  # type: ignore[no-untyped-def]
    source = tmp_path / "invalid.xml"
    source.write_text("<root />", encoding="utf-8")

    validation = validate_fares_dataset(source)

    assert validation["validation_status"] == "unavailable"
    assert any(error["code"] == "missing_publication_root" for error in validation["fatal_errors"])


def _fare_xml() -> str:
    return """<?xml version="1.0" encoding="UTF-8"?>
<PublicationDelivery xmlns="http://www.netex.org.uk/netex">
  <dataObjects>
    <CompositeFrame id="dataset-pilot">
      <frames>
        <FareFrame id="fare-frame">
          <fareProducts>
            <PreassignedFareProduct id="adult-single">
              <Name>Adult Single</Name>
            </PreassignedFareProduct>
          </fareProducts>
          <farePrices>
            <FarePrice id="fare-22-a-b">
              <PriceableObjectRef ref="adult-single" />
              <Amount currency="GBP">2.50</Amount>
              <OperatorName>Pilot Operator</OperatorName>
              <RouteShortName>22</RouteShortName>
              <OriginStopRef>stop-a</OriginStopRef>
              <DestinationStopRef>stop-b</DestinationStopRef>
            </FarePrice>
          </farePrices>
        </FareFrame>
      </frames>
    </CompositeFrame>
  </dataObjects>
</PublicationDelivery>
"""
