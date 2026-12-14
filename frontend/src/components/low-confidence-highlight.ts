import { Extension } from '@tiptap/react';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as PMNode } from '@tiptap/pm/model';

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Whole-word matcher for the words OCR was unsure about
function wordsRegex(words: string[]): RegExp | null {
    const list = Array.from(new Set(words)).filter(Boolean).sort((a, b) => b.length - a.length).map(escapeRe);
    return list.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${list.join('|')})(?![\\p{L}\\p{N}])`, 'gu') : null;
}

function decorate(doc: PMNode, re: RegExp | null) {
    if (!re) return DecorationSet.empty;
    const found: Decoration[] = [];
    doc.descendants((node, pos) => {
        if (!node.isText || !node.text) return true;
        for (const m of Array.from(node.text.matchAll(re))) {
            found.push(Decoration.inline(pos + m.index!, pos + m.index! + m[0].length, {
                class: 'ocr-low',
                title: 'OCR không chắc chắn: kiểm tra lại từ này',
            }));
        }
        return false;
    });
    return DecorationSet.create(doc, found);
}

const key = new PluginKey<DecorationSet>('lowConfidence');

// Review-only highlight of low-confidence OCR words (spec FR-08). Decorations are not content,
// so editor.getHTML() and the saved .docx never contain them.
export const LowConfidenceHighlight = Extension.create<{ words: string[] }>({
    name: 'lowConfidenceHighlight',
    addOptions() {
        return { words: [] };
    },
    addProseMirrorPlugins() {
        const re = wordsRegex(this.options.words);
        return [
            new Plugin<DecorationSet>({
                key,
                state: {
                    init: (_, state) => decorate(state.doc, re),
                    apply: (tr, old) => (tr.docChanged ? decorate(tr.doc, re) : old),
                },
                props: { decorations: (state) => key.getState(state) },
            }),
        ];
    },
});
