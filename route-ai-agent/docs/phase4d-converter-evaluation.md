# Phase 4D.1 Converter Evaluation

Date: 2026-06-20

Scope: evaluate direct BODS GTFS availability and three TransXChange-to-GTFS converter options against a tiny local subset. No OTP graph was built, no routing logic was changed, and the OSM-only graph was not modified.

## Direct BODS GTFS Check

BODS publishes timetable data in both TransXChange XML and GTFS according to the DfT dataset listing:

- Dataset page: https://findtransportdata.dft.gov.uk/dataset/bus-open-data---download-all-timetable-data--18335fb19c4
- Aggregate GTFS endpoint observed via Mobility Database and checked locally: https://data.bus-data.dft.gov.uk/timetable/download/gtfs-file/all/

Command used:

```powershell
curl.exe --ssl-no-revoke -I -L --max-time 30 https://data.bus-data.dft.gov.uk/timetable/download/gtfs-file/all/
```

Result:

- HTTP status: `200 OK`
- `Content-Type: application/zip`
- `Content-Disposition: attachment; filename="itm_all_gtfs.zip"`

Notes:

- A normal Windows curl/PowerShell request initially failed certificate revocation checking. `--ssl-no-revoke` was required for this probe on this machine.
- The local extracted archive at `C:\Users\james\Downloads\bods_extract` contains TransXChange XML/zips. No local GTFS archive was found in that extract.
- Direct BODS GTFS should be preferred over local conversion when the aggregate feed or a suitable account/download GTFS feed is acceptable.

## Local Sample

Temporary working directory used during evaluation:

```text
C:\Dev\route-ai-agent\.tmp_phase4d_eval
```

Five XML files were sampled from pilot-relevant operators:

| Operator/source | Sample file | Bytes | SHA256 |
|---|---:|---:|---|
| Arriva UK Bus | `15766_119004_2026-06-18_15-02-04_current--ARHE_M5_ARHEPF111644221010115M5_20260412_-_2342541.xml` | 14071 | `BE69A1FB716369A07C7C17B99FED309E105D53AE54DB83EA8036DDC1098259BC` |
| Nottingham City Transport | `NCT_Data_210626--PB0002362-80_NCT_2026-6-21.xml` | 503025 | `CD028E20FA828B8C3FD2029CDDE2EAC0F6544A54ABB6F6F9FA9FEDF1C9B6C4B7` |
| Notts and Derby | `Notts__Derby_Traction_Co._yavnz0W--BODS_PC0004218_198_20260629_27.xml` | 185094 | `82ADC384B0DA6BAA2373062366C1FBAA49BE718D0FDC852B4AB19B2555C5D155` |
| TM Travel | `TM_eHF1CjI--BODS_PB1088444_81_20250831_7.xml` | 340798 | `FCB1CC561BBB00D3932E9C44EF7188213F717C8C724AE45A2F894A0782211339` |
| trentbarton | `trentbarton_sDLZ0Mm--BODS_PB0002186_37_20260104_23.xml` | 313745 | `95A09B3FE6341DFCC8016279AD3F1C5C92EFBB85277C36E48F874ED0F9D087C1` |

XML parse check:

```powershell
python -c "from pathlib import Path; from xml.etree import ElementTree as ET; [print(p.name, 'OK', ET.parse(p).getroot().tag) for p in sorted(Path('.tmp_phase4d_eval/subset_xml').glob('*.xml'))]"
```

Result: all five files parsed as `{http://www.transxchange.org.uk/}TransXChange`.

## Option 1: planarnetwork/transxchange2gtfs

Repository/package:

- https://github.com/planarnetwork/transxchange2gtfs
- npm package: `transxchange2gtfs@1.12.0`

Install/package commands:

```powershell
$env:NODE_OPTIONS='--use-system-ca'
npm view transxchange2gtfs version bin description
npx --yes transxchange2gtfs --help
npm install transxchange2gtfs@1.12.0 --no-save
```

Environment:

- Node: `v24.15.0`
- npm: `11.16.0`
- Windows PowerShell

Findings:

- `npm view` succeeded when `NODE_OPTIONS=--use-system-ca` was set.
- `npx --yes transxchange2gtfs --help` failed because the published bin wrapper requires `../dist/src/cli.js`, but the package contains `dist/cli.js`.
- The package README states that `zip/unzip` are required and that it does not currently run on Windows.

Conversion command attempted with the installed package and direct CLI path:

```powershell
$env:NODE_OPTIONS='--use-system-ca'
$env:AGENCY_TIMEZONE='Europe/London'
$env:AGENCY_LANG='en'
node .tmp_phase4d_eval\node_modules\transxchange2gtfs\dist\cli.js <five XML files> .tmp_phase4d_eval\txc2gtfs-output.zip
```

Results:

- First run failed opening `C:\tmp\Stops.csv`.
- After creating `C:\tmp`, it downloaded NaPTAN stop data and then failed with:

```text
TypeError: date_holidays_1.default is not a constructor
```

- No GTFS zip was produced.
- The CLI returned exit code `0` despite fatal errors and no output.

Output GTFS files created: none.

Suitability for automation:

- Not suitable as-is on native Windows/Node 24.
- Still the most promising local converter if tested in a controlled Linux or WSL environment using an LTS Node version.
- Any automation must verify output existence, required GTFS files, and validator results. Exit code alone is not reliable.

## Option 2: ITSLeeds/UK2GTFS

Repository:

- https://github.com/ITSLeeds/UK2GTFS

Install requirement:

```r
install.packages("remotes")
remotes::install_github("ITSleeds/UK2GTFS")
```

Local command attempted:

```powershell
Rscript --version
```

Result:

```text
Rscript : The term 'Rscript' is not recognized...
```

Conversion result:

- Not run locally because R/Rscript is not installed on this machine.
- No GTFS output was created.

Notes:

- UK2GTFS documentation itself notes that BODS offers a national GTFS download and that non-expert users should usually download those files directly.
- It may still be useful as an independent comparison converter if an R runtime is added later.

Suitability for automation:

- Not suitable for the current repo automation without introducing an R runtime.
- Possible future comparison tool, but heavier operational footprint than a direct BODS GTFS download.

## Option 3: htenkanen/transx2gtfs

Repository:

- https://github.com/HTenkanen/transx2gtfs

Commands attempted:

```powershell
python -m pip index versions transx2gtfs
python -m pip install git+https://github.com/HTenkanen/transx2gtfs.git --target .tmp_phase4d_eval\transx2gtfs-py --no-cache-dir
python -m pip install git+https://github.com/HTenkanen/transx2gtfs.git --target .tmp_phase4d_eval\transx2gtfs-py --no-cache-dir --ignore-requires-python
```

Results:

- PyPI lookup failed: no matching distribution found.
- Normal GitHub install failed because the package requires Python `<3.9`; this repo uses Python 3.12.
- Forced install with `--ignore-requires-python` succeeded into the temporary target, but this is outside the package's supported Python range.

Conversion command attempted:

```powershell
$env:PYTHONPATH=(Resolve-Path .tmp_phase4d_eval\transx2gtfs-py).Path
python -c "import transx2gtfs; transx2gtfs.convert(r'.tmp_phase4d_eval\subset_xml', r'.tmp_phase4d_eval\transx2gtfs-output.zip', worker_cnt=1)"
```

Result:

```text
zipfile.BadZipFile: File is not a zip file
Downloaded/updated NaPTAN stop dataset to:
'C:\Users\james\AppData\Local\Temp\transx2gtfs\NaPTAN_data.zip'
```

- No GTFS zip was produced.
- Failure appears related to the downloaded NaPTAN data not being a valid zip in this environment.

Output GTFS files created: none.

Suitability for automation:

- Not suitable for this repo's current Python 3.12 runtime.
- Not recommended unless pinned to an older isolated Python runtime and the NaPTAN download issue is solved.

## Recommendation

Use direct BODS GTFS first.

Reason:

- The official aggregate GTFS endpoint is reachable and returns a zip.
- It avoids owning TransXChange calendar, NaPTAN, bank holiday, and schema edge cases.
- It avoids building a fragile local converter before there is evidence that direct GTFS cannot satisfy the pilot graph.

If local TransXChange conversion is still required, evaluate `planarnetwork/transxchange2gtfs` next in a controlled Linux or WSL environment with an LTS Node version. It has the best fit on paper for multi-file BODS conversion, but it failed in this native Windows/Node 24 evaluation and its exit code handling is unsafe.

Do not build a minimal custom converter yet.

## Next Implementation Step

Phase 4D.2 should start by adding a non-invasive direct-GTFS acquisition path:

1. Download BODS GTFS to the existing bus pilot GTFS folder.
2. Preserve source URL, timestamp, content hash, and filename in metadata.
3. Validate required GTFS files before any OTP graph build.
4. Only if direct GTFS cannot be filtered or accepted for the pilot region, add a Linux/WSL-based `transxchange2gtfs` evaluation wrapper with strict output validation and explicit failure reporting.

