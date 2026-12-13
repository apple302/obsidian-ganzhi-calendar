import { RangeSetBuilder } from "@codemirror/state";
import {
  Decoration,
  DecorationSet,
  EditorView,
  ViewPlugin,
  ViewUpdate,
} from "@codemirror/view";
import { WuXing, findGanZhiDateCharSpans } from "./wuxing";

const WUXING_DECORATIONS: Readonly<Record<WuXing, Decoration>> = {
  metal: Decoration.mark({ class: "gz-wx gz-wx-metal" }),
  wood: Decoration.mark({ class: "gz-wx gz-wx-wood" }),
  water: Decoration.mark({ class: "gz-wx gz-wx-water" }),
  fire: Decoration.mark({ class: "gz-wx gz-wx-fire" }),
  earth: Decoration.mark({ class: "gz-wx gz-wx-earth" }),
};

/**
 * CodeMirror 6 视图装饰器：在笔记实时预览（Live Preview）与源码模式下，
 * 自动对形如「丙午-庚子-乙卯」的合法干支日期按字赋予五行颜色，绝不修改底层纯文本内容。
 */
export function createGanZhiEditorExtension(
  getConfig: () => { enabled: boolean; separator: string }
) {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = this.buildDecorations(view);
      }

      update(update: ViewUpdate): void {
        if (update.docChanged || update.viewportChanged) {
          this.decorations = this.buildDecorations(update.view);
        }
      }

      private buildDecorations(view: EditorView): DecorationSet {
        const { enabled, separator } = getConfig();
        const builder = new RangeSetBuilder<Decoration>();
        if (!enabled) {
          return builder.finish();
        }

        for (const { from, to } of view.visibleRanges) {
          const slice = view.state.doc.sliceString(from, to);
          const spans = findGanZhiDateCharSpans(slice, separator);
          for (const span of spans) {
            const charFrom = from + span.index;
            const charTo = charFrom + span.char.length;
            builder.add(charFrom, charTo, WUXING_DECORATIONS[span.wuxing]);
          }
        }

        return builder.finish();
      }
    },
    {
      decorations: (v) => v.decorations,
    }
  );
}

/**
 * Markdown 阅读视图（Reading View）后处理器：
 * 对阅读模式下文本节点中出现的「丙午-庚子-乙卯」干支日期按五行着色（跳过代码块）
 */
export function highlightGanZhiInElement(
  rootEl: HTMLElement,
  getConfig: () => { enabled: boolean; separator: string }
): void {
  const { enabled, separator } = getConfig();
  if (!enabled) return;

  const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (
        parent.closest("code, pre, a, script, style, .gz-wx") ||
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
    const spans = findGanZhiDateCharSpans(raw, separator);
    if (spans.length === 0) continue;

    const spanByIndex = new Map<number, WuXing>();
    for (const s of spans) {
      spanByIndex.set(s.index, s.wuxing);
    }

    const frag = document.createDocumentFragment();
    let plainBuf = "";
    const flush = () => {
      if (plainBuf) {
        frag.appendChild(document.createTextNode(plainBuf));
        plainBuf = "";
      }
    };

    for (let i = 0; i < raw.length; i++) {
      const wx = spanByIndex.get(i);
      if (wx) {
        flush();
        const el = document.createElement("span");
        el.className = `gz-wx gz-wx-${wx}`;
        el.textContent = raw[i];
        frag.appendChild(el);
      } else {
        plainBuf += raw[i];
      }
    }
    flush();

    textNode.parentNode?.replaceChild(frag, textNode);
  }
}
