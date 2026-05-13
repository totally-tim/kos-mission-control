export function validateKerboscriptTemplate(source: string): string[] {
  const errors: string[] = [];
  const normalized = stripStringLiteralsAndComments(source).toUpperCase();

  if (lockExpressionContainsWait(normalized)) {
    errors.push("lock_expression_contains_wait");
  }

  if (/:\s*CLEAR\b/.test(normalized)) {
    errors.push("uses_undocumented_volume_file_clear");
  }

  if (/:\s*(WRITE|WRITELN)\b/.test(normalized)) {
    errors.push("uses_undocumented_volume_file_write");
  }

  const usesCookedControl = /\bLOCK\s+(THROTTLE|STEERING)\s+TO\b/.test(normalized);
  if (
    usesCookedControl &&
    (!/\bUNLOCK\s+STEERING\s*\./.test(normalized) ||
      !/\bUNLOCK\s+THROTTLE\s*\./.test(normalized))
  ) {
    errors.push("cooked_control_missing_unlock");
  }

  const usesRawControl = normalized.includes("SHIP:CONTROL");
  if (
    usesRawControl &&
    !/\bSET\s+SHIP:CONTROL:NEUTRALIZE\s+TO\s+TRUE\s*\./.test(normalized)
  ) {
    errors.push("raw_control_missing_neutralize");
  }

  return errors;
}

function lockExpressionContainsWait(normalizedSource: string): boolean {
  const lockExpressionPattern = /\bLOCK\s+[A-Z_][A-Z0-9_:]*\s+TO\b/g;
  const matches = normalizedSource.matchAll(lockExpressionPattern);
  for (const match of matches) {
    const expressionStart = match.index + match[0].length;
    const expressionEnd = findStatementEnd(normalizedSource, expressionStart);
    const expression = normalizedSource.slice(expressionStart, expressionEnd);
    if (/\bWAIT\b/.test(expression)) {
      return true;
    }
  }

  return false;
}

function findStatementEnd(source: string, start: number): number {
  for (let index = start; index < source.length; index += 1) {
    if (source[index] !== ".") {
      continue;
    }

    if (isDecimalPoint(source, index)) {
      continue;
    }

    return index;
  }

  return source.length;
}

function isDecimalPoint(source: string, index: number): boolean {
  return isDigit(source[index - 1]) && isDigit(source[index + 1]);
}

function isDigit(value: string | undefined): boolean {
  return value !== undefined && value >= "0" && value <= "9";
}

function stripStringLiteralsAndComments(source: string): string {
  let result = "";
  let index = 0;

  while (index < source.length) {
    const current = source[index];
    const next = source[index + 1];

    if (current === '"') {
      const stripped = stripStringLiteral(source, index);
      result += stripped.text;
      index = stripped.nextIndex;
      continue;
    }

    if (current === "/" && next === "/") {
      const lineEnd = source.indexOf("\n", index + 2);
      if (lineEnd === -1) {
        result += " ".repeat(source.length - index);
        break;
      }

      result += " ".repeat(lineEnd - index);
      index = lineEnd;
      continue;
    }

    if (current === "/" && next === "*") {
      const commentEnd = source.indexOf("*/", index + 2);
      const nextIndex = commentEnd === -1 ? source.length : commentEnd + 2;
      result += preserveNewlinesAsWhitespace(source.slice(index, nextIndex));
      index = nextIndex;
      continue;
    }

    result += current;
    index += 1;
  }

  return result;
}

function stripStringLiteral(source: string, start: number): { text: string; nextIndex: number } {
  let result = " ";
  let index = start + 1;

  while (index < source.length) {
    const current = source[index];
    result += current === "\n" ? "\n" : " ";
    index += 1;

    if (current === "\\" && index < source.length) {
      result += source[index] === "\n" ? "\n" : " ";
      index += 1;
      continue;
    }

    if (current === '"') {
      break;
    }
  }

  return { text: result, nextIndex: index };
}

function preserveNewlinesAsWhitespace(source: string): string {
  return source.replace(/[^\n]/g, " ");
}
