import { createServer } from "node:http";
import { execFile, spawn } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { OpenRgbSdkClient } from "./openrgb-sdk-client.mjs";
import { createRainbowAnimation } from "./rainbow-animation.mjs";

const rootDir = fileURLToPath(new URL(".", import.meta.url));
const distDir = resolve(rootDir, "dist");
const openRgbBin = process.env.OPENRGB_BIN ?? "/home/allieb/Projects/OpenRGB/build/openrgb";
const deviceName = process.env.OPENRGB_DEVICE ?? "Blackwidow V4 Pro 75%";
const host = process.env.HOST ?? "127.0.0.1";
const port = Number(process.env.PORT ?? 5180);
const usePkexec = process.env.OPENRGB_USE_PKEXEC !== "0";
const maxBodyBytes = 8192;

const mimeTypes = new Map([
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
  [".ico", "image/x-icon"],
]);

const rainbowEffectId = "rainbow-vertical";
const realEffectModes = new Set(["static", "breathing", "spectrum", "wave", "reactive", "starlight", "direct", rainbowEffectId]);
const sdkServerHost = process.env.OPENRGB_SDK_HOST ?? "127.0.0.1";
const sdkServerPort = process.env.OPENRGB_SDK_PORT ?? "6742";
const combinableWithLightbar = new Set(["static", "direct"]);
const minimumBrightness = 35;
const fallbackLightColor = "00AAFF";

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(body);
}

function runOpenRgb(args, timeoutMs = 12000) {
  const command = usePkexec ? "pkexec" : openRgbBin;
  const commandArgs = usePkexec ? [openRgbBin, ...args] : args;

  return new Promise((resolvePromise, reject) => {
    execFile(
      command,
      commandArgs,
      {
        timeout: timeoutMs,
        maxBuffer: 1024 * 1024,
        env: process.env,
      },
      (error, stdout, stderr) => {
        if (error) {
          reject({
            code: "OPENRGB_COMMAND_FAILED",
            message: "OpenRGB command failed",
            exitCode: error.code,
            signal: error.signal,
            stderr: String(stderr ?? "").trim(),
            stdout: String(stdout ?? "").trim(),
          });
          return;
        }

        resolvePromise({
          stdout: String(stdout ?? ""),
          stderr: String(stderr ?? ""),
        });
      },
    );
  });
}

function runCommand(command, args, timeoutMs = 5000) {
  return new Promise((resolvePromise, reject) => {
    execFile(
      command,
      args,
      {
        timeout: timeoutMs,
        maxBuffer: 512 * 1024,
        env: process.env,
      },
      (error, stdout, stderr) => {
        if (error) {
          reject(error);
          return;
        }

        resolvePromise({
          stdout: String(stdout ?? ""),
          stderr: String(stderr ?? ""),
        });
      },
    );
  });
}

function parseDeviceList(output) {
  const devices = [];
  let current = null;

  for (const line of output.split(/\r?\n/)) {
    const header = line.match(/^(\d+):\s+(.+)$/);
    if (header) {
      current = {
        index: Number(header[1]),
        name: header[2].trim(),
        type: "",
        description: "",
        version: "",
        location: "",
        modes: [],
        leds: [],
      };
      devices.push(current);
      continue;
    }

    if (!current) {
      continue;
    }

    const field = line.match(/^\s+([^:]+):\s*(.*)$/);
    if (!field) {
      continue;
    }

    const key = field[1].trim().toLowerCase();
    const value = field[2].trim();

    if (key === "modes") {
      current.modes = [...value.matchAll(/'([^']+)'|([A-Za-z][A-Za-z ]*)/g)]
        .map((match) => (match[1] ?? match[2]).trim())
        .filter(Boolean);
    } else if (key === "leds") {
      // Non-greedy with a trailing whitespace/end-of-line lookahead so an LED
      // name that itself contains an apostrophe (this device has one: the
      // apostrophe key is literally named "Key: '") doesn't get truncated at
      // its own internal quote instead of the wrapping one.
      current.leds = [...value.matchAll(/'(.+?)'(?=\s|$)/g)]
        .map((match) => match[1].trim())
        .filter(Boolean);
    } else if (key in current) {
      current[key] = value;
    }
  }

  return devices;
}

let sdkServerProcess = null;
let sdkServerRestartTimer = null;

function startOpenRgbSdkServer() {
  if (sdkServerProcess) {
    return;
  }

  const serverArgs = ["--server", "--server-host", sdkServerHost, "--server-port", sdkServerPort];
  const command = usePkexec ? "pkexec" : openRgbBin;
  const commandArgs = usePkexec ? [openRgbBin, ...serverArgs] : serverArgs;

  const child = spawn(command, commandArgs, { env: process.env, stdio: ["ignore", "pipe", "pipe"] });

  sdkServerProcess = child;

  child.stdout.on("data", (chunk) => {
    process.stdout.write(`[openrgb --server] ${chunk}`);
  });
  child.stderr.on("data", (chunk) => {
    process.stderr.write(`[openrgb --server] ${chunk}`);
  });

  child.on("exit", (code, signal) => {
    console.log(`[openrgb --server] exited (code=${code} signal=${signal})`);
    sdkServerProcess = null;

    if (!sdkServerRestartTimer) {
      sdkServerRestartTimer = setTimeout(() => {
        sdkServerRestartTimer = null;
        startOpenRgbSdkServer();
      }, 3000);
    }
  });
}

function stopOpenRgbSdkServer() {
  if (sdkServerRestartTimer) {
    clearTimeout(sdkServerRestartTimer);
    sdkServerRestartTimer = null;
  }
  if (sdkServerProcess) {
    sdkServerProcess.kill();
    sdkServerProcess = null;
  }
}

const sdkClient = new OpenRgbSdkClient();
const rainbowAnimation = createRainbowAnimation({
  sdkClient,
  deviceNameSubstring: deviceName,
});

function parseUpowerDevices(output) {
  const devices = [];
  let current = null;
  let section = "";

  for (const line of output.split(/\r?\n/)) {
    const device = line.match(/^Device:\s+(.+)$/);
    if (device) {
      current = {
        path: device[1].trim(),
        type: "",
        nativePath: "",
        vendor: "",
        model: "",
        state: "",
        warningLevel: "",
        percentage: null,
        capacity: null,
        capacityLevel: "",
      };
      devices.push(current);
      section = "";
      continue;
    }

    if (!current) {
      continue;
    }

    const sectionLine = line.match(/^\s{2}([a-z-]+)\s*$/i);
    if (sectionLine) {
      section = sectionLine[1].trim().toLowerCase();
      current.type = section;
      continue;
    }

    const field = line.match(/^\s+([^:]+):\s*(.*)$/);
    if (!field) {
      continue;
    }

    const key = field[1].trim().toLowerCase();
    const value = field[2].trim();

    if (key === "native-path") {
      current.nativePath = value;
    } else if (key === "vendor") {
      current.vendor = value;
    } else if (key === "model") {
      current.model = value;
    } else if (key === "state") {
      current.state = value;
    } else if (key === "warning-level") {
      current.warningLevel = value;
    } else if (key === "capacity-level") {
      current.capacityLevel = value;
    } else if (key === "percentage") {
      const percentage = Number(value.replace("%", ""));
      current.percentage = Number.isFinite(percentage) ? percentage : null;
    } else if (key === "capacity") {
      const capacity = Number(value.replace("%", ""));
      current.capacity = Number.isFinite(capacity) ? capacity : null;
    } else if (!current.type && section) {
      current.type = section;
    }
  }

  return devices;
}

async function readBatteryStatus(selectedDevice) {
  const base = {
    level: null,
    health: "Unknown",
    status: "Unknown",
    source: "Not exposed",
    detail: "Battery telemetry is not exposed by UPower or OpenRazer for this device.",
    updatedAt: new Date().toISOString(),
  };

  try {
    const result = await runCommand("upower", ["-d"], 5000);
    const devices = parseUpowerDevices(result.stdout);
    const selectedText = selectedDevice ? `${selectedDevice.name} ${selectedDevice.description}`.toLowerCase() : "";
    const razerBattery = devices.find((device) => {
      const haystack = `${device.vendor} ${device.model} ${device.nativePath} ${device.path}`.toLowerCase();
      return device.type === "battery" && haystack.includes("razer") && (!selectedText || haystack.includes("blackwidow") || selectedText.includes("wireless"));
    });

    if (razerBattery) {
      const level = razerBattery.percentage;
      const warning = razerBattery.warningLevel || "none";
      let health = "Good";
      if (warning !== "none") {
        health = warning.replace(/-/g, " ");
      } else if (typeof level === "number" && level <= 15) {
        health = "Low";
      }

      return {
        level,
        health,
        status: razerBattery.state || razerBattery.capacityLevel || "Available",
        source: "UPower",
        detail: razerBattery.model || razerBattery.nativePath || razerBattery.path,
        updatedAt: new Date().toISOString(),
      };
    }

    return base;
  } catch {
    return {
      ...base,
      detail: "UPower is unavailable to this backend session.",
    };
  }
}

function normalizeHexColor(value) {
  if (typeof value !== "string") {
    return null;
  }

  const color = value.replace(/^#/, "").toUpperCase();
  return /^[0-9A-F]{6}$/.test(color) ? color : null;
}

function brightnessValue(value) {
  const brightness = Number(value);
  if (!Number.isFinite(brightness)) {
    return 100;
  }

  return Math.max(0, Math.min(100, Math.round(brightness)));
}

function speedValue(value) {
  const speed = Number(value);
  if (!Number.isFinite(speed)) {
    return 50;
  }

  return Math.max(0, Math.min(100, Math.round(speed)));
}

function isBlack(color) {
  return color === "000000";
}

function openRgbArgsFromPayload(payload) {
  const effectId = String(payload.effectId ?? "");
  if (effectId === "off") {
    return {
      error: {
        code: "KEYBOARD_LIGHT_SAFETY",
        message: "Off is blocked so the keyboard is never left without light.",
      },
    };
  }

  if (!realEffectModes.has(effectId)) {
    return {
      error: {
        code: "UNSUPPORTED_EFFECT",
        message: `Effect '${effectId}' is prototype-only and cannot be sent to OpenRGB yet.`,
      },
    };
  }

  const primary = normalizeHexColor(payload.primaryColor);
  const secondary = normalizeHexColor(payload.secondaryColor) ?? "000000";
  if (!primary && !["spectrum", "wave"].includes(effectId)) {
    return {
      error: {
        code: "INVALID_COLOR",
        message: "Expected primaryColor as a 6-digit RGB hex string.",
      },
    };
  }

  const args = ["--device", deviceName];
  const brightness = brightnessValue(payload.brightness);
  const speed = speedValue(payload.speed);
  const lightbarColors =
    payload.lightbarColors && typeof payload.lightbarColors === "object" && !Array.isArray(payload.lightbarColors)
      ? payload.lightbarColors
      : null;

  if (brightness < minimumBrightness) {
    return {
      error: {
        code: "KEYBOARD_LIGHT_SAFETY",
        message: `Brightness must stay at ${minimumBrightness}% or higher so the keyboard is never left dark.`,
      },
    };
  }

  if ((effectId === "static" || effectId === "breathing" || effectId === "reactive" || effectId === "starlight" || effectId === "direct") && primary && isBlack(primary)) {
    return {
      error: {
        code: "KEYBOARD_LIGHT_SAFETY",
        message: "Pure black is blocked so the keyboard is never left without light.",
      },
    };
  }

  switch (effectId) {
    case "static":
      args.push("--mode", "static", "--color", primary, "--brightness", String(brightness));
      break;
    case "breathing":
      args.push("--mode", "breathing", "--color", `${primary},${secondary}`, "--brightness", String(brightness), "--speed", String(speed));
      break;
    case "spectrum":
      args.push("--mode", "spectrum cycle", "--brightness", String(brightness), "--speed", String(speed));
      break;
    case "wave":
      args.push("--mode", "wave", "--brightness", String(brightness), "--speed", String(speed));
      break;
    case "reactive":
      args.push("--mode", "reactive", "--color", primary, "--brightness", String(brightness), "--speed", String(speed));
      break;
    case "starlight":
      args.push("--mode", "starlight", "--color", `${primary},${secondary}`, "--brightness", String(brightness), "--speed", String(speed));
      break;
    case "direct":
      args.push("--mode", "direct", "--color", `${primary},${secondary},FFFFFF,${primary}`);
      break;
  }

  if (lightbarColors && combinableWithLightbar.has(effectId)) {
    return {
      args,
      lightbarCombine: {
        lightbarColors,
        fallbackColor: primary ?? fallbackLightColor,
      },
    };
  }

  return {
    args,
    lightbarIgnored: Boolean(lightbarColors),
  };
}

async function openRgbArgsForLightbar(lightbarColors, fallbackColor) {
  const result = await runOpenRgb(["--list-devices"], 18000);
  const devices = parseDeviceList(result.stdout);
  const selected = devices.find((device) => device.name.toLowerCase().includes(deviceName.toLowerCase()));

  if (!selected?.leds?.length) {
    return {
      error: {
        code: "LIGHTBAR_MAPPING_UNAVAILABLE",
        message: "OpenRGB did not expose LED names, so selected lightbar LEDs cannot be mapped.",
      },
    };
  }

  const colors = [];
  let touched = false;

  selected.leds.forEach((led, index) => {
    const color = normalizeHexColor(lightbarColors[led]);
    if (!color) {
      colors[index] = fallbackColor;
      return;
    }

    if (isBlack(color)) {
      colors[index] = fallbackColor;
      return;
    }

    colors[index] = color;
    touched = true;
  });

  if (!touched) {
    return {
      error: {
        code: "NO_LIGHTBAR_SELECTION",
        message: "Select one or more lightbar LEDs before applying lightbar color.",
      },
    };
  }

  return {
    args: ["--device", deviceName, "--mode", "direct", "--color", colors.join(",")],
  };
}

async function readJsonBody(req) {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > maxBodyBytes) {
      throw {
        code: "PAYLOAD_TOO_LARGE",
        message: "Request body is too large.",
      };
    }
  }

  try {
    return body ? JSON.parse(body) : {};
  } catch {
    throw {
      code: "INVALID_JSON",
      message: "Request body must be valid JSON.",
    };
  }
}

async function handleApi(req, res, path) {
  try {
    if (req.method === "GET" && path === "/api/status") {
      json(res, 200, {
        ok: true,
        openRgbBin,
        deviceName,
        elevation: usePkexec ? "pkexec" : "direct",
        realEffects: [...realEffectModes],
      });
      return;
    }

    if (req.method === "GET" && path === "/api/devices") {
      const result = await runOpenRgb(["--list-devices"], 18000);
      const devices = parseDeviceList(result.stdout);
      const selected = devices.find((device) => device.name.toLowerCase().includes(deviceName.toLowerCase()));
      const battery = await readBatteryStatus(selected);
      json(res, 200, {
        ok: true,
        devices,
        selected,
        battery,
      });
      return;
    }

    if (req.method === "GET" && path === "/api/device-status") {
      const result = await runOpenRgb(["--list-devices"], 18000);
      const devices = parseDeviceList(result.stdout);
      const selected = devices.find((device) => device.name.toLowerCase().includes(deviceName.toLowerCase()));
      const battery = await readBatteryStatus(selected);
      json(res, 200, {
        ok: true,
        selected,
        battery,
      });
      return;
    }

    if (req.method === "POST" && path === "/api/apply") {
      const payload = await readJsonBody(req);

      if (String(payload.effectId ?? "") === rainbowEffectId) {
        const brightness = brightnessValue(payload.brightness);
        if (brightness < minimumBrightness) {
          json(res, 422, {
            ok: false,
            error: {
              code: "KEYBOARD_LIGHT_SAFETY",
              message: `Brightness must stay at ${minimumBrightness}% or higher so the keyboard is never left dark.`,
            },
          });
          return;
        }

        const speed = speedValue(payload.speed);

        try {
          await rainbowAnimation.start(speed, brightness);
        } catch (animationError) {
          json(res, 500, {
            ok: false,
            error: {
              code: "RAINBOW_ANIMATION_FAILED",
              message: animationError.message ?? "Failed to start the rainbow animation.",
            },
          });
          return;
        }

        json(res, 200, {
          ok: true,
          effectId: rainbowEffectId,
          lightbarApplied: false,
          lightbarIgnored: Boolean(payload.lightbarColors && Object.keys(payload.lightbarColors).length > 0),
        });
        return;
      }

      rainbowAnimation.stop();

      const result = openRgbArgsFromPayload(payload);

      if (result.error) {
        json(res, 422, {
          ok: false,
          error: result.error,
        });
        return;
      }

      const commandArgs = result.lightbarCombine
        ? await openRgbArgsForLightbar(result.lightbarCombine.lightbarColors, result.lightbarCombine.fallbackColor)
        : result;

      if (commandArgs.error) {
        json(res, 422, {
          ok: false,
          error: commandArgs.error,
        });
        return;
      }

      const commandResult = await runOpenRgb(commandArgs.args);
      json(res, 200, {
        ok: true,
        effectId: payload.effectId,
        lightbarApplied: Boolean(result.lightbarCombine),
        lightbarIgnored: Boolean(result.lightbarIgnored),
        stdout: commandResult.stdout,
        stderr: commandResult.stderr,
      });
      return;
    }

    json(res, 404, {
      ok: false,
      error: {
        code: "NOT_FOUND",
        message: "Unknown API endpoint.",
      },
    });
  } catch (error) {
    json(res, error.code === "INVALID_JSON" || error.code === "PAYLOAD_TOO_LARGE" ? 400 : 500, {
      ok: false,
      error: {
        code: error.code ?? "INTERNAL_ERROR",
        message: error.message ?? "Unexpected server error.",
        stderr: error.stderr,
        exitCode: error.exitCode,
      },
    });
  }
}

async function serveStatic(req, res, pathname) {
  const requested = pathname === "/" ? "/index.html" : pathname;
  const filePath = normalize(join(distDir, requested));

  if (!filePath.startsWith(distDir)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  try {
    const fileStats = await stat(filePath);
    if (!fileStats.isFile()) {
      throw new Error("Not a file");
    }

    const content = await readFile(filePath);
    res.writeHead(200, {
      "content-type": mimeTypes.get(extname(filePath)) ?? "application/octet-stream",
    });
    res.end(content);
  } catch {
    const indexHtml = await readFile(resolve(distDir, "index.html"));
    res.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
    });
    res.end(indexHtml);
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://${host}:${port}`);

  if (url.pathname.startsWith("/api/")) {
    await handleApi(req, res, url.pathname);
    return;
  }

  await serveStatic(req, res, url.pathname);
});

server.listen(port, host, () => {
  console.log(`Razer Keyboard Control listening on http://${host}:${port}`);
  console.log(`OpenRGB: ${usePkexec ? "pkexec " : ""}${openRgbBin}`);
  startOpenRgbSdkServer();
});

function shutdown() {
  rainbowAnimation.stop();
  sdkClient.close();
  stopOpenRgbSdkServer();
  server.close(() => process.exit(0));
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
