import { afterEach, describe, expect, test } from "bun:test";
import { createServer, type Server, type Socket } from "node:net";
import { createLiveKosBridge } from "./liveBridge";
import { LIVE_TELEMETRY_EXPRESSIONS } from "./liveTelemetry";

const welcomeMenu = `Connected to the kOS Terminal Server.\r
Terminal: type = XTERM, size = 80x24\r
              Pick Open Telnets  Vessel Name (CPU tagname)\r
              ---- ---- -------  --------------------------------\r
               [1]   yes   0     Ariane 5 (RC-001S())\r
--------------------------------------------------------------------------------\r
Choose a CPU to attach to by typing a selection number and pressing\r
return/enter. Or enter [Q] to quit terminal server.\r
--------------------------------------------------------------------------------\r
>`;

const values: Record<keyof typeof LIVE_TELEMETRY_EXPRESSIONS, string> = {
  name: "Ariane 5",
  status: "PRELAUNCH",
  body: "Kerbin",
  latitudeDeg: "-0.0971870124340057",
  longitudeDeg: "-74.5575790405273",
  altitudeM: "95.2243165385444",
  terrainHeightM: "72.4842905262485",
  verticalSpeedMps: "0.0028903618077436",
  surfaceSpeedMps: "3.69873526604189E-05",
  airSpeedMps: "0.00288013231489913",
  orbitalSpeedMps: "174.96698538785",
  apoapsisM: "84.7064240118489",
  periapsisM: "-598435.171054809",
  timeToApoapsisS: "-0.019702623103683",
  timeToPeriapsisS: "275.805853619478",
  orbitalPeriodS: "551.651113703634",
  inclinationDeg: "0.0971876866936105",
  eccentricity: "0.994798204542625",
  pitchDeg: "0.0296628177165985",
  headingDeg: "304.598999023438",
  rollDeg: "180.403625488281",
  massT: "132.102874755859",
  availableThrustKn: "0",
  throttle: "0",
  stageNumber: "4",
};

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

describe("live kOS bridge", () => {
  test("lists CPUs from the welcome menu", async () => {
    const { port } = await startFakeKosServer(() => undefined);
    const bridge = createLiveKosBridge({
      host: "127.0.0.1",
      port,
      cpuPick: 1,
      timeoutMs: 500,
    });

    await expect(bridge.listCpus()).resolves.toEqual([
      {
        pick: 1,
        menuGuiOpen: true,
        openTelnets: 0,
        vesselName: "Ariane 5",
        cpuTag: "RC-001S()",
      },
    ]);
  });

  test("attaches to the selected CPU and reads telemetry commands", async () => {
    const { port, received } = await startFakeKosServer((socket) => {
      const responded = new Set<string>();
      socket.on("data", () => {
        const text = received();
        if (text.includes("1\r")) {
          socket.write("\r\nkOS Operating System\r\nProceed.\r\n");
        }
        for (const [key, value] of Object.entries(values)) {
          const marker = `__KOSMC__${key}|`;
          if (text.includes(`"${key}|" +`) && !responded.has(marker)) {
            responded.add(marker);
            socket.write(`PRINT "${marker}"\r\n${marker}${value}\r\n>`);
          }
        }
      });
    });
    const bridge = createLiveKosBridge({
      host: "127.0.0.1",
      port,
      cpuPick: 1,
      timeoutMs: 1000,
      clock: () => "2026-05-13T12:00:00.000Z",
    });

    const snapshot = await bridge.getVesselSnapshot();

    expect(snapshot.vessel.name).toBe("Ariane 5");
    expect(snapshot.vessel.status).toEqual({ status: "PRELAUNCH" });
    expect(snapshot.vessel.orbitalSpeedMps).toBeCloseTo(174.96698538785);
    expect(received()).toContain('PRINT "__KOSMC__" + "name|" + SHIP:NAME.');
  });

  test("abort sends interrupt and documented release commands without waiting for command echo", async () => {
    const { port, received, receivedBytes } = await startFakeKosServer((socket) => {
      socket.on("data", () => {
        if (received().includes("1\r")) {
          socket.write("\r\nkOS Operating System\r\nProceed.\r\n");
        }
      });
    });
    const bridge = createLiveKosBridge({
      host: "127.0.0.1",
      port,
      cpuPick: 1,
      timeoutMs: 1000,
    });

    await expect(bridge.abort()).resolves.toEqual({ ok: true });
    expect(includesSequence(receivedBytes(), [255, 244])).toBe(true);
    expect(received()).toContain("UNLOCK STEERING.\r");
    expect(received()).toContain("UNLOCK THROTTLE.\r");
    expect(received()).toContain("SET SHIP:CONTROL:NEUTRALIZE TO TRUE.\r");
  });

  test(
    "runs orbit ascent by uploading and launching an onboard kOS program",
    async () => {
      const { port, received } = await startFakeKosServer((socket) => {
      const responded = new Set<string>();
      socket.on("data", (data) => {
        const text = data.toString("latin1");
        if (text.includes("1\r")) {
          socket.write("\r\nkOS Operating System\r\nProceed.\r\n>");
          return;
        }
        if (text.includes('PRINT "__KOSMC_ASCENT__" + "telemetry|"')) {
          socket.write(
            "\r\n__KOSMC_ASCENT__telemetry|PRELAUNCH|95|0|84|-598435|0|0|4|0.99|175\r\n>",
          );
          return;
        }
        if (text.includes("__KOSMC_DEPLOY_OK")) {
          socket.write("\r\n__KOSMC_DEPLOY_OK|True\r\n>");
          return;
        }
        if (text.includes("RUNPATH")) {
          socket.write(
            [
              "\r\n__KOSMC_ASCENT__telemetry|ascent|launch_staging|PRELAUNCH|95|0|84|-598435|0|0|4|0.99|175",
              "__KOSMC_ASCENT__telemetry|ascent|staged_strap_on_burnout|FLYING|21000|700|50000|-550000|80|1100|3|0.9|1600",
              "__KOSMC_ASCENT__complete|complete|orbit_ascent_complete|ORBITING|100100|0|100500|99050|10|0|1|0.01|2240",
              ">",
            ].join("\r\n"),
          );
          return;
        }
        for (const [key, value] of Object.entries(values)) {
          const marker = `__KOSMC__${key}|`;
          if (text.includes(`"${key}|" +`) && !responded.has(marker)) {
            responded.add(marker);
            socket.write(`PRINT "${marker}"\r\n${marker}${value}\r\n>`);
            return;
          }
        }
        if (
          text.includes("IF EXISTS") ||
          text.includes("CREATE(") ||
          text.includes("LOG ") ||
          text.includes("COPYPATH(") ||
          text.includes("DELETEPATH(")
        ) {
          socket.write("\r\n>");
        }
      });
    });
    const bridge = createLiveKosBridge({
      host: "127.0.0.1",
      port,
      cpuPick: 1,
      timeoutMs: 1000,
      clock: () => "2026-05-13T12:00:00.000Z",
    });

    const result = await bridge.runOrbitAscent({
      targetApoapsisM: 100_000,
      targetPeriapsisM: 99_000,
    });

    expect(result.events.map((event) => event.message)).toContain(
      "staged_strap_on_burnout",
    );
    expect(result.events.at(-1)).toMatchObject({
      phase: "complete",
      telemetry: {
        status: "ORBITING",
        apoapsisM: 100500,
        periapsisM: 99050,
      },
    });
    expect(result.finalTelemetry.vessel.name).toBe("Ariane 5");
    expect(received()).toContain('CREATE("0:/kosmc_orbit_ascent_');
    expect(received()).toContain("RCS ON.");
    expect(received()).toContain("strap_on_burnout");
      expect(received()).toContain('RUNPATH("0:/kosmc_orbit_ascent_');
    },
    30_000,
  );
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
    socket.write(welcomeMenu);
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

function includesSequence(bytes: readonly number[], sequence: readonly number[]): boolean {
  return bytes.some((_, index) =>
    sequence.every((byte, offset) => bytes[index + offset] === byte),
  );
}
