# Razer Keyboard Control

Local MUI/React control app for the Razer BlackWidow V4 Pro 75% through the local OpenRGB build.

## What This Is

- Frontend: Vite + React + TypeScript + MUI.
- Backend: `server.mjs`, a small Node HTTP server that serves `dist/` and wraps OpenRGB.
- Profile store: `profiles-store.mjs` → `~/.config/razer-keyboard-ui/profiles.json`.
- Desktop app launcher: `~/.local/bin/razer-keyboard-ui`.
- Omarchy quick-apply: `~/.local/bin/razer-lighting-menu` + a "Razer Lighting" entry
  in `~/.config/omarchy/extensions/omarchy-menu.jsonc`.
- User service: `~/.config/systemd/user/razer-keyboard-ui.service`.
- Desktop entry: `~/.local/share/applications/razer-keyboard-ui.desktop`.

## Install (native app + Omarchy menu)

```bash
./install.sh
```

Idempotent. It builds the frontend, installs the `~/.local/bin` helpers, installs
and enables the `razer-keyboard-ui.service` user unit, writes the `.desktop`
launcher, and adds the "Razer Lighting" submenu to the Omarchy menu (managed
block between `// >>> razer-keyboard-ui` markers — safe to re-run). Override
`OPENRGB_BIN` / `RAZER_KEYBOARD_UI_PORT` via env if needed.

Afterwards:

- **App:** `SUPER + SPACE` → "Razer Keyboard" (opens in its own window).
- **Quick apply:** `SUPER + ALT + SPACE` → Razer Lighting → Apply Profile… (pick a
  saved profile; it is sent straight to the keyboard). Optionally bind it to a key
  in `~/.config/hypr/bindings.lua`:
  `o.bind("SUPER + ALT + R", "Razer lighting", "razer-lighting-menu")`.

## Run

From the app launcher, open:

```text
Razer Keyboard Control
```

From a terminal:

```bash
razer-keyboard-ui
```

The launcher starts the user service, waits for `/api/status`, then opens Chromium in app-window mode at:

```text
http://127.0.0.1:5180
```

Important: launching the app must not send any lighting command to OpenRGB.

## Development

```bash
cd ~/Projects/razer-keyboard-ui
npm run typecheck
npm run lint
npm run build
```

Run the backend manually:

```bash
npm run serve
```

Run the Vite dev frontend:

```bash
npm run dev
```

## Backend API

- `GET /api/status`
  - Does not run OpenRGB.
  - Returns backend config and supported real effects.
- `GET /api/devices`
  - Runs OpenRGB `--list-devices`.
  - Use only from explicit user action such as Refresh Devices.
- `GET /api/device-status`
  - Runs OpenRGB `--list-devices` and checks battery telemetry.
  - Not called automatically on app load.
- `POST /api/apply`
  - Changes keyboard lighting.
  - Accepts `effectId`, colors, brightness, speed, and optional `lightbarColors`.
- `GET /api/profiles`
  - Returns `{ profiles, activeProfileId, seeded }` from
    `~/.config/razer-keyboard-ui/profiles.json` (seeded from defaults on first read).
  - Does not run OpenRGB.
- `PUT /api/profiles`
  - Body `{ profiles, activeProfileId }`; bulk-replaces the store (the UI owns the
    whole array). Validates/normalizes each profile; rejects an empty list.
  - Does not run OpenRGB.
- `POST /api/profiles/apply`
  - Body `{ id }`. Looks up the saved profile and runs it through the exact same
    path as `POST /api/apply` (rainbow-vertical, spectrum, static, …). Changes
    keyboard lighting. Used by `razer-lighting-menu`.

- `GET /api/oled/status`
  - Read-only. Asks the `razer-oled` helper for the active OLED mode selector.
  - No keyboard state change (it issues the class `0x17` cmd `0x8D` read).
- `POST /api/oled/mode`
  - Body `{ mode: "on" | "off" }`. Turns the OLED on (wake) or blanks it.
- `POST /api/oled/brightness`
  - Body `{ percent }` (0–100). Sets OLED backlight brightness.
- `POST /api/oled/selector`
  - Body `{ selector }` where selector is `"image"`, `"stats"`, or a raw
    `"0x01"`..`"0x0e"`. Selects the OLED home screen mode.
- `GET /api/sysinfo`
  - Read-only host stats: CPU %, memory, CPU temperature, load, uptime
    (from `/proc` + `/sys`). No OpenRGB, no device I/O.
- `POST /api/oled/frame`
  - Body `{ frame: <base64 7424-byte 232x64 4-bpp frame>, activate?: bool }`.
    Uploads the frame to the OLED home-screen image and (by default) switches
    the panel to selector `0x01` so it is visible.

`POST /api/apply` and `POST /api/profiles/apply` are the only endpoints that
change lighting. There is intentionally no `/api/rescue-light` endpoint anymore.

### OLED display

The 2" OLED is **not** driven through OpenRGB. The backend (`oled.mjs`) shells
out to the separate **`razer-oled`** research tool
(`~/Projects/razer-oled`), which owns the raw HID work (class `0x17` Chroma
report on interface 3). Build it once with `cargo build --release`; override the
binary location with `RAZER_OLED_BIN` if it lives elsewhere.

The OLED tab does on/off, brightness, the home-screen mode selector, and a
**PC Stats** screen. The screen is **232×64, 4 bits per pixel**; the browser
renders a frame, `POST /api/oled/frame` relays the raw bytes to
`razer-oled raw-image`, and the panel is switched to home-screen selector `0x01`
to display it. (Confirmed against a live capture of Synapse; see
`~/Documents/razer-blackwidow-v4-pro-75-oled/OLED-PROTOCOL.md`.)

## Current Safety Rules

- Minimum brightness is `35`.
- `off` is blocked.
- pure black `000000` is blocked for real apply paths.
- Opening the app must not run OpenRGB lighting commands.
- Do not add startup, mount, service-start, or page-load lighting mutation.

See [SAFETY.md](./SAFETY.md).

