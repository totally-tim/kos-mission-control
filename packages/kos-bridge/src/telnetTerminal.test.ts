import { afterEach, describe, expect, test } from "bun:test";
import { createServer, type Server, type Socket } from "node:net";
import { TELNET } from "./telnetProtocol";
import { KosTelnetTerminal } from "./telnetTerminal";

const welcomeMenu = `Connected to the kOS Terminal Server.\r
Terminal: type = XTERM, size = 80x24\r
________________________________________________________________________________\r
              Menu GUI   Other\r
              Pick Open Telnets  Vessel Name (CPU tagname)\r
              ---- ---- -------  --------------------------------\r
               [1]   yes   0     Ariane 5 (RC-001S())\r
--------------------------------------------------------------------------------\r
Choose a CPU to attach to by typing a selection number and pressing\r
return/enter. Or enter [Q] to quit terminal server.\r
--------------------------------------------------------------------------------\r
>`;

const servers: Server[] = [];

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve());
        }),
    ),
  );
});

describe("kOS telnet terminal", () => {
  test("connects, negotiates, and reads the welcome menu", async () => {
    const { port, received } = await startFakeKosServer((socket) => {
      socket.write(
        Buffer.from([
          TELNET.IAC,
          TELNET.DO,
          TELNET.TERMINAL_TYPE,
          TELNET.IAC,
          TELNET.DO,
          TELNET.NAWS,
          TELNET.IAC,
          TELNET.SB,
          TELNET.TERMINAL_TYPE,
          TELNET.TTYPE_SEND,
          TELNET.IAC,
          TELNET.SE,
        ]),
      );
      socket.write(welcomeMenu);
    });

    const terminal = new KosTelnetTerminal({
      host: "127.0.0.1",
      port,
      timeoutMs: 500,
    });

    await terminal.connect();
    const menu = await terminal.readWelcomeMenu();
    terminal.close();

    expect(menu.cpus).toHaveLength(1);
    expect(menu.cpus[0]).toMatchObject({
      pick: 1,
      menuGuiOpen: true,
      vesselName: "Ariane 5",
      cpuTag: "RC-001S()",
    });
    expect(received()).toContain("XTERM");
  });

  test("attaches to a selected CPU by sending the menu pick", async () => {
    const { port, received } = await startFakeKosServer((socket) => {
      socket.write(welcomeMenu);
      socket.on("data", () => {
        if (received().includes("1\r")) {
          socket.write("\r\nkOS Operating System\r\nProceed.\r\n");
        }
      });
    });
    const terminal = new KosTelnetTerminal({
      host: "127.0.0.1",
      port,
      timeoutMs: 500,
    });

    await terminal.connect();
    await terminal.readWelcomeMenu();
    const output = await terminal.attachCpu(1);
    terminal.close();

    expect(received()).toContain("1\r");
    expect(output).toContain("kOS Operating System");
  });

  test("retries once when kOS reports a garbled menu selection", async () => {
    let attempts = 0;
    const { port, received } = await startFakeKosServer((socket) => {
      socket.write(welcomeMenu);
      socket.on("data", (data) => {
        if (!data.toString("latin1").includes("1\r")) return;

        attempts += 1;
        if (attempts === 1) {
          socket.write("\r\n\u00181Garbled selection. Try again.\r\n>");
          return;
        }

        socket.write("\r\nkOS Operating System\r\nProceed.\r\n");
      });
    });
    const terminal = new KosTelnetTerminal({
      host: "127.0.0.1",
      port,
      timeoutMs: 1000,
    });

    await terminal.connect();
    await terminal.readWelcomeMenu();
    const output = await terminal.attachCpu(1);
    terminal.close();

    expect(attempts).toBe(2);
    expect(received()).toContain("1\r");
    expect(output).toContain("kOS Operating System");
  });

  test("executes a command until a sentinel output line appears", async () => {
    const { port } = await startFakeKosServer((socket) => {
      socket.write(welcomeMenu);
      socket.on("data", (data) => {
        const text = data.toString("latin1");
        if (text.includes("1\r")) {
          socket.write("\r\nAttached to CPU.\r\n>");
        }
        if (text.includes("PRINT SHIP:NAME.")) {
          socket.write(
            '\r\nPRINT SHIP:NAME.\r\n__KOSMC__name|Ariane 5\r\n>',
          );
        }
      });
    });
    const terminal = new KosTelnetTerminal({
      host: "127.0.0.1",
      port,
      timeoutMs: 500,
    });

    await terminal.connect();
    await terminal.readWelcomeMenu();
    await terminal.attachCpu(1);
    const output = await terminal.executeCommand("PRINT SHIP:NAME.", {
      marker: "__KOSMC__name|",
    });
    terminal.close();

    expect(output).toContain("__KOSMC__name|Ariane 5");
  });

  test("sends Control-C as telnet interrupt process", async () => {
    const { port, receivedBytes } = await startFakeKosServer((socket) => {
      socket.write(welcomeMenu);
    });
    const terminal = new KosTelnetTerminal({
      host: "127.0.0.1",
      port,
      timeoutMs: 500,
    });

    await terminal.connect();
    await terminal.interrupt();
    await waitFor(() =>
      includesSequence(receivedBytes(), [TELNET.IAC, TELNET.IP]),
    );
    terminal.close();

    expect(includesSequence(receivedBytes(), [TELNET.IAC, TELNET.IP])).toBe(
      true,
    );
  });

  test("sends Control-D as a detach byte", async () => {
    const { port, receivedBytes } = await startFakeKosServer((socket) => {
      socket.write(welcomeMenu);
    });
    const terminal = new KosTelnetTerminal({
      host: "127.0.0.1",
      port,
      timeoutMs: 500,
    });

    await terminal.connect();
    await terminal.detach();
    await waitFor(() => receivedBytes().includes(4));
    terminal.close();

    expect(receivedBytes()).toContain(4);
  });
});

async function startFakeKosServer(
  onConnection: (socket: Socket) => void,
): Promise<{
  port: number;
  received: () => string;
  receivedBytes: () => number[];
}> {
  const receivedChunks: Buffer[] = [];
  const server = createServer((socket) => {
    socket.on("data", (chunk) => {
      receivedChunks.push(Buffer.from(chunk));
    });
    onConnection(socket);
  });
  servers.push(server);

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("Fake server did not bind to a TCP port");
  }

  return {
    port: address.port,
    received: () => Buffer.concat(receivedChunks).toString("latin1"),
    receivedBytes: () => Array.from(Buffer.concat(receivedChunks)),
  };
}

async function waitFor(predicate: () => boolean): Promise<void> {
  const startedAt = Date.now();
  while (!predicate()) {
    if (Date.now() - startedAt > 500) {
      throw new Error("Timed out waiting for fake server condition");
    }
    await Bun.sleep(10);
  }
}

function includesSequence(bytes: readonly number[], sequence: readonly number[]): boolean {
  return bytes.some((_, index) =>
    sequence.every((byte, offset) => bytes[index + offset] === byte),
  );
}
