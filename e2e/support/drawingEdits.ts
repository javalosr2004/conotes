import { nativeCall, streamedToolInput } from "@conotes/runtime";
import type { NativeCall, Scenario } from "@conotes/runtime";

const path = "Garden.md";

function drawing(...shapes: string[]): string {
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 100">',
    ...shapes,
    "</svg>",
  ].join("\n");
}

const bed = (x: number, fill: string): string =>
  `<rect x="${String(x)}" y="10" width="90" height="80" fill="${fill}"/>`;
const pond = '<circle cx="150" cy="50" r="30" fill="#5b82a6"/>';

export const firstDrawing = drawing(pond);
const threeBeds = drawing(
  bed(5, "#5d8f72"),
  bed(105, "#7f8a52"),
  bed(205, "#a8844c"),
);
export const finalDrawing = drawing(
  bed(5, "#c0392b"),
  bed(105, "#5b82a6"),
  bed(205, "#a8844c"),
);

function edit(id: string, oldText: string, newText: string): NativeCall {
  return {
    toolCallId: `toolu_${id}`,
    tool: "Edit",
    path,
    input: { file_path: path, old_string: oldText, new_string: newText },
    oldText,
    newText,
  };
}

const recolors = [
  edit("bed_1", bed(5, "#5d8f72"), bed(5, "#c0392b")),
  edit("bed_2", bed(105, "#7f8a52"), bed(105, "#5b82a6")),
];

export const redrawInPage: Scenario = {
  steps: [
    ...nativeCall(edit("beds", firstDrawing, threeBeds), 24, { pauseMs: 150 }),
    { type: "pause", ms: 1500 },
    ...recolors.flatMap((call) => streamedToolInput(call, 4, 150)),
    ...recolors.flatMap((call) =>
      nativeCall(call, 1).filter((step) => step.type === "editFile"),
    ),
    ...recolors.map(
      ({ toolCallId }) =>
        ({ type: "toolCallUpdate", toolCallId, status: "completed" }) as const,
    ),
    { type: "text", text: "Painted two beds." },
  ],
};
