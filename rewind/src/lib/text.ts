/** Plain text from RemNote rich text, resolving references via `lookup`. */
export function richTextToName(text: unknown, lookup: (id: string) => unknown, depth = 0): string {
  if (!Array.isArray(text)) return '';
  let out = '';
  for (const el of text) {
    if (typeof el === 'string') out += el;
    else if (el && typeof el === 'object') {
      const e = el as Record<string, unknown>;
      if (typeof e.text === 'string') out += e.text;
      else if (e.i === 'q' && typeof e._id === 'string' && depth < 2) out += richTextToName(lookup(e._id), lookup, depth + 1);
    }
    if (out.length > 300) break;
  }
  return out.trim();
}
