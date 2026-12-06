# Harogic WebSA licensing scope

Copyright (c) 2026 Tommy Wang.

The copyright holders' **project-owned code for which they have authority to
grant these terms** is licensed under the **Apache License, Version 2.0**
(`Apache-2.0`). The complete, unaltered Apache License 2.0 text is in
[LICENSE](LICENSE).

## Project-owned scope

Subject to the exclusions below, `Apache-2.0` applies to the project's original
Rust backend, C++ SDK adapter and bridges, Rust DSP implementation, TypeScript
browser application, original Python/shell tools, tests, build scripts and
documentation. Paths include `backend/`, `dsp/core/`, `frontend/`, `tools/`,
`tests/`, `contracts/` and original files at the repository root. Being located
under one of these paths does not make third-party work project-owned.

These terms cover only copyright interests the granting holders control.
They do not assert ownership of imported work, vendor interfaces, reference
implementations, third-party contributions without the necessary authorization,
or data merely present in this checkout. Existing copyright and attribution
notices remain effective. Original and third-party portions of a mixed file
must be read with their respective notices.

## Exclusions and retained licenses

The following retain their upstream licenses and notices:

- `htra_api.py`: HAROGIC's SDK wrapper; retains HAROGIC ownership and is excluded
  from generated source bundles.
- `dsp/deepfilter/`, `tools/vendor/ggmorse/`, and the `vendor/` subtrees under
  `dsp/core/src/digital/sstv/` and `dsp/core/src/digital/radiofax/`.
- FDK AAC and libxaac archives and imported codec material, including
  `tools/fixtures/aac_huff_tables.py` and `tools/fixtures/aac_sfb_offsets.py`.
  Project-written codec shims/build scripts remain project-owned (`Apache-2.0`).
- Imported FT8 constants in `dsp/core/src/digital/ft8/tables.rs` and
  `tests/fixtures/ft8/tables.json` (ft8_lib, MIT), imported SSTV timing
  tables in `tests/fixtures/sstv/modes.json` (sstv, MIT), and AD1C CTY country
  data in `tools/fixtures/cty.dat` and `frontend/src/sdr/ctyData.ts` (MIT).
- Model weights/graphs in `backend/models/nr/` and `frontend/public/models/`,
  third-party binaries/WASM, generated third-party JS glue, fonts, Cargo/npm/Python
  dependencies, and their license and notice files.
- `backend/src/bin/websa_gnss/schema.rs` retains **BSD-3-Clause** and its
  Carles Fernandez-Prades copyright/notice, copied in `LICENSES/BSD-3-Clause-GNSS-SDR.txt`.
- `tools/companions/rtty/main.cpp`, `tools/companions/dtmb/`, `tools/pluto/pluto_digital_source.cpp` and
  `tools/pluto/build-digital-source.sh` remain **GPL-3.0-or-later**. Independently
  installed decoders/drivers/simulators retain their respective licenses and
  communicate only over process pipes or network sockets.
- Existing `runtime/` artifacts retain the terms of the source/dependencies
  from which they were built.

See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for provenance and license
locations, and the [licensing review](docs/en/LICENSING.md)
([中文](docs/zh-CN/LICENSING.md)) for dependency details.

## Source and distribution

`Apache-2.0` permits combining and linking project-owned code with the HAROGIC SDK
and Fraunhofer FDK AAC without requiring a custom copyleft linking exception.
The source repository itself does not contain proprietary HAROGIC SDK headers or
libraries. Official desktop releases distributed separately (such as
`harogic-websa-desktop`) may bundle HAROGIC runtime libraries only under
vendor-authorized redistribution scope and must preserve all upstream notices and
Corresponding Source offers for any bundled GPL/LGPL companion tools.

## Earlier MIT and AGPL releases

Copies previously released under MIT retain that permission under its terms
([LICENSES/MIT-legacy.txt](LICENSES/MIT-legacy.txt)). Earlier snapshots issued
under AGPL-3.0-only with exception remain usable under those terms as originally
received. New changes and releases are offered under `Apache-2.0`.
