# Razer Keyboard Control

Local MUI/React control app for the Razer BlackWidow V4 Pro 75% through the local OpenRGB build.

## What This Is

- Frontend: Vite + React + TypeScript + MUI.
- Backend: `server.mjs`, a small Node HTTP server that serves `dist/` and wraps OpenRGB.
- Desktop app launcher: `~/.local/bin/razer-keyboard-ui`.
- User service: `~/.config/systemd/user/razer-keyboard-ui.service`.
- Desktop entry: `~/.local/share/applications/razer-keyboard-ui.desktop`.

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
cd /home/allieb/Projects/razer-keyboard-ui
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
  - The only endpoint that should change keyboard lighting.
  - Accepts `effectId`, colors, brightness, speed, and optional `lightbarColors`.

There is intentionally no `/api/rescue-light` endpoint anymore.

## Current Safety Rules

- Minimum brightness is `35`.
- `off` is blocked.
- pure black `000000` is blocked for real apply paths.
- Opening the app must not run OpenRGB lighting commands.
- Do not add startup, mount, service-start, or page-load lighting mutation.

See [SAFETY.md](./SAFETY.md).

