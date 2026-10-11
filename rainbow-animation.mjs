import { buildLedIndexToRow, TOTAL_ROWS } from "./led-layout.mjs";

const FRAME_INTERVAL_MS = 70;
const SLOWEST_CYCLE_MS = 60000;
const FASTEST_CYCLE_MS = 5000;

// The reference python-openrazer script this effect is modeled on spread one
// full hue rotation across however many physical rows its keyboard had
// (`hue = row / rows + offset`), so adjacent rows only differed by a few
// degrees and read as a smooth wash. This keyboard only has 6 rows
// (TOTAL_ROWS below), so using the same formula with rows=6 spends a full
// 360deg over just 6 steps - a hard 60deg jump per row that reads as
// distinct stripes instead of a gradient. Spreading the hue rotation across
// a larger virtual row count keeps every real row-to-row step gentle while
// the same 6 rows still cycle through every hue over time as the offset
// scrolls. Tune to taste: higher = more gradual/subtle, lower = more vivid
// contrast between rows (6 reproduces the old hard-banded look).
const GRADIENT_SPAN_ROWS = 14;

function hsvToRgb(hue) {
  const h = ((hue % 1) + 1) % 1;
  const i = Math.floor(h * 6);
  const f = h * 6 - i;
  const q = 1 - f;
  const t = f;

  let r, g, b;
  switch (i % 6) {
    case 0: r = 1; g = t; b = 0; break;
    case 1: r = q; g = 1; b = 0; break;
    case 2: r = 0; g = 1; b = t; break;
    case 3: r = 0; g = q; b = 1; break;
    case 4: r = t; g = 0; b = 1; break;
    default: r = 1; g = 0; b = q; break;
  }

  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
}

function cycleDurationMs(speedPercent) {
  const clamped = Math.max(0, Math.min(100, speedPercent));
  return SLOWEST_CYCLE_MS + ((FASTEST_CYCLE_MS - SLOWEST_CYCLE_MS) * clamped) / 100;
}

export function createRainbowAnimation({ sdkClient, deviceNameSubstring }) {
  let deviceIndex = null;
  let ledIndexToRow = null;
  let timer = null;
  let offset = 0;

  async function ensureReady() {
    if (deviceIndex === null || ledIndexToRow === null) {
      const index = await sdkClient.resolveDeviceIndex(deviceNameSubstring);
      if (index === null) {
        throw new Error(`rainbow-animation: no OpenRGB device matching "${deviceNameSubstring}"`);
      }

      // Real controller->leds order (includes unnamed matrix gap slots) -
      // must match this exactly, not the CLI's filtered display list, or
      // every LED after the first gap ends up misaligned.
      const { ledNames } = await sdkClient.requestControllerData(index);
      deviceIndex = index;
      ledIndexToRow = buildLedIndexToRow(ledNames);
    }
  }

  function stop() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  // Forces the next start() to re-resolve the device index and re-fetch the
  // LED list instead of trusting the cached ones. Needed after the
  // persistent `openrgb --server` process is restarted (see server.mjs's
  // SDK-server health restart) - the new process could in principle
  // enumerate devices in a different order.
  function resetDeviceCache() {
    deviceIndex = null;
    ledIndexToRow = null;
  }

  async function start(speedPercent, brightnessPercent) {
    stop();
    await ensureReady();

    const duration = cycleDurationMs(speedPercent);
    const brightnessScale = Math.max(0, Math.min(100, brightnessPercent)) / 100;
    offset = 0;

    const tick = async () => {
      const rowColors = [];
      for (let row = 0; row < TOTAL_ROWS; row++) {
        const hue = row / GRADIENT_SPAN_ROWS + offset;
        const [r, g, b] = hsvToRgb(hue);
        rowColors.push([
          Math.round(r * brightnessScale),
          Math.round(g * brightnessScale),
          Math.round(b * brightnessScale),
        ]);
      }

      const frame = ledIndexToRow.map((row) => rowColors[row]);

      try {
        await sdkClient.updateLeds(deviceIndex, frame);
      } catch {
        // The persistent SDK connection died mid-animation (e.g. the
        // openrgb --server process was killed/restarted) - stop cleanly
        // rather than spinning on a broken socket.
        stop();
        return;
      }

      offset = (offset + FRAME_INTERVAL_MS / duration) % 1;
    };

    timer = setInterval(tick, FRAME_INTERVAL_MS);
    tick();
  }

  function isRunning() {
    return timer !== null;
  }

  return { start, stop, isRunning, resetDeviceCache };
}
