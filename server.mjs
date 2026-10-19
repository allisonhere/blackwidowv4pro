import { createServer } from "node:http";
import { connect as netConnect } from "node:net";
import { execFile, spawn } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { OpenRgbSdkClient } from "./openrgb-sdk-client.mjs";
import { createRainbowAnimation } from "./rainbow-animation.mjs";
import { getProfile, loadProfiles, saveProfiles } from "./profiles-store.mjs";
import {
  OLED_BIN,
  OLED_FRAME_BYTES,
  getOledStatus,
  isValidOledSelector,
  oledBinExists,
  oledOff,
  oledOn,
  pushRawFrame,
  setOledBrightness,
  setOledSelector,
} from "./oled.mjs";
import { getSysInfo } from "./sysinfo.mjs";
import { watchReenumeration } from "./reenumeration-watch.mjs";

const rootDir = fileURLToPath(new URL(".", import.meta.url));
const distDir = resolve(rootDir, "dist");
const openRgbBin = process.env.OPENRGB_BIN ?? `${process.env.HOME ?? "/root"}/Projects/OpenRGB/build/openrgb`;
const deviceName = process.env.OPENRGB_DEVICE ?? "Blackwidow V4 Pro 75%";
const host = process.env.HOST ?? "127.0.0.1";
const port = Number(process.env.PORT ?? 5180);
const usePkexec = process.env.OPENRGB_USE_PKEXEC !== "0";
const maxBodyBytes = 65536; // must hold the full profile collection on PUT /api/profiles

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
  // --noautoconnect forces a fresh hardware detection instead of routing through
  // the persistent `openrgb --server` child (started below for the rainbow SDK
  // client). That server's internal device handle can go stale (e.g. USB
  // re-enumeration after sleep/dock unplug) while the process itself stays
  // alive; a stale handle still accepts color-set commands and reports success
  // without ever reaching the hardware, since OpenRGB's SDK protocol is
  // fire-and-forget. One-shot CLI calls doing their own detection avoids that
  // silent-failure class at the cost of ~1s extra per call.
  const fullArgs = ["--noautoconnect", ...args];
  const command = usePkexec ? "pkexec" : openRgbBin;
  const commandArgs = usePkexec ? [openRgbBin, ...fullArgs] : fullArgs;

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
// Set when something else already provides a WORKING SDK server on activeSdkPort
// (the user's own OpenRGB, a root instance, a system service). We connect to
// that instead of spawning a rival that can never bind the port.
let sdkServerExternal = false;
let sdkServerSpawnedAt = 0;
let sdkServerFailFast = 0;
// The port the rainbow SDK client should actually talk to. Usually
// sdkServerPort, but if that port is occupied by something that ISN'T a
// working OpenRGB SDK server (e.g. a wedged old process holding the socket),
// we spawn our own server on the next free port and point the client here.
let activeSdkPort = Number(sdkServerPort);

// Resolves true if a TCP listener is accepting connections at host:port.
function probeTcp(host, port, timeoutMs) {
  return new Promise((resolvePromise) => {
    const socket = netConnect({ host, port });
    let settled = false;
    const finish = (result) => {
      if (settled) {
        return;
      }
      settled = true;
      socket.destroy();
      resolvePromise(result);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
}

// Resolves true only if host:port actually answers the OpenRGB SDK handshake
// (controller-count request) within the timeout — not just "the TCP port is
// open". A port that accepts connections but never replies is worse than a
// closed one: the rainbow client would hang on it.
//
// A count of 0 is treated as NOT a usable server: a freshly spawned
// `openrgb --server` occasionally comes up having enumerated zero devices
// (see HANDOFF.md "Recovery window still too short") — it answers the socket
// but the rainbow effect can never bind a device through it, so adopting it
// is worse than spawning a fresh one.
async function isRealSdkServer(host, port, timeoutMs = 1500) {
  const probe = new OpenRgbSdkClient({ host, port });
  try {
    await probe.connect();
    const count = await Promise.race([
      probe.requestControllerCount(),
      new Promise((_, reject) => setTimeout(() => reject(new Error("sdk probe timeout")), timeoutMs)),
    ]);
    return Number.isInteger(count) && count > 0;
  } catch {
    return false;
  } finally {
    probe.close();
  }
}

// Resolves true only if the ACTIVE SDK server (whatever port won in
// resolveSdkEndpoint) can currently see the target keyboard. This is the
// check the time-based health restart never made: a server that answers
// REQUEST_CONTROLLER_COUNT with 0 (or with devices but not this one) passes
// every "is it alive" probe while the rainbow effect silently can't run.
async function sdkServerSeesDevice(timeoutMs = 2500) {
  const probe = new OpenRgbSdkClient({ host: sdkServerHost, port: activeSdkPort });
  try {
    await probe.connect();
    const index = await Promise.race([
      probe.resolveDeviceIndex(deviceName),
      new Promise((_, reject) => setTimeout(() => reject(new Error("sdk device probe timeout")), timeoutMs)),
    ]);
    return index !== null;
  } catch {
    return false;
  } finally {
    probe.close();
  }
}

// Decides where the rainbow SDK client should connect: adopt an existing
// working server on the preferred port, else pick a free port for our own.
async function resolveSdkEndpoint() {
  const preferred = Number(sdkServerPort);

  if (await probeTcp(sdkServerHost, preferred, 400)) {
    if (await isRealSdkServer(sdkServerHost, preferred)) {
      return { port: preferred, external: true };
    }
    // Port taken by something that isn't a usable SDK server. Find a free one.
    for (let candidate = preferred + 1; candidate <= preferred + 20; candidate += 1) {
      if (!(await probeTcp(sdkServerHost, candidate, 200))) {
        return { port: candidate, external: false };
      }
    }
  }

  return { port: preferred, external: false };
}

async function startOpenRgbSdkServer() {
  if (sdkServerProcess || sdkServerExternal) {
    return;
  }

  const { port, external } = await resolveSdkEndpoint();
  activeSdkPort = port;
  sdkClient.setEndpoint(sdkServerHost, port);

  if (external) {
    sdkServerExternal = true;
    sdkServerFailFast = 0;
    console.log(`[openrgb --server] using the existing SDK server on port ${port}`);
    return;
  }

  if (port !== Number(sdkServerPort)) {
    console.log(
      `[openrgb --server] port ${sdkServerPort} is occupied by a non-SDK listener; ` +
        `starting our own server on port ${port} instead`,
    );
  }

  const serverArgs = ["--server", "--server-host", sdkServerHost, "--server-port", String(port)];
  const command = usePkexec ? "pkexec" : openRgbBin;
  const commandArgs = usePkexec ? [openRgbBin, ...serverArgs] : serverArgs;

  const child = spawn(command, commandArgs, { env: process.env, stdio: ["ignore", "pipe", "pipe"] });

  sdkServerProcess = child;
  sdkServerSpawnedAt = Date.now();

  child.stdout.on("data", (chunk) => {
    process.stdout.write(`[openrgb --server] ${chunk}`);
  });
  child.stderr.on("data", (chunk) => {
    process.stderr.write(`[openrgb --server] ${chunk}`);
  });

  child.on("exit", (code, signal) => {
    console.log(`[openrgb --server] exited (code=${code} signal=${signal})`);
    sdkServerProcess = null;

    // Count fast failures (bind race, immediate crash). After a few, back off to
    // a longer retry — hammering it just keeps the keyboard dark, and the next
    // resolveSdkEndpoint() will route around a stuck listener onto a free port.
    if (code !== 0 && Date.now() - sdkServerSpawnedAt < 5000) {
      sdkServerFailFast += 1;
    } else {
      sdkServerFailFast = 0;
    }

    const retryDelayMs = sdkServerFailFast >= 3 ? 30000 : 3000;
    if (sdkServerFailFast === 3) {
      console.error(
        `[openrgb --server] exited fast 3x — backing off to ${retryDelayMs / 1000}s retries. ` +
          `One-shot applies still work; the vertical-rainbow effect may not until this settles.`,
      );
    }

    if (!sdkServerRestartTimer) {
      sdkServerRestartTimer = setTimeout(() => {
        sdkServerRestartTimer = null;
        startOpenRgbSdkServer();
        resumeRainbowAfterServerRestart();
      }, retryDelayMs);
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

// Tracks the params of a currently-active rainbow effect so a scheduled SDK
// server restart (below) can resume it afterward. Set on a successful
// rainbow start, cleared whenever the rainbow effect is stopped for any
// other reason (a different effect applied, or the animation itself dying).
let lastRainbowParams = null;

// See HANDOFF.md "Stale persistent-server bug": the persistent `openrgb
// --server` child's internal device handle can silently go stale (e.g. USB
// re-enumeration after sleep/dock unplug) while the process itself keeps
// running and keeps accepting SDK commands - since the SDK protocol is
// fire-and-forget, nothing ever surfaces an error, so there's no way to
// detect staleness directly. One-shot CLI calls dodge this with
// --noautoconnect (see runOpenRgb above), but the rainbow animation depends
// on this one persistent connection staying valid indefinitely. Bounding
// that exposure window with a periodic forced restart is the mitigation the
// original incident writeup called for.
//
// Update: the blind hourly restart blanked the keyboard for a few seconds every
// hour, so it is now off by default (OPENRGB_SDK_SERVER_RESTART_MS, in ms, turns
// it back on). reenumeration-watch.mjs restarts the server only after the
// events that cause staleness: a Razer USB device re-enumerating, or resume
// from sleep.
const sdkServerRestartIntervalMs = Number(process.env.OPENRGB_SDK_SERVER_RESTART_MS ?? 0);
let stopReenumerationWatch = null;
// A freshly (re)spawned openrgb --server needs a few seconds to finish its
// own hardware detection before it can answer device queries; a single
// fixed-delay resume attempt was observed to lose this race (see
// HANDOFF.md "Rainbow resume race" incident) and leave the keyboard dark
// with no recovery. Retrying bridges that window; the safety fallback below
// is the backstop if it never comes up.
//
// 2026-08-21: the original 10-attempt/~15s window still wasn't always
// enough - two of five hourly restarts that day exhausted every resume
// attempt (device not found at all, not just slow), confirmed via kernel
// USB logs to not be a real disconnect - OpenRGB's own detection is just
// occasionally flaky on a fresh process start. Widened to ~30s.
const resumeRetryDelayMs = 1500;
const resumeMaxAttempts = 20; // ~30s total
let sdkServerHealthTimer = null;
let resumingRainbow = false;

// The hourly restart above is a blunt instrument — it fires on a timer
// whether or not anything is wrong, and does nothing for the ~1h between
// ticks if the SDK server comes up blind (0 devices) right after one. This
// lighter check actually asks "can the SDK server see the keyboard right
// now?" and only restarts it when the answer is no, so a blind server
// self-heals in minutes instead of on the next hour boundary (or the next
// user apply). Two consecutive misses before acting, to ride out a transient
// probe hiccup.
const sdkServerDeviceCheckIntervalMs = Number(process.env.OPENRGB_SDK_DEVICE_CHECK_MS ?? 3 * 60 * 1000);
let sdkServerDeviceCheckTimer = null;
let sdkServerDeviceMisses = 0;

// Same 2026-08-21 incident: the safety fallback below used to be a single
// attempt with no retry of its own - on both days it failed, it failed
// outright ("OpenRGB command failed"), leaving the keyboard genuinely
// unresponsive until the *next* hourly restart happened to succeed. A
// one-shot last resort defeats the point of having a last resort. Retrying
// here too, since each attempt is its own fresh --noautoconnect detection
// (see runOpenRgb) independent of whatever the resume loop above just saw.
const fallbackRetryDelayMs = 2000;
const fallbackMaxAttempts = 5; // ~10s total, on top of the resume window above

// Runs after every openrgb --server (re)spawn - both the crash-recovery path
// in startOpenRgbSdkServer()'s exit handler and the intentional restart
// below funnel through here, so a real crash gets the same recovery as a
// deliberate health restart (previously a crash mid-rainbow just silently
// left the keyboard dark forever). No-op if rainbow wasn't supposed to be
// running. Falls back to a plain safe static color if resuming rainbow
// itself never succeeds, so the "never leave the keyboard black" rule holds
// even when the SDK path stays broken.
async function resumeRainbowAfterServerRestart() {
  if (!lastRainbowParams || resumingRainbow) {
    return;
  }
  resumingRainbow = true;

  try {
    for (let attempt = 1; attempt <= resumeMaxAttempts; attempt++) {
      await new Promise((r) => setTimeout(r, resumeRetryDelayMs));

      if (!lastRainbowParams) {
        return; // explicitly stopped/replaced while we were retrying
      }

      try {
        await rainbowAnimation.start(lastRainbowParams.speed, lastRainbowParams.brightness);
        console.log("[openrgb --server] rainbow resumed after restart");
        return;
      } catch (resumeError) {
        console.log(`[openrgb --server] rainbow resume attempt ${attempt}/${resumeMaxAttempts} failed: ${resumeError.message ?? resumeError}`);
      }
    }

    console.error("[openrgb --server] giving up resuming rainbow after restart - applying a safe static color so the keyboard is never left dark");
    await applyFallbackColorWithRetry();
  } finally {
    resumingRainbow = false;
  }
}

// Last-resort recovery, called once the resume loop above has exhausted
// every attempt. Retries its own fresh detection rather than trying once
// and giving up - see the fallbackMaxAttempts comment above for why.
async function applyFallbackColorWithRetry() {
  for (let attempt = 1; attempt <= fallbackMaxAttempts; attempt++) {
    try {
      await runOpenRgb(["--device", deviceName, "--mode", "static", "--color", fallbackLightColor, "--brightness", "80"]);
      console.log(`[openrgb --server] safety fallback apply succeeded on attempt ${attempt}/${fallbackMaxAttempts}`);
      return;
    } catch (fallbackError) {
      console.error(`[openrgb --server] safety fallback apply attempt ${attempt}/${fallbackMaxAttempts} failed: ${fallbackError.message ?? fallbackError}`);
      if (attempt < fallbackMaxAttempts) {
        await new Promise((r) => setTimeout(r, fallbackRetryDelayMs));
      }
    }
  }
  console.error("[openrgb --server] safety fallback exhausted all attempts - keyboard state unknown, manual intervention may be needed");
}

// Called from the rainbow apply path when rainbowAnimation.start() throws
// (nearly always because the persistent SDK server can't see the keyboard).
// Force-restarts that server, then retries start() across the same ~30s
// window resumeRainbowAfterServerRestart uses. Claims the `resumingRainbow`
// lock up front so the exit handler's own auto-resume no-ops and doesn't
// race this loop for rainbowAnimation.start().
async function recoverSdkServerForRainbow(speed, brightness) {
  if (resumingRainbow) {
    return false; // an auto-resume cycle already owns the retry loop
  }
  resumingRainbow = true;

  try {
    restartOpenRgbSdkServer("rainbow apply: keyboard not visible to the SDK server");

    for (let attempt = 1; attempt <= resumeMaxAttempts; attempt++) {
      await new Promise((r) => setTimeout(r, resumeRetryDelayMs));

      if (!lastRainbowParams) {
        return false; // effect changed out from under us while retrying
      }

      try {
        await rainbowAnimation.start(speed, brightness);
        console.log(
          `[openrgb --server] rainbow started after SDK server recovery ` +
            `(attempt ${attempt}/${resumeMaxAttempts})`,
        );
        return true;
      } catch (retryError) {
        console.log(
          `[openrgb --server] rainbow recovery attempt ${attempt}/${resumeMaxAttempts} ` +
            `failed: ${retryError.message ?? retryError}`,
        );
      }
    }

    return false;
  } finally {
    resumingRainbow = false;
  }
}

function restartOpenRgbSdkServer(reason) {
  console.log(`[openrgb --server] restarting (${reason})`);
  rainbowAnimation.stop();
  rainbowAnimation.resetDeviceCache();
  sdkClient.close();

  if (sdkServerExternal) {
    // Not ours to restart. Re-evaluate on the way back through
    // startOpenRgbSdkServer (it re-probes) in case the external one went away.
    sdkServerExternal = false;
    sdkServerFailFast = 0;
    startOpenRgbSdkServer();
    resumeRainbowAfterServerRestart();
  } else if (sdkServerProcess) {
    sdkServerProcess.kill(); // exit handler above owns the respawn + resume
  } else {
    startOpenRgbSdkServer();
    resumeRainbowAfterServerRestart();
  }
}

function scheduleSdkServerHealthRestarts() {
  if (!(sdkServerRestartIntervalMs > 0)) {
    return;
  }
  sdkServerHealthTimer = setInterval(() => {
    restartOpenRgbSdkServer("scheduled health restart");
  }, sdkServerRestartIntervalMs);
  sdkServerHealthTimer.unref?.();
}

function scheduleSdkServerDeviceChecks() {
  if (!(sdkServerDeviceCheckIntervalMs > 0)) {
    return;
  }
  sdkServerDeviceCheckTimer = setInterval(async () => {
    // Skip while a restart/resume is already in flight — the server is
    // expected to be unreachable then and this check would just pile on.
    if (resumingRainbow || sdkServerRestartTimer || !sdkServerProcess) {
      return;
    }

    if (await sdkServerSeesDevice()) {
      sdkServerDeviceMisses = 0;
      return;
    }

    sdkServerDeviceMisses += 1;
    console.log(
      `[openrgb --server] device-visibility check: SDK server cannot see "${deviceName}" ` +
        `(${sdkServerDeviceMisses}/2)`,
    );
    if (sdkServerDeviceMisses >= 2) {
      sdkServerDeviceMisses = 0;
      restartOpenRgbSdkServer("device-visibility check: keyboard not visible to the SDK server");
    }
  }, sdkServerDeviceCheckIntervalMs);
  sdkServerDeviceCheckTimer.unref?.();
}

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

// Turns an apply payload into a {status, body} pair. Shared by POST /api/apply
// and POST /api/profiles/apply so a saved profile takes the exact same path as
// the live controls, including the rainbow-vertical animation branch.
async function applyLightingPayload(payload) {
  if (String(payload.effectId ?? "") === rainbowEffectId) {
    const brightness = brightnessValue(payload.brightness);
    if (brightness < minimumBrightness) {
      return {
        status: 422,
        body: {
          ok: false,
          error: {
            code: "KEYBOARD_LIGHT_SAFETY",
            message: `Brightness must stay at ${minimumBrightness}% or higher so the keyboard is never left dark.`,
          },
        },
      };
    }

    const speed = speedValue(payload.speed);

    try {
      await rainbowAnimation.start(speed, brightness);
    } catch (animationError) {
      // Almost always "no OpenRGB device matching ...": the persistent
      // `openrgb --server` is up and answering the socket but enumerated
      // zero devices (or lost the keyboard to a USB re-enumeration). One-shot
      // effects are unaffected — they run their own detection — but rainbow
      // can't bind a device through a blind server. Force a fresh SDK server
      // and retry before surfacing the failure.
      console.log(
        `[openrgb --server] rainbow start failed (${animationError.message ?? animationError}); ` +
          "recovering the SDK server",
      );
      lastRainbowParams = { speed, brightness };
      const recovered = await recoverSdkServerForRainbow(speed, brightness);
      if (!recovered) {
        lastRainbowParams = null;
        return {
          status: 500,
          body: {
            ok: false,
            error: {
              code: "RAINBOW_ANIMATION_FAILED",
              message: animationError.message ?? "Failed to start the rainbow animation.",
            },
          },
        };
      }
    }

    lastRainbowParams = { speed, brightness };

    return {
      status: 200,
      body: {
        ok: true,
        effectId: rainbowEffectId,
        lightbarApplied: false,
        lightbarIgnored: Boolean(payload.lightbarColors && Object.keys(payload.lightbarColors).length > 0),
      },
    };
  }

  rainbowAnimation.stop();
  lastRainbowParams = null;

  const result = openRgbArgsFromPayload(payload);

  if (result.error) {
    return { status: 422, body: { ok: false, error: result.error } };
  }

  const commandArgs = result.lightbarCombine
    ? await openRgbArgsForLightbar(result.lightbarCombine.lightbarColors, result.lightbarCombine.fallbackColor)
    : result;

  if (commandArgs.error) {
    return { status: 422, body: { ok: false, error: commandArgs.error } };
  }

  const commandResult = await runOpenRgb(commandArgs.args);
  return {
    status: 200,
    body: {
      ok: true,
      effectId: payload.effectId,
      lightbarApplied: Boolean(result.lightbarCombine),
      lightbarIgnored: Boolean(result.lightbarIgnored),
      stdout: commandResult.stdout,
      stderr: commandResult.stderr,
    },
  };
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
        // Config-level only: whether the razer-oled helper exists. The live
        // device read lives at GET /api/oled/status so /api/status stays cheap
        // and does no device I/O.
        oled: { bin: OLED_BIN, available: oledBinExists() },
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
      const { status, body } = await applyLightingPayload(payload);
      json(res, status, body);
      return;
    }

    // ------------------------------------------------------------------
    // OLED (2" display). Proxied to the razer-oled helper. On/off,
    // brightness, and the home-screen mode selector only. Nothing here
    // runs on load; each route is an explicit, single user action.
    // ------------------------------------------------------------------

    if (req.method === "GET" && path === "/api/oled/status") {
      const oled = await getOledStatus();
      json(res, 200, { ok: true, oled });
      return;
    }

    if (req.method === "GET" && path === "/api/sysinfo") {
      const info = await getSysInfo();
      json(res, 200, { ok: true, info });
      return;
    }

    if (req.method === "POST" && path === "/api/oled/frame") {
      const payload = await readJsonBody(req);
      const encoded = String(payload.frame ?? "");
      let frame;
      try {
        frame = Buffer.from(encoded, "base64");
      } catch {
        frame = Buffer.alloc(0);
      }
      if (frame.length !== OLED_FRAME_BYTES) {
        json(res, 422, {
          ok: false,
          error: {
            code: "INVALID_OLED_FRAME",
            message: `frame must decode to ${OLED_FRAME_BYTES} bytes (232x64 4-bpp).`,
          },
        });
        return;
      }

      try {
        const result = await pushRawFrame(frame, { activate: payload.activate !== false });
        json(res, 200, { ok: true, activated: result.activated, stdout: result.stdout.trim() });
      } catch (error) {
        json(res, 500, {
          ok: false,
          error: {
            code: error.code ?? "OLED_FRAME_FAILED",
            message: error.message ?? "Failed to push the OLED frame.",
            stdout: error.stdout,
            stderr: error.stderr,
          },
        });
      }
      return;
    }

    if (req.method === "POST" && path === "/api/oled/mode") {
      const payload = await readJsonBody(req);
      const mode = String(payload.mode ?? "");
      if (mode !== "on" && mode !== "off") {
        json(res, 422, {
          ok: false,
          error: { code: "INVALID_OLED_MODE", message: "mode must be 'on' or 'off'." },
        });
        return;
      }

      try {
        const result = mode === "on" ? await oledOn() : await oledOff();
        json(res, 200, { ok: true, mode, stdout: result.stdout.trim() });
      } catch (error) {
        json(res, 500, {
          ok: false,
          error: {
            code: error.code ?? "OLED_MODE_FAILED",
            message: error.message ?? "OLED mode command failed.",
            stdout: error.stdout,
            stderr: error.stderr,
          },
        });
      }
      return;
    }

    if (req.method === "POST" && path === "/api/oled/brightness") {
      const payload = await readJsonBody(req);
      const percent = Number(payload.percent);
      if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
        json(res, 422, {
          ok: false,
          error: {
            code: "INVALID_OLED_BRIGHTNESS",
            message: "percent must be a number from 0 to 100.",
          },
        });
        return;
      }

      try {
        const result = await setOledBrightness(percent);
        json(res, 200, { ok: true, percent: Math.round(percent), stdout: result.stdout.trim() });
      } catch (error) {
        json(res, 500, {
          ok: false,
          error: {
            code: error.code ?? "OLED_BRIGHTNESS_FAILED",
            message: error.message ?? "OLED brightness command failed.",
            stdout: error.stdout,
            stderr: error.stderr,
          },
        });
      }
      return;
    }

    if (req.method === "POST" && path === "/api/oled/selector") {
      const payload = await readJsonBody(req);
      const selector = String(payload.selector ?? "");
      if (!isValidOledSelector(selector)) {
        json(res, 422, {
          ok: false,
          error: {
            code: "INVALID_OLED_SELECTOR",
            message: "selector must be 'image', 'stats', or a raw 0x01..0x0E selector.",
          },
        });
        return;
      }

      try {
        const result = await setOledSelector(selector);
        json(res, 200, { ok: true, selector, stdout: result.stdout.trim() });
      } catch (error) {
        json(res, 500, {
          ok: false,
          error: {
            code: error.code ?? "OLED_SELECTOR_FAILED",
            message: error.message ?? "OLED selector command failed.",
            stdout: error.stdout,
            stderr: error.stderr,
          },
        });
      }
      return;
    }

    if (req.method === "GET" && path === "/api/profiles") {
      const store = await loadProfiles();
      json(res, 200, { ok: true, ...store });
      return;
    }

    if (req.method === "PUT" && path === "/api/profiles") {
      const payload = await readJsonBody(req);
      try {
        const store = await saveProfiles({
          profiles: payload.profiles,
          activeProfileId: payload.activeProfileId,
        });
        json(res, 200, { ok: true, ...store });
      } catch (error) {
        json(res, 422, {
          ok: false,
          error: {
            code: "INVALID_PROFILES",
            message: error.message ?? "Invalid profiles payload.",
          },
        });
      }
      return;
    }

    if (req.method === "POST" && path === "/api/profiles/apply") {
      const payload = await readJsonBody(req);
      const profileId = String(payload.id ?? "");
      const profile = await getProfile(profileId);

      if (!profile) {
        json(res, 404, {
          ok: false,
          error: {
            code: "PROFILE_NOT_FOUND",
            message: `No saved profile with id '${profileId}'.`,
          },
        });
        return;
      }

      const { status, body } = await applyLightingPayload({
        effectId: profile.effectId,
        primaryColor: profile.primaryColor,
        secondaryColor: profile.secondaryColor,
        brightness: profile.brightness,
        speed: profile.speed,
      });
      json(res, status, { ...body, profileId: profile.id, profileName: profile.name });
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
  scheduleSdkServerHealthRestarts();
  scheduleSdkServerDeviceChecks();
  stopReenumerationWatch = watchReenumeration({
    onSettled: (reason) => {
      if (resumingRainbow || sdkServerRestartTimer) {
        return; // a restart/resume is already in flight
      }
      restartOpenRgbSdkServer(`USB re-enumeration: ${reason}`);
    },
  });
});

function shutdown() {
  stopReenumerationWatch?.();
  if (sdkServerHealthTimer) {
    clearInterval(sdkServerHealthTimer);
    sdkServerHealthTimer = null;
  }
  if (sdkServerDeviceCheckTimer) {
    clearInterval(sdkServerDeviceCheckTimer);
    sdkServerDeviceCheckTimer = null;
  }
  rainbowAnimation.stop();
  sdkClient.close();
  stopOpenRgbSdkServer();
  server.close(() => process.exit(0));
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
