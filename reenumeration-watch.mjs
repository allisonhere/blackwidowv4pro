import { spawn } from "node:child_process";

// Detects the events that make the persistent `openrgb --server` handle go
// stale (see HANDOFF.md "Stale persistent-server bug"): a Razer USB device
// re-enumerating (dock unplug/replug, USB reset) and the system resuming from
// sleep. The SDK is fire-and-forget, so staleness can't be observed directly;
// its cause can. Calls onSettled once things have been quiet for settleMs, so
// a dock that re-enumerates a dozen devices triggers a single restart.

const RAZER_VENDOR_ID = "1532";

// Parses `udevadm monitor --udev --property` output. Events are blocks of
// KEY=value lines separated by a blank line; returns a function fed one line
// at a time that calls onEvent(props) per completed block.
export function createUdevBlockParser(onEvent) {
  let props = {};
  return (line) => {
    if (line.trim() === "") {
      if (Object.keys(props).length > 0) {
        onEvent(props);
      }
      props = {};
      return;
    }
    const eq = line.indexOf("=");
    if (eq > 0) {
      props[line.slice(0, eq)] = line.slice(eq + 1);
    }
  };
}

export function isRazerUsbChange(props) {
  return (
    props.SUBSYSTEM === "usb" &&
    props.ID_VENDOR_ID === RAZER_VENDOR_ID &&
    ["add", "remove"].includes(props.ACTION)
  );
}

// logind announces PrepareForSleep(true) going down and (false) on resume.
export function isResumeSignal(line) {
  return line.includes("PrepareForSleep") && /\(false,?\)/.test(line);
}

function lines(child, onLine) {
  let buf = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buf += chunk;
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      onLine(buf.slice(0, nl));
      buf = buf.slice(nl + 1);
    }
  });
}

export function watchReenumeration({ onSettled, settleMs = 5000, minGapMs = 60_000, log = console.log, spawnFn = spawn }) {
  let timer = null;
  let lastFired = 0;
  let reason = "";
  const children = [];

  const trigger = (why) => {
    reason = why;
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      if (Date.now() - lastFired < minGapMs) {
        return;
      }
      lastFired = Date.now();
      onSettled(reason);
    }, settleMs);
    timer.unref?.();
  };

  const start = (cmd, args, onLine) => {
    let child;
    try {
      child = spawnFn(cmd, args, { stdio: ["ignore", "pipe", "ignore"] });
    } catch (err) {
      log(`[reenumeration] cannot start ${cmd}: ${err.message}`);
      return;
    }
    child.on("error", (err) => log(`[reenumeration] ${cmd} unavailable: ${err.message}`));
    lines(child, onLine);
    children.push(child);
  };

  start(
    "udevadm",
    ["monitor", "--udev", "--property", "--subsystem-match=usb"],
    createUdevBlockParser((props) => {
      if (isRazerUsbChange(props)) {
        trigger(`Razer USB device ${props.ACTION} (${props.ID_MODEL_ID ?? "?"})`);
      }
    }),
  );
  start("gdbus", ["monitor", "--system", "--dest", "org.freedesktop.login1"], (line) => {
    if (isResumeSignal(line)) {
      trigger("resumed from sleep");
    }
  });

  return () => {
    clearTimeout(timer);
    for (const c of children) {
      c.kill();
    }
  };
}
