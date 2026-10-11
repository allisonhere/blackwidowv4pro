// OLED control for the Razer BlackWidow V4 Pro 75% 2" display.
//
// This shells out to the `razer-oled` CLI (a separate research tool that owns
// the raw HID work). We deliberately do NOT talk to HID from Node: razer-oled
// already encapsulates device selection, the class-0x17 Chroma report, and its
// dry-run/--send safety conventions.
//
// Only on/off, brightness, and the home-screen mode selector are wired up
// here. Image/GIF upload is intentionally NOT implemented yet: it uses a
// different interface/protocol that still needs a capture to confirm.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

// The OLED panel is 232x64, 4 bits per pixel (two pixels per byte).
export const OLED_WIDTH = 232;
export const OLED_HEIGHT = 64;
export const OLED_FRAME_BYTES = (OLED_WIDTH / 2) * OLED_HEIGHT; // 7424

export const OLED_BIN =
  process.env.RAZER_OLED_BIN ?? join(homedir(), "Projects/razer-oled/target/release/razer-oled");

export function oledBinExists() {
  return existsSync(OLED_BIN);
}

function runOled(args, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    execFile(
      OLED_BIN,
      args,
      { timeout: timeoutMs, maxBuffer: 256 * 1024, env: process.env },
      (error, stdout, stderr) => {
        const out = String(stdout ?? "");
        const errText = String(stderr ?? "");
        if (error) {
          reject({
            code: "RAZER_OLED_COMMAND_FAILED",
            message: `razer-oled ${args.join(" ")} failed`,
            args,
            exitCode: error.code,
            signal: error.signal,
            stdout: out.trim(),
            stderr: errText.trim(),
          });
          return;
        }
        resolve({ stdout: out, stderr: errText });
      },
    );
  });
}

// razer-oled accepts these mode names plus raw selector bytes.
const knownSelectors = new Set(["image", "stats", "system-info"]);

export function isValidOledSelector(value) {
  if (typeof value !== "string") {
    return false;
  }
  if (knownSelectors.has(value)) {
    return true;
  }
  const match = /^0x([0-9a-fA-F]{2})$/.exec(value);
  if (!match) {
    return false;
  }
  const selector = Number.parseInt(match[1], 16);
  return selector >= 0x01 && selector <= 0x0e;
}

// Read-only: asks razer-oled for the active OLED selector.
export async function getOledStatus() {
  if (!oledBinExists()) {
    return { available: false, ok: false, bin: OLED_BIN, error: "razer-oled binary not found" };
  }

  try {
    const { stdout } = await runOled(["status", "--json"]);
    const lastLine =
      stdout
        .trim()
        .split(/\r?\n/)
        .filter(Boolean)
        .pop() ?? "{}";
    let parsed;
    try {
      parsed = JSON.parse(lastLine);
    } catch {
      return { available: false, ok: false, bin: OLED_BIN, error: "unparseable status output" };
    }
    return { available: Boolean(parsed.ok), bin: OLED_BIN, ...parsed };
  } catch (error) {
    return {
      available: false,
      ok: false,
      bin: OLED_BIN,
      error: error.message ?? "razer-oled status failed",
      detail: error.stderr || error.stdout,
    };
  }
}

export async function oledOn() {
  return runOled(["oled-on"]);
}

export async function oledOff() {
  return runOled(["oled-off"]);
}

export async function setOledBrightness(percent) {
  const value = Math.max(0, Math.min(100, Math.round(Number(percent))));
  return runOled(["brightness", String(value), "--send"]);
}

export async function setOledSelector(selector) {
  return runOled(["oled-mode", selector, "--send"]);
}

// Push a raw 4-bpp frame (high nibble = left pixel) to the OLED home screen and
// optionally switch the panel to the Image screen so it is visible.
export async function pushRawFrame(frame, { activate = true } = {}) {
  if (frame.length !== OLED_FRAME_BYTES) {
    throw {
      code: "INVALID_OLED_FRAME",
      message: `frame must be ${OLED_FRAME_BYTES} bytes for ${OLED_WIDTH}x${OLED_HEIGHT} 4-bpp, got ${frame.length}`,
    };
  }

  const tmp = join(tmpdir(), `rz-oled-frame-${process.pid}-${Date.now()}.bin`);
  await writeFile(tmp, frame);
  try {
    // The custom image lives on home-screen selector 0x01. Synapse enters that
    // slot, uploads, then re-commits it (see the capture: 0x15 01.. before the
    // upload, 0x02/0x0D 0101 after).
    if (activate) {
      await runOled(["oled-mode", "0x01", "--send"], 10000);
    }

    const upload = await runOled(
      [
        "raw-image",
        tmp,
        "--width",
        String(OLED_WIDTH),
        "--height",
        String(OLED_HEIGHT),
        "--index",
        "0",
        "--send",
      ],
      20000,
    );

    let activated = false;
    if (activate) {
      await runOled(["oled-mode", "0x01", "--send"], 10000);
      activated = true;
    }
    return { stdout: upload.stdout, activated };
  } finally {
    await rm(tmp, { force: true });
  }
}
