import { describe, expect, test } from "bun:test";
import {
  KOS_CONFIG_SUFFIXES,
  KOS_DEFAULT_HOST,
  KOS_DEFAULT_PORT,
  KOS_DOCUMENTED_FILE_APIS,
  KOS_GROUNDED_DOC_VERSION,
  KOS_LATEST_RELEASE_AT_PLAN_TIME,
  KOS_RAW_CONTROL_FIELDS,
  KOS_STATUS_VALUES,
} from "./kos";

describe("kOS documented constants", () => {
  test("uses documented telnet defaults", () => {
    expect(KOS_DEFAULT_HOST).toBe("127.0.0.1");
    expect(KOS_DEFAULT_PORT).toBe(5410);
  });

  test("normalizes only documented vessel statuses", () => {
    expect(KOS_STATUS_VALUES).toEqual([
      "LANDED",
      "SPLASHED",
      "PRELAUNCH",
      "FLYING",
      "SUB_ORBITAL",
      "ORBITING",
      "ESCAPING",
      "DOCKED",
    ]);
  });

  test("uses the exact documented file API set", () => {
    expect(KOS_DOCUMENTED_FILE_APIS).toEqual([
      "EXISTS",
      "DELETEPATH",
      "CREATE",
      "COPYPATH",
      "MOVEPATH",
      "WRITEJSON",
      "READJSON",
      "LOG",
    ]);
    expect(KOS_DOCUMENTED_FILE_APIS).not.toContain("OPEN:CLEAR");
    expect(KOS_DOCUMENTED_FILE_APIS).not.toContain("WRITE");
    expect(KOS_DOCUMENTED_FILE_APIS).not.toContain("WRITELN");
  });

  test("tracks documented config suffixes", () => {
    expect(KOS_CONFIG_SUFFIXES).toEqual([
      "TELNET",
      "TPORT",
      "IPADDRESS",
      "SUPPRESSAUTOPILOT",
    ]);
  });

  test("records grounded docs version and latest release at plan time", () => {
    expect(KOS_GROUNDED_DOC_VERSION).toBe("1.4.0.0");
    expect(KOS_LATEST_RELEASE_AT_PLAN_TIME).toBe("1.5.1.0");
  });

  test("contains raw control fields used by plane controller", () => {
    expect(KOS_RAW_CONTROL_FIELDS).toEqual([
      "MAINTHROTTLE",
      "YAW",
      "PITCH",
      "ROLL",
      "FORE",
      "STARBOARD",
      "TOP",
      "WHEELSTEER",
      "WHEELTHROTTLE",
      "NEUTRALIZE",
    ]);
  });
});
