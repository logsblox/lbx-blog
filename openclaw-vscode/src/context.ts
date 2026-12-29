export const MAX_CONTEXT_CHARS = 100_000;

export interface ContextSource {
  path: string;
  languageId: string;
  text: string;
  lines?: { start: number; end: number };
}

export function formatContext(source: ContextSource): { label: string; block: string } {
  if (!source.text.trim()) throw new Error("There is no text to attach.");
  if (source.text.length > MAX_CONTEXT_CHARS) {
    throw new Error(`That is ${source.text.length.toLocaleString("en-US")} characters. The limit is ${MAX_CONTEXT_CHARS.toLocaleString("en-US")}; attach a smaller selection.`);
  }
  const path = source.path.replace(/[\r\n`]/g, "_");
  const label = source.lines ? `${path}:${source.lines.start}-${source.lines.end}` : path;
  const longestRun = Math.max(0, ...Array.from(source.text.matchAll(/`+/g), (match) => match[0].length));
  const fence = "`".repeat(Math.max(3, longestRun + 1));
  const body = source.text.endsWith("\n") ? source.text : `${source.text}\n`;
  return { label, block: `Context from ${label}\n${fence}${source.languageId}\n${body}${fence}` };
}

export function composeMessage(text: string, blocks: readonly string[]): string {
  return [text.trim(), ...blocks].filter(Boolean).join("\n\n");
}
