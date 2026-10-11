--!nonstrict
-- Quick-apply panel for razer-keyboard-ui.
--
-- The profile list is owned by the backend: GET /api/profiles is the single
-- source of truth (the same list the full app and the Omarchy menu use) and
-- POST /api/profiles/apply {id} runs one. An earlier version of this file
-- kept its own hardcoded copy of four presets, which drifted from the real
-- ones -- and its "Night Desk" at brightness 28 was rejected on every apply
-- by the backend's 35% floor. Nothing about the presets is hardcoded here now.

local BASE = "http://127.0.0.1:5180"

local profiles = {}
local activeId = ""
local loading = true
local busy = false
local status = ""
local statusIsError = false

local function setStatus(text, isError)
  status = text or ""
  statusIsError = isError == true
end

-- Every backend call funnels through here so reachability and error handling
-- are identical for the initial load and for each apply. A rainbow profile
-- can now take ~30s to apply (server.mjs recovers a blind OpenRGB SDK server
-- before giving up), hence the generous curl and async timeouts.
local function request(method, path, jsonBody, done)
  local cmd = "systemctl --user start razer-keyboard-ui.service >/dev/null 2>&1; "
    .. "curl -sS -m 35 -X " .. method .. " " .. BASE .. path
  if jsonBody ~= nil then
    cmd = cmd .. " -H 'Content-Type: application/json' --data '" .. jsonBody .. "'"
  end

  noctalia.runAsync(cmd, function(result)
    if result.exitCode ~= 0 then
      done(nil, result.stderr ~= "" and result.stderr or "Keyboard backend not reachable.")
      return
    end
    local decoded = noctalia.json.decode(result.stdout)
    if decoded == nil then
      done(nil, "Unexpected response from the backend.")
      return
    end
    if decoded.ok ~= true then
      done(nil, (decoded.error ~= nil and decoded.error.message) or "Request failed.")
      return
    end
    done(decoded, nil)
  end, 40000)
end

local function activeProfile()
  for _, profile in ipairs(profiles) do
    if profile.id == activeId then
      return profile
    end
  end
  return nil
end

local function loadProfiles()
  loading = true
  render()
  request("GET", "/api/profiles", nil, function(decoded, err)
    loading = false
    if err ~= nil then
      setStatus(err, true)
    else
      profiles = decoded.profiles or {}
      activeId = decoded.activeProfileId or ""
      setStatus(#profiles == 0 and "No saved profiles — add one in the full app." or "", #profiles == 0)
    end
    render()
  end)
end

local function applyProfile(profile)
  if busy then
    return
  end
  busy = true
  setStatus("Applying " .. profile.name .. "…", false)
  render()

  request("POST", "/api/profiles/apply", '{"id":"' .. profile.id .. '"}', function(_decoded, err)
    busy = false
    if err ~= nil then
      setStatus(err, true)
      noctalia.notifyError("Razer Lighting", err)
    else
      activeId = profile.id
      setStatus("", false)
      noctalia.notify("Razer Lighting", "Applied " .. profile.name)
    end
    render()
  end)
end

local function profileButton(profile)
  return ui.button({
    key = "apply-" .. profile.id,
    text = profile.name,
    variant = profile.id == activeId and "primary" or "default",
    enabled = not busy,
    onClick = function()
      applyProfile(profile)
    end,
  })
end

-- One line under the list: the working/error message when there is one,
-- otherwise a quiet readout of the active profile.
local function footerText()
  if busy then
    return "Working…"
  end
  if status ~= "" then
    return status
  end
  local profile = activeProfile()
  if profile == nil then
    return ""
  end
  local line = profile.name .. " — " .. (profile.effectId or "static")
    .. " · " .. tostring(profile.brightness or 0) .. "%"
  if profile.speed ~= nil then
    line = line .. " · speed " .. tostring(profile.speed)
  end
  return line
end

function render()
  local body

  if loading then
    body = ui.column({ flexGrow = 1, align = "center", justify = "center" }, {
      ui.label({ text = "Loading profiles…", color = "on_surface_variant" }),
    })
  elseif #profiles == 0 then
    body = ui.column({ flexGrow = 1, align = "center", justify = "center", gap = 8 }, {
      ui.glyph({ name = "keyboard-off", size = 26, color = "on_surface_variant" }),
      ui.label({ text = status ~= "" and status or "No profiles.", color = "on_surface_variant", maxLines = 2 }),
      ui.button({ text = "Retry", onClick = "onRetry" }),
    })
  else
    local buttons = {}
    for _, profile in ipairs(profiles) do
      table.insert(buttons, profileButton(profile))
    end
    body = ui.scroll({ flexGrow = 1, gap = 8 }, buttons)
  end

  panel.render(ui.column({ flexGrow = 1, gap = 12, align = "stretch" }, {
    ui.row({ align = "center", justify = "space_between", gap = 8 }, {
      ui.label({ text = "Razer Lighting", fontSize = 16, fontWeight = "bold", color = "on_surface", flexGrow = 1 }),
      ui.button({ glyph = "refresh-cw", enabled = not busy and not loading, onClick = "onRetry" }),
      ui.button({ glyph = "close", onClick = "onClose" }),
    }),
    body,
    ui.label({
      text = footerText(),
      color = statusIsError and "error" or "on_surface_variant",
      maxLines = 2,
    }),
  }))
end

function onOpen(_context)
  setStatus("", false)
  loadProfiles()
end

function onRetry()
  if not busy then
    loadProfiles()
  end
end

function onClose()
  panel.close()
end
