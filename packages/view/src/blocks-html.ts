import type { MdastBlock } from '@markmap/core';

/**
 * Render Markdown blocks as sanitized HTML, with the notes renderer. Loaded on demand, so it
 * weighs nothing until a preview or a note needs it.
 */
export async function blocksToHtml(blocks: readonly MdastBlock[]): Promise<string> {
  const { notesToHtml } = await import('./notes-html');
  return notesToHtml(blocks.map((block) => ({ block, after: 0 })));
}
