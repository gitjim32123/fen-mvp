# Phase 5B Network Rail Sample to GTFS Evaluation

Date: 2026-06-20

Scope: evaluate converting a tiny Network Rail SCHEDULE/ATOC CIF sample to GTFS using
`UK2GTFS::nr2gtfs()`. This phase does not build a train OTP graph, add fares, add realtime,
change bus routing, or modify FEN.

## Data Placement

Generated and local rail data are stored under ignored paths:

- `otp/data/rail/pilot/source/` - local tiny Network Rail SCHEDULE/CIF samples
- `otp/data/rail/pilot/gtfs/` - generated GTFS zip output
- `otp/data/rail/pilot/validation/` - GTFS validation reports
- `otp/data/rail/pilot/reports/` - conversion metadata and generated R runner script

These payloads are ignored by git through the existing `otp/data/rail/*` rule.

Place a tiny official Network Rail SCHEDULE/ATOC CIF sample locally, then pass it to the
evaluation script:

```powershell
.\scripts\evaluate-network-rail-gtfs.ps1 -SamplePath C:\path\to\tiny-schedule.CIF
```

Compressed samples may also be passed if supported by `UK2GTFS::nr2gtfs()`:

```powershell
.\scripts\evaluate-network-rail-gtfs.ps1 -SamplePath C:\path\to\tiny-schedule.CIF.gz
```

The script stages a timestamped copy in `otp/data/rail/pilot/source/`, records a SHA-256 hash,
then attempts conversion.

## R and UK2GTFS Requirements

`UK2GTFS` is an R package, so R/Rscript is required for actual conversion.

Install steps:

```r
install.packages("remotes")
remotes::install_github("ITSLeeds/UK2GTFS")
```

If `Rscript` is not on `PATH`, pass the full executable path:

```powershell
.\scripts\evaluate-network-rail-gtfs.ps1 `
  -SamplePath C:\path\to\tiny-schedule.CIF `
  -RscriptCommand "C:\Program Files\R\R-4.5.0\bin\Rscript.exe"
```

Failure behavior is intentional:

- Missing sample path: writes metadata and exits non-zero.
- Missing `Rscript`: writes metadata with install steps and exits non-zero.
- Missing `UK2GTFS`: writes metadata with install steps and exits non-zero.
- Conversion failure: writes metadata and exits non-zero.
- Invalid generated GTFS: writes validation report, metadata, and exits non-zero.

## Conversion Command

The wrapper generates an R script equivalent to:

```r
library(UK2GTFS)
gtfs <- UK2GTFS::nr2gtfs(
  path_in = "sample.CIF",
  silent = FALSE,
  ncores = 1,
  shapes = FALSE,
  working_timetable = FALSE,
  public_only = TRUE
)
UK2GTFS::gtfs_write(gtfs, folder = "otp/data/rail/pilot/gtfs", name = "network-rail-sample-gtfs")
```

## Validation

After conversion, the wrapper runs:

```powershell
python -m fen_routing.transit.rail_gtfs_evaluation validate `
  --input otp\data\rail\pilot\gtfs\<output>.zip `
  --report otp\data\rail\pilot\validation\<output>-validation.json
```

Validation checks:

- Required GTFS files:
  - `agency.txt`
  - `stops.txt`
  - `routes.txt`
  - `trips.txt`
  - `stop_times.txt`
  - `calendar.txt` or `calendar_dates.txt`
- Required columns for each required file.
- Non-empty required files.

This is a Phase 5B structure check only. Full rail graph build eligibility still requires a
later train-pilot OTP graph build and route acceptance tests.

## Current Evaluation Status

No bundled Network Rail sample is committed to the repository. A valid official sample must be
provided locally before conversion can run.

Recommended next step: obtain a tiny Network Rail SCHEDULE CIF sample from the Network Rail
Open Data account and run the wrapper against it. If conversion succeeds, inspect the validation
report and use the generated GTFS as the input candidate for a future isolated train-pilot graph
build.
