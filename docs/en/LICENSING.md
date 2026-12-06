# Licensing implementation and review

Project-owned code for which the copyright holders have authority to grant terms
is licensed under the **Apache License, Version 2.0** (`Apache-2.0`).
[Scope](../../LICENSING.md), [standard Apache-2.0 text](../../LICENSE) and
[third-party inventory](../../THIRD_PARTY_NOTICES.md) must be read together.

## Evidence and authorization boundary

Recorded project author: Tommy Wang. Imported work and separately licensed
contributions retain their original terms.

The previous root MIT notice is preserved byte for byte in
[LICENSES/MIT-legacy.txt](../../LICENSES/MIT-legacy.txt). Earlier MIT grants are
not withdrawn. Upstream MIT, Apache, BSD, OFL, LGPL and GPL notices stay effective
for their own material.

## Linking and distribution boundaries

| Dependency | Repository evidence | Resulting boundary |
|---|---|---|
| HAROGIC SDK | `Makefile` links `backend/sdk/san90_sdk.cpp` to external `libhtraapi.so`; Rust loads the project shim. | SDK headers/libraries are not committed to this source repository; official desktop releases redistribute runtime libraries only under HAROGIC vendor authorization. |
| FDK AAC | `dsp/core/build.rs` uses native `pkg-config --libs fdk-aac` (no `--static`), and static `libfdk.a` on wasm32. | Compatible with `Apache-2.0`; the full Fraunhofer NOTICE remains applicable, including its source and patent conditions. |
| libxaac | Same build script statically links its archive on wasm32 only. | Remains Apache-2.0 with its LICENSE/NOTICE. |
| ggmorse / DeepFilterNet / other Rust libraries | C++ compile/archive linkage and Cargo dependencies | Retain upstream MIT / Apache-2.0 / BSD terms and notices. |
| ONNX Runtime / models | Dynamic library / graphs loaded by native NR | Original MIT library/model terms and notices remain. |
| RTTY, DTMB, FFmpeg, GNSS-SDR, OnAir and Soapy driver | Independent companion executables and LGPL/GPL process boundaries | Remain separate executables communicating via pipes/network sockets (aggregate distribution); keep upstream notices and Corresponding Source links. |

Under `Apache-2.0`, project-owned code requires no custom copyleft linking
exception to combine with the HAROGIC SDK or FDK AAC. Third-party licenses and
source obligations (such as FDK AAC NOTICE, LGPL-2.1 for `libusb` /
`SoapyHarogic`, and GPL-2.0/3.0 for independent companion executables) continue
to apply independently to their respective components.

## Source entry and packaging

`npm run build` (or `npm run dev`) uses `tools/prepare_legal.py` through Vite to
prepare local license/notice copies and a versioned source archive. The archive is
generated output, excluded from Git. The footer links to the license page and
the source archive for that build, with the source ID in the link title.

The source ID hashes actual file contents, paths and executable bits, so local
edits and new project source files are represented even before a commit.
`source-manifest.json` records the Git base, file hashes and archive digest.
The archive includes repository source, lockfiles, fixtures and build inputs;
it excludes runtime outputs, generated legal bundles, Git internals, and
`htra_api.py`. It does not collect anything from `/opt/htraapi`. An extracted
archive can be rebuilt without Git using its included `SOURCE-MANIFEST.json`.

Rebuild the service and frontend from matching inputs before packaging.
`tools/package-runtime.sh` carries the frontend license/source bundle into
runtime without copying SDK libraries, and verifies that the source snapshot
matches the current project inputs.

## Specific questions for legal and provenance review

| Item | Concrete evidence | Status |
|---|---|---|
| Project-owned license | Switched from AGPL-3.0-only + custom exception to standard `Apache-2.0`; earlier MIT grant retained in `LICENSES/MIT-legacy.txt`. | Cleared for permissive linking and dual-repo alignment with `harogic-websa-desktop`. |
| HAROGIC SDK | Proprietary runtime (`libhtraapi`, `libDigitalSigDemod`); vendor partner authorization obtained for official desktop release redistribution; accompanied by Intel MKL (ISSL), Arm RAL (`Apache-2.0`) and liquid-dsp (`MIT`). | Excluded from Git source repository; bundled only in authorized official desktop release artifacts with attribution notices. |
| FDK AAC | [NOTICE](../../dsp/core/fdk/NOTICE) §2 requires retaining full notices and free complete codec source access for binary recipients; §3 grants no patents. | Compatible with `Apache-2.0`; preserve NOTICE and source link in binary distributions. |
| DRM helpers | `dsp/core/src/digital/drm/dsp/util.rs` rewritten cleanly from standard textbook math definitions under `Apache-2.0`. | Resolved. |
| DFN3 model | Committed `DeepFilterNet3_onnx.tar.gz` matches upstream v0.5.6 (`MIT OR Apache-2.0`). | Verified. |
| CTY country data | `tools/fixtures/cty.dat` / `frontend/src/sdr/ctyData.ts` (AD1C / country-files.com). | MIT; retained with attribution. |
| Fonts | LXGW WenKai v1.522 WOFF2 subsets match upstream v1.522 OFL-1.1 text (no Reserved Font Name). | Verified. |
| Independent GPL/LGPL companions | OnAir, DTMB, FFmpeg, GNSS-SDR, multimon-ng, rtl_433, SoapyHarogic run as separate executables / dynamic plugins. | Preserve upstream `LICENSES/` and Corresponding Source links in desktop releases. |

## Follow-up evidence on 2026-12-06

Updated project-owned code to `Apache-2.0`, cleanly rewrote
`dsp/core/src/digital/drm/dsp/util.rs`, documented MIT licensing for `cty.dat`,
and aligned packaging metadata across `harogic-websa` and
`harogic-websa-desktop`.
