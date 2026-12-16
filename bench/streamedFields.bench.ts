import { StreamedFields } from "@conotes/core";
import { measure } from "./measure";
import { samplePage } from "./samplePage";

function chunksOf(text: string, size: number): string[] {
  const chunks: string[] = [];
  for (let start = 0; start < text.length; start += size) {
    chunks.push(text.slice(start, start + size));
  }
  return chunks;
}

export function benchStreamedFields(): void {
  for (const blocks of [100, 1000]) {
    const json = JSON.stringify({
      file_path: "/workspace/Roadmap.md",
      content: `${samplePage(blocks)} “quoted” 😀`,
    });
    const chunks = chunksOf(json, 12);
    measure(
      `streamedFields.hot: Write input in 12-char chunks, ${String(blocks)} blocks`,
      () => {
        const fields = new StreamedFields();
        for (const chunk of chunks) fields.push(chunk);
        return fields.fields.get("content")?.text.length;
      },
    );
  }
}
