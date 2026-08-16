--!nonstrict

local function render()
  barWidget.render(ui.row({
    gap = 4,
    align = "center",
    tooltip = "Razer Lighting presets",
  }, {
    ui.glyph({ name = "keyboard", size = 17, color = "secondary" }),
  }))
end

function update()
  noctalia.setUpdateInterval(30000)
  render()
end

function onClick()
  noctalia.runAsync("noctalia msg panel-toggle allieb/razer-lighting:presets", function(_) end, 3000)
end
