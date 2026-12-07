# Mode, Parameter and State Ownership

[Documentation](../INDEX.md)

## Parameter Ownership

The Rust service in `backend/` owns device configuration and acquisition. The browser owns display settings, editors and playback.

| Setting | SWP | RTA | SDR |
|---|---|---|---|
| Center / bandwidth | Independent sweep center/span | Independent capture center/span | Capture center/decimation and receiver listen frequency |
| Reference | SWP SDK reference and local display viewport | RTA SDK reference and local display viewport | IQS reference set explicitly with `SET_REF`; separate browser display reference |
| RBW / VBW / sweep | SWP request and actual values | RTA request and actual values | Capture and receiver rate plans |
| Points / FFT window / spur | SWP only | Not applicable | Not applicable |
| Attenuation / preamp / IF gain / gain strategy | Shared RF frontend | Shared RF frontend | Shared RF frontend |
| Reference clock / clock output | Device-level | Device-level | Device-level |

SWP and RTA requests remain independent across mode changes. Display averaging depth is also independent (`avgTarget` / `avgTargetRta`): finite N uses exponential averaging with α = 2/(N+1); infinity uses a cumulative mean.

## Defaults and Preset

| Setting | SWP startup | RTA startup |
|---|---|---|
| Center / span | 1 GHz / 100 MHz | 1 GHz / 50.78125 MHz |
| Reference | 0 dBm | 0 dBm |
| RBW / VBW | 100 kHz / 100 kHz, manual | Auto / Equal |
| Sweep | minSWT (`0`) | minSWT ×4 (`2`) |
| Points | 1000 requested; SDK selects actual | 1001 display points |

SWP starts with Blackman-Nuttall window (`1`), spur bypass, automatic attenuation/preamp, IF gain 2 and Low Noise gain strategy. SDK-effective RBW, VBW and point counts must be read from STATUS rather than derived from display geometry.

`SET_PRESET` restores cached device SWP defaults from `SWP_ProfileDeInit`, normalizing full span to model frequency limits, and restores the fixed RTA defaults. Frame Avg returns to `device_default`; the SDK detector default is reported separately in `preset_defaults`. Preset resets SDR capture/receiver parameters and clears the explicit IQS reference flag (`sdr_ref_set=false`). The browser owns the SDR display scale and requests a fresh display fit.

Preset keeps the confirmed acquisition mode. The current native receiver service owns the first STATUS: reload/reconnect does not replay browser-saved modes or receiver configurations. Joining an existing SDR restores local playback preferences and requests one display-only fit. Older services without the native receiver API retain the saved-mode compatibility flow.

An explicit request to enter SDR waits for a connected SDR STATUS before submitting entry settings. A disconnected report retains that request until the device is ready; periodic STATUS does not repeat it. Mode-request timeout discards the staged entry settings, so a later SDR STATUS cannot replay the expired tuning intent. If `sdr.ref_set` is already true, entry preserves the stored hardware level and does not fit; pressing Auto explicitly requests a new decision.

Page exit releases the workbench's session, subscriptions, windows and pending connection ownership.
A late connection cannot remount the retired page. A new user action rebuilds the workbench on return;
`pageshow` does not replay configuration. Preset, service replacement and disposal invalidate old edits,
listening previews and file-operation confirmations. Operations already committed to the service may still complete. Clear-all and deletion busy state belongs to that session generation; late completions cannot unlock a newer operation. A service replacement attaches the new Current receiver's default local listening route once, while preserving master gain/mute and subsequent explicit listening choices. It sends no receiver configuration commands.

## STATUS and Commands

- Top-level frequency, reference, bandwidth and sweep fields describe the active mode.
- `req.swp` / `req.rta` retain mode-specific requests; `swp_actual` / `rta_actual` report successful SDK-effective settings. `actual` identifies the active actual object.
- `config_version` identifies configuration changes; `response_to` associates a command-response STATUS with its command.
- Frequency editors retain dirty text across periodic STATUS. A successful command response supplies effective frequency values.
- Gain readbacks describe the active mode's successfully configured SDK values and are null when unavailable. Preamp `0` is Auto and `1` is Off; Auto does not prove physical On.

Continuous edits accumulate from the latest desired value. Frequency commits carry `request_id`; only the matching latest ACK/ERROR settles that commit, while a newer unsent draft remains protected. Their own three-second deadline is independent of `config_version`. A matching ACK displays the SDK-effective clamp. RBW/VBW numeric and mode edits share one pending epoch and survive blur/periodic STATUS; sweep mode, time and visibility settle or roll back together. Clock source/output follow the same latest-intent rule. Browser Preset resets occur only on the matching successful STATUS, clearing acquisition drafts/pending state; failure preserves the previous UI state.

RTA disables points, FFT window, detector, frame/grid and spur controls. RBW ratios belong to SWP; RTA offers Auto/manual RBW using device-supported choices.

`SET_FREQ` accepts either `{center, span}` or `{start, stop}`, never both. Center/span preserves the requested center and reduces span to fit the device limits. Start/stop requires Stop > Start and a span of at least 100 Hz. Full Span explicitly selects the full-band midpoint.

In RTA, `SET_RTA` sets center/span; span maps to `50.78125 MHz / 2^n`. `SET_RBW`, `SET_VBW`, `SET_SWEEP` and `SET_REF` update RTA-owned settings. Shared RF and reference-clock changes configure the active mode's profile.

A failed trigger-status query while RTA is waiting also retires capture and clears completed frames and trigger metadata. After profile rejection, the owner is retained only if the restored profile can still be read. The command preserves its original rejection cause; state separately reports a failed recovery query. Fatal RTA and PNM acquisition errors wait at least one second before automatic reopening, retaining requested configuration and immediately reporting SDK disconnection in connectivity state.

## Mode Transitions

The browser sends `SET_MODE` and waits for STATUS before changing views. It does not replay stored SWP/RTA acquisition settings on entry. The service stops the previous acquisition owner and configures the destination from its retained settings. Returning to SWP restores its independent request; returning to RTA restores its RTA request.

Server entry is exclusive: `SET_MODE {mode:'server'}` stops Web capture and audio and releases the physical SDK handle; the server remains stopped until Start. Apply stores an IP literal and port only while the child is stopped (defaults `127.0.0.1:55132`, retained until `websad` restarts). Start and Restart recheck binaries, the `harogic` factory and the free SDK owner slot. Stop leaves Server mode active. Spectrum requests the remembered `std`/`rta`/`sdr` graph mode, and the service stops and reaps the child before reopening Web acquisition. Failure to reap keeps the device reserved in Server. Browser refresh, reconnect and close do not stop the child; service shutdown does.

Handoff requires the rebuilt shim's `san90_session_release_v1` and an idle SDK owner. A refusal returns an error without committing Server mode, but retirement of prior capture and its presentation fences is irreversible: STATUS reports disconnected with cleared actuals/GNSS, and later capture starts a new epoch. Start failures retain Server mode and expose dependency/process diagnostics for an explicit retry. Server STATUS and log details are in [API](API.md).

Server reports `connected=false` while the control WebSocket remains available. Returning to SDR, including from a browser reload in Server, keeps the remembered receiver settings and waits for a connected SDR STATUS before replaying entry commands and starting the saved audio preference. A disconnected mode-switch acknowledgement does not consume that entry; later STATUS polling and ordinary SDR disconnect/recovery do not replay it again.

The **SRV** button sits to the right of **SDR** and opens the **Soapy SRV** panel; the protocol mode remains `server`. The panel shows process state, PID, uptime, exit status, dependency errors and bounded stdout/stderr/lifecycle logs. Pause freezes only the visible log, Follow scrolls new output, Clear hides the current local history and Copy preserves the original log text. Recognized severity prefixes determine the displayed level: `[INFO]` on stderr appears once as neutral INFO, with the raw pipe source available in the tooltip. With animation enabled, a mode click first fades the page to black for 160 ms before sending `SET_MODE`; confirmation switches the page beneath the cover, then a 1440 ms Matrix reveal fades in the destination with a blurred descending boundary. Returning to acquisition waits for a connected STATUS under the cover for at most another 1000 ms; genuine failures remain visible afterward. Rejection, timeout or control disconnection removes the cover. The saved animation preference and reduced-motion setting remain effective. The view supports both themes, languages and mobile layouts.

The rain follows the independent-column behavior of Omarchy's `ttfx` Matrix screensaver: each column has randomized starting height, delay, speed, trail length and recycling pause, with persistent glyphs and sparse mutations. Rain is composited separately from the descending blur boundary so the page reveal does not align all character streams.

SDR preferences include tuning, capture bandwidth, demodulator, IF bandwidth, de-emphasis, volume, squelch and AGC, plus the per-mode tuning-step tiers, Locate mode, channel spacing and anchor. A normal return restores these preferences. From another view, Shift+click or “listen here” enters SDR at the selected frequency. First entry without stored settings derives tuning and demodulation defaults from the swept view. Listen-frequency requests are serialised: the newest target waits while one request is in flight; a matching request-ID acknowledgement settles it and sends the queued target. Rejection, a three-second timeout, demodulator or capture changes, Preset or disconnect cancel pending tuning and restore the confirmed frequency. Window blur drops only the queued repeat. A stored Signal preference appears as Free in unsupported modes and returns on the next AM/CW selection. Leaving SDR stops playback and retains the audio-enabled preference. Successful Preset clears the step-tier maps and channel plan with the other SDR preferences.

Selecting Channel both selects channel positioning and reveals its spacing and anchor inline. The gear button beside the Step field opens the separate tuning-step settings panel. Ordinary SDR plot clicks use Free, Channel or Signal. Every pointer press selects one owner: axis, marker, zoom, filter or tune. Ctrl+plot click/drag and an existing marker diamond belong to markers. With Zoom on, a normal plot drag belongs to marquee zoom, even over the passband or dial. With Zoom off, Filter edges belong to filter editing; other plot drags tune freely. Marker and zoom owners cannot tune. Mode or Zoom changes, pointercancel, Escape and window blur cancel ownership and discard the pending release action.

Channel and Signal show a preview only for a valid target, with one frequency label. Free has no moving preview, and Signal has no permanent hint row. Signal retains the selected native-bin target with separate acquisition and release radii. A brief dropout can hold the visual target for at most 300 ms after its last local evidence. Submission requires current-frame support for the same carrier and unchanged source, configuration and view. Target age alone cannot authorise a snap. Capture-axis, demodulator or pitch changes clear carrier history.

The AM `am_sync` preference defaults to false (envelope detection), remains stored when another demodulator is selected and is restored with SDR preferences. A successful Preset restores false. Changing only this preference is a live detector update, preserving capture configuration, stream identity and source/audio clock continuity.

Main-panel demodulator switching restores confirmed per-mode bandwidth and processor controls and derives baseband geometry again. Independent workbench IQ constraints are not replayed. A local fine-owner change waits up to 100 ms for accepted input to finish before closing its queue; a busy rejection leaves the previous stream running and does not create a source fault.

Main-panel bandwidth bounds probe the same candidate as its `mode` + `ifbw` command: a mode-derived baseband with processing enabled. A narrower independent workbench IQ width, including one restored from mode memory, must not cap this editor. Independent baseband edits still validate the processor against their explicit IQ width. Protocol-fixed bandwidth modes remain non-editable.

A delayed channel acknowledgement may settle its exact pending request, but an older configuration snapshot cannot replace the selected receiver, mode-settings form or confirmed mode memory. Receiver retirement removes the form and invalidates its handlers; service/UID replacement cancels queued tuning intent before the slot is reused. New main-panel edits use identities from the confirmed receiver directory; older STATUS data cannot revive a retired UID. An explicitly empty slot uses the [API](API.md) empty-slot precondition, and queued older edits never rebind to a new UID.

Graceful capture retirement rejects old IQ and pending search work while preserving decode events already assigned source sequence numbers, including completed results still queued or finishing a native call. Those events retain FIFO order before the terminal marker and successor stream. Obsolete PCM and squelch are not restored. Only a terminal batch closes a retired subscription; explicit failure recovery fences all prior completed output. Subscriber sequence validation remains strict.

Channel commands validate the candidate settings before mutation. Invalid CW pitch returns `bad_parameter` without failing receivers. NR changes preserve decoder history and continuous PCM `audio_index`; source position advances over any discarded reducer tail. DRM/DRM+ retain NR preferences with effective NR Off. Preparation or runtime failure of the selected neural reducer explicitly fails its processing branch without substituting Wiener; healthy IQ and other receivers continue.

Recovered interruption notices can be cleared in the workbench. Acknowledgement survives page refresh within the browser session and applies only to that service, receiver and interruption. A new interruption appears again; active failures cannot be cleared. Diagnostic records and interruption counts are retained.

Waterfall contrast is neutral at 1. Higher values raise the black level relative to the retained smoothed noise floor; lower values broaden the dB range with a small extension into quieter detail, without a global shadow lift. A fixed colour ramp with a black toe follows the dB-limit approach used by [SDR++](https://github.com/AlexandreRouma/SDRPlusPlus/blob/master/core/src/gui/widgets/waterfall.cpp), [Gqrx](https://github.com/gqrx-sdr/gqrx/blob/master/src/qtgui/plotter.cpp) and [OpenWebRX](https://github.com/jketterl/openwebrx/blob/develop/htdocs/openwebrx.js). A soft upper knee in SDR Auto keeps above-range signals distinguishable. Palette and contrast changes recolour retained history, including paused rows.

A shared receiver worker failure sets `sdr.receiver_error` and sends `RECEIVER_ERROR` for all receivers. Audio and decode subscriptions stop; their controls show the error inline. Capture, PFB, fine DDC, raw IQ, spectra and waterfall continue without a spectrum error overlay. Tuning and zoom remain available.

Explicit `mode` or `demod` selection requests recovery. Until stopped workers exit and failed subscriptions close, requests return `receiver_retiring` and require a later retry. No automatic restart is queued. Successful recovery clears the failure and starts receivers with fresh stream identities, without joining samples across gaps. See [API](API.md) for the event and subscription closure contract.

The browser clears receiver failure only after an explicit healthy STATUS with fresh active identities. AudioContext setup/resume errors affect playback only, and stale worker callbacks are ignored. Local decoder/setup failure stays latched until explicit retry or a healthy fresh identity.

Raw IQ and spectra use bounded queue backpressure until explicit failure. Queue backlog waits without reopening capture. A sustained SDK stall ends capture with the original cause. Recovery requires a fresh capture epoch; old timestamps cannot continue. A stuck vendor owner remains parked. SDK finish and reopen are refused during its vendor call. Capture and device failures use global error handling. With the primary disabled, recapture and stop preserve active auxiliary tails; only active framers finish.

## Reference and Display State

Manual `SET_REF` configures the active SDK front end in the -160 to +40 dBm instrument domain. The independent local viewport allows -200 to +100 dBm plus external Offset in SWP/RTA/SDR. Hardware requests clamp the displayed target minus Offset; raw acknowledgement settles that request without replacing the viewport. Further moves sharing the same clamped request are local and retain its pending deadline. Rejection or timeout restores the accepted viewport and its ownership. Routine STATUS and trace invalidation preserve manual placement; confirmed mode changes and reload restore the active hardware reference, while Auto and Preset relinquish manual ownership. SDK-effective reference remains separate. Offset edits preserve plot position without a hardware command. Capability reference bounds constrain Auto targets in instrument units. Overflow does not change a manual request or block another edit. Axis previews redraw without new spectrum frames.

Explicit `AUTO_SCALE` runs a bounded recovery/placement operation (at most 20 seconds and 24 steps), consuming only fresh observations from its current mode and configuration. On SDK IF overflow (`-12`), it raises the active actual reference by 10 dB, capped by the capability reference maximum, without changing attenuation, preamp or IF gain. Clean data permits display fitting; a fresh clean observation confirms the result. Manual edits cancel the operation. Outside explicit Auto, overflow is a warning and preserves manual reference. Display-only entry fitting never changes hardware reference.

Offset applies once to absolute readings. A normalized SWP trace has its own dB reference. Dragging its level axis moves that reference. Device reference and trigger thresholds stay in dBm. RTA/SDR density uses either processed active-trace samples or received frames before the accumulators, with native frequency positions and shared offset/reference mapping. The half-life and hit weights use elapsed real time. Source changes, axis/geometry changes, trace selection/mode/depth changes and Off clear history; layer visibility and contrast do not. VIEW freezes the trace-following density without decay or repeated hits; the live source continues while its trace is frozen. Waterfall bounds must be finite with low < high; invalid edits are rejected. Mapping changes clear waterfall history.

SDR initially loads with AVERAGE 16; custom 64/infinite averaging survives leaving and returning to that acquisition family. A successful Preset restores SDR trace 1 to AVERAGE 16 and SWP/RTA trace 1 to CLEAR_WRITE, clears average histories and selects trace 1. Frequency, filter and display placement retain their own acknowledgement and fitting paths. SWP waterfall rows come only from accepted new POWR data, using raw power with its matching frequency grid and at least 100 ms between samples; redraws do not add rows. RTA/SDR waterfall consumes raw RTA frames. CSV exports the active family's selected trace and matching frequency array; an Off or missing active trace reports no data instead of falling back to another trace.

Preset cancels pending axis gestures when requested and when acknowledged. A matching acknowledgement restores 10 dB/div and the density defaults: Both layers, Trace source, 0.2 s half-life, Medium contrast, 128 amplitude bins and 5 CSS px display width. First load uses the same defaults unless a preference was saved. Rejection or timeout keeps the current display settings. Layers and More sit below Normalize/Clear. More reveals the remaining density controls; they start collapsed on page load.

The AGC toggle shares the squelch row but has an explicit AGC On/Off label. It is independent of RF squelch and RF front-end gain. Its command carries a request ID; rejection, timeout, disconnect or leaving SDR clears pending intent without changing squelch. No supported AGC speed or target control exists.

Periodic SWP/RTA STATUS cannot cancel a held axis gesture. A settle deadline applies after release; previews use local viewport bounds, while acknowledgement compares the clamped raw hardware target. SDR Preset arms one display-only fit on fresh spectrum data; the Preset STATUS `auto_ref: idle` cannot complete that fit. The fit accepts its own request acknowledgement and result sequence, then returns display ownership to manual edits.

## Measurement State

Limits and channel measurements use the selected SWP trace after processing. A normalized trace reports N/A and contributes no absolute CSV rows. These measurements are disabled in RTA and SDR. Relative dBc readings are independent of Offset. Changing Cal Wnd rebuilds the reference from its calibration samples and preserves peaks absorbed during settling.

PNM has an independent visible averaging row. Turning measurement Off disables all three PNM Set/Apply controls. Every PNM/Harm Set clears the old curve, table and accumulators, and sends a unique `session_id`. Only a successful STATUS matching `response_to` and `session_id` confirms that application; results must carry the newest confirmed session ID before acceptance. Delayed hardware cycles retain their original ID, so stale or inactive results cannot repopulate the display.

## Trigger State

| Mode | Free | Waiting | Hit |
|---|---|---|---|
| RTA device trigger | Bus source; live | Level Capture armed; Stop | Hold only after rendering a packet with confirmed completion |
| SWP software trigger | Live; Capture | Plot remains live; Stop | Frozen crossing with frequency/level; Capture again |

`Free Run` or Escape releases capture. SWP compares consecutive sweeps using level/edge; grid changes clear crossing history. RTA confirms and renders all applied trigger fields from STATUS without sending commands during GET/STATUS synchronization. Advanced native controls are disabled in SWP; trigger controls are disabled in SDR, harmonic and phase-noise views. External/timer sources are reflected read-only rather than expanded into new UI workflows.

RTA2 carries a per-frame `TRIG` trailer with applied trigger state, configuration generation, successful packet count and completion metadata. Only finite Level captures with established continuity can report completion; adaptive/timer/retrigger or lost continuity may remain unknown. A frame arrival or 500 ms delay never implies completion. A missed trigger is distinct from a normal hit; fake data reports unsupported and cannot establish a hardware hit. Legacy RTAF decoding remains for compatibility; SDR still uses RTAF. Finite Level capture spectra aggregate maxima across the capture. Valid accepted capture packets are rendered before holding; the canvas is not cleared speculatively. Confirmed mode changes and successful Preset clear local arm/hold, private phase and pending trigger state.

Each SWP/RTA marker follows the active trace by default. Select T1–T4 to bind it to a specific trace. Disabling a marker preserves its frequency and tracking preference. When the frequency grid changes, markers return to their stored frequencies before tracking resumes.

See [API.md](API.md) for wire fields and commands, and [OPERATIONS.md](../OPERATIONS.md) for operating guidance.
