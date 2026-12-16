import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import { StreamedFields } from "./streamedFields.hot";

const runs = { numRuns: 300 };

function fed(chunks: readonly string[]): StreamedFields {
  const fields = new StreamedFields();
  for (const chunk of chunks) fields.push(chunk);
  return fields;
}

function texts(fields: StreamedFields): Record<string, [string, boolean]> {
  return Object.fromEntries(
    [...fields.fields].map(([name, field]) => [name, [field.text, field.done]]),
  );
}

function splitAt(text: string, cuts: readonly number[]): string[] {
  const points = [...new Set(cuts.map((cut) => cut % (text.length + 1)))].sort(
    (a, b) => a - b,
  );
  const chunks: string[] = [];
  let start = 0;
  for (const point of points) {
    chunks.push(text.slice(start, point));
    start = point;
  }
  chunks.push(text.slice(start));
  return chunks;
}

const isHigh = (code: number): boolean => code >= 0xd800 && code <= 0xdbff;
const isLow = (code: number): boolean => code >= 0xdc00 && code <= 0xdfff;

const valueArbitrary = fc.oneof(
  fc.string({ unit: "binary" }),
  fc.string({ unit: fc.constantFrom('"', "\\", "\n", "\t", "/", "é", "😀") }),
  fc.string({ unit: "grapheme" }),
);
const inputArbitrary = fc.dictionary(
  fc.string({ unit: "binary", maxLength: 12 }),
  fc.oneof(
    { weight: 4, arbitrary: valueArbitrary },
    { weight: 1, arbitrary: fc.jsonValue() },
  ),
  { maxKeys: 5 },
);

test("string fields stream as they are written and close when their string does", () => {
  const fields = new StreamedFields();
  fields.push('{"file_path": "/w/Road');
  assert.deepEqual(texts(fields), { file_path: ["/w/Road", false] });
  fields.push('map.md", "content": "# Title\\n\\nHello');
  assert.deepEqual(texts(fields), {
    file_path: ["/w/Roadmap.md", true],
    content: ["# Title\n\nHello", false],
  });
  fields.push(' \\"there\\""}');
  assert.deepEqual(texts(fields), {
    file_path: ["/w/Roadmap.md", true],
    content: ['# Title\n\nHello "there"', true],
  });
});

test("an escape split across chunks is decoded once it is whole", () => {
  assert.deepEqual(texts(fed(['{"a": "x\\', "u00", "e9y"])), {
    a: ["xéy", false],
  });
  assert.deepEqual(texts(fed(['{"a": "x\\u00'])), { a: ["x", false] });
  assert.deepEqual(texts(fed(['{"a": "line\\', 'n"}'])), {
    a: ["line\n", true],
  });
});

test("a surrogate pair is never shown half written", () => {
  const escaped = fed(['{"a": "smile \\ud83d']);
  assert.deepEqual(texts(escaped), { a: ["smile ", false] });
  escaped.push('\\ude00!"');
  assert.deepEqual(texts(escaped), { a: ["smile 😀!", true] });
  const raw = fed(['{"a": "smile \ud83d']);
  assert.deepEqual(texts(raw), { a: ["smile ", false] });
  raw.push('\ude00"}');
  assert.deepEqual(texts(raw), { a: ["smile 😀", true] });
  assert.deepEqual(texts(fed(['{"a": "\\ud83d"}'])), {
    a: ["\ud83d", true],
  });
});

test("values that are not strings are skipped without losing the fields after them", () => {
  const fields = fed([
    '{"n": 12, "edits": [{"old_string": "a}", "x": [1, {"y": "]"}]}], ',
    '"ok": true, "new_string": "b"}',
  ]);
  assert.deepEqual(texts(fields), { new_string: ["b", true] });
});

test("text that is not a JSON object gives no fields", () => {
  assert.deepEqual(texts(fed(['["a", "b"]'])), {});
  assert.deepEqual(texts(fed(["nonsense"])), {});
});

test("any JSON object read in any chunks gives its string fields", () => {
  fc.assert(
    fc.property(
      inputArbitrary,
      fc.array(fc.nat(), { maxLength: 12 }),
      (input, cuts) => {
        const json = JSON.stringify(input);
        const fields = fed(splitAt(json, cuts));
        const expected = Object.fromEntries(
          Object.entries(input).flatMap(([name, value]) =>
            typeof value === "string" ? [[name, [value, true]]] : [],
          ),
        );
        assert.deepEqual(texts(fields), expected);
      },
    ),
    runs,
  );
});

test("every prefix shows a prefix of each field and never half a pair", () => {
  fc.assert(
    fc.property(
      inputArbitrary,
      fc.array(fc.nat(), { maxLength: 12 }),
      (input, cuts) => {
        const json = JSON.stringify(input, null, cuts.length % 2 === 0 ? 0 : 1);
        const fields = new StreamedFields();
        const shown = new Map<string, string>();
        for (const chunk of splitAt(json, cuts)) {
          fields.push(chunk);
          for (const [name, field] of fields.fields) {
            const final = input[name];
            assert.equal(typeof final, "string");
            if (typeof final !== "string") continue;
            assert.ok(final.startsWith(field.text));
            assert.ok(field.text.startsWith(shown.get(name) ?? ""));
            const end = field.text.length;
            if (end > 0 && end < final.length) {
              assert.ok(
                !(
                  isHigh(field.text.charCodeAt(end - 1)) &&
                  isLow(final.charCodeAt(end))
                ),
              );
            }
            shown.set(name, field.text);
          }
        }
      },
    ),
    runs,
  );
});
