/**
 * Minimal, diagnostics-first parser for the constrained YAML subset used in
 * Product OS frontmatter: top-level `key: value` scalars, flow sequences
 * (`[a, b]` and `[]`), and a single level of nested mapping (e.g.
 * `implementation:` with indented children).
 *
 * It is intentionally not a general YAML parser — the goal is to report the
 * exact cause and line of a malformed document (unterminated fence, bad
 * indentation, duplicate key) so a single bad file never blocks its healthy
 * siblings from being indexed.
 */

export interface FrontmatterError {
  message: string;
  /** 1-based line number within the document. */
  line: number;
}

export type FrontmatterValue =
  | string
  | string[]
  | null
  | Record<string, string | null>;

export interface ParsedFrontmatter {
  data: Record<string, FrontmatterValue>;
  errors: FrontmatterError[];
  body: string;
  hasFrontmatter: boolean;
}

const KEY_VALUE = /^([A-Za-z0-9_][\w-]*):(.*)$/;

export function parseFrontmatter(content: string): ParsedFrontmatter {
  const normalized = content.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");

  if (lines[0]?.trim() !== "---") {
    return { data: {}, errors: [], body: content, hasFrontmatter: false };
  }

  let closeIdx = -1;
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i].trim() === "---") {
      closeIdx = i;
      break;
    }
  }

  if (closeIdx === -1) {
    return {
      data: {},
      errors: [
        { message: "Frontmatter sin cerrar: falta la línea --- de cierre.", line: 1 },
      ],
      body: "",
      hasFrontmatter: true,
    };
  }

  const fmLines = lines.slice(1, closeIdx);
  const body = lines.slice(closeIdx + 1).join("\n");

  const data: Record<string, FrontmatterValue> = {};
  const errors: FrontmatterError[] = [];
  const seenTop = new Set<string>();

  let lastTopKey: string | null = null;
  let lastTopWasScalar = false;
  const childSeen = new Map<string, Set<string>>();

  fmLines.forEach((raw, index) => {
    const line = index + 2; // account for the opening --- at line 1
    if (raw.trim() === "") {
      return;
    }

    const leadingSpaces = raw.match(/^ */)?.[0].length ?? 0;
    if (raw[leadingSpaces] === "\t") {
      errors.push({
        message: "Indentación con tabulador no permitida; usa espacios.",
        line,
      });
      return;
    }
    const text = raw.trim();

    if (leadingSpaces === 0) {
      const match = KEY_VALUE.exec(text);
      if (!match) {
        errors.push({ message: `Línea de frontmatter no válida: "${text}".`, line });
        lastTopKey = null;
        return;
      }
      const key = match[1];
      const valueStr = match[2].trim();
      if (seenTop.has(key)) {
        errors.push({ message: `Clave duplicada en frontmatter: "${key}".`, line });
      }
      seenTop.add(key);
      data[key] = parseScalarOrList(valueStr);
      lastTopKey = key;
      lastTopWasScalar = valueStr !== "";
      return;
    }

    if (leadingSpaces < 2) {
      errors.push({ message: "Indentación no válida en frontmatter.", line });
      return;
    }

    // Indented line: child of the last top-level key.
    if (lastTopKey === null) {
      errors.push({ message: "Indentación inesperada en frontmatter.", line });
      return;
    }
    if (lastTopWasScalar) {
      errors.push({
        message: `Indentación inesperada bajo "${lastTopKey}".`,
        line,
      });
      return;
    }

    const match = KEY_VALUE.exec(text);
    if (!match) {
      errors.push({ message: `Línea de frontmatter no válida: "${text}".`, line });
      return;
    }
    const childKey = match[1];
    const childValue = match[2].trim();

    const current = data[lastTopKey];
    let obj: Record<string, string | null>;
    if (current === null) {
      obj = {};
      data[lastTopKey] = obj;
      childSeen.set(lastTopKey, new Set());
    } else if (isPlainRecord(current)) {
      obj = current;
    } else {
      errors.push({
        message: `Indentación inesperada bajo "${lastTopKey}".`,
        line,
      });
      return;
    }

    const seen = childSeen.get(lastTopKey);
    if (seen?.has(childKey)) {
      errors.push({
        message: `Clave duplicada "${childKey}" bajo "${lastTopKey}".`,
        line,
      });
    }
    seen?.add(childKey);
    obj[childKey] = childValue === "" ? null : unquote(childValue);
  });

  return { data, errors, body, hasFrontmatter: true };
}

function parseScalarOrList(valueStr: string): FrontmatterValue {
  if (valueStr === "") {
    return null;
  }
  if (valueStr.startsWith("[") && valueStr.endsWith("]")) {
    const inner = valueStr.slice(1, -1).trim();
    if (inner === "") {
      return [];
    }
    return inner
      .split(",")
      .map((item) => unquote(item.trim()))
      .filter((item) => item.length > 0);
  }
  return unquote(valueStr);
}

function unquote(value: string): string {
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }
  return value;
}

function isPlainRecord(
  value: FrontmatterValue,
): value is Record<string, string | null> {
  return (
    typeof value === "object" && value !== null && !Array.isArray(value)
  );
}
