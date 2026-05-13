import { createConnection, type Socket } from "node:net";
import { parseWelcomeMenu, stripTerminalEscapes, type KosWelcomeMenu } from "./welcomeMenu";
import {
  controlDBytes,
  TelnetProtocol,
  telnetInterruptBytes,
} from "./telnetProtocol";

export type KosTelnetTerminalOptions = {
  host: string;
  port: number;
  timeoutMs?: number;
  terminalType?: "XTERM" | "VT100";
  columns?: number;
  rows?: number;
};

export type ExecuteCommandOptions = {
  marker?: string;
  markerOccurrences?: number;
};

export class KosTelnetTerminal {
  private readonly options: Required<
    Pick<KosTelnetTerminalOptions, "timeoutMs" | "terminalType" | "columns" | "rows">
  > &
    Pick<KosTelnetTerminalOptions, "host" | "port">;
  private readonly protocol: TelnetProtocol;
  private socket: Socket | undefined;
  private output = "";
  private socketError: Error | undefined;

  constructor(options: KosTelnetTerminalOptions) {
    this.options = {
      host: options.host,
      port: options.port,
      timeoutMs: options.timeoutMs ?? 3000,
      terminalType: options.terminalType ?? "XTERM",
      columns: options.columns ?? 80,
      rows: options.rows ?? 24,
    };
    this.protocol = new TelnetProtocol({
      terminalType: this.options.terminalType,
      columns: this.options.columns,
      rows: this.options.rows,
    });
  }

  async connect(): Promise<void> {
    if (this.socket) return;

    const socket = createConnection({
      host: this.options.host,
      port: this.options.port,
    });
    this.socket = socket;
    socket.setNoDelay(true);
    socket.on("data", (chunk: Buffer) => {
      const result = this.protocol.receive(Uint8Array.from(chunk));
      for (const response of result.responses) {
        socket.write(response);
      }
      if (result.text.length > 0) {
        this.output += result.text;
      }
    });
    socket.on("error", (error) => {
      this.socketError = error;
    });

    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error(`Timed out connecting to ${this.options.host}:${this.options.port}`));
      }, this.options.timeoutMs);

      socket.once("connect", () => {
        clearTimeout(timeout);
        resolve();
      });
      socket.once("error", (error) => {
        clearTimeout(timeout);
        reject(error);
      });
    });
  }

  async readWelcomeMenu(): Promise<KosWelcomeMenu> {
    await this.connect();
    await this.waitFor((text) => {
      const clean = stripTerminalEscapes(text);
      return (
        clean.includes("Terminal:") &&
        (clean.includes("Choose a CPU") || clean.includes("<NONE>")) &&
        promptIsReady(clean)
      );
    }, 0);
    await this.waitForSilence(150);
    return parseWelcomeMenu(this.output);
  }

  async attachCpu(pick: number): Promise<string> {
    let lastGarbledOutput = "";

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const start = this.output.length;
      this.write(`${pick}\r`);
      const output = await this.waitForOutputToSettle(start);
      if (output.includes("No such number")) {
        throw new Error(`kOS CPU selection failed: ${oneLine(output)}`);
      }
      if (!output.includes("Garbled selection")) {
        return output;
      }

      lastGarbledOutput = output;
      await this.waitForSilence(250);
    }

    throw new Error(`kOS CPU selection failed: ${oneLine(lastGarbledOutput)}`);
  }

  async executeCommand(
    command: string,
    options: ExecuteCommandOptions = {},
  ): Promise<string> {
    const start = this.output.length;
    this.write(`${command}\r`);
    const markerOccurrences = options.markerOccurrences ?? 1;
    return this.waitFor((text) => {
      const clean = stripTerminalEscapes(text);
      if (options.marker) {
        return countOccurrences(clean, options.marker) >= markerOccurrences;
      }
      return promptIsReady(clean);
    }, start);
  }

  sendLine(command: string): void {
    this.write(`${command}\r`);
  }

  getOutputLength(): number {
    return this.output.length;
  }

  readOutputSince(start: number): string {
    return stripTerminalEscapes(this.output.slice(start));
  }

  async interrupt(): Promise<void> {
    this.write(telnetInterruptBytes());
  }

  async detach(): Promise<void> {
    this.write(controlDBytes());
    await Bun.sleep(100);
  }

  close(): void {
    this.socket?.destroy();
    this.socket = undefined;
  }

  private write(data: string | Uint8Array): void {
    if (!this.socket || this.socket.destroyed) {
      throw new Error("kOS telnet terminal is not connected");
    }
    this.socket.write(data);
  }

  private async waitFor(
    predicate: (textSinceStart: string) => boolean,
    start: number,
  ): Promise<string> {
    const startedAt = Date.now();
    while (true) {
      if (this.socketError) {
        throw this.socketError;
      }

      const text = this.output.slice(start);
      if (predicate(text)) {
        return stripTerminalEscapes(text);
      }

      if (Date.now() - startedAt > this.options.timeoutMs) {
        throw new Error(
          `Timed out waiting for kOS terminal output from ${this.options.host}:${this.options.port}`,
        );
      }

      await Bun.sleep(10);
    }
  }

  private async waitForOutputToSettle(start: number): Promise<string> {
    const startedAt = Date.now();
    let lastLength = this.output.length;
    let lastChangedAt = Date.now();

    while (true) {
      if (this.socketError) {
        throw this.socketError;
      }

      if (this.output.length !== lastLength) {
        lastLength = this.output.length;
        lastChangedAt = Date.now();
      }

      const text = this.output.slice(start);
      if (text.length > 0 && Date.now() - lastChangedAt >= 150) {
        return stripTerminalEscapes(text);
      }

      if (Date.now() - startedAt > this.options.timeoutMs) {
        throw new Error(
          `Timed out waiting for kOS terminal output from ${this.options.host}:${this.options.port}`,
        );
      }

      await Bun.sleep(10);
    }
  }

  private async waitForSilence(settleMs: number): Promise<void> {
    const startedAt = Date.now();
    let lastLength = this.output.length;
    let lastChangedAt = Date.now();

    while (true) {
      if (this.socketError) {
        throw this.socketError;
      }

      if (this.output.length !== lastLength) {
        lastLength = this.output.length;
        lastChangedAt = Date.now();
      }

      if (Date.now() - lastChangedAt >= settleMs) {
        return;
      }

      if (Date.now() - startedAt > this.options.timeoutMs) {
        throw new Error(
          `Timed out waiting for kOS terminal output from ${this.options.host}:${this.options.port}`,
        );
      }

      await Bun.sleep(10);
    }
  }
}

function promptIsReady(text: string): boolean {
  return />_?\s*$/.test(text);
}

function countOccurrences(text: string, marker: string): number {
  let count = 0;
  let index = 0;
  while (true) {
    const nextIndex = text.indexOf(marker, index);
    if (nextIndex === -1) return count;
    count += 1;
    index = nextIndex + marker.length;
  }
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}
