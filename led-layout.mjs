// Maps every LED name OpenRGB reports for the BlackWidow V4 Pro 75% to its
// physical row (0 = top/F-row, 5 = bottom/space row), for the vertical
// rainbow animation. Two data sources, both read directly from the OpenRGB
// fork rather than guessed:
//
// 1. Key rows mirror this app's own visual layout (src/App.tsx `keyRows`),
//    which matches the real hardware row for every ordinary key.
// 2. TWO keys don't match that visual grouping: the overlay table in
//    Controllers/RazerController/RazerDevices.cpp:372-417
//    (razer_blackwidow_v4_pro_75_layout, shared by both wired/wireless PIDs)
//    places Delete at row 1 (App.tsx visually groups it with row 0's F-row)
//    and Insert at row 4 (App.tsx visually groups it with row 1's number
//    row). Every other overlay entry (Page Up->row 2, Page Down->row 3,
//    Up Arrow->row 4, Left/Down/Right Arrow->row 5) already agrees with the
//    visual grouping, so those two are corrected here explicitly rather than
//    trusting the UI layout blindly.
// 3. All 18 underglow LEDs come directly from that same overlay table, which
//    gives their real (row, col) - underglow is embedded in the matrix, not
//    a separate strip, so no special-casing is needed once each LED has its
//    true row.

const KEY_ROW_LABELS = [
  ["Esc", "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12"],
  ["`", "1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "-", "=", "Back"],
  ["Tab", "Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P", "[", "]", "\\", "PgUp"],
  ["Caps", "A", "S", "D", "F", "G", "H", "J", "K", "L", ";", "'", "Enter", "PgDn"],
  ["Shift", "Z", "X", "C", "V", "B", "N", "M", ",", ".", "/", "Shift", "Up"],
  ["Ctrl", "Win", "Alt", "Space", "Alt", "Fn", "Ctrl", "Left", "Down", "Right"],
];

// Delete and Insert are intentionally left out of KEY_ROW_LABELS above (see
// note 2) and injected at their real hardware row here instead.
const ROW_CORRECTIONS = [
  { label: "Del", row: 1 },
  { label: "Ins", row: 4 },
];

const LABEL_TO_LED_NAME = {
  Esc: "Key: Escape",
  Del: "Key: Delete",
  Ins: "Key: Insert",
  Back: "Key: Backspace",
  PgUp: "Key: Page Up",
  PgDn: "Key: Page Down",
  Caps: "Key: Caps Lock",
  Enter: "Key: Enter",
  Up: "Key: Up Arrow",
  Down: "Key: Down Arrow",
  Left: "Key: Left Arrow",
  Right: "Key: Right Arrow",
  Space: "Key: Space",
  Win: "Key: Left Windows",
  Fn: "Key: Right Fn",
  "\\": "Key: \\ (ANSI)",
};

// Left/Right Shift, Ctrl, and Alt each appear twice per row at fixed
// positions; disambiguate by column index within the row.
const SIDED_LABELS = {
  Shift: ["Key: Left Shift", "Key: Right Shift"],
  Ctrl: ["Key: Left Control", "Key: Right Control"],
  Alt: ["Key: Left Alt", "Key: Right Alt"],
};

const UNDERGLOW_ROWS = {
  "Left Underglow 0": 0,
  "Left Underglow 1": 0,
  "Left Underglow 5": 0,
  "Left Underglow 8": 0,
  "Right Underglow 0": 0,
  "Left Underglow 2": 1,
  "Right Underglow 2": 1,
  "Left Underglow 3": 2,
  "Right Underglow 3": 2,
  "Left Underglow 4": 3,
  "Right Underglow 4": 3,
  "Left Underglow 6": 4,
  "Right Underglow 6": 4,
  "Left Underglow 7": 5,
  "Right Underglow 1": 5,
  "Right Underglow 5": 5,
  "Right Underglow 8": 5,
  "Right Underglow 7": 5,
};

function labelToLedName(label, sidedSeenCount) {
  if (label in LABEL_TO_LED_NAME) {
    return LABEL_TO_LED_NAME[label];
  }

  if (label in SIDED_LABELS) {
    const [left, right] = SIDED_LABELS[label];
    const seen = sidedSeenCount.get(label) ?? 0;
    sidedSeenCount.set(label, seen + 1);
    return seen === 0 ? left : right;
  }

  return `Key: ${label}`;
}

function buildLedNameToRow() {
  const table = { ...UNDERGLOW_ROWS };

  KEY_ROW_LABELS.forEach((labels, row) => {
    const sidedSeenCount = new Map();
    for (const label of labels) {
      table[labelToLedName(label, sidedSeenCount)] = row;
    }
  });

  for (const { label, row } of ROW_CORRECTIONS) {
    table[labelToLedName(label, new Map())] = row;
  }

  return table;
}

export const LED_NAME_TO_ROW = buildLedNameToRow();
export const TOTAL_ROWS = KEY_ROW_LABELS.length;

// Given the device's real LED name list (controller->leds order - see
// OpenRgbSdkClient.requestControllerData, NOT `--list-devices`'s filtered
// text output), returns a same-length array mapping LED index -> row.
// Blank names are unpopulated matrix "gap" cells (spacer positions with no
// physical LED, e.g. between Esc/F1) - harmless to assign any row to, since
// nothing is actually there to light up. Any other unrecognized name throws,
// so a real layout mismatch fails loudly instead of silently mis-coloring
// keys.
export function buildLedIndexToRow(ledNames) {
  return ledNames.map((name) => {
    if (name === "") {
      return 0;
    }
    const row = LED_NAME_TO_ROW[name];
    if (row === undefined) {
      throw new Error(`led-layout: no row mapping for LED "${name}"`);
    }
    return row;
  });
}
