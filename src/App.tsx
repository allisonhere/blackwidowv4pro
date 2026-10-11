import {
  AccountTreeRounded,
  AutoAwesomeRounded,
  BatteryChargingFullRounded,
  BatteryUnknownRounded,
  BoltRounded,
  CheckRounded,
  ChevronLeftRounded,
  ChevronRightRounded,
  CloseRounded,
  ColorLensRounded,
  ContentCopyRounded,
  DashboardRounded,
  DeleteRounded,
  DeviceHubRounded,
  DownloadRounded,
  EditRounded,
  GradientRounded,
  GraphicEqRounded,
  HealthAndSafetyRounded,
  KeyboardRounded,
  LayersRounded,
  LightModeRounded,
  MemoryRounded,
  OfflineBoltRounded,
  PaletteRounded,
  PowerSettingsNewRounded,
  RadioButtonCheckedRounded,
  SaveRounded,
  SettingsRounded,
  SpeedRounded,
  StorageRounded,
  SyncRounded,
  TuneRounded,
  TvRounded,
  UploadRounded,
  UsbRounded,
  VisibilityRounded,
  WavesRounded,
  WifiRounded,
} from "@mui/icons-material";
import {
  AppBar,
  Avatar,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CssBaseline,
  Divider,
  Drawer,
  FormControl,
  FormControlLabel,
  IconButton,
  InputLabel,
  LinearProgress,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  MenuItem,
  Select,
  Slider,
  Snackbar,
  Stack,
  Switch,
  Tab,
  Tabs,
  TextField,
  ThemeProvider,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
  useMediaQuery,
} from "@mui/material";
import type { SvgIconComponent } from "@mui/icons-material";
import { alpha, createTheme } from "@mui/material/styles";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";

type EffectId =
  | "off"
  | "static"
  | "breathing"
  | "spectrum"
  | "wave"
  | "reactive"
  | "ripple"
  | "starlight"
  | "rainbow-vertical"
  | "fire"
  | "wheel"
  | "audio"
  | "ambient"
  | "direct";

type NavId = "dashboard" | "effects" | "matrix" | "lightbar" | "oled" | "profiles" | "device";

type Effect = {
  id: EffectId;
  name: string;
  description: string;
  icon: SvgIconComponent;
  colors: "none" | "single" | "dual" | "multi";
  supportsSpeed: boolean;
  supportsDirection: boolean;
  supported: boolean;
};

type KeySpec = {
  label: string;
  width?: number;
  accent?: boolean;
};

type Profile = {
  id: string;
  name: string;
  effectId: EffectId;
  brightness: number;
  primaryColor: string;
  secondaryColor: string;
  lightbarLinked: boolean;
  speed?: number;
};

type ApiProfiles = {
  ok: boolean;
  profiles: Profile[];
  activeProfileId: string;
  seeded: boolean;
};

type ApiStatus = {
  ok: boolean;
  openRgbBin: string;
  deviceName: string;
  elevation: string;
  realEffects: EffectId[];
  oled?: { bin: string; available: boolean };
};

type ApiDevice = {
  index: number;
  name: string;
  type: string;
  description: string;
  version: string;
  location: string;
  modes: string[];
  leds?: string[];
};

type LightbarSegment = {
  id: string;
  label: string;
  ledName: string;
  side: "left" | "right";
};

type ApiBatteryStatus = {
  level: number | null;
  health: string;
  status: string;
  source: string;
  detail: string;
  updatedAt: string;
};

const drawerWidth = 252;
const minimumSafeBrightness = 35;
const fallbackSafeColor = "#00d5ff";

const navItems: Array<{ id: NavId; label: string; icon: SvgIconComponent }> = [
  { id: "dashboard", label: "Dashboard", icon: DashboardRounded },
  { id: "effects", label: "Effects", icon: AutoAwesomeRounded },
  { id: "matrix", label: "Keyboard Matrix", icon: KeyboardRounded },
  { id: "lightbar", label: "Lightbar", icon: LayersRounded },
  { id: "oled", label: "OLED", icon: TvRounded },
  { id: "profiles", label: "Profiles", icon: SaveRounded },
  { id: "device", label: "Device", icon: DeviceHubRounded },
];

const viewDetails: Record<NavId, { title: string; description: string }> = {
  dashboard: {
    title: "Dashboard",
    description: "Current profile, live preview, and the main lighting controls.",
  },
  effects: {
    title: "Effects",
    description: "Choose one predefined effect and tune its colors, speed, and direction.",
  },
  matrix: {
    title: "Keyboard Matrix",
    description: "Paint keys and matrix regions without mixing in device-management controls.",
  },
  lightbar: {
    title: "Lightbar",
    description: "Select underglow LEDs and include them with the main Apply Lighting action.",
  },
  oled: {
    title: "OLED Display",
    description: "Control the 2\" screen: on/off, brightness, and the home-screen mode.",
  },
  profiles: {
    title: "Profiles",
    description: "Load, save, duplicate, and remove saved lighting profiles.",
  },
  device: {
    title: "Device",
    description: "OpenRGB connection, transport, battery telemetry, and safety status.",
  },
};

const effects: Effect[] = [
  {
    id: "off",
    name: "Off",
    description: "Blocked by keyboard-light safety.",
    icon: PowerSettingsNewRounded,
    colors: "none",
    supportsSpeed: false,
    supportsDirection: false,
    supported: false,
  },
  {
    id: "static",
    name: "Static",
    description: "One steady color across the board.",
    icon: RadioButtonCheckedRounded,
    colors: "single",
    supportsSpeed: false,
    supportsDirection: false,
    supported: true,
  },
  {
    id: "breathing",
    name: "Breathing",
    description: "Fade between one, two, or random colors.",
    icon: VisibilityRounded,
    colors: "dual",
    supportsSpeed: false,
    supportsDirection: false,
    supported: true,
  },
  {
    id: "spectrum",
    name: "Spectrum Cycling",
    description: "Smooth rainbow cycle through the full spectrum.",
    icon: SyncRounded,
    colors: "none",
    supportsSpeed: false,
    supportsDirection: false,
    supported: true,
  },
  {
    id: "wave",
    name: "Wave",
    description: "Horizontal color wave across the matrix and edge LEDs.",
    icon: WavesRounded,
    colors: "none",
    supportsSpeed: true,
    supportsDirection: true,
    supported: true,
  },
  {
    id: "reactive",
    name: "Reactive",
    description: "Keys light up when pressed, then fade.",
    icon: BoltRounded,
    colors: "single",
    supportsSpeed: true,
    supportsDirection: false,
    supported: true,
  },
  {
    id: "ripple",
    name: "Ripple",
    description: "A keypress sends color ripples outward.",
    icon: GraphicEqRounded,
    colors: "single",
    supportsSpeed: true,
    supportsDirection: false,
    supported: false,
  },
  {
    id: "starlight",
    name: "Starlight",
    description: "Random keys sparkle with configurable color.",
    icon: OfflineBoltRounded,
    colors: "dual",
    supportsSpeed: true,
    supportsDirection: false,
    supported: true,
  },
  {
    id: "rainbow-vertical",
    name: "Vertical Rainbow",
    description: "Smooth rainbow gradient scrolling vertically down the board.",
    icon: GradientRounded,
    colors: "none",
    supportsSpeed: true,
    supportsDirection: false,
    supported: true,
  },
  {
    id: "fire",
    name: "Fire",
    description: "Warm animated glow rising across the keyboard.",
    icon: LightModeRounded,
    colors: "none",
    supportsSpeed: true,
    supportsDirection: false,
    supported: false,
  },
  {
    id: "wheel",
    name: "Wheel",
    description: "Circular spectrum motion around the board.",
    icon: AccountTreeRounded,
    colors: "none",
    supportsSpeed: true,
    supportsDirection: true,
    supported: false,
  },
  {
    id: "audio",
    name: "Audio Meter",
    description: "Reactive bars driven by system audio.",
    icon: GraphicEqRounded,
    colors: "multi",
    supportsSpeed: false,
    supportsDirection: false,
    supported: false,
  },
  {
    id: "ambient",
    name: "Ambient Awareness",
    description: "Sample screen color and mirror it to the keyboard.",
    icon: PaletteRounded,
    colors: "multi",
    supportsSpeed: false,
    supportsDirection: false,
    supported: false,
  },
  {
    id: "direct",
    name: "Direct / Custom Matrix",
    description: "Paint individual keys and underglow LEDs.",
    icon: ColorLensRounded,
    colors: "multi",
    supportsSpeed: false,
    supportsDirection: false,
    supported: true,
  },
];

const keyRows: KeySpec[][] = [
  [
    { label: "Esc" },
    { label: "F1" },
    { label: "F2" },
    { label: "F3" },
    { label: "F4" },
    { label: "F5" },
    { label: "F6" },
    { label: "F7" },
    { label: "F8" },
    { label: "F9" },
    { label: "F10" },
    { label: "F11" },
    { label: "F12" },
    { label: "Del" },
  ],
  [
    { label: "`" },
    { label: "1" },
    { label: "2" },
    { label: "3" },
    { label: "4" },
    { label: "5" },
    { label: "6" },
    { label: "7" },
    { label: "8" },
    { label: "9" },
    { label: "0" },
    { label: "-" },
    { label: "=" },
    { label: "Back", width: 1.7 },
    { label: "Ins" },
  ],
  [
    { label: "Tab", width: 1.5 },
    { label: "Q" },
    { label: "W" },
    { label: "E" },
    { label: "R" },
    { label: "T" },
    { label: "Y" },
    { label: "U" },
    { label: "I" },
    { label: "O" },
    { label: "P" },
    { label: "[" },
    { label: "]" },
    { label: "\\", width: 1.35 },
    { label: "PgUp" },
  ],
  [
    { label: "Caps", width: 1.75 },
    { label: "A" },
    { label: "S" },
    { label: "D" },
    { label: "F" },
    { label: "G" },
    { label: "H" },
    { label: "J" },
    { label: "K" },
    { label: "L" },
    { label: ";" },
    { label: "'" },
    { label: "Enter", width: 1.8 },
    { label: "PgDn" },
  ],
  [
    { label: "Shift", width: 2.25 },
    { label: "Z" },
    { label: "X" },
    { label: "C" },
    { label: "V" },
    { label: "B" },
    { label: "N" },
    { label: "M" },
    { label: "," },
    { label: "." },
    { label: "/" },
    { label: "Shift", width: 1.85 },
    { label: "Up" },
  ],
  [
    { label: "Ctrl", width: 1.3 },
    { label: "Win", width: 1.2 },
    { label: "Alt", width: 1.2 },
    { label: "Space", width: 5.6 },
    { label: "Alt", width: 1.2 },
    { label: "Fn", width: 1.2 },
    { label: "Ctrl", width: 1.2 },
    { label: "Left" },
    { label: "Down" },
    { label: "Right" },
  ],
];

const colorPresets = ["#44ff88", "#00d5ff", "#ff375f", "#ffd166", "#a78bfa", "#ffffff"];

const accentPresets = [
  { label: "Cyan", color: "#00d5ff" },
  { label: "Rose", color: "#ff375f" },
  { label: "Amber", color: "#ffd166" },
  { label: "Violet", color: "#a78bfa" },
  { label: "Ice", color: "#f8fafc" },
  { label: "Razer", color: "#44ff88" },
];

const defaultProfiles: Profile[] = [
  {
    id: "daily",
    name: "Allie Daily",
    effectId: "static",
    brightness: 72,
    primaryColor: "#00d5ff",
    secondaryColor: "#a78bfa",
    lightbarLinked: true,
  },
  {
    id: "night",
    name: "Night Desk",
    effectId: "breathing",
    brightness: 28,
    primaryColor: "#a78bfa",
    secondaryColor: "#ff375f",
    lightbarLinked: true,
  },
  {
    id: "focus",
    name: "Focus Wave",
    effectId: "wave",
    brightness: 55,
    primaryColor: "#00d5ff",
    secondaryColor: "#ffd166",
    lightbarLinked: false,
    speed: 56,
  },
  {
    id: "rainbow",
    name: "Allie's Rainbow",
    effectId: "spectrum",
    brightness: 100,
    primaryColor: "#ff375f",
    secondaryColor: "#ffd166",
    lightbarLinked: true,
  },
];

const lightbarSegments: LightbarSegment[] = [
  { id: "L0", label: "L0", ledName: "Left Underglow 0", side: "left" },
  { id: "L1", label: "L1", ledName: "Left Underglow 1", side: "left" },
  { id: "L2", label: "L2", ledName: "Left Underglow 2", side: "left" },
  { id: "L3", label: "L3", ledName: "Left Underglow 3", side: "left" },
  { id: "L4", label: "L4", ledName: "Left Underglow 4", side: "left" },
  { id: "L5", label: "L5", ledName: "Left Underglow 5", side: "left" },
  { id: "L6", label: "L6", ledName: "Left Underglow 6", side: "left" },
  { id: "L7", label: "L7", ledName: "Left Underglow 7", side: "left" },
  { id: "L8", label: "L8", ledName: "Left Underglow 8", side: "left" },
  { id: "R0", label: "R0", ledName: "Right Underglow 0", side: "right" },
  { id: "R1", label: "R1", ledName: "Right Underglow 1", side: "right" },
  { id: "R2", label: "R2", ledName: "Right Underglow 2", side: "right" },
  { id: "R3", label: "R3", ledName: "Right Underglow 3", side: "right" },
  { id: "R4", label: "R4", ledName: "Right Underglow 4", side: "right" },
  { id: "R5", label: "R5", ledName: "Right Underglow 5", side: "right" },
  { id: "R6", label: "R6", ledName: "Right Underglow 6", side: "right" },
  { id: "R7", label: "R7", ledName: "Right Underglow 7", side: "right" },
  { id: "R8", label: "R8", ledName: "Right Underglow 8", side: "right" },
];

function readableAccentText(color: string) {
  const hex = color.replace("#", "");
  const red = Number.parseInt(hex.slice(0, 2), 16);
  const green = Number.parseInt(hex.slice(2, 4), 16);
  const blue = Number.parseInt(hex.slice(4, 6), 16);
  const luminance = (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255;

  return luminance > 0.62 ? "#050607" : "#ffffff";
}

function createAppTheme(accentColor: string) {
  return createTheme({
    palette: {
      mode: "dark",
      primary: {
        main: accentColor,
        dark: accentColor,
        light: accentColor,
        contrastText: readableAccentText(accentColor),
      },
      secondary: {
        main: "#a78bfa",
      },
      background: {
        default: "#050607",
        paper: "#101316",
      },
      success: {
        main: accentColor,
      },
      warning: {
        main: "#ffd166",
      },
    },
    shape: {
      borderRadius: 8,
    },
    typography: {
      fontFamily:
        'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      h4: {
        fontWeight: 760,
        letterSpacing: 0,
      },
      h6: {
        fontWeight: 720,
        letterSpacing: 0,
      },
      button: {
        fontWeight: 700,
        textTransform: "none",
        letterSpacing: 0,
      },
    },
    components: {
      MuiCard: {
        styleOverrides: {
          root: {
            backgroundImage: "none",
            border: "1px solid rgba(255,255,255,0.08)",
          },
        },
      },
      MuiButton: {
        styleOverrides: {
          root: {
            borderRadius: 8,
          },
        },
      },
    },
  });
}

async function apiJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  const contentType = response.headers.get("content-type") ?? "";

  if (contentType.includes("application/json") && text) {
    return JSON.parse(text) as T;
  }

  if (text) {
    throw new Error(text.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim());
  }

  throw new Error(`Request failed with HTTP ${response.status}`);
}

function effectPreviewColor(effectId: EffectId, primaryColor: string, secondaryColor: string) {
  if (effectId === "off") {
    return "#15191e";
  }

  if (effectId === "spectrum" || effectId === "wave" || effectId === "wheel") {
    return primaryColor;
  }

  if (effectId === "fire") {
    return "#ff7a18";
  }

  if (effectId === "direct" || effectId === "audio" || effectId === "ambient") {
    return primaryColor;
  }

  if (effectId === "breathing" || effectId === "starlight") {
    return secondaryColor;
  }

  return primaryColor;
}

function safeEffectId(effectId: EffectId | null): EffectId {
  const effect = effects.find((candidate) => candidate.id === effectId);
  return effect?.supported ? effect.id : "static";
}

function safeBrightness(value: number) {
  return Math.max(minimumSafeBrightness, Math.min(100, Number.isFinite(value) ? Math.round(value) : 72));
}

function safeColor(value: string) {
  return value.toLowerCase() === "#000000" ? fallbackSafeColor : value;
}

function ColorSwatch({
  color,
  selected,
  label,
  onClick,
}: {
  color: string;
  selected?: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <Tooltip title={label}>
      <IconButton
        aria-label={label}
        onClick={onClick}
        sx={{
          width: 34,
          height: 34,
          border: selected ? "2px solid #fff" : "1px solid rgba(255,255,255,0.2)",
          bgcolor: color,
          color: readableAccentText(color),
          "&:hover": { bgcolor: color, filter: "brightness(1.1)" },
        }}
      />
    </Tooltip>
  );
}

function KeyboardPreview({
  effectId,
  primaryColor,
  secondaryColor,
  lightbarLinked,
  lightbarSide,
}: {
  effectId: EffectId;
  primaryColor: string;
  secondaryColor: string;
  lightbarLinked: boolean;
  lightbarSide: "both" | "left" | "right";
}) {
  const glow = effectPreviewColor(effectId, primaryColor, secondaryColor);
  const keyBackground =
    effectId === "direct"
      ? primaryColor
      : glow;

  return (
    <Card
      sx={{
        overflow: "hidden",
        bgcolor: "#0a0d10",
      }}
    >
      <CardContent sx={{ p: { xs: 2, md: 3 } }}>
        <Stack
          direction={{ xs: "column", sm: "row" }}
          justifyContent="space-between"
          alignItems={{ xs: "flex-start", sm: "center" }}
          gap={1.5}
          mb={2}
        >
          <Box>
            <Typography variant="h6">BlackWidow V4 Pro 75%</Typography>
            <Typography variant="body2" color="text.secondary">
              Matrix preview with edge lightbar segments
            </Typography>
          </Box>
          <Stack direction="row" gap={1} flexWrap="wrap">
            <Chip
              size="small"
              label="HyperSpeed"
              sx={{
                bgcolor: "primary.main",
                color: "primary.contrastText",
                fontWeight: 700,
              }}
            />
            <Chip size="small" label="1532:02B4" />
            <Chip size="small" label="Mock state" />
          </Stack>
        </Stack>

        <Box
          sx={{
            borderRadius: 2,
            p: { xs: 1, sm: 1.5, md: 2 },
            bgcolor: "#050607",
            border: "1px solid rgba(255,255,255,0.08)",
            overflow: "hidden",
          }}
        >
          <Box
            sx={{
              width: "100%",
              maxWidth: 820,
              mx: "auto",
              "--key-unit": "clamp(18px, 4.2vw, 38px)",
              "--key-height": "clamp(25px, 4.9vw, 39px)",
              "--key-gap": "clamp(3px, 0.72vw, 6px)",
              "--key-radius": "clamp(5px, 0.8vw, 7px)",
              "--key-font": "clamp(7px, 1.35vw, 12px)",
              "--key-font-small": "clamp(6px, 1.15vw, 10px)",
              "--lightbar-height": "clamp(6px, 1.25vw, 10px)",
            }}
          >
            <Stack direction="row" gap="var(--key-gap)" mb="calc(var(--key-gap) * 1.5)">
              {lightbarSegments.filter((segment) => segment.side === "left").map((segment) => (
                <Box
                  key={segment.id}
                  sx={{
                    height: "var(--lightbar-height)",
                    flex: 1,
                    borderRadius: 1,
                    bgcolor:
                      lightbarSide === "right" ? "rgba(255,255,255,0.08)" : lightbarLinked ? primaryColor : secondaryColor,
                    boxShadow:
                      lightbarSide === "right"
                        ? "none"
                        : `0 0 18px ${lightbarLinked ? primaryColor : secondaryColor}`,
                  }}
                />
              ))}
              {lightbarSegments.filter((segment) => segment.side === "right").map((segment) => (
                <Box
                  key={segment.id}
                  sx={{
                    height: 10,
                    flex: 1,
                    borderRadius: 1,
                    bgcolor:
                      lightbarSide === "left" ? "rgba(255,255,255,0.08)" : lightbarLinked ? primaryColor : secondaryColor,
                    boxShadow:
                      lightbarSide === "left"
                        ? "none"
                        : `0 0 18px ${lightbarLinked ? primaryColor : secondaryColor}`,
                  }}
                />
              ))}
            </Stack>

            <Stack gap="var(--key-gap)">
              {keyRows.map((row, rowIndex) => (
                <Stack
                  key={rowIndex}
                  direction="row"
                  gap="var(--key-gap)"
                  justifyContent="center"
                  sx={{ minWidth: 0 }}
                >
                  {row.map((key, keyIndex) => (
                    <Box
                      key={`${key.label}-${keyIndex}-${rowIndex}`}
                      sx={{
                        width: `calc(var(--key-unit) * ${key.width ?? 1})`,
                        height: "var(--key-height)",
                        minWidth: 0,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        borderRadius: "var(--key-radius)",
                        border: "1px solid rgba(255,255,255,0.16)",
                        color: effectId === "off" ? "rgba(255,255,255,0.35)" : "#f6fff9",
                        bgcolor: "rgba(255,255,255,0.06)",
                        background: keyIndex % 5 === 0 && effectId === "direct" ? secondaryColor : keyBackground,
                        boxShadow:
                          effectId === "off"
                            ? "inset 0 0 0 1px rgba(255,255,255,0.03)"
                            : `0 0 18px ${primaryColor}33, inset 0 1px 0 rgba(255,255,255,0.2)`,
                        fontSize: key.label.length > 4 ? "var(--key-font-small)" : "var(--key-font)",
                        fontWeight: 700,
                        lineHeight: 1,
                        overflow: "hidden",
                        whiteSpace: "nowrap",
                        textOverflow: "clip",
                      }}
                    >
                      {key.label}
                    </Box>
                  ))}
                </Stack>
              ))}
            </Stack>
          </Box>
        </Box>
      </CardContent>
    </Card>
  );
}

function EffectCatalog({
  selected,
  onSelect,
}: {
  selected: EffectId;
  onSelect: (effect: EffectId) => void;
}) {
  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))", xl: "repeat(3, minmax(0, 1fr))" },
        gap: 1.5,
      }}
    >
      {effects.map((effect) => {
        const Icon = effect.icon;
        const isSelected = selected === effect.id;

        return (
          <Card
            key={effect.id}
            component="button"
            disabled={!effect.supported}
            onClick={() => {
              if (effect.supported) {
                onSelect(effect.id);
              }
            }}
            sx={{
              p: 0,
              textAlign: "left",
              cursor: effect.supported ? "pointer" : "not-allowed",
              borderColor: isSelected ? "primary.main" : "rgba(255,255,255,0.08)",
              bgcolor: isSelected ? (theme) => alpha(theme.palette.primary.main, 0.14) : effect.supported ? "#101316" : "rgba(255,255,255,0.035)",
              color: "text.primary",
              minHeight: 132,
              opacity: effect.supported ? 1 : 0.62,
              "&:hover": {
                borderColor: effect.supported ? "primary.main" : "rgba(255,255,255,0.08)",
                bgcolor: effect.supported ? (theme) => alpha(theme.palette.primary.main, 0.1) : "rgba(255,255,255,0.035)",
              },
            }}
          >
            <CardContent>
              <Stack direction="row" gap={1.5} alignItems="flex-start">
                <Avatar
                  sx={{
                    width: 42,
                    height: 42,
                    bgcolor: isSelected ? "primary.main" : "rgba(255,255,255,0.08)",
                    color: isSelected ? "primary.contrastText" : "primary.light",
                  }}
                >
                  <Icon fontSize="small" />
                </Avatar>
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap">
                    <Typography variant="subtitle1" fontWeight={760}>
                      {effect.name}
                    </Typography>
                    {!effect.supported && <Chip size="small" color="warning" label="Prototype" />}
                  </Stack>
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                    {effect.description}
                  </Typography>
                </Box>
              </Stack>
            </CardContent>
          </Card>
        );
      })}
    </Box>
  );
}

function Inspector({
  selectedEffect,
  primaryColor,
  secondaryColor,
  brightness,
  speed,
  direction,
  lightbarLinked,
  lightbarSide,
  onPrimaryColor,
  onSecondaryColor,
  onBrightness,
  onSpeed,
  onDirection,
  onLightbarLinked,
  onLightbarSide,
  onApply,
  onSave,
  isApplying,
}: {
  selectedEffect: Effect;
  primaryColor: string;
  secondaryColor: string;
  brightness: number;
  speed: number;
  direction: "left" | "right";
  lightbarLinked: boolean;
  lightbarSide: "both" | "left" | "right";
  onPrimaryColor: (value: string) => void;
  onSecondaryColor: (value: string) => void;
  onBrightness: (value: number) => void;
  onSpeed: (value: number) => void;
  onDirection: (value: "left" | "right") => void;
  onLightbarLinked: (value: boolean) => void;
  onLightbarSide: (value: "both" | "left" | "right") => void;
  onApply: () => void;
  onSave: () => void;
  isApplying: boolean;
}) {
  return (
    <Stack gap={2}>
      <Card>
        <CardContent>
          <Stack direction="row" justifyContent="space-between" alignItems="center" gap={2}>
            <Box>
              <Typography variant="h6">{selectedEffect.name}</Typography>
              <Typography variant="body2" color="text.secondary">
                {selectedEffect.supported ? "Available on current OpenRGB lighting path" : "Prototype-only until protocol support exists"}
              </Typography>
            </Box>
            {selectedEffect.supported ? (
              <Chip
                icon={<CheckRounded />}
                label="Ready"
                sx={{
                  bgcolor: "primary.main",
                  color: "primary.contrastText",
                  fontWeight: 700,
                  "& .MuiChip-icon": { color: "primary.contrastText" },
                }}
              />
            ) : (
              <Chip color="warning" label="Mock" />
            )}
          </Stack>
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Stack gap={2.25}>
            <Stack direction="row" alignItems="center" gap={1}>
              <TuneRounded color="primary" />
              <Typography variant="subtitle1" fontWeight={760}>
                Effect Controls
              </Typography>
            </Stack>

            {selectedEffect.colors !== "none" && (
              <Stack gap={1.5}>
                <Typography variant="body2" color="text.secondary">
                  Primary color
                </Typography>
                <Stack direction="row" gap={1} flexWrap="wrap">
                  {colorPresets.map((color) => (
                    <ColorSwatch
                      key={color}
                      color={color}
                      selected={primaryColor === color}
                      label={`Set primary color ${color}`}
                      onClick={() => onPrimaryColor(color)}
                    />
                  ))}
                </Stack>
                <Box
                  component="input"
                  aria-label="Custom primary color"
                  type="color"
                  value={primaryColor}
                  onChange={(event) => onPrimaryColor(event.target.value)}
                  sx={{
                    width: "100%",
                    height: 44,
                    border: "1px solid rgba(255,255,255,0.16)",
                    borderRadius: 1,
                    bgcolor: "transparent",
                    p: 0.5,
                  }}
                />
              </Stack>
            )}

            {(selectedEffect.colors === "dual" || selectedEffect.colors === "multi") && (
              <Stack gap={1.5}>
                <Typography variant="body2" color="text.secondary">
                  Secondary color
                </Typography>
                <Box
                  component="input"
                  aria-label="Custom secondary color"
                  type="color"
                  value={secondaryColor}
                  onChange={(event) => onSecondaryColor(event.target.value)}
                  sx={{
                    width: "100%",
                    height: 44,
                    border: "1px solid rgba(255,255,255,0.16)",
                    borderRadius: 1,
                    bgcolor: "transparent",
                    p: 0.5,
                  }}
                />
              </Stack>
            )}

            <Box>
              <Stack direction="row" justifyContent="space-between">
                <Typography variant="body2" color="text.secondary">
                  Brightness
                </Typography>
                <Typography variant="body2" fontWeight={700}>
                  {brightness}%
                </Typography>
              </Stack>
              <Slider
                aria-label="Brightness"
                value={brightness}
                min={minimumSafeBrightness}
                max={100}
                onChange={(_, value) => onBrightness(safeBrightness(value as number))}
              />
            </Box>

            {selectedEffect.supportsSpeed && (
              <Box>
                <Stack direction="row" justifyContent="space-between">
                  <Typography variant="body2" color="text.secondary">
                    Speed
                  </Typography>
                  <Typography variant="body2" fontWeight={700}>
                    {speed}%
                  </Typography>
                </Stack>
                <Slider
                  aria-label="Speed"
                  value={speed}
                  min={0}
                  max={100}
                  onChange={(_, value) => onSpeed(value as number)}
                />
              </Box>
            )}

            {selectedEffect.supportsDirection && (
              <ToggleButtonGroup
                exclusive
                fullWidth
                value={direction}
                aria-label="Wave direction"
                onChange={(_, value) => value && onDirection(value)}
              >
                <ToggleButton value="left" aria-label="Move left">
                  <ChevronLeftRounded />
                </ToggleButton>
                <ToggleButton value="right" aria-label="Move right">
                  <ChevronRightRounded />
                </ToggleButton>
              </ToggleButtonGroup>
            )}
          </Stack>
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Stack gap={2}>
            <Stack direction="row" alignItems="center" gap={1}>
              <LayersRounded color="primary" />
              <Typography variant="subtitle1" fontWeight={760}>
                Lightbar
              </Typography>
            </Stack>
            <FormControlLabel
              control={
                <Switch
                  checked={lightbarLinked}
                  onChange={(event) => onLightbarLinked(event.target.checked)}
                />
              }
              label="Sync with keyboard"
            />
            <FormControl fullWidth size="small">
              <InputLabel id="lightbar-side-label">Active side</InputLabel>
              <Select
                labelId="lightbar-side-label"
                label="Active side"
                value={lightbarSide}
                onChange={(event) => onLightbarSide(event.target.value as "both" | "left" | "right")}
              >
                <MenuItem value="both">Both sides</MenuItem>
                <MenuItem value="left">Left only</MenuItem>
                <MenuItem value="right">Right only</MenuItem>
              </Select>
            </FormControl>
          </Stack>
        </CardContent>
      </Card>

      <Stack direction={{ xs: "column", sm: "row", lg: "column" }} gap={1}>
        <Button fullWidth variant="contained" startIcon={<BoltRounded />} onClick={onApply} disabled={isApplying}>
          {isApplying ? "Applying..." : "Apply Lighting"}
        </Button>
        <Button fullWidth variant="outlined" startIcon={<SaveRounded />} onClick={onSave}>
          Save Profile
        </Button>
      </Stack>
    </Stack>
  );
}

function DetailTile({ label, value, icon: Icon }: { label: string; value: string; icon: SvgIconComponent }) {
  return (
    <Box
      sx={{
        p: 2,
        borderRadius: 1,
        bgcolor: "rgba(255,255,255,0.04)",
        border: "1px solid rgba(255,255,255,0.08)",
      }}
    >
      <Stack direction="row" alignItems="center" gap={1} mb={1}>
        <Icon color="primary" fontSize="small" />
        <Typography variant="caption" color="text.secondary">
          {label}
        </Typography>
      </Stack>
      <Typography variant="body2" fontWeight={760}>
        {value}
      </Typography>
    </Box>
  );
}

function BatteryStatusCard({ battery }: { battery: ApiBatteryStatus | null }) {
  const hasLevel = typeof battery?.level === "number";
  const level = hasLevel ? Math.max(0, Math.min(100, Math.round(battery.level ?? 0))) : 0;
  const status = battery?.status ?? "Unknown";
  const health = battery?.health ?? "Unknown";
  const source = battery?.source ?? "Not checked";
  const detail = battery?.detail ?? "Refresh devices to check battery telemetry.";
  const Icon = hasLevel ? BatteryChargingFullRounded : BatteryUnknownRounded;

  return (
    <Card sx={{ bgcolor: "rgba(255,255,255,0.045)" }}>
      <CardContent sx={{ p: 2 }}>
        <Stack gap={1.5}>
          <Stack direction="row" justifyContent="space-between" alignItems="center" gap={1.5}>
            <Stack direction="row" alignItems="center" gap={1}>
              <Avatar sx={{ width: 34, height: 34, bgcolor: "primary.main", color: "primary.contrastText" }}>
                <Icon fontSize="small" />
              </Avatar>
              <Box>
                <Typography variant="body2" color="text.secondary">
                  Battery Level
                </Typography>
                <Typography variant="h5" lineHeight={1.15}>
                  {hasLevel ? `${level}%` : "Unavailable"}
                </Typography>
              </Box>
            </Stack>
            <Chip size="small" label={source} color={hasLevel ? "primary" : "default"} />
          </Stack>

          <LinearProgress
            variant="determinate"
            value={hasLevel ? level : 0}
            sx={{
              height: 8,
              borderRadius: 1,
              bgcolor: "rgba(255,255,255,0.08)",
            }}
          />

          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))" }, gap: 1 }}>
            <Stack sx={{ p: 1.25, borderRadius: 1, bgcolor: "rgba(255,255,255,0.04)" }}>
              <Typography variant="caption" color="text.secondary">
                Health
              </Typography>
              <Stack direction="row" alignItems="center" gap={0.75}>
                <HealthAndSafetyRounded fontSize="small" color={hasLevel ? "primary" : "disabled"} />
                <Typography fontWeight={760}>{health}</Typography>
              </Stack>
            </Stack>
            <Stack sx={{ p: 1.25, borderRadius: 1, bgcolor: "rgba(255,255,255,0.04)" }}>
              <Typography variant="caption" color="text.secondary">
                Charge State
              </Typography>
              <Typography fontWeight={760}>{status}</Typography>
            </Stack>
          </Box>

          <Typography variant="body2" color="text.secondary">
            {detail}
          </Typography>
        </Stack>
      </CardContent>
    </Card>
  );
}

function SectionCard({
  title,
  description,
  icon: Icon,
  children,
}: {
  title: string;
  description: string;
  icon: SvgIconComponent;
  children: ReactNode;
}) {
  return (
    <Card>
      <CardContent>
        <Stack direction="row" alignItems="flex-start" gap={1.25} mb={2}>
          <Avatar sx={{ bgcolor: "primary.main", color: "primary.contrastText" }}>
            <Icon fontSize="small" />
          </Avatar>
          <Box>
            <Typography variant="h6">{title}</Typography>
            <Typography variant="body2" color="text.secondary">
              {description}
            </Typography>
          </Box>
        </Stack>
        {children}
      </CardContent>
    </Card>
  );
}

function DashboardPanel({
  children,
  connection,
}: {
  children: ReactNode;
  connection: "wireless" | "wired";
}) {
  return (
    <Stack gap={2.5}>
      {children}
      <Card>
        <CardContent>
          <Stack direction="row" alignItems="center" gap={1} mb={2}>
            <SpeedRounded color="primary" />
            <Typography variant="h6">Device Notes</Typography>
          </Stack>
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: { xs: "1fr", md: "repeat(3, minmax(0, 1fr))" },
              gap: 1.5,
            }}
          >
            <DetailTile
              icon={connection === "wireless" ? WifiRounded : UsbRounded}
              label="Transport"
              value={connection === "wireless" ? "HyperSpeed HID path" : "USB HID path"}
            />
            <DetailTile icon={LayersRounded} label="Lighting zones" value="Keyboard matrix, left underglow, right underglow" />
            <DetailTile icon={OfflineBoltRounded} label="Not included" value="OLED image/GIF upload, macros, firmware, key remapping" />
          </Box>
        </CardContent>
      </Card>
    </Stack>
  );
}

function MatrixPanel({
  preview,
  primaryColor,
  secondaryColor,
  onPrimaryColor,
  onSecondaryColor,
  onSelectEffect,
  onToast,
}: {
  preview: ReactNode;
  primaryColor: string;
  secondaryColor: string;
  onPrimaryColor: (value: string) => void;
  onSecondaryColor: (value: string) => void;
  onSelectEffect: (effect: EffectId) => void;
  onToast: (message: string) => void;
}) {
  const zones = ["All keys", "WASD", "Function row", "Arrows", "Underglow"];

  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: { xs: "1fr", xl: "minmax(0, 1fr) 360px" },
        gap: 2.5,
        alignItems: "start",
      }}
    >
      <Stack gap={2.5}>{preview}</Stack>
      <Stack gap={2}>
        <SectionCard title="Paint Tools" description="Mock direct-matrix editing controls." icon={ColorLensRounded}>
          <Stack gap={2}>
            <ToggleButtonGroup fullWidth exclusive value="brush" aria-label="Paint tool">
              <ToggleButton value="brush">Brush</ToggleButton>
              <ToggleButton value="fill">Fill</ToggleButton>
              <ToggleButton value="erase">Erase</ToggleButton>
            </ToggleButtonGroup>
            <Stack direction="row" gap={1} flexWrap="wrap">
              {colorPresets.map((color) => (
                <ColorSwatch
                  key={color}
                  color={color}
                  selected={primaryColor === color}
                  label={`Set brush color ${color}`}
                  onClick={() => onPrimaryColor(color)}
                />
              ))}
            </Stack>
            <Stack direction="row" gap={1}>
              <Box
                component="input"
                aria-label="Matrix primary paint color"
                type="color"
                value={primaryColor}
                onChange={(event) => onPrimaryColor(event.target.value)}
                sx={{ width: "100%", height: 42, bgcolor: "transparent", border: "1px solid rgba(255,255,255,0.16)", borderRadius: 1 }}
              />
              <Box
                component="input"
                aria-label="Matrix secondary paint color"
                type="color"
                value={secondaryColor}
                onChange={(event) => onSecondaryColor(event.target.value)}
                sx={{ width: "100%", height: 42, bgcolor: "transparent", border: "1px solid rgba(255,255,255,0.16)", borderRadius: 1 }}
              />
            </Stack>
            <Button
              variant="contained"
              startIcon={<ColorLensRounded />}
              onClick={() => {
                onSelectEffect("direct");
                onToast("Direct matrix editor applied to mock preview");
              }}
            >
              Use Direct Mode
            </Button>
          </Stack>
        </SectionCard>

        <SectionCard title="Selection Sets" description="Fast mock regions for painting." icon={KeyboardRounded}>
          <Stack direction="row" gap={1} flexWrap="wrap">
            {zones.map((zone) => (
              <Chip key={zone} label={zone} onClick={() => onToast(`${zone} selected`)} />
            ))}
          </Stack>
        </SectionCard>
      </Stack>
    </Box>
  );
}

function LightbarPanel({
  primaryColor,
  lightbarLinked,
  lightbarSide,
  onPrimaryColor,
  onLightbarLinked,
  onLightbarSide,
  onLightbarColors,
}: {
  primaryColor: string;
  lightbarLinked: boolean;
  lightbarSide: "both" | "left" | "right";
  onPrimaryColor: (value: string) => void;
  onLightbarLinked: (value: boolean) => void;
  onLightbarSide: (value: "both" | "left" | "right") => void;
  onLightbarColors: (colors: Record<string, string>) => void;
}) {
  const [selectedSegments, setSelectedSegments] = useState<string[]>([]);
  const [lastSelectedSegment, setLastSelectedSegment] = useState<string | null>(null);
  const selectedSet = useMemo(() => new Set(selectedSegments), [selectedSegments]);
  const selectedCount = selectedSegments.length;
  const selectedSegmentSpecs = useMemo(
    () => lightbarSegments.filter((segment) => selectedSet.has(segment.id)),
    [selectedSet],
  );
  const selectedLightbarColors = useMemo(() => {
    const next: Record<string, string> = {};
    selectedSegmentSpecs.forEach((segment) => {
      next[segment.ledName] = primaryColor;
    });
    return next;
  }, [primaryColor, selectedSegmentSpecs]);
  const segmentColor = (segment: LightbarSegment) => {
    if (selectedSet.has(segment.id)) {
      return primaryColor;
    }

    return "rgba(255,255,255,0.08)";
  };

  const selectSegments = (segments: string[]) => {
    setSelectedSegments(segments);
    setLastSelectedSegment(segments.at(-1) ?? null);
  };

  const selectSide = (side: "left" | "right" | "both") => {
    const next =
      side === "both"
        ? lightbarSegments.map((segment) => segment.id)
        : lightbarSegments.filter((segment) => segment.side === side).map((segment) => segment.id);
    selectSegments(next);
    onLightbarSide(side);
  };

  const toggleSegment = (segment: string, shiftKey: boolean) => {
    if (shiftKey && lastSelectedSegment) {
      const segmentIds = lightbarSegments.map((candidate) => candidate.id);
      const start = segmentIds.indexOf(lastSelectedSegment);
      const end = segmentIds.indexOf(segment);
      const [from, to] = start < end ? [start, end] : [end, start];
      const range = segmentIds.slice(from, to + 1);
      setSelectedSegments((current) => [...new Set([...current, ...range])]);
      setLastSelectedSegment(segment);
      return;
    }

    setSelectedSegments((current) =>
      current.includes(segment) ? current.filter((candidate) => candidate !== segment) : [...current, segment],
    );
    setLastSelectedSegment(segment);
  };

  useEffect(() => {
    onLightbarColors(selectedLightbarColors);
  }, [onLightbarColors, selectedLightbarColors]);

  return (
    <Stack gap={2.5}>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 1fr) 340px" },
          gap: 2.5,
        }}
      >
        <SectionCard title="Lightbar Segments" description="Select individual LEDs, ranges, or sides without selecting the full keyboard." icon={LayersRounded}>
          <Stack gap={1.5}>
            <Stack direction="row" gap={1} flexWrap="wrap">
              <Button size="small" variant="outlined" onClick={() => selectSide("left")}>
                Left
              </Button>
              <Button size="small" variant="outlined" onClick={() => selectSide("right")}>
                Right
              </Button>
              <Button size="small" variant="outlined" onClick={() => selectSide("both")}>
                All Lightbar
              </Button>
              <Button size="small" variant="outlined" onClick={() => selectSegments([])} disabled={selectedCount === 0}>
                Clear
              </Button>
            </Stack>

            <Box
              sx={{
                display: "grid",
                gridTemplateColumns: { xs: "repeat(4, minmax(0, 1fr))", sm: "repeat(8, minmax(0, 1fr))" },
                gap: 1,
              }}
            >
              {lightbarSegments.map((segment) => {
                const isSelected = selectedSet.has(segment.id);
                const color = segmentColor(segment);

                return (
                  <Button
                    key={segment.id}
                    variant="outlined"
                    onClick={(event) => toggleSegment(segment.id, event.shiftKey)}
                    sx={{
                      position: "relative",
                      overflow: "hidden",
                      minWidth: 0,
                      height: 44,
                      bgcolor: isSelected ? "rgba(255,255,255,0.09)" : "rgba(255,255,255,0.035)",
                      color: "text.primary",
                      borderColor: isSelected ? "primary.main" : "rgba(255,255,255,0.18)",
                      boxShadow: isSelected ? (theme) => `0 0 0 1px ${alpha(theme.palette.primary.main, 0.35)}` : "none",
                      "&:hover": {
                        bgcolor: "rgba(255,255,255,0.08)",
                        borderColor: isSelected ? "primary.main" : "rgba(255,255,255,0.32)",
                      },
                      "&::after": {
                        content: '""',
                        position: "absolute",
                        left: 6,
                        right: 6,
                        bottom: 5,
                        height: 3,
                        borderRadius: 1,
                        bgcolor: isSelected ? color : "rgba(255,255,255,0.14)",
                      },
                    }}
                  >
                    {segment.label}
                  </Button>
                );
              })}
            </Box>

            <Typography variant="body2" color="text.secondary">
              {selectedCount > 0
                ? `${selectedCount} lightbar LED${selectedCount === 1 ? "" : "s"} selected`
                : "No lightbar LEDs selected"}
            </Typography>
          </Stack>
        </SectionCard>

        <SectionCard title="Lightbar Color" description="Selected lightbar LEDs use this color when you use Apply Lighting." icon={TuneRounded}>
          <Stack gap={2}>
            <FormControlLabel
              control={<Switch checked={lightbarLinked} onChange={(event) => onLightbarLinked(event.target.checked)} />}
              label="Sync with keyboard"
            />
            <FormControl fullWidth size="small">
              <InputLabel id="lightbar-panel-side-label">Active side</InputLabel>
              <Select
                labelId="lightbar-panel-side-label"
                label="Active side"
                value={lightbarSide}
                onChange={(event) => onLightbarSide(event.target.value as "both" | "left" | "right")}
              >
                <MenuItem value="both">Both sides</MenuItem>
                <MenuItem value="left">Left only</MenuItem>
                <MenuItem value="right">Right only</MenuItem>
              </Select>
            </FormControl>
            <Box
              component="input"
              aria-label="Lightbar color"
              type="color"
              value={primaryColor}
              onChange={(event) => onPrimaryColor(event.target.value)}
              sx={{ width: "100%", height: 44, bgcolor: "transparent", border: "1px solid rgba(255,255,255,0.16)", borderRadius: 1 }}
            />
            <Box
              sx={{
                height: 16,
                borderRadius: 1,
                border: "1px solid rgba(255,255,255,0.14)",
                bgcolor: selectedCount > 0 ? primaryColor : "rgba(255,255,255,0.08)",
              }}
            />
          </Stack>
        </SectionCard>
      </Box>
    </Stack>
  );
}

function ProfilesPanel({
  profiles,
  activeProfileId,
  onLoad,
  onSave,
  onSaveAsNew,
  onRename,
  onDuplicate,
  onDelete,
  onToast,
}: {
  profiles: Profile[];
  activeProfileId: string;
  onLoad: (profile: Profile) => void;
  onSave: () => void;
  onSaveAsNew: (name: string) => void;
  onRename: (id: string, name: string) => void;
  onDuplicate: () => void;
  onDelete: (id: string) => void;
  onToast: (message: string) => void;
}) {
  const [newName, setNewName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");

  const submitNew = () => {
    if (!newName.trim()) {
      return;
    }
    onSaveAsNew(newName);
    setNewName("");
  };

  const beginRename = (profile: Profile) => {
    setEditingId(profile.id);
    setEditingName(profile.name);
  };

  const commitRename = () => {
    if (editingId && editingName.trim()) {
      onRename(editingId, editingName);
    }
    setEditingId(null);
    setEditingName("");
  };

  const cancelRename = () => {
    setEditingId(null);
    setEditingName("");
  };

  return (
    <Stack gap={2.5}>
      <SectionCard title="Profiles" description="Saved lighting profiles, stored by the backend." icon={SaveRounded}>
        <Stack gap={1.5}>
          <Stack direction={{ xs: "column", sm: "row" }} gap={1} flexWrap="wrap">
            <Button variant="contained" startIcon={<SaveRounded />} onClick={onSave}>
              Save Current
            </Button>
            <Button variant="outlined" startIcon={<ContentCopyRounded />} onClick={onDuplicate}>
              Duplicate
            </Button>
            <Button variant="outlined" startIcon={<UploadRounded />} onClick={() => onToast("Import dialog mocked")}>
              Import
            </Button>
            <Button variant="outlined" startIcon={<DownloadRounded />} onClick={() => onToast("Export package mocked")}>
              Export
            </Button>
          </Stack>
          <Stack direction={{ xs: "column", sm: "row" }} gap={1} alignItems={{ sm: "center" }}>
            <TextField
              size="small"
              label="New profile name"
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  submitNew();
                }
              }}
              sx={{ flex: 1, maxWidth: { sm: 320 } }}
            />
            <Button
              variant="contained"
              startIcon={<SaveRounded />}
              onClick={submitNew}
              disabled={!newName.trim()}
            >
              Save as New
            </Button>
          </Stack>
        </Stack>
      </SectionCard>

      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(3, minmax(0, 1fr))" }, gap: 2 }}>
        {profiles.map((profile) => {
          const effect = effects.find((item) => item.id === profile.effectId);
          const active = profile.id === activeProfileId;
          const isEditing = editingId === profile.id;

          return (
            <Card
              key={profile.id}
              onClick={() => {
                if (!isEditing) {
                  onLoad(profile);
                }
              }}
              sx={{
                cursor: isEditing ? "default" : "pointer",
                borderColor: active ? "primary.main" : "rgba(255,255,255,0.08)",
                bgcolor: active ? (theme) => alpha(theme.palette.primary.main, 0.1) : "background.paper",
                transition: "border-color 120ms, background-color 120ms",
                "&:hover": {
                  borderColor: isEditing ? undefined : "primary.main",
                },
              }}
            >
              <CardContent>
                <Stack gap={1.5}>
                  <Stack direction="row" justifyContent="space-between" alignItems="center" gap={1}>
                    {isEditing ? (
                      <TextField
                        size="small"
                        autoFocus
                        fullWidth
                        value={editingName}
                        onClick={(event) => event.stopPropagation()}
                        onChange={(event) => setEditingName(event.target.value)}
                        onBlur={commitRename}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            commitRename();
                          } else if (event.key === "Escape") {
                            cancelRename();
                          }
                        }}
                      />
                    ) : (
                      <Typography
                        variant="h6"
                        sx={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                      >
                        {profile.name}
                      </Typography>
                    )}
                    <Stack direction="row" alignItems="center" gap={0.5} sx={{ flexShrink: 0 }}>
                      {active && !isEditing && <Chip size="small" label="Active" color="primary" />}
                      {isEditing ? (
                        <>
                          <Tooltip title="Save name">
                            <IconButton
                              aria-label={`Save name for ${profile.name}`}
                              size="small"
                              onMouseDown={(event) => event.preventDefault()}
                              onClick={(event) => {
                                event.stopPropagation();
                                commitRename();
                              }}
                            >
                              <CheckRounded fontSize="small" />
                            </IconButton>
                          </Tooltip>
                          <Tooltip title="Cancel">
                            <IconButton
                              aria-label="Cancel rename"
                              size="small"
                              onMouseDown={(event) => event.preventDefault()}
                              onClick={(event) => {
                                event.stopPropagation();
                                cancelRename();
                              }}
                            >
                              <CloseRounded fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        </>
                      ) : (
                        <Tooltip title="Rename profile">
                          <IconButton
                            aria-label={`Rename ${profile.name}`}
                            size="small"
                            onClick={(event) => {
                              event.stopPropagation();
                              beginRename(profile);
                            }}
                          >
                            <EditRounded fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      )}
                    </Stack>
                  </Stack>
                  <Typography variant="body2" color="text.secondary">
                    {effect?.name ?? "Unknown"} / {profile.brightness}% / {profile.lightbarLinked ? "Synced lightbar" : "Split lightbar"}
                  </Typography>
                  <Stack direction="row" gap={1}>
                    <Box sx={{ width: 28, height: 28, borderRadius: 1, bgcolor: profile.primaryColor }} />
                    <Box sx={{ width: 28, height: 28, borderRadius: 1, bgcolor: profile.secondaryColor }} />
                  </Stack>
                  <Stack direction="row" gap={1}>
                    <Button
                      fullWidth
                      variant={active ? "contained" : "outlined"}
                      onClick={(event) => {
                        event.stopPropagation();
                        onLoad(profile);
                      }}
                    >
                      {active ? "Loaded" : "Load"}
                    </Button>
                    <Tooltip title="Delete profile">
                      <IconButton
                        aria-label={`Delete ${profile.name}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          onDelete(profile.id);
                        }}
                        disabled={profiles.length <= 1}
                      >
                        <DeleteRounded />
                      </IconButton>
                    </Tooltip>
                  </Stack>
                </Stack>
              </CardContent>
            </Card>
          );
        })}
      </Box>
    </Stack>
  );
}

function DevicePanel({
  connection,
  accentColor,
  apiStatus,
  selectedDevice,
  batteryStatus,
  isLoadingDevices,
  onRefreshDevices,
  onToast,
}: {
  connection: "wireless" | "wired";
  accentColor: string;
  apiStatus: ApiStatus | null;
  selectedDevice: ApiDevice | null;
  batteryStatus: ApiBatteryStatus | null;
  isLoadingDevices: boolean;
  onRefreshDevices: () => void;
  onToast: (message: string) => void;
}) {
  return (
    <Stack gap={2.5}>
      <SectionCard title="Device" description="Live hardware, transport, and battery status." icon={DeviceHubRounded}>
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", xl: "minmax(0, 1.15fr) minmax(320px, 0.85fr)" }, gap: 1.5 }}>
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))" }, gap: 1.5 }}>
            <DetailTile icon={MemoryRounded} label="Device" value={selectedDevice?.name ?? "Razer BlackWidow V4 Pro 75%"} />
            <DetailTile icon={StorageRounded} label="VID:PID" value={connection === "wireless" ? "1532:02B4" : "1532:02B3"} />
            <DetailTile icon={connection === "wireless" ? WifiRounded : UsbRounded} label="Transport" value={connection === "wireless" ? "HyperSpeed Wireless" : "USB Wired"} />
            <DetailTile icon={PaletteRounded} label="UI Accent" value={accentColor.toUpperCase()} />
          </Box>
          <BatteryStatusCard battery={batteryStatus} />
        </Box>
      </SectionCard>

      <SectionCard title="OpenRGB Adapter" description="Live backend status for real keyboard control." icon={SettingsRounded}>
        <Stack gap={1.5}>
          {[
            ["Backend", apiStatus ? "Connected" : "Not connected"],
            ["OpenRGB CLI", apiStatus?.openRgbBin ?? "Unknown"],
            ["Elevation", apiStatus?.elevation ?? "Unknown"],
            ["Detected device", selectedDevice ? `${selectedDevice.name} at ${selectedDevice.location}` : "Not detected yet"],
            ["Light safety", `Off and pure black are blocked; minimum brightness is ${minimumSafeBrightness}%`],
            ["Unsupported", "OLED image/GIF upload, macro programming, firmware update"],
          ].map(([label, value]) => (
            <Stack
              key={label}
              direction={{ xs: "column", sm: "row" }}
              justifyContent="space-between"
              gap={1}
              sx={{ p: 1.5, borderRadius: 1, bgcolor: "rgba(255,255,255,0.04)" }}
            >
              <Typography fontWeight={760}>{label}</Typography>
              <Typography color="text.secondary">{value}</Typography>
            </Stack>
          ))}
          {selectedDevice && (
            <Stack direction="row" gap={1} flexWrap="wrap">
              {selectedDevice.modes.map((mode) => (
                <Chip key={mode} label={mode} size="small" />
              ))}
            </Stack>
          )}
          <Button
            variant="outlined"
            startIcon={<SettingsRounded />}
            onClick={() => {
              onRefreshDevices();
              onToast("Refreshing OpenRGB devices");
            }}
            disabled={isLoadingDevices}
          >
            {isLoadingDevices ? "Refreshing..." : "Refresh Devices"}
          </Button>
        </Stack>
      </SectionCard>
    </Stack>
  );
}

type ApiOledStatus = {
  available: boolean;
  ok?: boolean;
  bin?: string;
  selector?: string;
  selector_name?: string;
  error?: string;
  detail?: string;
};

// Labels reflect what each selector was observed to show on hardware
// (2026-10-11). Values map to razer-oled's selector bytes.
type SysInfo = {
  host: string;
  cpu: { usage: number | null; temp: number | null };
  gpu: { usage: number | null; temp: number | null };
  mem: { usedPct: number; usedGb: number; totalGb: number };
  load: number;
  uptime: string;
  updatedAt: string;
};

const OLED_W = 232;
const OLED_H = 64;

function renderStatsFrame(ctx: CanvasRenderingContext2D, info: SysInfo) {
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, OLED_W, OLED_H);
  ctx.textBaseline = "top";

  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 10px monospace";
  ctx.fillText("PC STATS", 3, 2);
  ctx.font = "10px monospace";
  ctx.fillText(info.host, OLED_W - 4 - info.host.length * 6, 2);

  const barX = 128;
  const barW = OLED_W - barX - 4;

  const row = (y: number, label: string, usage: number | null, temp: number | null) => {
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 11px monospace";
    ctx.fillText(label, 3, y + 1);
    ctx.font = "11px monospace";
    ctx.fillText(`${usage == null ? "--" : String(usage).padStart(3)}%`, 42, y);
    ctx.fillText(`${temp == null ? "--" : String(temp).padStart(2)}C`, 88, y);

    ctx.fillStyle = "#3a3a3a";
    ctx.fillRect(barX, y + 3, barW, 7);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(barX, y + 3, Math.round((barW * Math.max(0, Math.min(100, usage ?? 0))) / 100), 7);
  };

  row(15, "CPU", info.cpu.usage, info.cpu.temp);
  row(31, "GPU", info.gpu.usage, info.gpu.temp);
  row(47, "MEM", info.mem.usedPct, null);
}

function frameTo4bpp(ctx: CanvasRenderingContext2D): Uint8Array {
  const { data } = ctx.getImageData(0, 0, OLED_W, OLED_H);
  const out = new Uint8Array((OLED_W / 2) * OLED_H);
  for (let y = 0; y < OLED_H; y += 1) {
    for (let x = 0; x < OLED_W; x += 1) {
      const i = (y * OLED_W + x) * 4;
      let lum = Math.round((data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114) / 17);
      lum = Math.max(0, Math.min(15, lum));
      const idx = y * (OLED_W / 2) + (x >> 1);
      if ((x & 1) === 0) {
        out[idx] |= lum << 4;
      } else {
        out[idx] |= lum;
      }
    }
  }
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary);
}

const oledModeOptions: Array<{ value: string; label: string }> = [
  { value: "stats", label: "Gamer GIF" }, // 0x01
  { value: "image", label: "Razer screen" }, // 0x02
  { value: "0x03", label: "Keyboard stats" },
  { value: "0x04", label: "Opening animation" },
  { value: "0x05", label: "Keyboard info" },
  { value: "0x06", label: "Date" },
  { value: "0x09", label: "Power-on animation" },
  { value: "0x07", label: "Blank (0x07)" },
  { value: "0x08", label: "Blank (0x08)" },
  { value: "0x0a", label: "Blank (0x0A)" },
  { value: "0x0b", label: "Blank (0x0B)" },
  { value: "0x0c", label: "Blank (0x0C)" },
  { value: "0x0d", label: "Blank (0x0D)" },
  { value: "0x0e", label: "Blank (0x0E)" },
];

function OledPanel({ onToast }: { onToast: (message: string) => void }) {
  const [status, setStatus] = useState<ApiOledStatus | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [busy, setBusy] = useState("");
  const [brightness, setBrightness] = useState(() => Number(localStorage.getItem("razer-ui-oled-brightness") ?? 80));
  const [selector, setSelector] = useState("image");

  const refreshStatus = useCallback(async () => {
    setIsLoading(true);
    try {
      const response = await fetch("/api/oled/status");
      const payload = await apiJson<{ ok: boolean; oled: ApiOledStatus }>(response);
      setStatus(payload.oled);
    } catch (error) {
      setStatus({
        available: false,
        error: error instanceof Error ? error.message : "OLED status unavailable",
      });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    localStorage.setItem("razer-ui-oled-brightness", String(brightness));
  }, [brightness]);

  const post = useCallback(
    async (path: string, body: Record<string, unknown>, label: string) => {
      setBusy(label);
      try {
        const response = await fetch(path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
        const payload = await apiJson<{ ok: boolean; error?: { message?: string } }>(response);
        if (!response.ok || !payload.ok) {
          throw new Error(payload.error?.message ?? `${label} failed`);
        }
        onToast(`${label} sent to the OLED`);
        await refreshStatus();
      } catch (error) {
        onToast(error instanceof Error ? error.message : `${label} failed`);
      } finally {
        setBusy("");
      }
    },
    [onToast, refreshStatus],
  );

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [sysInfo, setSysInfo] = useState<SysInfo | null>(null);
  const [autoStats, setAutoStats] = useState(false);
  const [pushingStats, setPushingStats] = useState(false);

  const pushStats = useCallback(async () => {
    setPushingStats(true);
    try {
      const response = await fetch("/api/sysinfo");
      const payload = await apiJson<{ ok: boolean; info: SysInfo }>(response);
      setSysInfo(payload.info);

      const ctx = canvasRef.current?.getContext("2d");
      if (!ctx) {
        throw new Error("canvas unavailable");
      }
      renderStatsFrame(ctx, payload.info);
      const frame = frameTo4bpp(ctx);

      const push = await fetch("/api/oled/frame", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ frame: bytesToBase64(frame), activate: true }),
      });
      const result = await apiJson<{ ok: boolean; error?: { message?: string } }>(push);
      if (!push.ok || !result.ok) {
        throw new Error(result.error?.message ?? "PC stats push failed");
      }
      onToast("PC stats sent to the OLED");
    } catch (error) {
      onToast(error instanceof Error ? error.message : "PC stats push failed");
    } finally {
      setPushingStats(false);
    }
  }, [onToast]);

  useEffect(() => {
    if (!autoStats) {
      return undefined;
    }
    pushStats();
    const id = window.setInterval(pushStats, 5000);
    return () => window.clearInterval(id);
  }, [autoStats, pushStats]);

  const available = Boolean(status?.available);
  const busyAny = busy !== "" || isLoading;

  return (
    <Stack gap={2.5}>
      <SectionCard
        title="OLED Display"
        description='The 2" monochrome screen — power and status. Image/GIF upload is not wired up yet.'
        icon={TvRounded}
      >
        <Stack gap={2}>
          <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center">
            <Chip color={available ? "success" : "default"} label={available ? "OLED reachable" : "OLED unavailable"} />
            {status?.selector && (
              <Chip
                variant="outlined"
                label={`Selector ${status.selector}${status.selector_name && status.selector_name !== "unknown" ? ` (${status.selector_name})` : ""}`}
              />
            )}
            <Button
              size="small"
              variant="text"
              startIcon={<SyncRounded />}
              onClick={refreshStatus}
              disabled={busyAny}
            >
              {isLoading ? "Checking..." : "Re-read status"}
            </Button>
          </Stack>

          {!available && (
            <Typography variant="body2" color="text.secondary">
              {status?.error ??
                status?.detail ??
                "Could not read the OLED. Is the keyboard attached to this machine and the razer-oled helper built?"}
            </Typography>
          )}

          <Stack direction="row" gap={1} flexWrap="wrap">
            <Button
              variant="contained"
              startIcon={<LightModeRounded />}
              onClick={() => post("/api/oled/mode", { mode: "on" }, "OLED on")}
              disabled={busyAny}
            >
              {busy === "OLED on" ? "Sending..." : "Turn on"}
            </Button>
            <Button
              variant="outlined"
              startIcon={<PowerSettingsNewRounded />}
              onClick={() => post("/api/oled/mode", { mode: "off" }, "OLED off")}
              disabled={busyAny}
            >
              {busy === "OLED off" ? "Sending..." : "Blank (off)"}
            </Button>
          </Stack>
        </Stack>
      </SectionCard>

      <SectionCard
        title="Brightness"
        description="OLED backlight level. Independent of the keyboard lighting brightness."
        icon={BoltRounded}
      >
        <Stack gap={1.5}>
          <Typography variant="body2" color="text.secondary">
            {brightness}%
          </Typography>
          <Slider
            value={brightness}
            min={1}
            max={100}
            onChange={(_, value) => setBrightness(value as number)}
            disabled={busyAny}
            aria-label="OLED brightness"
          />
          <Box>
            <Button
              variant="contained"
              onClick={() => post("/api/oled/brightness", { percent: brightness }, "OLED brightness")}
              disabled={busyAny}
            >
              {busy === "OLED brightness" ? "Sending..." : "Set brightness"}
            </Button>
          </Box>
        </Stack>
      </SectionCard>

      <SectionCard
        title="Home Screen"
        description="Pick what the display shows. Names come from what was seen on the panel; the 'Blank' entries show nothing."
        icon={PaletteRounded}
      >
        <Stack gap={1.5}>
          <FormControl size="small" fullWidth>
            <InputLabel id="oled-mode-label">Screen</InputLabel>
            <Select
              labelId="oled-mode-label"
              label="Screen"
              value={selector}
              onChange={(event) => setSelector(event.target.value as string)}
              disabled={busyAny}
            >
              {oledModeOptions.map((option) => (
                <MenuItem key={option.value} value={option.value}>
                  {option.label}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          <Box>
            <Button
              variant="contained"
              onClick={() => post("/api/oled/selector", { selector }, "OLED mode")}
              disabled={busyAny}
            >
              {busy === "OLED mode" ? "Sending..." : "Show screen"}
            </Button>
          </Box>
        </Stack>
      </SectionCard>

      <SectionCard
        title="PC Stats"
        description={`Renders live CPU/RAM/temperature onto the ${OLED_W}x${OLED_H} screen (while this window is open).`}
        icon={MemoryRounded}
      >
        <Stack gap={1.5}>
          <Box
            component="canvas"
            ref={canvasRef}
            width={OLED_W}
            height={OLED_H}
            sx={{
              width: "100%",
              maxWidth: 464,
              height: "auto",
              imageRendering: "pixelated",
              border: "1px solid rgba(255,255,255,0.18)",
              borderRadius: 1,
              bgcolor: "#000",
            }}
          />
          <Stack direction="row" gap={1.5} flexWrap="wrap" alignItems="center">
            <Button
              variant="contained"
              startIcon={<UploadRounded />}
              onClick={pushStats}
              disabled={pushingStats || busyAny}
            >
              {pushingStats ? "Sending..." : "Push stats"}
            </Button>
            <FormControlLabel
              control={
                <Switch
                  checked={autoStats}
                  onChange={(event) => setAutoStats(event.target.checked)}
                  disabled={busyAny}
                />
              }
              label="Auto (5s)"
            />
            {sysInfo && (
              <Typography variant="caption" color="text.secondary">
                {sysInfo.host} · CPU {sysInfo.cpu.usage ?? "--"}%/{sysInfo.cpu.temp ?? "--"}C ·
                GPU {sysInfo.gpu.usage ?? "--"}%/{sysInfo.gpu.temp ?? "--"}C · mem {sysInfo.mem.usedPct}%
              </Typography>
            )}
          </Stack>
        </Stack>
      </SectionCard>
    </Stack>
  );
}

function App() {
  const [nav, setNav] = useState<NavId>("dashboard");
  const [effectId, setEffectId] = useState<EffectId>(() => safeEffectId(localStorage.getItem("razer-ui-effect") as EffectId | null));
  const [accentColor, setAccentColor] = useState(() => localStorage.getItem("razer-ui-accent") ?? "#00d5ff");
  const [primaryColor, setPrimaryColor] = useState(() => safeColor(localStorage.getItem("razer-ui-primary") ?? "#00d5ff"));
  const [secondaryColor, setSecondaryColor] = useState(() => localStorage.getItem("razer-ui-secondary") ?? "#a78bfa");
  const [brightness, setBrightness] = useState(() => safeBrightness(Number(localStorage.getItem("razer-ui-brightness") ?? 72)));
  const [speed, setSpeed] = useState(() => Number(localStorage.getItem("razer-ui-speed") ?? 56));
  const [direction, setDirection] = useState<"left" | "right">("right");
  const [connection, setConnection] = useState<"wireless" | "wired">("wireless");
  const [lightbarLinked, setLightbarLinked] = useState(true);
  const [lightbarSide, setLightbarSide] = useState<"both" | "left" | "right">("both");
  const [lightbarColors, setLightbarColors] = useState<Record<string, string>>({});
  const [profiles, setProfiles] = useState<Profile[]>(() => {
    const saved = localStorage.getItem("razer-ui-profiles");
    if (!saved) {
      return defaultProfiles;
    }

    const savedProfiles = JSON.parse(saved) as Profile[];
    const savedIds = new Set(savedProfiles.map((profile) => profile.id));
    const newDefaults = defaultProfiles.filter((profile) => !savedIds.has(profile.id));
    return newDefaults.length > 0 ? [...savedProfiles, ...newDefaults] : savedProfiles;
  });
  const [activeProfileId, setActiveProfileId] = useState(() => localStorage.getItem("razer-ui-active-profile") ?? defaultProfiles[0].id);
  const [profilesReady, setProfilesReady] = useState(false);
  const [apiStatus, setApiStatus] = useState<ApiStatus | null>(null);
  const [selectedDevice, setSelectedDevice] = useState<ApiDevice | null>(null);
  const [batteryStatus, setBatteryStatus] = useState<ApiBatteryStatus | null>(null);
  const [isApplying, setIsApplying] = useState(false);
  const [isLoadingDevices, setIsLoadingDevices] = useState(false);
  const [snackbar, setSnackbar] = useState("");
  const appTheme = useMemo(() => createAppTheme(accentColor), [accentColor]);
  const isDesktop = useMediaQuery(appTheme.breakpoints.up("lg"));

  const selectedEffect = useMemo(
    () => effects.find((effect) => effect.id === effectId) ?? effects[1],
    [effectId],
  );

  const activeProfile = profiles.find((profile) => profile.id === activeProfileId) ?? profiles[0];

  useEffect(() => {
    localStorage.setItem("razer-ui-effect", effectId);
    localStorage.setItem("razer-ui-accent", accentColor);
    localStorage.setItem("razer-ui-primary", primaryColor);
    localStorage.setItem("razer-ui-secondary", secondaryColor);
    localStorage.setItem("razer-ui-brightness", String(brightness));
    localStorage.setItem("razer-ui-speed", String(speed));
  }, [accentColor, brightness, effectId, primaryColor, secondaryColor, speed]);

  // Profiles are owned by the backend (see profiles-store.mjs) so the Omarchy
  // quick-apply menu can read the same list. Load them on mount, migrating a
  // pre-backend localStorage copy up exactly once. If the backend is
  // unreachable we keep the localStorage-seeded state and stay offline.
  useEffect(() => {
    let cancelled = false;

    const migrateFromLocalStorage = async (fallbackActiveId: string) => {
      const localRaw = localStorage.getItem("razer-ui-profiles");
      if (!localRaw || localStorage.getItem("razer-ui-profiles-migrated") === "1") {
        return false;
      }

      let localProfiles: Profile[];
      try {
        localProfiles = JSON.parse(localRaw) as Profile[];
      } catch {
        return false;
      }
      if (!Array.isArray(localProfiles) || localProfiles.length === 0) {
        return false;
      }

      const localActiveId = localStorage.getItem("razer-ui-active-profile") ?? localProfiles[0]?.id ?? fallbackActiveId;
      const put = await fetch("/api/profiles", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ profiles: localProfiles, activeProfileId: localActiveId }),
      });
      const putPayload = await apiJson<ApiProfiles>(put);
      if (!put.ok || !putPayload.ok) {
        return false;
      }

      localStorage.setItem("razer-ui-profiles-migrated", "1");
      if (!cancelled) {
        setProfiles(putPayload.profiles);
        setActiveProfileId(putPayload.activeProfileId);
      }
      return true;
    };

    const loadProfiles = async () => {
      try {
        const response = await fetch("/api/profiles");
        const payload = await apiJson<ApiProfiles>(response);
        if (!response.ok || !payload.ok) {
          throw new Error("profiles unavailable");
        }

        const migrated = payload.seeded ? await migrateFromLocalStorage(payload.activeProfileId).catch(() => false) : false;
        if (!migrated && !cancelled) {
          setProfiles(payload.profiles);
          setActiveProfileId(payload.activeProfileId);
        }
      } catch {
        // Backend down: keep the localStorage-seeded profiles, don't sync back.
      } finally {
        if (!cancelled) {
          setProfilesReady(true);
        }
      }
    };

    loadProfiles();
    return () => {
      cancelled = true;
    };
  }, []);

  // Once loaded, push profile edits back to the backend (debounced) and keep a
  // localStorage mirror as an offline cache.
  useEffect(() => {
    if (!profilesReady) {
      return;
    }

    localStorage.setItem("razer-ui-profiles", JSON.stringify(profiles));
    localStorage.setItem("razer-ui-active-profile", activeProfileId);

    const handle = window.setTimeout(() => {
      fetch("/api/profiles", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ profiles, activeProfileId }),
      }).catch(() => {});
    }, 500);

    return () => window.clearTimeout(handle);
  }, [profiles, activeProfileId, profilesReady]);

  const refreshDevices = async () => {
    setIsLoadingDevices(true);
    try {
      const response = await fetch("/api/devices");
      const payload = await apiJson<{ ok: boolean; selected?: ApiDevice; battery?: ApiBatteryStatus; error?: { message?: string } }>(response);
      if (!response.ok || !payload.ok) {
        throw new Error(payload.error?.message ?? "OpenRGB device refresh failed");
      }
      setSelectedDevice(payload.selected ?? null);
      setBatteryStatus(payload.battery ?? null);
      setSnackbar(payload.selected ? `${payload.selected.name} detected` : "No matching Razer keyboard detected");
    } catch (error) {
      setSnackbar(error instanceof Error ? error.message : "OpenRGB device refresh failed");
    } finally {
      setIsLoadingDevices(false);
    }
  };

  useEffect(() => {
    const loadAdapter = async () => {
      try {
        const response = await fetch("/api/status");
        const payload = await apiJson<ApiStatus>(response);
        if (response.ok && payload.ok) {
          setApiStatus(payload);
        }
      } catch {
        setApiStatus(null);
      }
    };

    loadAdapter();
  }, []);

  const applyKeyboardLighting = async () => {
    const safePrimaryColor = safeColor(primaryColor);
    const safeLevel = safeBrightness(brightness);

    if (effectId !== safeEffectId(effectId)) {
      setEffectId("static");
      setSnackbar("Off is blocked so the keyboard always stays lit");
      return;
    }

    if (safePrimaryColor !== primaryColor) {
      setPrimaryColor(safePrimaryColor);
    }

    if (safeLevel !== brightness) {
      setBrightness(safeLevel);
    }

    setIsApplying(true);
    try {
      const response = await fetch("/api/apply", {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          effectId,
          primaryColor: safePrimaryColor,
          secondaryColor,
          brightness: safeLevel,
          speed,
          direction,
          lightbarLinked,
          lightbarSide,
          lightbarColors: Object.keys(lightbarColors).length > 0 ? lightbarColors : undefined,
        }),
      });
      const payload = await apiJson<{
        ok: boolean;
        error?: { message?: string };
        lightbarIgnored?: boolean;
      }>(response);

      if (!response.ok || !payload.ok) {
        throw new Error(payload.error?.message ?? "OpenRGB apply failed");
      }

      setSnackbar(
        payload.lightbarIgnored
          ? `${selectedEffect.name} sent to OpenRGB — lightbar selection needs Static or Direct to combine`
          : `${selectedEffect.name} sent to OpenRGB`,
      );
    } catch (error) {
      setSnackbar(error instanceof Error ? error.message : "OpenRGB apply failed");
    } finally {
      setIsApplying(false);
    }
  };

  const loadProfile = (profile: Profile) => {
    setActiveProfileId(profile.id);
    setEffectId(safeEffectId(profile.effectId));
    setBrightness(safeBrightness(profile.brightness));
    setPrimaryColor(safeColor(profile.primaryColor));
    setSecondaryColor(profile.secondaryColor);
    setLightbarLinked(profile.lightbarLinked);
    if (typeof profile.speed === "number" && Number.isFinite(profile.speed)) {
      setSpeed(profile.speed);
    }
    setSnackbar(`${profile.name} loaded`);
  };

  const saveCurrentProfile = () => {
    const nextProfile: Profile = {
      id: activeProfile?.id ?? "daily",
      name: activeProfile?.name ?? "Allie Daily",
      effectId: safeEffectId(effectId),
      brightness: safeBrightness(brightness),
      primaryColor: safeColor(primaryColor),
      secondaryColor,
      lightbarLinked,
      speed,
    };

    setProfiles((current) =>
      current.map((profile) => (profile.id === nextProfile.id ? nextProfile : profile)),
    );
    setSnackbar(`${nextProfile.name} saved`);
  };

  const duplicateCurrentProfile = () => {
    const source = activeProfile ?? defaultProfiles[0];
    const copy: Profile = {
      ...source,
      id: `profile-${Date.now()}`,
      name: `${source.name} Copy`,
      effectId: safeEffectId(effectId),
      brightness: safeBrightness(brightness),
      primaryColor: safeColor(primaryColor),
      secondaryColor,
      lightbarLinked,
      speed,
    };

    setProfiles((current) => [...current, copy]);
    setActiveProfileId(copy.id);
    setSnackbar(`${copy.name} created`);
  };

  const renameProfile = (id: string, name: string) => {
    const trimmed = name.trim();
    if (!trimmed) {
      return;
    }

    setProfiles((current) =>
      current.map((profile) => (profile.id === id ? { ...profile, name: trimmed } : profile)),
    );
    setSnackbar(`Renamed to ${trimmed}`);
  };

  const saveAsNewProfile = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) {
      return;
    }

    const created: Profile = {
      id: `profile-${Date.now()}`,
      name: trimmed,
      effectId: safeEffectId(effectId),
      brightness: safeBrightness(brightness),
      primaryColor: safeColor(primaryColor),
      secondaryColor,
      lightbarLinked,
      speed,
    };

    setProfiles((current) => [...current, created]);
    setActiveProfileId(created.id);
    setSnackbar(`${trimmed} created`);
  };

  const deleteProfile = (id: string) => {
    const nextProfiles = profiles.filter((profile) => profile.id !== id);
    if (nextProfiles.length === 0) {
      return;
    }

    setProfiles(nextProfiles);
    if (id === activeProfileId) {
      loadProfile(nextProfiles[0]);
    }
    setSnackbar("Profile deleted");
  };

  const keyboardPreview = (
    <KeyboardPreview
      effectId={effectId}
      primaryColor={primaryColor}
      secondaryColor={secondaryColor}
      lightbarLinked={lightbarLinked}
      lightbarSide={lightbarSide}
    />
  );

  const inspector = (
    <Inspector
      selectedEffect={selectedEffect}
      primaryColor={primaryColor}
      secondaryColor={secondaryColor}
      brightness={brightness}
      speed={speed}
      direction={direction}
      lightbarLinked={lightbarLinked}
      lightbarSide={lightbarSide}
      onPrimaryColor={(value) => setPrimaryColor(safeColor(value))}
      onSecondaryColor={setSecondaryColor}
      onBrightness={(value) => setBrightness(safeBrightness(value))}
      onSpeed={setSpeed}
      onDirection={setDirection}
      onLightbarLinked={setLightbarLinked}
      onLightbarSide={setLightbarSide}
      onApply={applyKeyboardLighting}
      onSave={saveCurrentProfile}
      isApplying={isApplying}
    />
  );

  const effectsPanel = (
    <Card>
      <CardContent>
        <Stack
          direction={{ xs: "column", md: "row" }}
          justifyContent="space-between"
          alignItems={{ xs: "stretch", md: "center" }}
          gap={2}
          mb={2}
        >
          <Box>
            <Typography variant="h6">Predefined Effects</Typography>
            <Typography variant="body2" color="text.secondary">
              Supported modes are marked ready; Synapse-style extras are prototype-only.
            </Typography>
          </Box>
          <Button
            variant="outlined"
            startIcon={<SettingsRounded />}
            onClick={() => setSnackbar("Opened mock device capabilities panel")}
          >
            Capabilities
          </Button>
        </Stack>
        <EffectCatalog selected={effectId} onSelect={setEffectId} />
      </CardContent>
    </Card>
  );

  const dashboardContent = (
    <DashboardPanel connection={connection}>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 1fr) 380px" },
          gap: 2.5,
          alignItems: "start",
        }}
      >
        <Stack gap={2.5}>
          {keyboardPreview}
          {effectsPanel}
        </Stack>
        {inspector}
      </Box>
    </DashboardPanel>
  );

  const effectsContent = (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 1fr) 380px" },
        gap: 2.5,
        alignItems: "start",
      }}
    >
      <Stack gap={2.5}>
        {effectsPanel}
        {keyboardPreview}
      </Stack>
      {inspector}
    </Box>
  );

  const contentByNav: Record<NavId, ReactNode> = {
    dashboard: dashboardContent,
    effects: effectsContent,
    matrix: (
      <MatrixPanel
        preview={keyboardPreview}
        primaryColor={primaryColor}
        secondaryColor={secondaryColor}
        onPrimaryColor={setPrimaryColor}
        onSecondaryColor={setSecondaryColor}
        onSelectEffect={setEffectId}
        onToast={setSnackbar}
      />
    ),
    lightbar: (
      <LightbarPanel
        primaryColor={primaryColor}
        lightbarLinked={lightbarLinked}
        lightbarSide={lightbarSide}
        onPrimaryColor={(value) => setPrimaryColor(safeColor(value))}
        onLightbarLinked={setLightbarLinked}
        onLightbarSide={setLightbarSide}
        onLightbarColors={setLightbarColors}
      />
    ),
    oled: <OledPanel onToast={setSnackbar} />,
    profiles: (
      <ProfilesPanel
        profiles={profiles}
        activeProfileId={activeProfileId}
        onLoad={loadProfile}
        onSave={saveCurrentProfile}
        onSaveAsNew={saveAsNewProfile}
        onRename={renameProfile}
        onDuplicate={duplicateCurrentProfile}
        onDelete={deleteProfile}
        onToast={setSnackbar}
      />
    ),
    device: (
      <DevicePanel
        connection={connection}
        accentColor={accentColor}
        apiStatus={apiStatus}
        selectedDevice={selectedDevice}
        batteryStatus={batteryStatus}
        isLoadingDevices={isLoadingDevices}
        onRefreshDevices={refreshDevices}
        onToast={setSnackbar}
      />
    ),
  };

  const drawer = (
    <Stack sx={{ height: "100%", bgcolor: "#080b0d" }}>
      <Box sx={{ p: 2.25 }}>
        <Stack direction="row" alignItems="center" gap={1.5}>
          <Avatar sx={{ bgcolor: "primary.main", color: "primary.contrastText", fontWeight: 900 }}>R</Avatar>
          <Box>
            <Typography variant="subtitle1" fontWeight={800}>
              Razer Control
            </Typography>
            <Typography variant="caption" color="text.secondary">
              Prototype UI
            </Typography>
          </Box>
        </Stack>
      </Box>
      <Divider />
      <List sx={{ px: 1.25, py: 1.5 }}>
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <ListItemButton
              key={item.id}
              selected={nav === item.id}
              onClick={() => setNav(item.id)}
              sx={{ borderRadius: 1, mb: 0.5 }}
            >
              <ListItemIcon sx={{ minWidth: 38 }}>
                <Icon fontSize="small" />
              </ListItemIcon>
              <ListItemText primary={item.label} />
            </ListItemButton>
          );
        })}
      </List>
      <Box sx={{ mt: "auto", p: 2 }}>
        <Card sx={{ bgcolor: (theme) => alpha(theme.palette.primary.main, 0.08) }}>
          <CardContent sx={{ p: 1.75, "&:last-child": { pb: 1.75 } }}>
            <Typography variant="body2" fontWeight={760}>
              BlackWidow V4 Pro 75%
            </Typography>
            <Typography variant="caption" color="text.secondary">
              Matrix + underglow mock adapter
            </Typography>
            <LinearProgress
              variant="determinate"
              value={brightness}
              sx={{ mt: 1.5, height: 6, borderRadius: 1 }}
            />
          </CardContent>
        </Card>
      </Box>
    </Stack>
  );

  return (
    <ThemeProvider theme={appTheme}>
      <CssBaseline />
      <Box sx={{ height: "100vh", overflow: "hidden", bgcolor: "background.default", color: "text.primary" }}>
        {isDesktop && (
          <Drawer
            variant="permanent"
            sx={{
              width: drawerWidth,
              flexShrink: 0,
              "& .MuiDrawer-paper": {
                width: drawerWidth,
                boxSizing: "border-box",
                borderRight: "1px solid rgba(255,255,255,0.08)",
              },
            }}
          >
            {drawer}
          </Drawer>
        )}

        <Box sx={{ ml: { lg: `${drawerWidth}px` }, height: "100vh", display: "flex", flexDirection: "column", minWidth: 0 }}>
          <AppBar
            position="static"
            elevation={0}
            sx={{
              bgcolor: "rgba(5,6,7,0.84)",
              backdropFilter: "blur(16px)",
              borderBottom: "1px solid rgba(255,255,255,0.08)",
            }}
          >
            <Stack
              direction={{ xs: "column", md: "row" }}
              alignItems={{ xs: "stretch", md: "center" }}
              justifyContent="space-between"
              gap={1.5}
              sx={{ px: { xs: 2, md: 3 }, py: 1.5 }}
            >
              <Box>
                <Typography variant="h6">Lighting Studio</Typography>
                <Typography variant="body2" color="text.secondary">
                  Complete MUI prototype for Razer predefined effects
                </Typography>
              </Box>
              <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap">
                <ToggleButtonGroup
                  size="small"
                  exclusive
                  value={connection}
                  aria-label="Connection type"
                  onChange={(_, value) => value && setConnection(value)}
                >
                  <ToggleButton value="wireless">Wireless</ToggleButton>
                  <ToggleButton value="wired">Wired</ToggleButton>
                </ToggleButtonGroup>
                <Chip
                  icon={<MemoryRounded />}
                  label={connection === "wireless" ? "HyperSpeed connected" : "USB connected"}
                  sx={{
                    bgcolor: "primary.main",
                    color: "primary.contrastText",
                    fontWeight: 700,
                    "& .MuiChip-icon": { color: "primary.contrastText" },
                  }}
                />
                <Stack
                  direction="row"
                  alignItems="center"
                  gap={0.75}
                  flexWrap="wrap"
                  aria-label="UI accent color"
                >
                  {accentPresets.map((preset) => (
                    <ColorSwatch
                      key={preset.color}
                      color={preset.color}
                      selected={accentColor === preset.color}
                      label={`Use ${preset.label} UI accent`}
                      onClick={() => setAccentColor(preset.color)}
                    />
                  ))}
                  <Box
                    component="input"
                    aria-label="Custom UI accent color"
                    type="color"
                    value={accentColor}
                    onChange={(event) => setAccentColor(event.target.value)}
                    sx={{
                      width: 34,
                      height: 34,
                      border: "1px solid rgba(255,255,255,0.24)",
                      borderRadius: 1,
                      bgcolor: "transparent",
                      p: 0.25,
                    }}
                  />
                </Stack>
              </Stack>
            </Stack>
          </AppBar>

          {!isDesktop && (
            <Box sx={{ borderBottom: "1px solid rgba(255,255,255,0.08)", px: 1, bgcolor: "#080b0d" }}>
              <Tabs
                value={nav}
                onChange={(_, value) => setNav(value)}
                variant="scrollable"
                scrollButtons="auto"
                aria-label="Prototype sections"
              >
                {navItems.map((item) => (
                  <Tab key={item.id} value={item.id} label={item.label} />
                ))}
              </Tabs>
            </Box>
          )}

          <Box sx={{ flex: 1, minHeight: 0, overflow: "hidden", p: { xs: 2, md: 3 } }}>
            <Box
              key={nav}
              sx={{
                height: "100%",
                overflow: "auto",
                maxWidth: 1680,
                mx: "auto",
                pr: { md: 0.5 },
              }}
            >
              <Stack gap={2.5} sx={{ minHeight: "100%" }}>
              <Stack
                direction={{ xs: "column", lg: "row" }}
                justifyContent="space-between"
                alignItems={{ xs: "stretch", lg: "center" }}
                gap={2}
              >
                <Box>
                  <Typography variant="h4">{viewDetails[nav].title}</Typography>
                  <Typography variant="body1" color="text.secondary">
                    {viewDetails[nav].description}
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                    {activeProfile?.name ?? "Unsaved"} / {selectedEffect.name} / {brightness}% brightness
                  </Typography>
                </Box>
                <Stack direction="row" gap={1} flexWrap="wrap">
                  <Chip label="Static RGB verified" />
                  <Chip label="Direct matrix verified" />
                  <Chip label="Wave verified" />
                </Stack>
              </Stack>

              {contentByNav[nav]}
              </Stack>
            </Box>
          </Box>
        </Box>
      </Box>

      <Snackbar
        open={Boolean(snackbar)}
        autoHideDuration={2400}
        onClose={() => setSnackbar("")}
        message={snackbar}
      />
    </ThemeProvider>
  );
}

export default App;
