import { createHash } from "node:crypto";
import { basename, join } from "node:path";
import { kerboscriptStringLiteral } from "./orbitAscentProgram";

export type UploadChunk = {
  sequence: number;
  text: string;
  byteLength: number;
};

export type RemoteUploadPlan = {
  finalPath: string;
  tempPath: string;
  metadataPath: string;
  normalizedSource: string;
  sha256: string;
  byteLength: number;
  lineCount: number;
  chunks: UploadChunk[];
  commands: string[];
};

export type SameMachineInstallPlan = {
  sourcePath: string;
  installedPath: string;
  runPath: string;
  scriptHash: string;
  byteLength: number;
};

export function buildRemoteUploadPlan(input: {
  source: string;
  finalPath: string;
  chunkSize?: number;
}): RemoteUploadPlan {
  const normalizedSource = normalizeSource(input.source);
  const sha256 = scriptHash(normalizedSource);
  const chunkSize = input.chunkSize ?? 900;
  const chunks = chunkSource(normalizedSource, chunkSize);
  const tempPath = `${input.finalPath}.tmp`;
  const metadataPath = `${input.finalPath}.meta.json`;
  const metadata = {
    finalPath: input.finalPath,
    tempPath,
    byteLength: Buffer.byteLength(normalizedSource, "utf8"),
    lineCount: lineCount(normalizedSource),
    sha256,
    chunks: chunks.length,
  };

  const commands = [
    `IF EXISTS(${ks(tempPath)}) { DELETEPATH(${ks(tempPath)}). }.`,
    `IF EXISTS(${ks(metadataPath)}) { DELETEPATH(${ks(metadataPath)}). }.`,
    `CREATE(${ks(tempPath)}).`,
    ...chunks.map((chunk) => `LOG ${ks(chunk.text)} TO ${ks(tempPath)}.`),
    `WRITEJSON(${ks(JSON.stringify(metadata))}, ${ks(metadataPath)}).`,
    `IF EXISTS(${ks(input.finalPath)}) { DELETEPATH(${ks(input.finalPath)}). }.`,
    `COPYPATH(${ks(tempPath)}, ${ks(input.finalPath)}).`,
    `DELETEPATH(${ks(tempPath)}).`,
  ];

  return {
    finalPath: input.finalPath,
    tempPath,
    metadataPath,
    normalizedSource,
    sha256,
    byteLength: metadata.byteLength,
    lineCount: metadata.lineCount,
    chunks,
    commands,
  };
}

export function buildSameMachineInstallPlan(input: {
  source: string;
  shipsScriptPath: string;
  missionId: string;
  scriptHash?: string;
}): SameMachineInstallPlan {
  const normalizedSource = normalizeSource(input.source);
  const scriptHashValue = input.scriptHash ?? scriptHash(normalizedSource);
  const fileName = `${scriptHashValue.replace("sha256:", "")}.ks`;
  const sourcePath = join(
    input.shipsScriptPath,
    "generated-scripts",
    input.missionId,
    fileName,
  );
  return {
    sourcePath,
    installedPath: sourcePath,
    runPath: `0:/generated-scripts/${input.missionId}/${basename(fileName)}`,
    scriptHash: scriptHashValue,
    byteLength: Buffer.byteLength(normalizedSource, "utf8"),
  };
}

export function verifyInstalledScript(input: {
  expectedHash: string;
  reportedHash: string;
  expectedBytes: number;
  reportedBytes: number;
}): void {
  if (input.expectedHash !== input.reportedHash) {
    throw new Error("installed script hash mismatch");
  }
  if (input.expectedBytes !== input.reportedBytes) {
    throw new Error("installed script byte count mismatch");
  }
}

export function normalizeSource(source: string): string {
  return source.replace(/\r\n?/g, "\n");
}

export function scriptHash(source: string): string {
  return `sha256:${createHash("sha256").update(source).digest("hex")}`;
}

function chunkSource(source: string, chunkSize: number): UploadChunk[] {
  if (!Number.isInteger(chunkSize) || chunkSize < 1) {
    throw new Error("chunkSize must be a positive integer");
  }
  const chunks: UploadChunk[] = [];
  for (let offset = 0; offset < source.length; offset += chunkSize) {
    const text = source.slice(offset, offset + chunkSize);
    chunks.push({
      sequence: chunks.length,
      text,
      byteLength: Buffer.byteLength(text, "utf8"),
    });
  }
  if (chunks.length === 0) {
    chunks.push({ sequence: 0, text: "", byteLength: 0 });
  }
  return chunks;
}

function lineCount(source: string): number {
  if (source.length === 0) return 0;
  return source.endsWith("\n")
    ? source.split("\n").length - 1
    : source.split("\n").length;
}

function ks(value: string): string {
  return kerboscriptStringLiteral(value);
}
