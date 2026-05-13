export const KOS_DEFAULT_HOST = "127.0.0.1" as const;
export const KOS_DEFAULT_PORT = 5410 as const;

export const KOS_STATUS_VALUES = [
  "LANDED",
  "SPLASHED",
  "PRELAUNCH",
  "FLYING",
  "SUB_ORBITAL",
  "ORBITING",
  "ESCAPING",
  "DOCKED",
] as const;

export type KosStatus = (typeof KOS_STATUS_VALUES)[number];

export const KOS_DOCUMENTED_FILE_APIS = [
  "EXISTS",
  "DELETEPATH",
  "CREATE",
  "COPYPATH",
  "MOVEPATH",
  "WRITEJSON",
  "READJSON",
  "LOG",
] as const;

export const KOS_RAW_CONTROL_FIELDS = [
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
] as const;

export const KOS_CONFIG_SUFFIXES = [
  "TELNET",
  "TPORT",
  "IPADDRESS",
  "SUPPRESSAUTOPILOT",
] as const;

export const KOS_GROUNDED_DOC_VERSION = "1.4.0.0" as const;
export const KOS_LATEST_RELEASE_AT_PLAN_TIME = "1.5.1.0" as const;
