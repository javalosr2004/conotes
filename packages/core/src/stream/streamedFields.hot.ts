export interface StreamedField {
  text: string;
  done: boolean;
}

type Place =
  | "start"
  | "key-or-end"
  | "key"
  | "colon"
  | "value"
  | "string"
  | "other"
  | "end";

const quote = 34;
const backslash = 92;
const simpleEscapes: Record<string, string> = {
  '"': '"',
  "\\": "\\",
  "/": "/",
  b: "\b",
  f: "\f",
  n: "\n",
  r: "\r",
  t: "\t",
};

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isSpace(char: string): boolean {
  return char === " " || char === "\n" || char === "\r" || char === "\t";
}

export class StreamedFields {
  readonly fields = new Map<string, StreamedField>();
  private place: Place = "start";
  private key = "";
  private escape: string | null = null;
  private held = "";
  private field: StreamedField | null = null;
  private depth = 0;
  private inNestedString = false;
  private nestedEscape = false;

  push(chunk: string): void {
    let index = 0;
    while (index < chunk.length && this.place !== "end") {
      index =
        this.place === "key" || this.place === "string"
          ? this.readString(chunk, index)
          : this.place === "other"
            ? this.skipValue(chunk, index)
            : this.readSyntax(chunk, index);
    }
  }

  private readSyntax(chunk: string, index: number): number {
    const char = chunk.charAt(index);
    if (isSpace(char)) return index + 1;
    switch (this.place) {
      case "start":
        this.place = char === "{" ? "key-or-end" : "end";
        return index + 1;
      case "key-or-end":
        if (char === '"') {
          this.key = "";
          this.place = "key";
        } else if (char === "}") this.place = "end";
        return index + 1;
      case "colon":
        if (char === ":") this.place = "value";
        return index + 1;
      case "key":
      case "string":
      case "other":
      case "end":
        return chunk.length;
      case "value":
        if (char === '"') {
          this.field = { text: "", done: false };
          this.fields.set(this.key, this.field);
          this.place = "string";
          return index + 1;
        }
        this.place = "other";
        this.depth = 0;
        this.inNestedString = false;
        this.nestedEscape = false;
        return index;
    }
  }

  private readString(chunk: string, index: number): number {
    if (this.escape !== null) return this.readEscape(chunk, index);
    let end = index;
    while (end < chunk.length) {
      const code = chunk.charCodeAt(end);
      if (code === quote || code === backslash) break;
      end += 1;
    }
    if (end > index) this.append(chunk.slice(index, end));
    if (end === chunk.length) return end;
    if (chunk.charCodeAt(end) === backslash) {
      this.escape = "";
      return end + 1;
    }
    this.closeString();
    return end + 1;
  }

  private readEscape(chunk: string, index: number): number {
    const escape = this.escape ?? "";
    if (escape === "") {
      const char = chunk.charAt(index);
      if (char === "u") {
        this.escape = "u";
        return index + 1;
      }
      this.escape = null;
      this.append(simpleEscapes[char] ?? char);
      return index + 1;
    }
    const wanted = 5 - escape.length;
    const digits = chunk.slice(index, index + wanted);
    this.escape = escape + digits;
    if (this.escape.length < 5) return index + digits.length;
    const code = Number.parseInt(this.escape.slice(1), 16);
    this.escape = null;
    this.append(Number.isNaN(code) ? "" : String.fromCharCode(code));
    return index + digits.length;
  }

  private append(text: string): void {
    if (this.place === "key") {
      this.key += text;
      return;
    }
    const field = this.field;
    if (field === null) return;
    let next = this.held + text;
    this.held = "";
    if (next.length > 0 && isHighSurrogate(next.charCodeAt(next.length - 1))) {
      this.held = next.slice(-1);
      next = next.slice(0, -1);
    }
    field.text += next;
  }

  private closeString(): void {
    if (this.place === "key") {
      this.place = "colon";
      return;
    }
    if (this.field !== null) {
      this.field.text += this.held;
      this.field.done = true;
    }
    this.held = "";
    this.field = null;
    this.place = "key-or-end";
  }

  private skipValue(chunk: string, index: number): number {
    for (let at = index; at < chunk.length; at += 1) {
      const char = chunk.charAt(at);
      if (this.inNestedString) {
        if (this.nestedEscape) this.nestedEscape = false;
        else if (char === "\\") this.nestedEscape = true;
        else if (char === '"') this.inNestedString = false;
      } else if (char === '"') this.inNestedString = true;
      else if (char === "{" || char === "[") this.depth += 1;
      else if ((char === "}" || char === "]") && this.depth > 0) {
        this.depth -= 1;
      } else if (this.depth === 0 && (char === "," || char === "}")) {
        this.place = char === "," ? "key-or-end" : "end";
        return at + 1;
      }
    }
    return chunk.length;
  }
}
