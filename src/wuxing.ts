import { DI_ZHI, TIAN_GAN } from "./ganzhi";

export type WuXing = "metal" | "wood" | "water" | "fire" | "earth";
export type NoteGanZhiLayout = "vertical" | "horizontal";
export type LayoutScopeMode = "per-insert" | "global";

/**
 * 零宽方向标记（不占任何可见字符宽度、不影响全文前缀检索与复制阅读）：
 * - HORIZONTAL_MARKER (\u200C): 标记该处单次插入为「横向」
 * - VERTICAL_MARKER   (\u200D): 标记该处单次插入为「竖向」
 * 无标记的历史干支文本在「单次独立生效」模式下默认按「竖向」展示。
 */
export const HORIZONTAL_MARKER = "\u200C";
export const VERTICAL_MARKER = "\u200D";
const INVISIBLE_MARKER_REGEX = /[\u200B\u200C\u200D\uFEFF]/g;

export function stripGanZhiMarkers(text: string): string {
  return text.replace(INVISIBLE_MARKER_REGEX, "");
}

/**
 * 为输出的干支字符串附加单次独立方向标记
 */
export function attachGanZhiLayoutMarker(ganzhiStr: string, layout: NoteGanZhiLayout): string {
  const clean = stripGanZhiMarkers(ganzhiStr);
  return layout === "horizontal" ? `${clean}${HORIZONTAL_MARKER}` : `${clean}${VERTICAL_MARKER}`;
}

/**
 * 从带有零宽标记的字符串中提取该处的单次独立方向（若无标记返回 null）
 */
export function extractGanZhiLayoutMarker(raw: string): NoteGanZhiLayout | null {
  if (raw.includes(HORIZONTAL_MARKER)) return "horizontal";
  if (raw.includes(VERTICAL_MARKER)) return "vertical";
  return null;
}

/**
 * 根据当前生效模式（单次独立 vs 全局联动）计算某处干支最终应渲染的版式
 */
export function resolveEffectiveGanZhiLayout(
  instanceMarker: NoteGanZhiLayout | null,
  scopeMode: LayoutScopeMode,
  globalLayout: NoteGanZhiLayout
): NoteGanZhiLayout {
  if (scopeMode === "global") {
    return globalLayout;
  }
  return instanceMarker ?? "vertical";
}

export const WUXING_CN: Readonly<Record<WuXing, string>> = {
  metal: "金",
  wood: "木",
  water: "水",
  fire: "火",
  earth: "土",
};

/**
 * 十天干 + 十二地支 本气五行权威映射表（共 22 字）
 */
export const GANZHI_WUXING_MAP: Readonly<Record<string, WuXing>> = {
  // 十天干
  甲: "wood",
  乙: "wood",
  丙: "fire",
  丁: "fire",
  戊: "earth",
  己: "earth",
  庚: "metal",
  辛: "metal",
  壬: "water",
  癸: "water",
  // 十二地支
  寅: "wood",
  卯: "wood",
  巳: "fire",
  午: "fire",
  辰: "earth",
  戌: "earth",
  丑: "earth",
  未: "earth",
  申: "metal",
  酉: "metal",
  亥: "water",
  子: "water",
};

export function getCharWuXing(ch: string): WuXing | null {
  return GANZHI_WUXING_MAP[ch] ?? null;
}

export function getCharWuXingCn(ch: string): string | null {
  const wx = getCharWuXing(ch);
  return wx ? WUXING_CN[wx] : null;
}

/**
 * 严格校验两个字符是否构成合法的六十甲子（天干+地支，且阴阳同性）
 */
export function isValidJiaZi(pair: string): boolean {
  if (pair.length !== 2) return false;
  const stemIdx = (TIAN_GAN as readonly string[]).indexOf(pair[0]);
  const branchIdx = (DI_ZHI as readonly string[]).indexOf(pair[1]);
  if (stemIdx === -1 || branchIdx === -1) return false;
  return stemIdx % 2 === branchIdx % 2;
}

/**
 * 将合法的纯干支字符串拆分为各柱数组（自动忽略零宽方向标记，从左向右拆分）
 */
export function splitValidGanZhiPillars(raw: string, customSeparator = "-"): string[] | null {
  const trimmed = stripGanZhiMarkers(raw).trim();
  if (!trimmed) return null;
  if (trimmed.length === 2) {
    return isValidJiaZi(trimmed) ? [trimmed] : null;
  }
  const escapedSep = customSeparator.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const splitRegex = new RegExp(`(?:${escapedSep}|[-/\\s·])+`);
  const parts = trimmed.split(splitRegex);
  if (parts.length < 2 || parts.length > 4) return null;
  return parts.every((p) => isValidJiaZi(p)) ? parts : null;
}

export function isPureGanZhiValue(raw: string, customSeparator = "-"): boolean {
  return splitValidGanZhiPillars(raw, customSeparator) !== null;
}

export interface GanZhiDateMatch {
  from: number;
  to: number;
  /** 含末尾零宽方向标记（若有）的原始匹配切片 */
  raw: string;
  /** 去除零宽标记后的纯净展示文本 */
  cleanText: string;
  pillars: string[];
  /** 单次插入写入的方向标记；未带标记的旧文本为 null */
  markerLayout: NoteGanZhiLayout | null;
}

/**
 * 在正文中查找所有合法的三柱（或四柱）干支日期整体匹配（自动捕获末尾附带的零宽横竖标记）
 */
export function findGanZhiDateMatches(text: string, customSeparator = "-"): GanZhiDateMatch[] {
  if (!text) return [];
  const escapedSep = customSeparator.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const sepPattern = escapedSep && escapedSep !== "-" ? `(?:${escapedSep}|-)` : "-";
  const pillar = "[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]";
  const regex = new RegExp(
    `(${pillar})${sepPattern}(${pillar})${sepPattern}(${pillar})(?:${sepPattern}(${pillar}))?([\u200C\u200D])?`,
    "g"
  );

  const matches: GanZhiDateMatch[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const [, p1, p2, p3, p4, markerChar] = match;
    if (!isValidJiaZi(p1) || !isValidJiaZi(p2) || !isValidJiaZi(p3)) {
      continue;
    }
    if (p4 && !isValidJiaZi(p4)) {
      continue;
    }
    const pillars = p4 ? [p1, p2, p3, p4] : [p1, p2, p3];
    const markerLayout: NoteGanZhiLayout | null =
      markerChar === HORIZONTAL_MARKER
        ? "horizontal"
        : markerChar === VERTICAL_MARKER
        ? "vertical"
        : null;

    matches.push({
      from: match.index,
      to: match.index + match[0].length,
      raw: match[0],
      cleanText: stripGanZhiMarkers(match[0]),
      pillars,
      markerLayout,
    });
  }
  return matches;
}

export interface GanZhiCharSpan {
  index: number;
  char: string;
  wuxing: WuXing;
}

export function findGanZhiDateCharSpans(text: string, customSeparator = "-"): GanZhiCharSpan[] {
  const matches = findGanZhiDateMatches(text, customSeparator);
  const spans: GanZhiCharSpan[] = [];
  for (const m of matches) {
    for (let i = 0; i < m.raw.length; i++) {
      const ch = m.raw[i];
      const wx = getCharWuXing(ch);
      if (wx) {
        spans.push({
          index: m.from + i,
          char: ch,
          wuxing: wx,
        });
      }
    }
  }
  return spans;
}

export function renderColoredGanZhi(
  containerEl: HTMLElement,
  text: string,
  enableColor = true
): void {
  containerEl.empty();
  const clean = stripGanZhiMarkers(text);
  if (!enableColor) {
    containerEl.setText(clean);
    return;
  }

  let plainBuffer = "";
  const flushPlain = () => {
    if (plainBuffer) {
      containerEl.appendChild(document.createTextNode(plainBuffer));
      plainBuffer = "";
    }
  };

  for (const ch of clean) {
    const wx = getCharWuXing(ch);
    if (wx) {
      flushPlain();
      const span = document.createElement("span");
      span.className = `gz-wx gz-wx-${wx}`;
      span.textContent = ch;
      containerEl.appendChild(span);
    } else {
      plainBuffer += ch;
    }
  }
  flushPlain();
}

export function createVerticalPillarsElement(
  pillars: string[],
  enableColor = true,
  extraClass = ""
): HTMLElement {
  const wrapper = document.createElement("span");
  wrapper.className = `gz-pillars-vertical ${extraClass}`.trim();

  for (const pillar of pillars) {
    const col = document.createElement("span");
    col.className = "gz-pillar-col";

    for (const ch of pillar) {
      const charEl = document.createElement("span");
      const wx = enableColor ? getCharWuXing(ch) : null;
      charEl.className = wx ? `gz-pillar-char gz-wx gz-wx-${wx}` : "gz-pillar-char";
      charEl.textContent = ch;
      col.appendChild(charEl);
    }

    wrapper.appendChild(col);
  }

  return wrapper;
}

export function formatGanZhiWithWuXingNote(ganzhiStr: string): string {
  let out = "";
  for (const ch of stripGanZhiMarkers(ganzhiStr)) {
    const wxCn = getCharWuXingCn(ch);
    out += wxCn ? `${ch}(${wxCn})` : ch;
  }
  return out;
}
