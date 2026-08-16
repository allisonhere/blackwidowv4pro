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

