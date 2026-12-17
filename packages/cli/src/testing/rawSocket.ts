import { randomBytes } from "node:crypto";
import { connect } from "node:net";
import type { Socket } from "node:net";
import type { RuntimeStatus } from "@conotes/protocol";
import { pairComputer } from "./remoteTeam";
import type { RemoteTeam } from "./remoteTeam";

export interface RawSocket {
  socket: Socket;
  texts: string[];
  closeFrames: number;
  send: (message: unknown) => void;
}

function frame(payload: Buffer): Buffer {
  const mask = randomBytes(4);
  let header: Buffer;
  if (payload.length < 126) {
    header = Buffer.from([0x81, 0x80 | payload.length]);
  } else if (payload.length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(payload.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(payload.length), 2);
  }
  const masked = Buffer.alloc(payload.length);
  for (let i = 0; i < payload.length; i += 1) {
    masked[i] = (payload[i] ?? 0) ^ (mask[i % 4] ?? 0);
  }
  return Buffer.concat([header, mask, masked]);
}

export function rawSocket(url: string, token: string): Promise<RawSocket> {
  const { hostname, port } = new URL(url);
  return new Promise((resolve, reject) => {
    const socket = connect(Number(port), hostname);
    const raw: RawSocket = {
      socket,
      texts: [],
      closeFrames: 0,
      send: (message) => {
        socket.write(frame(Buffer.from(JSON.stringify(message))));
      },
    };
    let buffer = Buffer.alloc(0);
    let upgraded = false;
    socket.on("error", reject);
    socket.on("connect", () => {
      socket.write(
        [
          "GET /runtime HTTP/1.1",
          `Host: ${hostname}:${port}`,
          "Upgrade: websocket",
          "Connection: Upgrade",
          `Sec-WebSocket-Key: ${randomBytes(16).toString("base64")}`,
          "Sec-WebSocket-Version: 13",
          `Authorization: Bearer ${token}`,
          "",
          "",
        ].join("\r\n"),
      );
    });
    socket.on("data", (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (!upgraded) {
        const end = buffer.indexOf("\r\n\r\n");
        if (end === -1) return;
        const head = buffer.subarray(0, end).toString();
        buffer = buffer.subarray(end + 4);
        if (!head.startsWith("HTTP/1.1 101")) {
          reject(new Error(head));
          return;
        }
        upgraded = true;
        resolve(raw);
      }
      for (;;) {
        if (buffer.length < 2) return;
        const opcode = (buffer[0] ?? 0) & 0x0f;
        let length = (buffer[1] ?? 0) & 0x7f;
        let offset = 2;
        if (length === 126) {
          if (buffer.length < 4) return;
          length = buffer.readUInt16BE(2);
          offset = 4;
        } else if (length === 127) {
          if (buffer.length < 10) return;
          length = Number(buffer.readBigUInt64BE(2));
          offset = 10;
        }
        if (buffer.length < offset + length) return;
        const payload = buffer.subarray(offset, offset + length);
        buffer = buffer.subarray(offset + length);
        if (opcode === 8) raw.closeFrames += 1;
        else if (opcode === 1) raw.texts.push(payload.toString());
      }
    });
  });
}

const status: RuntimeStatus = {
  name: "Laptop",
  local: false,
  folder: "/tmp/laptop",
  permissionDefault: "ask",
  agentHandoffs: 10,
  membersUnlimited: false,
  shared: false,
  maxTurns: 4,
  agents: [],
};

export async function rawComputer(
  team: RemoteTeam,
): Promise<{ raw: RawSocket; runtimeId: string; hello: () => void }> {
  const computer = await pairComputer(team);
  const { token, runtimeId, publicKey } = computer.connection;
  await computer.close();
  const raw = await rawSocket(team.url, token);
  team.cleanups.push(() => {
    raw.socket.destroy();
    return Promise.resolve();
  });
  const hello = (): void => {
    raw.send({ v: 1, type: "runtime.hello", runtimeId, publicKey, status });
  };
  hello();
  return { raw, runtimeId, hello };
}
