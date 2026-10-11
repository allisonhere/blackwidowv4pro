--!nonstrict
-- Bar entry for razer-keyboard-ui: a keyboard glyph plus the name of the
-- active lighting profile, polled from GET /api/profiles. Click toggles the
-- presets panel. Read-only and non-starting -- it never launches the
-- backend, so a stopped service just shows the bare glyph.

local POLL_INTERVAL_MS = 20000
local BASE = "http://127.0.0.1:5180"

local activeName = nil

local function render()
  local vertical = barWidget.isVertical()
  local container = vertical and ui.column or ui.row

  local items = { ui.glyph({ name = "keyboard", size = 15, color = "secondary" }) }
  if activeName ~= nil and not vertical then
    table.insert(items, ui.label({ text = activeName, color = "on_surface_variant" }))
  end

  barWidget.render(container({
    gap = 6,
    align = "center",
    tooltip = activeName ~= nil and ("Razer Lighting — " .. activeName) or "Razer Lighting presets",
  }, items))
end

local function poll()
  noctalia.runAsync("curl -sS -m 3 " .. BASE .. "/api/profiles", function(result)
    local name = nil
    if result.exitCode == 0 then
      local decoded = noctalia.json.decode(result.stdout)
      if decoded ~= nil and decoded.ok == true and decoded.profiles ~= nil then
        for _, profile in ipairs(decoded.profiles) do
          if profile.id == decoded.activeProfileId then
            name = profile.name
          end
        end
      end
    end
    activeName = name
    render()
  end, 4000)
end

function update()
  noctalia.setUpdateInterval(POLL_INTERVAL_MS)
  poll()
end

function onClick()
  noctalia.runAsync("noctalia msg panel-toggle allieb/razer-lighting:presets", function(_) end, 3000)
end
