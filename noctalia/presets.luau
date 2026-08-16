--!nonstrict

local presets = {
  { id = "daily",   name = "Allie Daily",     effectId = "static",    primaryColor = "#00d5ff", secondaryColor = "#a78bfa", brightness = 72 },
  { id = "night",   name = "Night Desk",      effectId = "breathing", primaryColor = "#a78bfa", secondaryColor = "#ff375f", brightness = 28 },
  { id = "focus",   name = "Focus Wave",      effectId = "wave",      primaryColor = "#00d5ff", secondaryColor = "#ffd166", brightness = 55 },
  { id = "rainbow", name = "Allie's Rainbow", effectId = "spectrum",  primaryColor = "#ff375f", secondaryColor = "#ffd166", brightness = 100 },
}

local busy = false
local status = ""

local function shellQuote(value)
  return "'" .. string.gsub(value, "'", "'\\''") .. "'"
end

local function jsonBody(preset)
  return string.format(
    '{"effectId":"%s","primaryColor":"%s","secondaryColor":"%s","brightness":%d}',
    preset.effectId, preset.primaryColor, preset.secondaryColor, preset.brightness
  )
end

local function applyPreset(preset)
  if busy then return end
  busy = true
  status = "Applying " .. preset.name .. "…"
  render()

  local cmd = "systemctl --user start razer-keyboard-ui.service && "
    .. "curl -sS -m 8 -X POST http://127.0.0.1:5180/api/apply "
    .. "-H 'Content-Type: application/json' --data " .. shellQuote(jsonBody(preset))

  noctalia.runAsync(cmd, function(result)
    busy = false
    if result.exitCode ~= 0 then
      status = result.stderr ~= "" and result.stderr or "Could not reach the keyboard backend."
      noctalia.notifyError("Razer Lighting", status)
      render()
      return
    end

    local decoded = noctalia.json.decode(result.stdout)
    if decoded == nil or decoded.ok ~= true then
      status = (decoded ~= nil and decoded.error ~= nil and decoded.error.message) or "Apply failed."
      noctalia.notifyError("Razer Lighting", status)
    else
      status = "Applied " .. preset.name
      noctalia.notify("Razer Lighting", status)
    end
    render()
  end, 15000)
end

local function openFullApp()
  if busy then return end
  noctalia.runAsync("nohup razer-keyboard-ui >/dev/null 2>&1 &", function(result)
    if result.exitCode ~= 0 then
      status = result.stderr ~= "" and result.stderr or "Could not open the full app."
      noctalia.notifyError("Razer Lighting", status)
      render()
    end
  end, 5000)
end

local function presetButtons()
  local buttons = {}
  for _, preset in ipairs(presets) do
    table.insert(buttons, ui.button({
      key = "preset-" .. preset.id,
      text = preset.name,
      variant = "primary",
      enabled = not busy,
      onClick = function() applyPreset(preset) end,
    }))
  end
  return buttons
end

function render()
  panel.render(ui.column({ flexGrow = 1, gap = 12, align = "stretch" }, {
    ui.row({ align = "center", justify = "space_between", gap = 8 }, {
      ui.label({ text = "Razer Lighting", fontSize = 18, fontWeight = "bold", color = "on_surface" }),
      ui.button({ glyph = "close", onClick = "onClose" }),
    }),
    ui.column({ gap = 8, align = "stretch" }, presetButtons()),
    ui.button({ text = "Open Full App", enabled = not busy, onClick = "onOpenApp" }),
    ui.label({
      text = busy and "Working…" or status,
      color = string.find(status or "", "fail", 1, true) and "error" or "on_surface_variant",
      maxLines = 2,
    }),
  }))
end

function onOpen(_context)
  status = ""
  render()
end

function onClose()
  panel.close()
end

function onOpenApp()
  openFullApp()
end
