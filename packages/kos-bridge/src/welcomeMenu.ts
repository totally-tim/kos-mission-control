export type KosCpuMenuRow = {
  pick: number;
  menuGuiOpen: boolean;
  openTelnets: number;
  vesselName: string;
  cpuTag: string;
};

export type KosWelcomeMenu = {
  terminalType: "XTERM" | "VT100" | "UNKNOWN";
  size: { columns: number; rows: number };
  cpus: KosCpuMenuRow[];
};

const CONTROL_STRING_ESCAPE = /\x1B(?:\][\s\S]*?(?:\x07|\x1B\\)|[PX^_][\s\S]*?\x1B\\)/g;
const CSI_ESCAPE = /\x1B\[[0-?]*[ -/]*[@-~]/g;
const CHARSET_SELECTION_ESCAPE = /\x1B[()*+\-./][0-~]/g;
const SINGLE_CHARACTER_ESCAPE = /\x1B[@-Z\\-_]/g;
const HEADER_PATTERN = /Terminal:\s*type\s*=\s*(\w+)\s*,\s*size\s*=\s*(\d+)\s*x\s*(\d+)/i;
const CPU_ROW_PATTERN = /^\s*\[(\d+)]\s+(yes|no)\s+(\d+)\s+(.+)\s+\((.*)\)\s*$/i;

export function stripTerminalEscapes(input: string): string {
  return input
    .replace(CONTROL_STRING_ESCAPE, "")
    .replace(CSI_ESCAPE, "")
    .replace(CHARSET_SELECTION_ESCAPE, "")
    .replace(SINGLE_CHARACTER_ESCAPE, "");
}

export function parseWelcomeMenu(input: string): KosWelcomeMenu {
  const text = stripTerminalEscapes(input);
  const header = text.match(HEADER_PATTERN);
  const terminalType = parseTerminalType(header?.[1]);

  return {
    terminalType,
    size: {
      columns: Number(header?.[2] ?? 0),
      rows: Number(header?.[3] ?? 0),
    },
    cpus: text.split(/\r\n|\n|\r/).flatMap((line) => {
      const row = parseCpuRow(line);
      return row === null ? [] : [row];
    }),
  };
}

function parseTerminalType(value: string | undefined): KosWelcomeMenu["terminalType"] {
  const terminalType = value?.toUpperCase();
  if (terminalType === "XTERM" || terminalType === "VT100") {
    return terminalType;
  }
  return "UNKNOWN";
}

function parseCpuRow(line: string): KosCpuMenuRow | null {
  const match = line.match(CPU_ROW_PATTERN);
  if (match === null) {
    return null;
  }

  const [, pick, menuGuiOpen, openTelnets, vesselName, cpuTag] = match;
  if (
    pick === undefined ||
    menuGuiOpen === undefined ||
    openTelnets === undefined ||
    vesselName === undefined ||
    cpuTag === undefined
  ) {
    return null;
  }

  return {
    pick: Number(pick),
    menuGuiOpen: menuGuiOpen.toLowerCase() === "yes",
    openTelnets: Number(openTelnets),
    vesselName: vesselName.trim(),
    cpuTag: cpuTag.trim(),
  };
}
