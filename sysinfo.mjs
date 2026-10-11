// Host-stats reader for the OLED "PC stats" screen.
// Reads only local /proc, /sys and node:os — no dependencies, no shell.
import { readFile, readdir } from "node:fs/promises";
import { hostname, totalmem, freemem, uptime, loadavg } from "node:os";

const HWMON = "/sys/class/hwmon";

async function readTrim(path) {
  return (await readFile(path, "utf8")).trim();
}

async function cpuTimes() {
  const text = await readFile("/proc/stat", "utf8");
  const line = text.split("\n").find((l) => l.startsWith("cpu "));
  if (!line) {
    return null;
  }
  const parts = line.trim().split(/\s+/).slice(1).map(Number);
  const idle = (parts[3] ?? 0) + (parts[4] ?? 0);
  const total = parts.reduce((a, b) => a + b, 0);
  return { idle, total };
}

async function cpuPercent(sampleMs = 200) {
  const first = await cpuTimes();
  await new Promise((resolve) => setTimeout(resolve, sampleMs));
  const second = await cpuTimes();
  if (!first || !second) {
    return null;
  }
  const total = second.total - first.total;
  const idle = second.idle - first.idle;
  if (total <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(100, Math.round((1 - idle / total) * 100)));
}

// Temperature (celsius) from the first hwmon whose name matches, temp1_input.
async function hwmonTemp(nameRe) {
  let hwmons;
  try {
    hwmons = await readdir(HWMON);
  } catch {
    return null;
  }
  for (const dir of hwmons) {
    let name = "";
    try {
      name = (await readTrim(`${HWMON}/${dir}/name`)).toLowerCase();
    } catch {
      continue;
    }
    if (!nameRe.test(name)) {
      continue;
    }
    try {
      const celsius = Number(await readTrim(`${HWMON}/${dir}/temp1_input`)) / 1000;
      if (Number.isFinite(celsius) && celsius > 0 && celsius < 130) {
        return Math.round(celsius);
      }
    } catch {
      // try the next hwmon
    }
  }
  return null;
}

// GPU busy percent via amdgpu's per-card gpu_busy_percent.
async function gpuPercent() {
  let cards;
  try {
    cards = await readdir("/sys/class/drm");
  } catch {
    return null;
  }
  for (const card of cards) {
    if (!/^card\d+$/.test(card)) {
      continue;
    }
    try {
      const value = Number(await readTrim(`/sys/class/drm/${card}/device/gpu_busy_percent`));
      if (Number.isFinite(value)) {
        return Math.max(0, Math.min(100, Math.round(value)));
      }
    } catch {
      // not an amdgpu card
    }
  }
  return null;
}

function formatUptime(seconds) {
  const totalMinutes = Math.floor(seconds / 60);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) {
    return `${days}d ${hours}h`;
  }
  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }
  return `${minutes}m`;
}

export async function getSysInfo() {
  const totalBytes = totalmem();
  const freeBytes = freemem();
  const usedBytes = totalBytes - freeBytes;

  const [cpuUsage, cpuTemp, gpuUsage, gpuTemp] = await Promise.all([
    cpuPercent(),
    hwmonTemp(/k10temp|coretemp|zenpower|k8temp|cpu/),
    gpuPercent(),
    hwmonTemp(/amdgpu|radeon/),
  ]);

  return {
    host: hostname(),
    cpu: { usage: cpuUsage, temp: cpuTemp },
    gpu: { usage: gpuUsage, temp: gpuTemp },
    mem: {
      usedPct: Math.round((usedBytes / totalBytes) * 100),
      usedGb: Number((usedBytes / 1024 ** 3).toFixed(1)),
      totalGb: Number((totalBytes / 1024 ** 3).toFixed(1)),
    },
    load: Number(loadavg()[0].toFixed(2)),
    uptime: formatUptime(uptime()),
    updatedAt: new Date().toISOString(),
  };
}
