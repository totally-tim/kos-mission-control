export const TELNET = {
  SE: 240,
  IP: 244,
  SB: 250,
  WILL: 251,
  WONT: 252,
  DO: 253,
  DONT: 254,
  IAC: 255,
  ECHO: 1,
  SUPPRESS_GO_AHEAD: 3,
  TERMINAL_TYPE: 24,
  NAWS: 31,
  TTYPE_IS: 0,
  TTYPE_SEND: 1,
} as const;

type TelnetState =
  | "data"
  | "command"
  | "negotiation"
  | "subnegotiation-option"
  | "subnegotiation-data"
  | "subnegotiation-command";

export type TelnetProtocolOptions = {
  terminalType: "XTERM" | "VT100";
  columns?: number;
  rows?: number;
};

export type TelnetReceiveResult = {
  text: string;
  responses: Uint8Array[];
};

export class TelnetProtocol {
  private readonly terminalType: "XTERM" | "VT100";
  private readonly columns: number;
  private readonly rows: number;
  private state: TelnetState = "data";
  private negotiationCommand = 0;
  private subnegotiationOption = 0;
  private subnegotiationData: number[] = [];
  private readonly decoder = new TextDecoder("latin1");
  private readonly localWillOptions = new Set<number>();
  private readonly remoteWillOptions = new Set<number>();

  constructor(options: TelnetProtocolOptions) {
    this.terminalType = options.terminalType;
    this.columns = options.columns ?? 80;
    this.rows = options.rows ?? 24;
  }

  receive(chunk: Uint8Array): TelnetReceiveResult {
    const textBytes: number[] = [];
    const responses: Uint8Array[] = [];

    for (const byte of chunk) {
      switch (this.state) {
        case "data":
          if (byte === TELNET.IAC) {
            this.state = "command";
          } else {
            textBytes.push(byte);
          }
          break;

        case "command":
          this.handleCommandByte(byte, textBytes, responses);
          break;

        case "negotiation":
          responses.push(...this.respondToNegotiation(this.negotiationCommand, byte));
          this.state = "data";
          break;

        case "subnegotiation-option":
          this.subnegotiationOption = byte;
          this.subnegotiationData = [];
          this.state = "subnegotiation-data";
          break;

        case "subnegotiation-data":
          if (byte === TELNET.IAC) {
            this.state = "subnegotiation-command";
          } else {
            this.subnegotiationData.push(byte);
          }
          break;

        case "subnegotiation-command":
          if (byte === TELNET.IAC) {
            this.subnegotiationData.push(TELNET.IAC);
            this.state = "subnegotiation-data";
          } else if (byte === TELNET.SE) {
            responses.push(
              ...this.respondToSubnegotiation(
                this.subnegotiationOption,
                this.subnegotiationData,
              ),
            );
            this.state = "data";
          } else {
            this.state = "subnegotiation-data";
          }
          break;
      }
    }

    return {
      text: this.decoder.decode(Uint8Array.from(textBytes)),
      responses,
    };
  }

  private handleCommandByte(
    byte: number,
    textBytes: number[],
    responses: Uint8Array[],
  ): void {
    switch (byte) {
      case TELNET.IAC:
        textBytes.push(TELNET.IAC);
        this.state = "data";
        return;
      case TELNET.DO:
      case TELNET.DONT:
      case TELNET.WILL:
      case TELNET.WONT:
        this.negotiationCommand = byte;
        this.state = "negotiation";
        return;
      case TELNET.SB:
        this.state = "subnegotiation-option";
        return;
      default:
        this.state = "data";
    }
  }

  private respondToNegotiation(command: number, option: number): Uint8Array[] {
    if (command === TELNET.DO) {
      if (this.localWillOptions.has(option)) {
        return [];
      }
      if (option === TELNET.TERMINAL_TYPE) {
        this.localWillOptions.add(option);
        return [telnetCommand(TELNET.WILL, option)];
      }
      if (option === TELNET.NAWS) {
        this.localWillOptions.add(option);
        return [telnetCommand(TELNET.WILL, option), this.nawsResponse()];
      }
      if (option === TELNET.SUPPRESS_GO_AHEAD) {
        this.localWillOptions.add(option);
        return [telnetCommand(TELNET.WILL, option)];
      }
      return [telnetCommand(TELNET.WONT, option)];
    }

    if (command === TELNET.WILL) {
      if (this.remoteWillOptions.has(option)) {
        return [];
      }
      if (option === TELNET.ECHO || option === TELNET.SUPPRESS_GO_AHEAD) {
        this.remoteWillOptions.add(option);
        return [telnetCommand(TELNET.DO, option)];
      }
      return [telnetCommand(TELNET.DONT, option)];
    }

    if (command === TELNET.DONT) {
      this.localWillOptions.delete(option);
    }

    if (command === TELNET.WONT) {
      this.remoteWillOptions.delete(option);
    }

    return [];
  }

  private respondToSubnegotiation(option: number, data: readonly number[]): Uint8Array[] {
    if (option === TELNET.TERMINAL_TYPE && data[0] === TELNET.TTYPE_SEND) {
      return [terminalTypeResponse(this.terminalType)];
    }
    return [];
  }

  private nawsResponse(): Uint8Array {
    return Uint8Array.from([
      TELNET.IAC,
      TELNET.SB,
      TELNET.NAWS,
      ...uint16(this.columns),
      ...uint16(this.rows),
      TELNET.IAC,
      TELNET.SE,
    ]);
  }
}

export function telnetCommand(command: number, option: number): Uint8Array {
  return Uint8Array.of(TELNET.IAC, command, option);
}

export function telnetInterruptBytes(): Uint8Array {
  return Uint8Array.of(TELNET.IAC, TELNET.IP);
}

export function controlDBytes(): Uint8Array {
  return Uint8Array.of(4);
}

function terminalTypeResponse(terminalType: "XTERM" | "VT100"): Uint8Array {
  return Uint8Array.from([
    TELNET.IAC,
    TELNET.SB,
    TELNET.TERMINAL_TYPE,
    TELNET.TTYPE_IS,
    ...new TextEncoder().encode(terminalType),
    TELNET.IAC,
    TELNET.SE,
  ]);
}

function uint16(value: number): [number, number] {
  return [(value >> 8) & 0xff, value & 0xff];
}
