import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

// Profiles used to live only in the browser (localStorage key "razer-ui-profiles").
// They now live here so the Omarchy quick-apply menu script can read the same
// list the UI shows. The UI migrates its old localStorage copy up on first load.
const configHome = process.env.XDG_CONFIG_HOME || join(homedir(), ".config");
const profilesPath = join(configHome, "razer-keyboard-ui", "profiles.json");

const minBrightness = 35; // must match minimumBrightness in server.mjs
const defaultActiveProfileId = "daily";

// Mirrors defaultProfiles in src/App.tsx. "night" is stored at minBrightness
// rather than its historical 28 because the apply path rejects anything dimmer.
const defaultProfiles = [
  { id: "daily", name: "Allie Daily", effectId: "static", brightness: 72, primaryColor: "#00d5ff", secondaryColor: "#a78bfa", lightbarLinked: true },
  { id: "night", name: "Night Desk", effectId: "breathing", brightness: 35, primaryColor: "#a78bfa", secondaryColor: "#ff375f", lightbarLinked: true },
  { id: "focus", name: "Focus Wave", effectId: "wave", brightness: 55, primaryColor: "#00d5ff", secondaryColor: "#ffd166", lightbarLinked: false, speed: 56 },
  { id: "rainbow", name: "Allie's Rainbow", effectId: "spectrum", brightness: 100, primaryColor: "#ff375f", secondaryColor: "#ffd166", lightbarLinked: true },
];

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, Math.round(n)));
}

function normalizeHex(value, fallback) {
  if (typeof value === "string") {
    const match = value.trim().match(/^#?([0-9a-fA-F]{6})$/);
    if (match) {
      return `#${match[1].toLowerCase()}`;
    }
  }
  return fallback;
}

function slugify(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function normalizeProfile(raw, index) {
  if (!raw || typeof raw !== "object") {
    throw new Error(`Profile at index ${index} is not an object.`);
  }

  const name = typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : `Profile ${index + 1}`;
  const id = (typeof raw.id === "string" && raw.id.trim()) || slugify(name) || `profile-${index + 1}`;
  const effectId = typeof raw.effectId === "string" && raw.effectId.trim() ? raw.effectId.trim() : "static";

  const profile = {
    id,
    name,
    effectId,
    brightness: clampNumber(raw.brightness, minBrightness, 100, 72),
    primaryColor: normalizeHex(raw.primaryColor, "#00d5ff"),
    secondaryColor: normalizeHex(raw.secondaryColor, "#a78bfa"),
    lightbarLinked: raw.lightbarLinked !== false,
  };

  if (raw.speed !== undefined && raw.speed !== null && Number.isFinite(Number(raw.speed))) {
    profile.speed = clampNumber(raw.speed, 0, 100, 50);
  }

  return profile;
}

function normalizeCollection(rawProfiles, rawActiveId) {
  if (!Array.isArray(rawProfiles) || rawProfiles.length === 0) {
    throw new Error("Expected a non-empty array of profiles.");
  }

  const seen = new Set();
  const profiles = rawProfiles.map((raw, index) => {
    const profile = normalizeProfile(raw, index);
    let uniqueId = profile.id;
    while (seen.has(uniqueId)) {
      uniqueId = `${profile.id}-${index}`;
    }
    seen.add(uniqueId);
    profile.id = uniqueId;
    return profile;
  });

  const activeProfileId = profiles.some((profile) => profile.id === rawActiveId)
    ? rawActiveId
    : profiles[0].id;

  return { profiles, activeProfileId };
}

async function writeStore(data) {
  await mkdir(dirname(profilesPath), { recursive: true });
  const tmpPath = `${profilesPath}.${process.pid}.tmp`;
  await writeFile(tmpPath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  await rename(tmpPath, profilesPath);
}

export async function loadProfiles() {
  try {
    const raw = JSON.parse(await readFile(profilesPath, "utf8"));
    const { profiles, activeProfileId } = normalizeCollection(raw.profiles, raw.activeProfileId);
    return { profiles, activeProfileId, seeded: false };
  } catch (error) {
    if (error.code !== "ENOENT") {
      // Corrupt or invalid file: fall back to defaults but don't clobber it, so
      // the user can recover whatever was there. Surface it in the log.
      console.error(`[profiles] could not read ${profilesPath}: ${error.message ?? error}`);
    }

    const seededData = normalizeCollection(defaultProfiles, defaultActiveProfileId);
    if (error.code === "ENOENT") {
      await writeStore(seededData);
    }
    return { ...seededData, seeded: true };
  }
}

export async function saveProfiles({ profiles, activeProfileId }) {
  const normalized = normalizeCollection(profiles, activeProfileId);
  await writeStore(normalized);
  return { ...normalized, seeded: false };
}

export async function getProfile(id) {
  const { profiles } = await loadProfiles();
  return profiles.find((profile) => profile.id === id) ?? null;
}
