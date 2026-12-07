import * as mammoth from 'mammoth';
import { docxLayoutTables } from '../../common/utils/docx';

// Mammoth drops Word paragraph alignment. We prefix each aligned paragraph with an invisible
// marker run, then turn the marker into a text-align style on the block that contains it.
const WORD_ALIGN: Record<string, string> = { center: 'center', right: 'right', end: 'right', both: 'justify', distribute: 'justify' };
const MARK_START = '';
const MARK_END = '';

// transforms exists at runtime but is missing from mammoth's type definitions
type MammothNode = { type: string; value?: string; alignment?: string | null; children: MammothNode[] };
const transforms = (mammoth as unknown as {
  transforms: {
    paragraph: (fn: (p: MammothNode) => MammothNode) => unknown;
    getDescendantsOfType: (node: MammothNode, type: string) => MammothNode[];
  };
}).transforms;

const markAlignment = transforms.paragraph((p) => {
  const align = WORD_ALIGN[p.alignment ?? ''];
  // Empty paragraphs are dropped by mammoth; adding a marker would keep them
  const hasText = transforms.getDescendantsOfType(p, 'text').some((t) => t.value?.trim());
  if (!align || !hasText) return p;
  const marker = { type: 'run', verticalAlignment: 'baseline', children: [{ type: 'text', value: `${MARK_START}${align}${MARK_END}`, children: [] }] } as MammothNode;
  return { ...p, children: [marker, ...p.children] };
});

function applyAlignment(html: string) {
  return html
    .replace(
      new RegExp(`<(p|h[1-6]|li)>((?:<[^>]+>)*)${MARK_START}(center|right|justify)${MARK_END}`, 'g'),
      '<$1 style="text-align: $3">$2',
    )
    .replace(new RegExp(`${MARK_START}\\w+${MARK_END}`, 'g'), '');
}

// Mammoth drops table borders: Word tables with nil borders (written by htmlToDocx for <table class="layout">)
// get the class back, matched by position since both list tables in document order
function markLayoutTables(html: string, layout: boolean[]): string {
  if (!layout.includes(true)) return html;
  let k = 0;
  return html.replace(/<table\b([^>]*)>/g, (tag: string, attrs: string) => (layout[k++] ? `<table class="layout"${attrs}>` : tag));
}

// HTML of a .docx template as the editor shows it (alignment, underline and borderless layout tables kept)
export async function docxToHtml(buffer: Buffer): Promise<string> {
  const content = await mammoth.convertToHtml({ buffer }, {
    transformDocument: markAlignment as never,
    // Mammoth ignores underline unless mapped (e.g. "Độc lập - Tự do - Hạnh phúc")
    styleMap: ['u => u'],
  });
  return markLayoutTables(applyAlignment(content.value), await docxLayoutTables(buffer));
}
