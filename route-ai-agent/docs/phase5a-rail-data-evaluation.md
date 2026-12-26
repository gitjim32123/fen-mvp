# Phase 5A Rail Data Access Evaluation

Date: 2026-06-20

Scope: evaluate official UK rail timetable access for future train routing. This phase does
not implement routing, fares, realtime, API changes, or graph builds.

## Summary Recommendation

Use Network Rail Open Data `SCHEDULE` as the first train timetable source for Phase 5B.

Reason:

- It is the most directly usable free/self-service official rail timetable source identified.
- It provides national train schedules in CIF and JSON formats.
- It can support a deterministic local preprocessing pipeline.
- It avoids a licensed National Rail OJP dependency for the first train routing pilot.

Conversion is required. OTP cannot use Network Rail CIF/JSON schedules directly. The
recommended next step is to evaluate `ITSLeeds/UK2GTFS` against a tiny Network Rail
SCHEDULE sample and produce GTFS suitable for an isolated `otp/train-pilot/` graph.

## Source Evaluation

| Source | Access | Format | Usable now? | OTP direct? | Notes |
| --- | --- | --- | --- | --- | --- |
| Network Rail Open Data | Free account, capacity/terms apply | CIF and JSON | Yes, subject to account access | No | Best Phase 5B source. Schedule feed is daily extracts/updates from ITPS. |
| Rail Data Marketplace | Product-specific access | Varies by product | Maybe | Depends | Discovery portal. Some products may be free/open, others require approval/licence. Use to locate official products, not as a single guaranteed feed. |
| RDG timetable data | Licence/data-feed access | CIF-derived timetable feed | Not assumed immediately available | No | Official passenger timetable feed with RDG terms. Good fallback if access already exists. |
| National Rail OJP | Formal licence, SOAP APIs | API responses, not bulk GTFS | No without licence | No | Strong for journey planning/fares later, but not first self-hosted OTP graph input. |

## Network Rail Open Data

Network Rail publishes operational data feeds and invites public account registration, with
access governed by terms and availability limits. The `SCHEDULE` feed is the relevant train
timetable source. Official Network Rail documentation describes daily extracts and updates
of train schedules from ITPS in CIF and JSON formats.

References:

- https://www.networkrail.co.uk/who-we-are/transparency-and-ethics/transparency/open-data-feeds/
- https://wiki.openraildata.com/index.php/SCHEDULE
- https://wiki.openraildata.com/index.php/About_the_Network_Rail_feeds

Assessment:

- Free/self-service enough to start Phase 5B if a Network Rail Open Data account is available.
- Suitable for a deterministic local pipeline.
- Not GTFS or NeTEx.
- Requires conversion before OTP graph build.
- Realtime and VSTP should remain out of scope until later phases.

Risks:

- Account access may be capacity-limited.
- CIF/JSON rail semantics are non-trivial: TIPLOC/CRS mapping, service calendars, passenger
  stop filtering, joins/splits, overnight trips, and cancellation/update overlays need careful
  handling.
- Must preserve source metadata and report conversion warnings.

## Rail Data Marketplace

Rail Data Marketplace is the current rail data discovery/access platform. It includes
travel-information and ticketing/fares products, but access conditions vary by product.

References:

- https://raildata.org.uk/
- https://www.raildeliverygroup.com/our-services/essential-services/rail-data-marketplace.html

Assessment:

- Useful for confirming the latest available official products.
- Not a single timetable format.
- May expose free products, manual approval products, licensed products, or paid products.
- Should be checked during Phase 5B for a Network Rail/RDG timetable product, but should not
  block the first evaluation if Network Rail Open Data access is already available.

## RDG Timetable Data

RDG describes timetable data as train service timetable information provided by train
operating companies, including departures and arrivals at calling points. The documented
interface is the RSPS5046 timetable information data feed, based on CIF data.

References:

- https://www.raildeliverygroup.com/our-services/essential-services/rail-data/timetable-data.html
- https://www.raildeliverygroup.com/files/Publications/services/rsp/RSPS5046_timetable_information_data_feed_interface_specification.pdf
- https://wiki.openraildata.com/index.php/CIF_File_Format

Assessment:

- Official and passenger-oriented.
- Likely useful if credentials/licence are already available.
- Not assumed freely usable without registration/licence terms.
- CIF-derived and therefore still needs GTFS/NeTEx conversion for OTP.

## National Rail OJP

National Rail Online Journey Planner data feeds are SOAP APIs under formal licence. OJP can
plan routes, calculate fares, establish ticket availability, and uses Darwin realtime data.

References:

- https://www.nationalrail.co.uk/developers/
- https://www.nationalrail.co.uk/developers/online-journey-planner-data-feeds/
- https://www.raildeliverygroup.com/our-services/customer-services/nre-data.html

Assessment:

- Not usable now unless a formal licence has been approved.
- Not a bulk OTP graph input.
- Better fit for later licensed validation or train fare lookup.
- Should not be used as a hidden fallback. If not configured/licensed, return unavailable for
  OJP-derived fare/journey data.

## OTP Compatibility

OTP can consume GTFS feeds and supports NeTEx loading, but the evaluated UK train timetable
sources are not directly OTP-ready. Network Rail SCHEDULE and RDG timetable feeds are CIF/JSON
or CIF-derived, so the Phase 5B requirement is:

1. Download or stage a tiny official rail timetable sample.
2. Convert to static GTFS.
3. Validate GTFS required files and referential integrity.
4. Build an isolated `otp/train-pilot/` graph only after validation passes.

References:

- https://docs.opentripplanner.org/en/latest/Netex-Tutorial/
- https://docs.opentripplanner.org/en/v2.3.0/Configuration/

## Open-Source Converter Candidates

### ITSLeeds/UK2GTFS

Repository/package:

- https://github.com/ITSLeeds/UK2GTFS
- https://itsleeds.github.io/UK2GTFS/
- https://itsleeds.github.io/UK2GTFS/articles/ATOC.html
- https://itsleeds.github.io/UK2GTFS/reference/nr2gtfs.html

Assessment:

- Best first converter candidate.
- Explicitly supports UK rail CIF to GTFS.
- `nr2gtfs()` is documented for converting Network Rail ATOC CIF files to GTFS.
- Designed to support OTP workflows.
- Requires R runtime and package dependencies.
- Needs local validation against current Network Rail SCHEDULE data before adoption.

### thomasforth/ATOCCIF2GTFS

Repository:

- https://github.com/thomasforth/ATOCCIF2GTFS

Assessment:

- Specifically targets GB rail timetable to GTFS.
- README indicates output has been tested with OpenTripPlanner.
- Appears older than UK2GTFS and should be treated as a secondary candidate.
- Worth checking if UK2GTFS cannot handle the current source sample.

### OneBusAway onebusaway-uk

Repository:

- https://github.com/OneBusAway/onebusaway-uk

Assessment:

- Contains UK transport parsers/utilities, including Network Rail CIF parser references.
- Archived/read-only as of 2025.
- Not recommended as primary converter.

### Not Suitable for UK Rail CIF

- `atcociftogtfs`: converts ATCO-CIF bus data, not UK rail CIF.
- Existing Phase 4D TransXChange converters: bus-focused, not rail timetable conversion.

## Recommended Phase 5B Input Path

1. Confirm Network Rail Open Data account access.
2. Download a tiny `SCHEDULE` sample in CIF format if available; use JSON only if CIF access is
   blocked or the selected converter supports JSON better.
3. Evaluate `UK2GTFS::nr2gtfs()` on the sample.
4. Validate generated GTFS:
   - `agency.txt`
   - `stops.txt`
   - `routes.txt`
   - `trips.txt`
   - `stop_times.txt`
   - `calendar.txt` and/or `calendar_dates.txt`
5. Record conversion metadata:
   - source URL/feed name
   - retrieved timestamp
   - source hash
   - converter name/version
   - warnings/errors
   - output hash
6. Do not build the OTP train graph until the converted GTFS validates.

## Decision

Phase 5A recommends Network Rail Open Data `SCHEDULE` plus a GTFS conversion pipeline.

Initial converter recommendation: `ITSLeeds/UK2GTFS`.

Fallback converter candidate: `thomasforth/ATOCCIF2GTFS`.

National Rail OJP should remain a later licensed integration option, especially for fares or
official journey/fare validation, not the first self-hosted train graph source.
