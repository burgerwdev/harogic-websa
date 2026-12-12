# Harogic WebSA

**Browser spectrum analysis and SDR reception for HAROGIC SAN-45 / SAN-60 / SAN-90.**

[简体中文](README.zh-CN.md) · [Documentation](docs/en/INDEX.md) · [Build and contribute](docs/en/DEVELOPMENT.md)

> **Desktop download** — [Harogic WebSA Desktop](https://github.com/burgerwdev/harogic-websa-desktop) provides prebuilt desktop applications with bundled runtimes and decoders for macOS (Apple Silicon), Linux (x86_64 / ARM64), and Windows (x64). No compilation required. [Download the latest release →](https://github.com/burgerwdev/harogic-websa-desktop/releases/latest)

![WebSA spectrum analyzer](screenshots/main_dark.png)

WebSA combines a native Rust acquisition/DSP service, a C++ adapter for the HAROGIC SDK,
and a TypeScript browser interface. Python runs the crash monitor, offline tools and tests.

Measurements report their bandwidth, method and validity; see [SNR definitions and validation](docs/en/reference/SNR.md).

## What it does

- Swept and real-time spectrum, four traces, density/waterfall, markers, channel power,
  occupied bandwidth, ACPR, harmonic and phase-noise measurements.
- Up to sixteen independently tuned receivers in one capture, local audio mixing with
  stereo routing and overall speaker EQ,
  floating channel/decoder windows and sixteen shared recording task slots.
- AM/DSB/USB/LSB/CW/NFM/WFM/PM, FM stereo/RDS, noise reduction, FT8, DRM/DRM+, SSTV
  and radiofax; optional external decoder providers extend the mode catalog.
- IQ, audio and decoded-result recording, saved-file playback/export, receiver presets,
  English/Chinese UI, twelve appearance themes and shared floating-window opacity.
- In-band signal discovery, spectrum/waterfall region identification, temporary listening
  and adding results to saved channels. See [Scan and identify](docs/en/reference/SIGNAL_SCAN.md).
- Exclusive SoapySDRServer handoff for external SDR clients.

Mode availability depends on installed providers and capture geometry. Sustained sixteen-channel
RF capacity remains unqualified; synthetic validation is not a hardware performance guarantee.
See [Known limitations](docs/en/OPERATIONS.md).

## Feature screenshots

| Real-time spectrum and waterfall | Measurements and markers |
|---|---|
| ![Real-time spectrum and waterfall](screenshots/waterfall_rta.png) | ![Amplitude measurements and peak markers](screenshots/measure_amplitude.png) |
| Multichannel reception and local mixing | Signal discovery and identification |
| ![Channel overview](screenshots/sdr_channels.png) | ![In-band scan and identify](screenshots/sdr_scan.png) |
| Recordings, playback and export | Digital decoding |
| ![Recording library](screenshots/sdr_recordings.png) | ![FT8 decoder](screenshots/sdr_ft8.png) |
| Light theme | |
| ![Spectrum analyzer in the light theme](screenshots/main_light.png) | |

The decoder and recording screenshots use synthetic/replayed IQ. Other screenshots use a SAN-90.

## Try it

After cloning, prepare the Linux build prerequisites and run:

```bash
make setup                     # build frontend/service and install all external decoders
make run                       # hardware; use WEBSA_FAKE=1 make run without a device
make decoders-status           # inspect actual decoder availability
```

Decoders live together in `~/.local/share/websa/decoders` and are discovered automatically;
no shell files need sourcing. Setup reuses installed decoders; the first GPS source build is
large. See [First-time setup](docs/en/GETTING_STARTED.md#first-time-setup) for prerequisites,
SDK setup and updates.

The checkout includes a **Linux x86_64/glibc** runtime. The checked-in bundle is v1.12.5;
`make build` produces the current service and frontend. It currently requires glibc 2.44,
GLIBCXX 3.4.30, CXXABI 1.3.15 and `libfdk-aac.so.2`; rebuild if your system cannot run it.

```bash
./run.sh --fake                 # synthetic input, no analyzer required
./status.sh
./stop.sh
```

Open **http://127.0.0.1:8080**. For real hardware, install the separately supplied HAROGIC
SDK under `/opt/htraapi` and run `./run.sh`. The proprietary SDK is not bundled.
[Getting started](docs/en/GETTING_STARTED.md) covers prerequisites, instances and updates.

## Build and test

```bash
make native                    # Rust service, one build job
make frontend                  # browser assets
make sdk-shim                  # hardware adapter; vendor SDK required
./test.sh                      # native, Python and frontend tests
```

Run heavyweight commands separately to limit memory use. Restart the intended service after a
native rebuild; an existing process keeps its old executable. Full prerequisites, fixture/browser
checks and packaging are in [Development](docs/en/DEVELOPMENT.md).

## Find your way

| Need | Start here |
|---|---|
| Tune, listen, decode and record | [User guide](docs/en/USER_GUIDE.md) |
| Troubleshoot a device or service | [Operations](docs/en/OPERATIONS.md) |
| Understand the implementation | [Architecture](docs/en/ARCHITECTURE.md) |
| Integrate another client | [API](docs/en/reference/API.md), [receivers](docs/en/reference/RECEIVERS.md), [recordings](docs/en/reference/RECORDINGS.md) |
| Discover signals and identify selected bands | [Scan and identify](docs/en/reference/SIGNAL_SCAN.md) |
| Install optional providers | [Tools](tools/README.md) |

`backend/` owns the service and hardware boundary; `dsp/` owns shared signal-processing
kernels; `frontend/` owns browser interaction; `contracts/` holds shared limits;
`tests/` and `tools/` hold regression fixtures and offline tooling.

## License and attribution

Project-owned code is licensed under the [Apache License, Version 2.0](LICENSE)
(`Apache-2.0`). The UI links to the license texts and a versioned local source snapshot.

Third-party code, libraries, models and independent decoders retain their original terms;
see [scope and earlier MIT grants](LICENSING.md), [third-party notices](THIRD_PARTY_NOTICES.md)
and [licensing details](docs/en/LICENSING.md). Earlier MIT releases remain
available under their original [MIT grant](LICENSES/MIT-legacy.txt). The proprietary HAROGIC
SDK is not committed to the source repository and must be obtained separately when building from source.

Author: [好奇牛马 (Bilibili)](https://space.bilibili.com/28447213).
