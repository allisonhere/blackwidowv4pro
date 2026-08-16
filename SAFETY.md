# Keyboard Lighting Safety

This app controls the user's only visible keyboard lighting. Treat black/dim lighting as a serious regression.

## Hard Rules

- Do not send OpenRGB lighting commands on app launch.
- Do not send OpenRGB lighting commands during documentation, lint, build, typecheck, or layout-only UI work.
- Do not call `/api/apply` unless the user explicitly asks to test or apply lighting.
- Do not reintroduce `/api/rescue-light` or any automatic restore-on-start behavior.
- Do not use `static 000000`, `off`, or brightness below `35`.
- Do not use low-brightness "safe" tests. They are not safe in practice.

## Safe Verification

Safe:

```bash
npm run typecheck
npm run lint
npm run build
bash -n /home/allieb/.local/bin/razer-keyboard-ui
curl -sS http://127.0.0.1:5180/api/status
```

Potentially unsafe:

```bash
curl -sS http://127.0.0.1:5180/api/devices
curl -sS http://127.0.0.1:5180/api/device-status
```

These run OpenRGB discovery. They should not mutate lighting, but only run them when needed.

Unsafe unless the user explicitly asks:

```bash
curl -sS -X POST http://127.0.0.1:5180/api/apply ...
/home/allieb/Projects/OpenRGB/build/openrgb --device ... --mode ...
```

## If The Keyboard Goes Black

Ask before sending a restore command unless the user is explicitly reporting that the keyboard is black and wants it fixed.

Known visible restore payload:

```bash
curl -sS -X POST http://127.0.0.1:5180/api/apply \
  -H 'Content-Type: application/json' \
  --data '{"effectId":"static","primaryColor":"00AAFF","brightness":65}'
```

After restoring, remove the cause. Do not leave automatic restore logic in launch/startup code.

## Current Launcher Behavior

`~/.local/bin/razer-keyboard-ui` starts the backend and opens Chromium.

It must only check:

```text
GET /api/status
```

It must not call:

```text
POST /api/apply
POST /api/rescue-light
```

