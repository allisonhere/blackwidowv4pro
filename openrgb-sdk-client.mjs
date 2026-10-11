import { Socket } from "node:net";

// Minimal client for OpenRGB's SDK network protocol. Only implements what the
// vertical-rainbow animation needs: resolving a device index by name and
// streaming per-LED color frames. Intentionally skips protocol-version
// negotiation (NET_PACKET_ID_REQUEST_PROTOCOL_VERSION) so the server keeps us
// at its default protocol_version = 0, where device IDs in requests are plain
// sequential controller indices and ControllerCount replies are a bare u32 -
// simpler wire format, verified against OpenRGB's NetworkServer.cpp.

const SDK_HOST = process.env.OPENRGB_SDK_HOST ?? "127.0.0.1";
const SDK_PORT = Number(process.env.OPENRGB_SDK_PORT ?? 6742);
const CLIENT_NAME = "razer-keyboard-ui";
const MAGIC = Buffer.from("ORGB", "ascii");
const HEADER_SIZE = 16;

const OPCODE = {
  REQUEST_CONTROLLER_COUNT: 0,
  REQUEST_CONTROLLER_DATA: 1,
  SET_CLIENT_NAME: 50,
  RGBCONTROLLER_UPDATELEDS: 1050,
};

export class OpenRgbSdkClient {
  constructor(options = {}) {
    this.host = options.host ?? SDK_HOST;
    this.port = Number(options.port ?? SDK_PORT);
    this.socket = null;
    this.connected = false;
    this.connectPromise = null;
    this.recvBuffer = Buffer.alloc(0);
    this.waiters = [];
  }

  // Repoint at a different SDK endpoint. Drops any live connection if the
  // target changed so the next connect() dials the new port.
  setEndpoint(host, port) {
    const nextHost = host ?? this.host;
    const nextPort = Number(port ?? this.port);
    if (nextHost === this.host && nextPort === this.port) {
      return;
    }
    this.host = nextHost;
    this.port = nextPort;
    this.close();
  }

  connect() {
    if (this.connected) {
      return Promise.resolve();
    }
    if (this.connectPromise) {
      return this.connectPromise;
    }

    this.connectPromise = new Promise((resolve, reject) => {
      const socket = new Socket();

      const onConnectError = (err) => {
        this.connectPromise = null;
        reject(err);
      };

      socket.once("error", onConnectError);
      socket.connect(this.port, this.host, () => {
        socket.off("error", onConnectError);

        this.socket = socket;
        this.connected = true;
        this.connectPromise = null;
        this.recvBuffer = Buffer.alloc(0);

        socket.on("data", (chunk) => this._onData(chunk));
        socket.on("close", () => this._onClose());
        socket.on("error", () => {
          // Swallow post-connect errors; the "close" handler below cleans up
          // state and rejects any pending reads.
        });

        this._sendPacket(0, OPCODE.SET_CLIENT_NAME, Buffer.from(`${CLIENT_NAME}\0`, "ascii"));
        resolve();
      });
    });

    return this.connectPromise;
  }

  _onClose() {
    this.connected = false;
    this.socket = null;
    for (const waiter of this.waiters.splice(0)) {
      waiter.reject(new Error("OpenRGB SDK connection closed"));
    }
  }

  _onData(chunk) {
    this.recvBuffer = this.recvBuffer.length ? Buffer.concat([this.recvBuffer, chunk]) : chunk;
    this._drainWaiters();
  }

  _drainWaiters() {
    while (this.waiters.length > 0 && this.recvBuffer.length >= this.waiters[0].size) {
      const waiter = this.waiters.shift();
      const data = this.recvBuffer.subarray(0, waiter.size);
      this.recvBuffer = this.recvBuffer.subarray(waiter.size);
      waiter.resolve(data);
    }
  }

  _readBytes(size, timeoutMs = 5000) {
    return new Promise((resolve, reject) => {
      const waiter = { size, resolve, reject };

      if (timeoutMs > 0) {
        const timer = setTimeout(() => {
          const idx = this.waiters.indexOf(waiter);
          if (idx !== -1) {
            this.waiters.splice(idx, 1);
          }
          reject(new Error("OpenRGB SDK read timed out"));
        }, timeoutMs);

        waiter.resolve = (value) => {
          clearTimeout(timer);
          resolve(value);
        };
        waiter.reject = (err) => {
          clearTimeout(timer);
          reject(err);
        };
      }

      this.waiters.push(waiter);
      this._drainWaiters();
    });
  }

  _sendPacket(devId, opcode, payload = Buffer.alloc(0)) {
    if (!this.socket || !this.connected) {
      throw new Error("OpenRGB SDK client is not connected");
    }

    const header = Buffer.alloc(HEADER_SIZE);
    MAGIC.copy(header, 0);
    header.writeUInt32LE(devId, 4);
    header.writeUInt32LE(opcode, 8);
    header.writeUInt32LE(payload.length, 12);

    this.socket.write(Buffer.concat([header, payload]));
  }

  async _readPacket() {
    const header = await this._readBytes(HEADER_SIZE);
    if (!header.subarray(0, 4).equals(MAGIC)) {
      throw new Error("OpenRGB SDK: invalid packet magic in reply");
    }

    const opcode = header.readUInt32LE(8);
    const size = header.readUInt32LE(12);
    const payload = size > 0 ? await this._readBytes(size) : Buffer.alloc(0);

    return { opcode, payload };
  }

  async requestControllerCount() {
    await this.connect();
    this._sendPacket(0, OPCODE.REQUEST_CONTROLLER_COUNT);
    const { payload } = await this._readPacket();
    return payload.readUInt32LE(0);
  }

  // Parses a REQUEST_CONTROLLER_DATA reply at the default (unnegotiated)
  // protocol_version = 0, per RGBController.cpp's GetDeviceDescriptionData /
  // GetModeDescriptionData / GetZoneDescriptionData / GetLEDDescriptionData
  // (verified directly against that source, and against a live device dump).
  //
  // Returns { name, ledNames }. ledNames is the REAL per-LED name array in
  // controller->leds order - the same order UpdateLEDs' color array must be
  // in. This deliberately does NOT match `openrgb --list-devices`'s printed
  // LED list: the CLI silently omits unnamed "gap" matrix cells (spacer
  // positions with no physical LED, e.g. between Esc/F1 or =/Backspace),
  // which are still real positions in the wire-protocol color array. Using
  // the CLI's filtered list here would silently misalign every LED after
  // the first gap. Unnamed slots come back as "" in ledNames.
  async requestControllerData(devId) {
    await this.connect();
    this._sendPacket(devId, OPCODE.REQUEST_CONTROLLER_DATA);
    const { payload } = await this._readPacket();

    let offset = 0;
    const readU16 = () => {
      const v = payload.readUInt16LE(offset);
      offset += 2;
      return v;
    };
    const readU32 = () => {
      const v = payload.readUInt32LE(offset);
      offset += 4;
      return v;
    };
    const readString = () => {
      const len = readU16();
      const bytes = payload.subarray(offset, offset + len - 1); // drop trailing NUL
      offset += len;
      return bytes.toString("utf8");
    };

    readU32(); // leading self-inclusive size field
    readU32(); // device_type
    const name = readString();
    readString(); // description
    readString(); // version
    readString(); // serial
    readString(); // location
    const numModes = readU16();
    readU32(); // active_mode

    for (let m = 0; m < numModes; m++) {
      readString(); // mode name
      readU32(); // value
      readU32(); // flags
      readU32(); // speed_min
      readU32(); // speed_max
      readU32(); // colors_min
      readU32(); // colors_max
      readU32(); // speed
      readU32(); // direction
      readU32(); // color_mode
      const modeNumColors = readU16();
      offset += modeNumColors * 4;
    }

    const numZones = readU16();
    for (let z = 0; z < numZones; z++) {
      readString(); // zone name
      readU32(); // type
      readU32(); // leds_min
      readU32(); // leds_max
      readU32(); // leds_count
      const matrixMapSize = readU16();
      offset += matrixMapSize; // matrix map is self-describing; skip it whole
    }

    const numLeds = readU16();
    const ledNames = [];
    for (let i = 0; i < numLeds; i++) {
      ledNames.push(readString());
      readU32(); // led.value
    }

    return { name, ledNames };
  }

  async resolveDeviceIndex(nameSubstring) {
    const count = await this.requestControllerCount();
    const needle = nameSubstring.toLowerCase();

    for (let i = 0; i < count; i++) {
      const { name } = await this.requestControllerData(i);
      if (name.toLowerCase().includes(needle)) {
        return i;
      }
    }

    return null;
  }

  // rgbColors: array of [r, g, b] byte triples, one per LED, in the same
  // order OpenRGB itself reports the device's LEDs (index-aligned).
  async updateLeds(devId, rgbColors) {
    await this.connect();

    const numColors = rgbColors.length;
    const colorDescriptionSize = 2 + 4 * numColors; // u16 num_colors + RGBColor[]
    const dataSize = 4 + colorDescriptionSize; // self-inclusive total payload size

    const payload = Buffer.alloc(dataSize);
    payload.writeUInt32LE(dataSize, 0);
    payload.writeUInt16LE(numColors, 4);

    let offset = 6;
    for (const [r, g, b] of rgbColors) {
      payload.writeUInt8(r & 0xff, offset);
      payload.writeUInt8(g & 0xff, offset + 1);
      payload.writeUInt8(b & 0xff, offset + 2);
      payload.writeUInt8(0, offset + 3);
      offset += 4;
    }

    this._sendPacket(devId, OPCODE.RGBCONTROLLER_UPDATELEDS, payload);
  }

  close() {
    if (this.socket) {
      this.socket.destroy();
    }
    this.connected = false;
    this.socket = null;
  }
}
