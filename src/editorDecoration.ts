import { ChangeSpec, EditorState, RangeSetBuilder } from "@codemirror/state";
import {
  Decoration,
  DecorationSet,
  EditorView,
  ViewPlugin,
  ViewUpdate,
  WidgetType,
} from "@codemirror/view";
import {
  HORIZONTAL_MARKER,
  LayoutScopeMode,
  NoteGanZhiLayout,
  VERTICAL_MARKER,
  WuXing,
  createVerticalPillarsElement,
  findGanZhiDateMatches,
  getCharWuXing,
  resolveEffectiveGanZhiLayout,
} from "./wuxing";

export interface NoteGanZhiDisplayConfig {
  colorEnabled: boolean;
  scopeMode: LayoutScopeMode;
  globalLayout: NoteGanZhiLayout;
  separator: string;
}

const WUXING_DECORATIONS: Readonly<Record<WuXing, Decoration>> = {
  metal: Decoration.mark({ class: "gz-wx gz-wx-metal" }),
  wood: Decoration.mark({ class: "gz-wx gz-wx-wood" }),
  water: Decoration.mark({ class: "gz-wx gz-wx-water" }),
  fire: Decoration.mark({ class: "gz-wx gz-wx-fire" }),
  earth: Decoration.mark({ class: "gz-wx gz-wx-earth" }),
};

class VerticalGanZhiWidget extends WidgetType {
  constructor(
    private readonly pillars: string[],
    private readonly cleanText: string,
    private readonly enableColor: boolean,
    private readonly docPos: number
  ) {
    super();
  }

  eq(other: VerticalGanZhiWidget): boolean {
    return (
      this.cleanText === other.cleanText &&
      this.enableColor === other.enableColor &&
      this.docPos === other.docPos
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const el = createVerticalPillarsElement(
      this.pillars,
      this.enableColor,
      "gz-in-editor"
    );
    el.title = `${this.cleanText}（点击可展开编辑）`;

    el.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      view.dispatch({
        selection: { anchor: this.docPos + 1 },
      });
      view.focus();
    });

    return el;
  }
}

function isEditingInsideRange(view: EditorView, from: number, to: number): boolean {
  for (const range of view.state.selection.ranges) {
    if (!range.empty) {
      if (range.from < to && range.to > from) {
        return true;
      }
    } else if (range.head > from && range.head < to) {
      return true;
    }
  }
  return false;
}

function preserveLayoutMarkersOnNewline(getSeparator: () => string) {
  return EditorState.transactionFilter.of((transaction) => {
    if (!transaction.docChanged || !transaction.isUserEvent("input")) return transaction;

    const { doc } = transaction.startState;
    const markerChanges: ChangeSpec[] = [];
    transaction.changes.iterChanges((from, to, insertedFrom, insertedTo, inserted) => {
      if (from !== to || inserted.lines < 2 || inserted.line(1).length !== 0) return;

      const marker = doc.sliceString(from, from + 1);
      if (marker !== HORIZONTAL_MARKER && marker !== VERTICAL_MARKER) return;

      const prefix = doc.sliceString(doc.lineAt(from).from, from + 1);
      const matches = findGanZhiDateMatches(prefix, getSeparator());
      if (!matches.some((match) => match.to === prefix.length && match.markerLayout)) return;
      if (transaction.newDoc.sliceString(insertedTo, insertedTo + 1) !== marker) return;

      // 保留原本的换行及缩进，只把被移到下一行的标记放回干支后面。
      markerChanges.push({ from: insertedFrom, insert: marker }, { from: insertedTo, to: insertedTo + 1 });
    }, true);

    // 合并为同一次编辑，CodeMirror 会同步映射光标并保留单步撤销。
    return markerChanges.length > 0
      ? [transaction, { changes: markerChanges, sequential: true }]
      : transaction;
  });
}

/**
 * CodeMirror 6 视图装饰器：
 * 同时支持「单次独立生效」（同一篇笔记内可同时并存横向与竖向干支）和「全局实时联动切换」
 */
export function createGanZhiEditorExtension(
  getConfig: () => NoteGanZhiDisplayConfig
) {
  const decorations = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      private lastConfigKey = "";

      constructor(view: EditorView) {
        this.lastConfigKey = this.computeConfigKey();
        this.decorations = this.buildDecorations(view);
      }

      update(update: ViewUpdate): void {
        const nextKey = this.computeConfigKey();
        const configChanged = nextKey !== this.lastConfigKey;
        if (
          configChanged ||
          update.docChanged ||
          update.viewportChanged ||
          update.selectionSet
        ) {
          this.lastConfigKey = nextKey;
          this.decorations = this.buildDecorations(update.view);
        }
      }

      private computeConfigKey(): string {
        const cfg = getConfig();
        return `${cfg.colorEnabled}|${cfg.scopeMode}|${cfg.globalLayout}|${cfg.separator}`;
      }

      private buildDecorations(view: EditorView): DecorationSet {
        const { colorEnabled, scopeMode, globalLayout, separator } = getConfig();
        const builder = new RangeSetBuilder<Decoration>();
        const frontmatterEnd = this.findFrontmatterEndOffset(view);

        for (const { from, to } of view.visibleRanges) {
          const slice = view.state.doc.sliceString(from, to);
          const matches = findGanZhiDateMatches(slice, separator);

          for (const m of matches) {
            const absFrom = from + m.from;
            const absTo = from + m.to;
            const effectiveLayout = resolveEffectiveGanZhiLayout(
              m.markerLayout,
              scopeMode,
              globalLayout
            );

            if (
              effectiveLayout === "vertical" &&
              absFrom >= frontmatterEnd &&
              !isEditingInsideRange(view, absFrom, absTo)
            ) {
              builder.add(
                absFrom,
                absTo,
                Decoration.replace({
                  widget: new VerticalGanZhiWidget(
                    m.pillars,
                    m.cleanText,
                    colorEnabled,
                    absFrom
                  ),
                })
              );
            } else if (colorEnabled) {
              for (let i = 0; i < m.raw.length; i++) {
                const wx = getCharWuXing(m.raw[i]);
                if (wx) {
                  builder.add(
                    absFrom + i,
                    absFrom + i + 1,
                    WUXING_DECORATIONS[wx]
                  );
                }
              }
            }
          }
        }

        return builder.finish();
      }

      private findFrontmatterEndOffset(view: EditorView): number {
        const doc = view.state.doc;
        if (doc.lines < 2) return 0;
        const firstLine = doc.line(1).text.trim();
        if (firstLine !== "---") return 0;
        const maxScan = Math.min(doc.lines, 60);
        for (let lineNo = 2; lineNo <= maxScan; lineNo++) {
          const line = doc.line(lineNo);
          if (line.text.trim() === "---") {
            return line.to;
          }
        }
        return 0;
      }
    },
    {
      decorations: (v) => v.decorations,
    }
  );
  return [preserveLayoutMarkersOnNewline(() => getConfig().separator), decorations];
}

/**
 * Markdown 阅读视图（Reading View）后处理器：
 * 支持按单次独立标记或全局版式进行竖向/横向渲染
 */
export function highlightGanZhiInElement(
  rootEl: HTMLElement,
  getConfig: () => NoteGanZhiDisplayConfig
): void {
  const { colorEnabled, scopeMode, globalLayout, separator } = getConfig();

  const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (
        parent.closest("code, pre, a, script, style, .gz-wx, .gz-pillars-vertical") ||
        !node.nodeValue ||
        node.nodeValue.length < 8
      ) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  const textNodes: Text[] = [];
  let current: Node | null;
  while ((current = walker.nextNode())) {
    textNodes.push(current as Text);
  }

  for (const textNode of textNodes) {
    const raw = textNode.nodeValue ?? "";
    const matches = findGanZhiDateMatches(raw, separator);
    if (matches.length === 0) continue;

    const frag = document.createDocumentFragment();
    let cursor = 0;

    for (const m of matches) {
      if (m.from > cursor) {
        frag.appendChild(document.createTextNode(raw.slice(cursor, m.from)));
      }

      const effectiveLayout = resolveEffectiveGanZhiLayout(
        m.markerLayout,
        scopeMode,
        globalLayout
      );

      if (effectiveLayout === "vertical") {
        frag.appendChild(
          createVerticalPillarsElement(m.pillars, colorEnabled, "gz-in-reading")
        );
      } else {
        for (const ch of m.cleanText) {
          const wx = colorEnabled ? getCharWuXing(ch) : null;
          if (wx) {
            const el = document.createElement("span");
            el.className = `gz-wx gz-wx-${wx}`;
            el.textContent = ch;
            frag.appendChild(el);
          } else {
            frag.appendChild(document.createTextNode(ch));
          }
        }
      }

      cursor = m.to;
    }

    if (cursor < raw.length) {
      frag.appendChild(document.createTextNode(raw.slice(cursor)));
    }

    textNode.parentNode?.replaceChild(frag, textNode);
  }
}
