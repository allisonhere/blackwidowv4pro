#!/bin/sh
set -eu

project_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)

install -Dm644 "$project_dir/plugin.toml" "$HOME/.local/share/noctalia/plugins/razer-lighting/plugin.toml"
install -Dm644 "$project_dir/presets.luau" "$HOME/.local/share/noctalia/plugins/razer-lighting/presets.luau"
install -Dm644 "$project_dir/widget.luau" "$HOME/.local/share/noctalia/plugins/razer-lighting/widget.luau"
install -Dm644 "$project_dir/translations/en.json" "$HOME/.local/share/noctalia/plugins/razer-lighting/translations/en.json"

noctalia msg plugins disable allieb/razer-lighting >/dev/null 2>&1 || true
noctalia msg plugins enable allieb/razer-lighting

echo
echo "Installed."
echo
echo "Add the bar icon: open Noctalia settings and add widget 'allieb/razer-lighting:bar'"
echo "to a bar section (Settings > Bar, or edit settings.toml directly)."
echo
echo "Optional keybind, e.g. in your Hyprland config:"
echo "  bind = SUPER, F2, exec, noctalia msg panel-toggle allieb/razer-lighting:presets"
