#!/usr/bin/env bash
# Install razer-keyboard-ui as a "native" Omarchy app:
#   - systemd --user service for the backend
#   - a .desktop launcher that opens it in its own window
#   - two ~/.local/bin helpers (app launcher + quick-apply menu script)
#   - a "Razer Lighting" entry in the Omarchy menu
#
# Idempotent: safe to re-run after pulling changes.
set -euo pipefail

REPO_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
cd "$REPO_DIR"

BIN_DIR="$HOME/.local/bin"
UNIT_DIR="$HOME/.config/systemd/user"
DESKTOP_DIR="$HOME/.local/share/applications"
PORT="${RAZER_KEYBOARD_UI_PORT:-5180}"

NODE_BIN=$(command -v node || true)
if [[ -z $NODE_BIN ]]; then
  echo "error: 'node' not found on PATH." >&2
  exit 1
fi
NODE_BIN=$(readlink -f "$NODE_BIN")

OPENRGB_BIN="${OPENRGB_BIN:-$HOME/Projects/OpenRGB/build/openrgb}"
if [[ ! -x $OPENRGB_BIN ]]; then
  echo "warning: OpenRGB binary not found/executable at $OPENRGB_BIN" >&2
  echo "         set OPENRGB_BIN=/path/to/openrgb and re-run, or fix the unit later." >&2
fi

echo "==> Building frontend"
if [[ -f package-lock.json ]]; then
  npm ci
else
  npm install
fi
npm run build

echo "==> Installing launcher scripts to $BIN_DIR"
mkdir -p "$BIN_DIR"
install -m755 bin/razer-keyboard-ui bin/razer-lighting-menu "$BIN_DIR/"

echo "==> Installing systemd --user service"
mkdir -p "$UNIT_DIR"
sed \
  -e "s|^ExecStart=.*|ExecStart=$NODE_BIN server.mjs|" \
  -e "s|^WorkingDirectory=.*|WorkingDirectory=$REPO_DIR|" \
  -e "s|^Environment=OPENRGB_BIN=.*|Environment=OPENRGB_BIN=$OPENRGB_BIN|" \
  -e "s|^Environment=PORT=.*|Environment=PORT=$PORT|" \
  dist-extras/razer-keyboard-ui.service >"$UNIT_DIR/razer-keyboard-ui.service"
systemctl --user daemon-reload
systemctl --user enable --now razer-keyboard-ui.service
echo "    service status: $(systemctl --user is-active razer-keyboard-ui.service)"

echo "==> Writing desktop entry"
mkdir -p "$DESKTOP_DIR"
cat >"$DESKTOP_DIR/razer-keyboard-ui.desktop" <<EOF
[Desktop Entry]
Type=Application
Version=1.0
Name=Razer Keyboard
Comment=BlackWidow V4 Pro 75% lighting control
Exec=razer-keyboard-ui
Icon=input-keyboard
Terminal=false
StartupNotify=true
StartupWMClass=razer-keyboard-ui
Categories=Utility;Settings;
EOF
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$DESKTOP_DIR" 2>/dev/null || true

echo "==> Adding 'Razer Lighting' to the Omarchy menu"
python3 dist-extras/patch-omarchy-menu.py

cat <<EOF

Done.

  App launcher ....... SUPER + SPACE  ->  "Razer Keyboard"
  Quick apply ........ SUPER + ALT + SPACE  ->  Razer Lighting -> Apply Profile...
  Backend ............ systemctl --user status razer-keyboard-ui.service

The Omarchy menu and Hyprland reload on their own; nothing else to restart.
Optional keybinding for the quick-apply picker (SUPER + ALT + R is free):

  o.bind("SUPER + ALT + R", "Razer lighting", "razer-lighting-menu")

in ~/.config/hypr/bindings.lua, then: hyprctl reload && hyprctl configerrors
EOF
