# Transport Readiness Report

Generated for Phase 5H on 2026-06-20.

## Scope

This report covers the routing and cost readiness of the current transport modes:

- walk
- bicycle
- car
- bus
- train
- public_transport

It does not cover `fen-mvp` integration, realtime data, Darwin data, or any new fare provider implementation.

## Complete

Walk, bicycle, and car routing are implemented through the existing route API contract. These modes support `depart_at` and `arrive_by` time semantics, typed route failures, route source metadata, confidence levels, and cost metadata. Route times come from the routing engine response and are not invented by the API.

Bus routing is implemented against the isolated bus-pilot OTP graph. Bus responses preserve OTP-derived route timing, source metadata, confidence, operator and route details where exposed, and typed unavailable responses when routing fails.

Verified bus fare support is implemented for official BODS fares where an exact match is available. The API returns `available` fares only when matched from loaded BODS fare data. Unmatched bus fares return `unavailable`; missing fare data returns `not_loaded`. The system does not estimate bus fares or treat missing bus fares as zero cost.

Train routing pilot support is implemented against the isolated train-pilot OTP graph built from the tiny validated Network Rail GTFS sample. Train responses preserve scheduled-only metadata, route and trip identifiers where exposed, RAIL leg parsing, and train-specific source metadata. Train fares are scaffolded but intentionally default to `not_loaded`.

The public transport pilot graph exists separately from the OSM-only, bus-pilot, and train-pilot graphs. It combines the filtered BODS bus GTFS and tiny validated Network Rail train GTFS and is intended for BUS plus RAIL pilot testing only.

Profitability handles fully costed routes and partial-cost transit routes. Verified bus fares are included in profitability. Missing bus, train, or public transport fares keep profitability partial and prevent a full effective hourly rate from being produced.

Matching keeps partial transit jobs eligible while ranking fully costed jobs above equivalent partial-cost jobs. Unavailable routes do not outrank available routes.

## Partial

Bus fare coverage depends on official BODS fare data being loaded and exactly matchable by available route, operator, stop, and fare product fields. Where the official data cannot be mapped exactly, the response remains `unavailable`.

Train fare support is architecture-only. `NationalRailOjpFareProvider` and `RdgStaticFareProvider` exist as stubs and default to `not_loaded` unless explicitly configured in a future phase.

Public transport routing can use the combined BUS plus RAIL pilot graph when configured, but combined fare support is not implemented. Public transport fare and profitability results remain partial unless every required fare component is verified by an approved source.

The combined public transport graph is a pilot graph. Its current artifact is separate at `otp\public-transport-pilot\current\data\graph\graph.obj` and should not be treated as a production national graph.

## Unavailable Due Licensing Or Approval

Live National Rail OJP fares require National Rail OJP access, credentials, and approval for the intended use.

RDG static fares require the appropriate RDG or Rail Data Marketplace data product access, licence approval, and enough associated routeing and restriction data to validate fare applicability.

Darwin and other rail realtime feeds are not implemented and should remain out of scope until credentials, licensing, and product requirements are approved.

Unofficial fare scraping is not permitted. Distance-based fare estimates, invented ticket prices, and fallback zero-cost train fares are not permitted.

## Ready For FEN Integration Now

Walk, bicycle, and car routing and profitability are ready for integration behind the existing API contract.

Bus routing is ready for pilot integration. Bus fares are ready where official BODS exact matches exist; responses must preserve `unavailable` or `not_loaded` fare status when no verified fare is available.

Source status reporting is ready to expose routing graph readiness, bus fare data readiness, and train fare provider `not_loaded` status.

Train and public_transport can be integrated only as clearly labelled pilot or feature-flagged modes if FEN accepts scheduled-only routing and partial profitability where train fares are not loaded.

## Should Wait

Production train fares should wait for National Rail OJP or RDG static fare approval and implementation.

Public transport fare combining should wait until both bus and train fare components can be verified, including ticket restrictions and any applicable operator or route restrictions.

Split-ticket handling should wait. The system must not recommend split tickets without verified licensed fare data and explicit applicability rules.

Realtime rail data and Darwin integration should wait for a separate approved phase.

Production national rail graph builds should wait. The current train graph is a tiny Network Rail sample graph and is only suitable for pilot validation.

FEN MVP integration for train or public_transport should wait unless feature flags and user-facing pilot limitations are explicitly accepted.

## Validation

Run full tests:

```powershell
python -m pytest
```

Run all-mode validation:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\test-all-transport-modes.ps1
```

The all-mode validation script checks focused route, fare, profitability, matching, and source-status contracts for all active transport modes, then runs the full pytest suite unless `-SkipFullPytest` is provided.

## Current Pilot Graph Artifacts

- Bus pilot graph: `otp\bus-pilot\current\data\graph\graph.obj`, 1,959,433,934 bytes
- Train pilot graph: `otp\train-pilot\current\data\graph\graph.obj`, 50,278 bytes
- Public transport pilot graph: `otp\public-transport-pilot\current\data\graph\graph.obj`, 89,248,433 bytes

These graphs are separate artifacts. Phase 5H does not overwrite or replace them.
