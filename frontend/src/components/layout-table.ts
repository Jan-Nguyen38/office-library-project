import Table, { TableView } from "@tiptap/extension-table";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";

// Borderless "layout" tables made from scans (<table class="layout">: side-by-side header, field grids).
// The class is kept in the saved HTML and, through the node view below, shown without borders while editing.
class LayoutAwareTableView extends TableView {
    constructor(node: ProseMirrorNode, cellMinWidth: number) {
        super(node, cellMinWidth);
        this.syncLayoutClass();
    }

    update(node: ProseMirrorNode) {
        const updated = super.update(node);
        if (updated) this.syncLayoutClass();
        return updated;
    }

    private syncLayoutClass() {
        this.table.classList.toggle("layout", this.node.attrs.layout === true);
    }
}

export const LayoutTable = Table.extend({
    addAttributes() {
        return {
            ...this.parent?.(),
            layout: {
                default: false,
                parseHTML: (element: HTMLElement) => element.classList.contains("layout"),
                renderHTML: (attributes: { layout?: boolean }) => (attributes.layout ? { class: "layout" } : {}),
            },
        };
    },
}).configure({ resizable: true, View: LayoutAwareTableView });
