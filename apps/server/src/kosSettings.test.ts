import { describe, expect, test } from "bun:test";
import { KOS_DEFAULT_HOST, KOS_DEFAULT_PORT } from "@kosmc/core";
import {
  parseKosConnectRequest,
  parseKosConnectionRequest,
} from "./kosSettings";

describe("kOS connection settings", () => {
  test("defaults to the documented kOS telnet host and port", () => {
    expect(parseKosConnectionRequest({})).toEqual({
      host: KOS_DEFAULT_HOST,
      port: KOS_DEFAULT_PORT,
      warning: null,
    });
  });

  test("accepts a Tailscale host and returns a non-loopback warning", () => {
    expect(
      parseKosConnectionRequest({
        host: "ksp-host.tailnet.example",
        port: 5410,
      }),
    ).toEqual({
      host: "ksp-host.tailnet.example",
      port: 5410,
      warning:
        "kOS telnet is unauthenticated and unencrypted; use only on a trusted private network.",
    });
  });

  test("rejects invalid ports", () => {
    for (const port of [0, 65536, 5410.5, "5410"]) {
      expect(() => parseKosConnectionRequest({ port })).toThrow(
        "Invalid kOS telnet port",
      );
    }
  });

  test("requires a positive CPU pick for live connect", () => {
    expect(() =>
      parseKosConnectRequest({
        host: "ksp-host.tailnet.example",
        port: 5410,
      }),
    ).toThrow("A live kOS CPU pick is required");

    expect(
      parseKosConnectRequest({
        host: "ksp-host.tailnet.example",
        port: 5410,
        cpuPick: 1,
      }),
    ).toMatchObject({
      host: "ksp-host.tailnet.example",
      port: 5410,
      cpuPick: 1,
    });
  });
});
