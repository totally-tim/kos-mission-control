import { describe, expect, test } from "bun:test";
import {
  KOS_WELCOME_MENU_VT100_WITH_SPACING_VARIANTS,
  KOS_WELCOME_MENU_WITH_CPUS,
  KOS_WELCOME_MENU_WITH_NONE,
} from "./fixtures";
import { parseWelcomeMenu, stripTerminalEscapes } from "./welcomeMenu";

describe("kOS welcome menu parser", () => {
  test("strips OSC, CSI, private CSI, and charset selection escape sequences", () => {
    expect(stripTerminalEscapes("A\x1b]0;title\x07B\x1b[31mC\x1b[?25lD\x1b(BE")).toBe("ABCDE");
  });

  test("strips ANSI escape sequences before parsing the XTERM header and numbered CPU rows", () => {
    expect(stripTerminalEscapes(KOS_WELCOME_MENU_WITH_CPUS)).not.toContain("\x1b[");

    expect(parseWelcomeMenu(KOS_WELCOME_MENU_WITH_CPUS)).toEqual({
      terminalType: "XTERM",
      size: { columns: 80, rows: 24 },
      cpus: [
        {
          pick: 1,
          menuGuiOpen: false,
          openTelnets: 0,
          vesselName: "Randy Viewer",
          cpuTag: "CX-4181()",
        },
        {
          pick: 2,
          menuGuiOpen: false,
          openTelnets: 2,
          vesselName: "Mun Lander",
          cpuTag: "CORE()",
        },
      ],
    });
  });

  test("parses VT100 headers and documented row shape without depending on exact column spacing", () => {
    expect(parseWelcomeMenu(KOS_WELCOME_MENU_VT100_WITH_SPACING_VARIANTS)).toEqual({
      terminalType: "VT100",
      size: { columns: 100, rows: 32 },
      cpus: [
        {
          pick: 12,
          menuGuiOpen: true,
          openTelnets: 10,
          vesselName: "Deep Space Relay",
          cpuTag: "BOOT-CPU()",
        },
        {
          pick: 13,
          menuGuiOpen: false,
          openTelnets: 1,
          vesselName: "Rescue Tug Alpha",
          cpuTag: "MAIN()",
        },
      ],
    });
  });

  test("handles no CPUs in range", () => {
    expect(parseWelcomeMenu(KOS_WELCOME_MENU_WITH_NONE).cpus).toEqual([]);
  });

  test("parses CPU rows with an empty CPU tag", () => {
    expect(
      parseWelcomeMenu(`
Terminal: type = XTERM, size = 80x24
 [1] no 0 Demo Vessel ()
`),
    ).toEqual({
      terminalType: "XTERM",
      size: { columns: 80, rows: 24 },
      cpus: [
        {
          pick: 1,
          menuGuiOpen: false,
          openTelnets: 0,
          vesselName: "Demo Vessel",
          cpuTag: "",
        },
      ],
    });
  });
});
