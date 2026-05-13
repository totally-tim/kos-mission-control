import { describe, expect, test } from "bun:test";
import {
  TELNET,
  TelnetProtocol,
  telnetInterruptBytes,
} from "./telnetProtocol";

function bytes(...values: number[]): Uint8Array {
  return Uint8Array.of(...values);
}

function text(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

function flatten(chunks: readonly Uint8Array[]): number[] {
  return chunks.flatMap((chunk) => Array.from(chunk));
}

describe("telnet protocol negotiation", () => {
  test("identifies as XTERM when kOS requests terminal type", () => {
    const protocol = new TelnetProtocol({ terminalType: "XTERM" });

    const first = protocol.receive(
      bytes(TELNET.IAC, TELNET.DO, TELNET.TERMINAL_TYPE),
    );
    const second = protocol.receive(
      bytes(
        TELNET.IAC,
        TELNET.SB,
        TELNET.TERMINAL_TYPE,
        TELNET.TTYPE_SEND,
        TELNET.IAC,
        TELNET.SE,
      ),
    );

    expect(flatten(first.responses)).toEqual([
      TELNET.IAC,
      TELNET.WILL,
      TELNET.TERMINAL_TYPE,
    ]);
    expect(flatten(second.responses)).toEqual([
      TELNET.IAC,
      TELNET.SB,
      TELNET.TERMINAL_TYPE,
      TELNET.TTYPE_IS,
      88,
      84,
      69,
      82,
      77,
      TELNET.IAC,
      TELNET.SE,
    ]);
  });

  test("announces an 80x24 NAWS terminal when kOS asks for window size", () => {
    const protocol = new TelnetProtocol({
      terminalType: "XTERM",
      columns: 80,
      rows: 24,
    });

    const result = protocol.receive(bytes(TELNET.IAC, TELNET.DO, TELNET.NAWS));

    expect(flatten(result.responses)).toEqual([
      TELNET.IAC,
      TELNET.WILL,
      TELNET.NAWS,
      TELNET.IAC,
      TELNET.SB,
      TELNET.NAWS,
      0,
      80,
      0,
      24,
      TELNET.IAC,
      TELNET.SE,
    ]);
  });

  test("accepts server echo and suppress-go-ahead while refusing unknown options", () => {
    const protocol = new TelnetProtocol({ terminalType: "XTERM" });

    const result = protocol.receive(
      bytes(
        TELNET.IAC,
        TELNET.WILL,
        TELNET.ECHO,
        TELNET.IAC,
        TELNET.WILL,
        TELNET.SUPPRESS_GO_AHEAD,
        TELNET.IAC,
        TELNET.DO,
        77,
      ),
    );

    expect(flatten(result.responses)).toEqual([
      TELNET.IAC,
      TELNET.DO,
      TELNET.ECHO,
      TELNET.IAC,
      TELNET.DO,
      TELNET.SUPPRESS_GO_AHEAD,
      TELNET.IAC,
      TELNET.WONT,
      77,
    ]);
  });

  test("does not re-acknowledge an option that is already negotiated", () => {
    const protocol = new TelnetProtocol({ terminalType: "XTERM" });

    const first = protocol.receive(
      bytes(TELNET.IAC, TELNET.WILL, TELNET.ECHO),
    );
    const repeated = protocol.receive(
      bytes(TELNET.IAC, TELNET.WILL, TELNET.ECHO),
    );

    expect(flatten(first.responses)).toEqual([
      TELNET.IAC,
      TELNET.DO,
      TELNET.ECHO,
    ]);
    expect(repeated.responses).toEqual([]);
  });

  test("strips telnet command bytes while preserving terminal text", () => {
    const protocol = new TelnetProtocol({ terminalType: "XTERM" });

    const result = protocol.receive(
      new Uint8Array([
        ...text("Connected"),
        TELNET.IAC,
        TELNET.DO,
        TELNET.TERMINAL_TYPE,
        ...text("\r\n>"),
      ]),
    );

    expect(result.text).toBe("Connected\r\n>");
    expect(flatten(result.responses)).toEqual([
      TELNET.IAC,
      TELNET.WILL,
      TELNET.TERMINAL_TYPE,
    ]);
  });

  test("preserves escaped IAC bytes in terminal text", () => {
    const protocol = new TelnetProtocol({ terminalType: "XTERM" });

    const result = protocol.receive(
      bytes(65, TELNET.IAC, TELNET.IAC, 66),
    );

    expect(result.text).toBe("A\u00ffB");
    expect(result.responses).toEqual([]);
  });

  test("encodes Control-C as telnet interrupt process", () => {
    expect(Array.from(telnetInterruptBytes())).toEqual([
      TELNET.IAC,
      TELNET.IP,
    ]);
  });
});
