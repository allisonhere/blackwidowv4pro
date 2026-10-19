# Handoff

## Current State

Project path:

```text
/home/allieb/Projects/razer-keyboard-ui
```

OpenRGB path:

```text
/home/allieb/Projects/OpenRGB
```

OpenRGB branch:

```text
razer-blackwidow-v4-pro-75-wireless
```

OpenRGB local commit:

```text
e9db7041 Razer: enable Wave mode for BlackWidow V4 Pro 75% wireless
```

The UI app is a local desktop-style web app launched through:

```text
~/.local/bin/razer-keyboard-ui
```

## Hardware Evidence So Far

Tested by user through OpenRGB:

- Wired `1532:02B3` detection works.
- Wireless `1532:02B4` detection works.
- Static RGB works.
- Brightness works.
- Direct/per-key RGB works.
- Wave works after the OpenRGB patch.
- Matrix ordering for initial underglow/Esc/F1 matched observed behavior.

Known quirk:

- Battery level is not exposed by UPower/OpenRazer for this keyboard on this system.
- Speed is now real hardware control for Wave, Reactive, and Starlight (fixed 2026-08-16,
  superseding the note below). `RGBController_Razer.cpp` sets `MODE_FLAG_HAS_SPEED` on all
  three; the extended-matrix report builders in `RazerController.cpp` thread a real speed
  byte through instead of Wave's old hardcoded `0x28`. Reactive was previously fully dead
  code (`SupportsReactive()` hardcoded `false`, no packet builder) and Starlight didn't
  exist as a mode at all — both added, scoped only to this device's two PIDs (not enabled
  for other Razer keyboards, since that's unverified on hardware this project doesn't have).
  Reactive speed range 1-4, Starlight 1-3 (both confirmed against OpenRazer's independent
  driver, same extended-matrix protocol). Wave's range (`0x10`-`0xF0`) is a placeholder
  pending further hardware-edge testing — no reference driver ever established real bounds
  for that byte, only that lower = faster. Also fixed: `RGBController_Razer.cpp`'s Wave/
  Reactive/Starlight `speed_min`/`speed_max` are intentionally descending (min > max
  numerically), matching the "lower raw byte = faster" firmware behavior — this requires
  `speed_min > speed_max` support, which existed in the Qt GUI already but was missing from
  `cli.cpp`'s CLI speed math (fixed there too, `cli.cpp:1175-1187`, now uses signed
  interpolation instead of assuming ascending order). Breathing and Spectrum Cycle
  genuinely have no rate byte in the wire protocol on any Razer keyboard (verified against
  both OpenRGB and OpenRazer) — intentionally left without a Speed slider, not a bug.
- ~~Previously (2026-08-15): Speed was not implemented by OpenRGB's Razer driver for this
  device on any mode... Real variable speed would need reverse-engineering the Razer HID
  protocol's rate byte and testing on hardware; not attempted.~~ Superseded above.

## App Architecture

Frontend:

```text
src/App.tsx
src/styles.css
```

Backend:

```text
server.mjs
openrgb-sdk-client.mjs
led-layout.mjs
rainbow-animation.mjs
```

Desktop integration:

```text
~/.config/systemd/user/razer-keyboard-ui.service
~/.local/bin/razer-keyboard-ui
~/.local/share/applications/razer-keyboard-ui.desktop
```

Udev rule installed from:

```text
60-razer-blackwidow-v4-pro-75-openrgb.rules
```

Installed target:

```text
/etc/udev/rules.d/60-razer-blackwidow-v4-pro-75-openrgb.rules
```

This rule gives `uaccess` for:

```text
1532:02B3
1532:02B4
```

## Current UI Decisions

- App shell uses separate tab workspaces, not one long document.
- Lightbar tab does not show the full keyboard preview.
- Lightbar tab uses solid color only, no gradient workflow.
- Single `Apply Lighting` action applies keyboard plus current lightbar selection together.
  - This only combines when the effect is `static` or `direct` (both can be expressed as one
    OpenRGB `direct`-mode color command). For `breathing`/`spectrum`/`wave`, the effect is sent
    alone and the lightbar selection is skipped (device can only run one mode at a time); the UI
    shows a toast explaining why. Fixed 2026-08-15 — previously any lightbar selection silently
    replaced the effect command entirely, repainting the whole matrix with the fallback color.
- No separate `Apply Lightbar`.
- No staging language or staged state.
- UI accent color is user selectable.
- There is an `OLED` tab, separate from lighting (see below).

## OLED tab (added 2026-10-11)

A new `OLED` workspace tab plus backend routes. The OLED is a separate HID
subsystem, so it does **not** go through OpenRGB.

- Backend `oled.mjs` shells out to the `razer-oled` CLI (`~/Projects/razer-oled`),
  built with `cargo build --release`; override the path with `RAZER_OLED_BIN`.
- Endpoints: `GET /api/oled/status`, `POST /api/oled/{mode,brightness,selector}`.
- `razer-oled` gained a read-only `status --json` subcommand for selector
  readback (`GET /api/oled/status` uses it).
- Scope: on/off, brightness, home-screen mode selector, and a **PC Stats**
  screen. Image upload is **implemented and confirmed**: interface-5
  interrupt-OUT (endpoint 7), 64-byte blocks, cmd `0x12`/`0x13`, **232×64
  4-bpp**, displayed on home-screen selector **`0x01`**. Confirmed against a
  live QEMU `usb-host,pcap=` capture of Synapse.
- PC Stats: `GET /api/sysinfo` (host CPU/RAM/temp/uptime) + `POST /api/oled/frame`
  (7424-byte 4-bpp frame) + a browser-rendered card in the OLED tab.
- Protocol notes: `~/Documents/razer-blackwidow-v4-pro-75-oled/OLED-PROTOCOL.md`.
- Safety: OLED writes happen only on an explicit click; app load and
  `/api/status` never touch the OLED. Lighting safety rules are unchanged.
- Uses wired `1532:02B3` (`razer-oled` is wired-only today).

## Backend Safety

`server.mjs` currently:

- Uses direct OpenRGB mode with `OPENRGB_USE_PKEXEC=0` in service/package script.
- Allows real effect IDs:
  - `static`
  - `breathing`
  - `spectrum`
  - `wave`
  - `direct`
- Blocks:
  - `off`
  - pure black primary color
  - brightness below `35`
- Parses OpenRGB LED names for selected lightbar mapping.

Important:

- `/api/status` does not run OpenRGB.
- `/api/devices` runs OpenRGB `--list-devices`.
- `/api/device-status` runs OpenRGB `--list-devices`.
- `/api/apply` mutates lighting.
- `/api/rescue-light` has been removed and should stay removed.

## Vertical Rainbow effect (added 2026-08-16)

A software-composited effect (`effectId: "rainbow-vertical"`) — no Razer hardware effect
does a vertical scroll, so this is genuinely simulated, unlike Wave/Reactive/Starlight's
now-real hardware speed. Per-row HSV hue offset, animated in `server.mjs`'s Node process,
mirroring a reference `python-openrazer` script the user already runs on another PC
(that stack doesn't recognize this keyboard's PIDs here, so this is reimplemented over
OpenRGB instead).

Architecture, since spawning the `openrgb` CLI per animation frame is far too slow
(~1.3s/invocation, full HID re-enumeration each call):

- `server.mjs` spawns and supervises a persistent `openrgb --server --server-host
  127.0.0.1 --server-port 6742` child process at startup (restarts it if it exits).
  Starting this listener is not a lighting mutation, so it doesn't violate the
  never-mutate-on-launch rule. Bonus: existing one-shot CLI calls also speed up once this
  is running, since the CLI auto-detects it and skips its own re-detection.
- `openrgb-sdk-client.mjs` — hand-rolled minimal client for OpenRGB's SDK TCP protocol
  (deliberately not the `openrgb-sdk` npm package — only a few opcodes are needed and full
  zone/matrix-map parsing isn't, see below). Skips protocol-version negotiation on purpose,
  which keeps the server at protocol_version 0 (simpler wire format: plain sequential
  device indices, no persistent controller IDs).
- **Important gotcha, hit and fixed during testing**: `OpenRgbSdkClient.requestControllerData()`
  parses the real `controller->leds` list (108 entries for this device) — this does **not**
  match `openrgb --list-devices`'s printed LED list (99 entries)! The CLI's text output
  silently omits unnamed matrix "gap" cells (spacer positions with no physical LED, e.g.
  between Esc/F1, between `=`/Backspace — 9 of them total). The real wire-protocol color
  array includes those gaps. Building the animation's per-LED color array from the CLI's
  filtered list caused everything after the first gap to be off-by-one, worsening to 9
  slots by the end of the array — this is exactly why the keys right of spacebar (Right
  Alt/Fn/Ctrl, the arrow cluster) went black on first test. Fixed by parsing the LED list
  from the SDK protocol directly instead of the CLI. If this pattern needs debugging again:
  `parseDeviceList`'s LED regex in `server.mjs` (also had its own separate, now-fixed, bug —
  the apostrophe key is literally named `Key: '`, which broke naive quote-delimited
  parsing) is still fine for the lightbar feature's `--list-devices`-based LED lookup, but
  should never be reused as an LED *order/count* source for anything hardware-facing again.
- `led-layout.mjs` — static LED-name → physical row (0-5) table, built from
  `Controllers/RazerController/RazerDevices.cpp`'s real layout overlay (not guessed).
  Two keys don't match this app's visual `keyRows` grouping in `src/App.tsx`: Delete is
  visually grouped with the F-row but is electrically row 1, and Insert is visually grouped
  with the number row but is electrically row 4 — corrected explicitly, see the comments in
  that file. Unnamed gap slots map to row 0 (harmless — nothing physical is there).
- `rainbow-animation.mjs` — the actual animation loop (~70ms tick, speed maps to a 5-60s
  full-cycle duration).

**Gradient smoothness tweak (2026-08-17):** the original per-row hue formula
(`hue = row / TOTAL_ROWS + offset`, matching the user's reference
python-openrazer script 1:1) spends a full 360° across this keyboard's 6
rows — a 60° jump row-to-row, which reads as 6 hard stripes rather than a
blend. The reference script looked smoother on the user's other PC because
that keyboard's `fx.advanced.rows` was presumably higher, so the same
formula produced much smaller per-row steps. Fixed by decoupling the hue
divisor from the real row count: `GRADIENT_SPAN_ROWS` (currently 14, in
`rainbow-animation.mjs`) sets how many virtual rows one full hue rotation
spans, while the loop still only touches the real 6 rows — adjacent rows now
differ by ~26° instead of 60°. All 6 rows still cycle through every hue over
time via the same scrolling `offset`. Tune `GRADIENT_SPAN_ROWS` up for a
more subtle wash, down toward 6 to go back to the original vivid banding.

## Stale persistent-server bug (fixed 2026-08-17)

Apply commands stopped reaching the keyboard: `/api/apply` returned `ok:true` with
clean OpenRGB stdout/stderr, but the keyboard's lighting never changed. Root cause —
the persistent `openrgb --server` child (started at service launch, for the rainbow
animation's SDK client) had been running over a day and its internal device handle
had gone stale, likely from a USB re-enumeration (sleep/wake or one of the USB4 docks
disconnecting). One-shot `openrgb` CLI calls auto-connect to that local server by
default and forward color-set commands through it; since OpenRGB's SDK protocol is
fire-and-forget, the stale server accepted and acknowledged the command without ever
reaching real hardware. A completely fresh `openrgb --noautoconnect ...` invocation
(bypassing the server, own detection) worked immediately, confirming the diagnosis.

Fix: `runOpenRgb()` in `server.mjs` now always prepends `--noautoconnect`, so every
one-shot CLI call (`--list-devices`, `--apply`, lightbar LED mapping) does its own
fresh hardware detection instead of trusting the long-lived server's connection.
Costs roughly an extra second per call — acceptable for user-triggered actions.
Does not affect the persistent server itself or the rainbow animation's SDK client,
which still depend on that server staying connected; if this class of bug recurs
there too, the persistent server child likely needs periodic health-checking or
scheduled restarts, not just restart-on-exit.

**Follow-up (2026-08-17, same day):** exactly this recurrence happened — rainbow
stopped reaching the keyboard while `/api/apply` still returned `ok:true`, with the
`openrgb --server` child having run untouched for ~7-8h (this machine sleeps/wakes
often). A manual `systemctl --user restart razer-keyboard-ui` fixed it immediately,
confirming the same stale-handle mechanism against the rainbow SDK path this time.

Fix: `server.mjs` now force-restarts the persistent `openrgb --server` child on a
timer (`OPENRGB_SDK_SERVER_RESTART_MS`, default 1h; 0 disables) via
`restartOpenRgbSdkServer()`, bounding how long a stale handle can go unnoticed
instead of requiring a manual restart. On restart it: stops the rainbow animation,
resets its cached device index/LED list (`rainbowAnimation.resetDeviceCache()`, new
export in `rainbow-animation.mjs`) in case the new process enumerates devices in a
different order, closes and lets `sdkClient` reconnect fresh, kills the child (the
existing exit-handler respawn logic brings it back in ~3s), and — if rainbow was
running — resumes it automatically ~4s later using the last-applied speed/brightness
(`lastRainbowParams`, tracked in the `/api/apply` handler). Same restart function
also runs opportunistically if the child has already died when called. This does not
touch one-shot CLI calls (already covered by `--noautoconnect` above).

**Event-driven restart (2026-10-18):** the hourly restart above blanked the
keyboard for ~4s every hour, so it is now off by default
(`OPENRGB_SDK_SERVER_RESTART_MS` re-enables it). Staleness can't be observed
(fire-and-forget SDK) but its causes can: `reenumeration-watch.mjs` runs
`udevadm monitor` (Razer vendor 1532 USB add/remove) and `gdbus monitor` on
logind (`PrepareForSleep(false)` = resume), waits 5s for the events to settle
(a dock re-enumerates many devices), then calls `restartOpenRgbSdkServer()` at
most once per minute. The 3-minute device-visibility check stays as a backstop.

**Rainbow resume race (fixed 2026-08-17, ~1h after the health-restart fix shipped):**
the scheduled health restart above fired for the first time at the 1h mark while
rainbow was actively running, and the keyboard went black — user-reported ("keyboard
black") and confirmed in the journal: `failed to resume rainbow after restart: ...no
OpenRGB device matching "Blackwidow V4 Pro 75%"`. Root cause: the fixed single ~4s
delay before the one resume attempt wasn't reliably enough time for the freshly
spawned `openrgb --server` to finish its own hardware detection, so
`resolveDeviceIndex()` came back empty, the resume attempt threw, and nothing else
was ever attempted — no retry, no fallback. Immediate recovery: manually pushed a
static `#00AAFF` @ 80% through `/api/apply` to relight the keyboard.

Fix: replaced the single fixed-delay resume with a shared `resumeRainbowAfterServerRestart()`
in `server.mjs` that retries `rainbowAnimation.start()` every 1.5s up to 10 times
(~15s), aborting early if `lastRainbowParams` was cleared (effect changed) mid-retry,
and — if every attempt fails — falls back to applying a plain static safe color via
`runOpenRgb()` (the `--noautoconnect` one-shot path, unaffected by SDK-server
freshness) so the "never leave the keyboard black" rule holds even if the SDK path
stays broken. This resume path is now also wired into `startOpenRgbSdkServer()`'s
own crash-recovery exit handler, not just the intentional health-restart call — a
plain unexpected crash of the `openrgb --server` child while rainbow was running had
the same latent "never resumes" gap before this fix and is covered by the same code
now.

**Recovery window still too short + single-attempt fallback (fixed 2026-08-21):**
user reported settings not applying. Journal review found the hourly health restart
above had failed completely twice that day (08:58, 12:20) — all 10 resume attempts
exhausted (`no OpenRGB device matching...`), *and* the safety-fallback apply also
failed outright (`OpenRGB command failed`), leaving the keyboard unresponsive until
the next hourly restart happened to succeed. Checked kernel USB logs across both
failure windows and a success window (10:14) — no disconnect/reconnect events in any
of them, so this isn't a real USB drop, a wireless-dongle sleep, or the udev rule
(already correctly installed, matching the fixed 4-line-per-PID working copy, not
the old committed `SUBSYSTEMS=="usb|hidraw"` version — see below). It's OpenRGB's
own device enumeration occasionally failing outright on a fresh `openrgb --server`
process start, independent of whether the device is physically present.

Fix, both in `server.mjs`: (1) widened `resumeMaxAttempts` from 10 to 20 (~30s
total instead of ~15s) since the failures were outright misses, not just slow
detection; (2) the safety fallback — previously one `runOpenRgb()` call with no
retry of its own, which defeated the point of being a "last resort" — is now
`applyFallbackColorWithRetry()`, retrying up to 5 times / 2s apart (~10s), since
each attempt is an independent fresh `--noautoconnect` detection. Per prior
guidance (never ship single-attempt auto-recovery), any future recovery path added
here should keep this retry+fallback shape rather than a bare single try.

**Also fixed same session:** the udev rules file (`60-razer-blackwidow-v4-pro-75-openrgb.rules`)
previously used a single `SUBSYSTEMS=="usb|hidraw"` match with `ATTRS{}`, which
doesn't reliably match both subsystems via one rule since attribute-walk semantics
differ between them. Split into 4 explicit rules (usb via `SUBSYSTEM`+`ATTR{}`,
hidraw via `SUBSYSTEM`+`ATTRS{}`, one pair per PID). This was already installed to
`/etc/udev/rules.d/` and confirmed *not* the cause of the above incident, but is a
real correctness fix worth keeping.

## Native launcher + Omarchy quick-control plugin (added 2026-09-02)

Goal: make the app feel like an installed app, and let the user quick-apply a
saved profile from the Omarchy menu without opening the UI. Decision was
**polished launcher only** — no Electron/Tauri (see
`.claude/plans/can-we-make-native-memoized-gray.md`).

**Profiles moved server-side.** They used to be browser-`localStorage` only
(`razer-ui-profiles`). Now:

- `profiles-store.mjs` — reads/writes `${XDG_CONFIG_HOME:-~/.config}/razer-keyboard-ui/profiles.json`,
  seeds from `DEFAULT_PROFILES` (mirrors `src/App.tsx` `defaultProfiles`;
  "Night Desk" stored at brightness 35 not its old 28, since the apply path
  rejects anything dimmer). Normalizes/validates on every write, atomic
  tmp-file+rename. `speed` is an optional field now (wave/rainbow/spectrum
  profiles round-trip it).
- `server.mjs` — new routes: `GET /api/profiles`, `PUT /api/profiles` (bulk
  replace), `POST /api/profiles/apply {id}`. The `POST /api/apply` handler body
  was factored into `applyLightingPayload(payload)` returning `{status, body}`;
  both `/api/apply` and `/api/profiles/apply` call it, so a profile takes the
  identical path (incl. the `rainbowEffectId` animation branch). `maxBodyBytes`
  raised 8192 → 65536 for the PUT. Fallback `openRgbBin` default is now
  `$HOME/Projects/OpenRGB/build/openrgb` (was a hardcoded `/home/allieb/...`).
- `src/App.tsx` — on mount, `GET /api/profiles`; if `seeded` and an un-migrated
  `razer-ui-profiles` exists in localStorage, PUT it up once and set
  `razer-ui-profiles-migrated=1`. Profile edits debounce-PUT back (500 ms) once
  `profilesReady`. Backend unreachable → keeps the localStorage-seeded state,
  no sync. Non-profile `razer-ui-*` keys still live in localStorage.

**Launcher / "native" bits** (installed by `./install.sh`, idempotent):

- `bin/razer-keyboard-ui` → `~/.local/bin/` — starts the service, waits for
  `/api/status`, then `omarchy-launch-or-focus-webapp razer-keyboard-ui
  http://127.0.0.1:5180 --class=razer-keyboard-ui` (focuses an existing window
  instead of spawning a second).
- `bin/razer-lighting-menu` → `~/.local/bin/` — `curl /api/profiles` → feed
  `"<name>\t<id>"` rows to `omarchy-menu-select` → `POST /api/profiles/apply` →
  `notify-send`. This is the Omarchy "quick select".
- `dist-extras/razer-keyboard-ui.service` — `systemd --user` unit template;
  `install.sh` substitutes the resolved `node` path + repo dir. Starting it is
  not a lighting mutation (only spawns the OpenRGB SDK listener).
- `~/.local/share/applications/razer-keyboard-ui.desktop` — `Exec=razer-keyboard-ui`,
  `Icon=input-keyboard` (freedesktop stock name; swap for a real PNG later),
  `StartupWMClass=razer-keyboard-ui`.
- `dist-extras/patch-omarchy-menu.py` — inserts a `razer` / `razer.profile` /
  `razer.app` block into `~/.config/omarchy/extensions/omarchy-menu.jsonc`
  between `// >>> razer-keyboard-ui` markers. Omarchy's loader
  (`MenuModel.js` `stripJsonc` → `JSON.parse`) strips full-line `//` and trailing
  commas, so the managed block is comment-delimited and comma-terminated on
  purpose. `--remove` cleans it out. **Note:** a JSONC parse failure makes
  Omarchy silently drop the *entire* user menu extension — keep the block valid.

**Why not a dynamic menu list:** `omarchy-menu.jsonc` `provider` fields only
resolve against a fixed built-in registry in `Menu.qml` (`fonts`,
`power-profiles`, `apps`) — arbitrary provider commands are not supported. Hence
the single static row that shells out to `omarchy-menu-select`.

**`omarchy-menu-select` row format:** `"<glyph>\t<label>\t<subtext>"`. A row with
only ONE tab is read as `<glyph>\t<label>` (first field is the icon, shown but
never returned), so `"<name>\t<id>"` rendered the profile name as a garbage icon
and the id as the visible name. `razer-lighting-menu` now sends all three fields
(keyboard glyph, name, `effect, brightness%`) and resolves the picked name back
to an id via the profiles JSON.

**SDK-server port contention (fixed 2026-09-02, same session).** On this machine
port 6742 was held by a wedged leftover `openrgb --server` (a `Zl` zombie whose
socket never released — from earlier in-session testing; a reboot clears it).
The old `startOpenRgbSdkServer()` either (a) hammer-respawned a rival that could
never bind — every spawn re-inits the keyboard over hidraw and blanks it
("applies then goes black" on a 3s loop), or (b) naively adopted "port is open"
and pointed the rainbow client at a listener that accepts connections but never
answers the SDK protocol → `RAINBOW_ANIMATION_FAILED: OpenRGB SDK read timed
out`, so vertical rainbow could not be applied. Fixes in `server.mjs`:
- `isRealSdkServer(host, port)` — actually performs the SDK handshake
  (`REQUEST_CONTROLLER_COUNT`) with a 1.5s cap before adopting a port.
- `resolveSdkEndpoint()` — adopt the preferred port only if a real SDK server
  answers there; otherwise scan `6743..6762` for a free port and spawn our own
  `openrgb --server --server-port <free>` there.
- `activeSdkPort` + `OpenRgbSdkClient` now takes `{host, port}` and has
  `setEndpoint()`; `server.mjs` repoints the client at whichever port won.
- Fast-fail backoff: 3 quick child exits → 30s retry instead of 3s.
One-shot CLI applies were always fine here (`--noautoconnect`, own detection);
only the persistent-SDK rainbow path was affected.

**Blind SDK server — Vertical Rainbow could not be applied (fixed 2026-09-06).**
User reported Vertical Rainbow specifically would not apply (every other effect
fine). Root cause: the persistent `openrgb --server` child was up, bound to
6742, and answering the SDK socket, but had enumerated **zero devices** —
confirmed by connecting and asking `REQUEST_CONTROLLER_COUNT` (got `0`) while a
fresh `openrgb --noautoconnect --list-devices` saw the keyboard instantly.
Vertical Rainbow is the only effect that routes through that persistent server
(all others use one-shot `--noautoconnect` calls with their own detection), so
it was the only one that broke. `rainbowAnimation.start()` →
`resolveDeviceIndex()` iterated 0 controllers → threw `no OpenRGB device
matching "Blackwidow V4 Pro 75%"` → `/api/apply` returned 500
`RAINBOW_ANIMATION_FAILED`. The hourly health restart never noticed because its
only liveness check (`isRealSdkServer`) accepted any integer controller count,
including 0.

Fixes, all in `server.mjs`:
- `isRealSdkServer()` now requires `count > 0` — a zero-device server is treated
  as unusable (don't adopt one in `resolveSdkEndpoint`).
- New `sdkServerSeesDevice()` — probes the *active* SDK port and resolves true
  only if `resolveDeviceIndex(deviceName)` finds the keyboard.
- New `recoverSdkServerForRainbow()` — when `rainbowAnimation.start()` throws in
  the `/api/apply` rainbow branch, force-restart the SDK server and retry
  `start()` across the same ~30s / 20-attempt window the post-restart resume
  uses, claiming the `resumingRainbow` lock so the exit-handler auto-resume
  doesn't race it. Only if that fails does the request return 500.
- New `scheduleSdkServerDeviceChecks()` — every 3 min (`OPENRGB_SDK_DEVICE_CHECK_MS`,
  0 disables), if `sdkServerSeesDevice()` misses twice consecutively, restart the
  SDK server. Self-heals a blind server in minutes instead of waiting up to an
  hour for the blunt timer or a user apply. Skips while a restart/resume is
  already in flight.

Verified after a `systemctl --user restart`: SDK server now reports 1 controller
("Razer Blackwidow V4 Pro 75% (Wired)", 108 LEDs). Hardware apply of the effect
itself not re-run (standing "no apply tests unless asked" preference).

## Noctalia plugin reworked to the profiles API (2026-09-06)

`noctalia/` (the `allieb/razer-lighting` Noctalia plugin — bar widget +
`presets` panel) was applying a **hardcoded** copy of four presets that had
drifted from the server-side profiles. Its "Night Desk" carried `brightness =
28`, which `/api/apply` rejects outright (35% floor), so that button always
errored. Reworked so the plugin has no preset data of its own:

- `presets.luau` — `onOpen` now does `GET /api/profiles` and renders one button
  per real profile (active one highlighted `variant="primary"`); a button runs
  `POST /api/profiles/apply {id}` — the exact path `bin/razer-lighting-menu`
  already uses, so bar / Omarchy menu / full app stay in sync. Added
  loading / empty / error states, a refresh button, and a footer line showing
  the active profile's `effect · brightness% · speed`. curl `-m 35` / async 40s
  because a rainbow profile apply can now spend ~30s in the SDK-server recovery
  path above.
- `widget.luau` — still a keyboard glyph, but now also shows the active
  profile's name (polls `GET /api/profiles` every 20s, read-only, never starts
  the service) and handles vertical bars via `barWidget.isVertical()`.
- `plugin.toml` — `version` 0.1.0 → 0.2.0, panel 380x380 → 360x440 for the
  list + footer.
- Luau has no local test harness; both files parse clean under `luac5.4 -p`
  (they deliberately avoid Luau-only syntax — backtick strings, `+=` — so a
  plain-Lua parse is a valid smoke test). Not yet exercised in a running
  Noctalia shell (not installed on this machine).

**Not done / deferred:** Electron/Tauri packaging; bespoke static/rainbow/spectrum
menu rows (profiles cover them); a custom app icon; a Quickshell bar widget (the
repo's `noctalia/` covers a different shell).

## Recent User Preferences

Honor these first:

- Do not leave the keyboard black.
- Do not make launch/load mutate lighting.
- Do not run hardware apply tests unless explicitly requested.
- No gradient visuals on the Lightbar page.
- Lightbar and keyboard should apply together through one Apply action.
- The app should feel like separate tabs/screens, not one scroll page.

## Safe Commands

These are safe for handoff verification:

```bash
cd /home/allieb/Projects/razer-keyboard-ui
npm run typecheck
npm run lint
npm run build
bash -n /home/allieb/.local/bin/razer-keyboard-ui
```

Avoid running this unless the user asks for a lighting test:

```bash
curl -sS -X POST http://127.0.0.1:5180/api/apply ...
```

## Current Caveat

The service may still be serving the previously built backend until restarted. Restarting the service does not itself apply lighting, but it should be done only when the user is ready because trust around startup behavior is fragile.

Restart command:

```bash
systemctl --user restart razer-keyboard-ui.service
```

Do not pair restart with any apply/rescue command.

