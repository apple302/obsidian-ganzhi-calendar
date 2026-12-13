import { DI_ZHI, TIAN_GAN } from "./ganzhi";

export type WuXing = "metal" | "wood" | "water" | "fire" | "earth";

export const WUXING_CN: Readonly<Record<WuXing, string>> = {
  metal: "金",
  wood: "木",
  water: "水",
  fire: "火",
  earth: "土",
};

/**
 * 十天干 + 十二地支 本气五行权威映射表（共 22 字）
 * - 木：甲、乙、寅、卯
 * - 火：丙、丁、巳、午
 * - 土：戊、己、辰、戌、丑、未
 * - 金：庚、辛、申、酉
 * - 水：壬、癸、亥、子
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

/**
 * 获取单个干支字符对应的五行（非干支字符返回 null）
 */
export function getCharWuXing(ch: string): WuXing | null {
  return GANZHI_WUXING_MAP[ch] ?? null;
}

/**
 * 获取单个干支字符的中文五行名（如 "丙" -> "火"）
 */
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
 * 判断一段完整属性值是否为纯干支表达式：
 * 支持单一柱（如 "丙午"）或多柱组合（如 "丙午-庚子-乙卯"），避免误伤普通中文词句
 */
export function isPureGanZhiValue(raw: string, customSeparator = "-"): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.length === 2) {
    return isValidJiaZi(trimmed);
  }
  const escapedSep = customSeparator.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const splitRegex = new RegExp(`(?:${escapedSep}|[-/\\s·])+`);
  const parts = trimmed.split(splitRegex);
  if (parts.length < 2 || parts.length > 4) return false;
  return parts.every((p) => isValidJiaZi(p));
}

/**
 * 在文本中查找所有合法的三柱（或四柱）干支日期片段（如 "丙午-庚子-乙卯"），
 * 返回每个干支单字在原字符串中的精确起止索引与对应五行，供编辑器与阅读视图无损着色。
 */
export interface GanZhiCharSpan {
  index: number;
  char: string;
  wuxing: WuXing;
}

export function findGanZhiDateCharSpans(text: string, customSeparator = "-"): GanZhiCharSpan[] {
  if (!text) return [];
  const escapedSep = customSeparator.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const sepPattern = escapedSep && escapedSep !== "-" ? `(?:${escapedSep}|-)` : "-";
  const pillar = "[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]";
  const regex = new RegExp(
    `(${pillar})${sepPattern}(${pillar})${sepPattern}(${pillar})(?:${sepPattern}(${pillar}))?`,
    "g"
  );

  const spans: GanZhiCharSpan[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const [, p1, p2, p3, p4] = match;
    if (!isValidJiaZi(p1) || !isValidJiaZi(p2) || !isValidJiaZi(p3)) {
      continue;
    }
    if (p4 && !isValidJiaZi(p4)) {
      continue;
    }
    const fullMatch = match[0];
    const baseOffset = match.index;
    for (let i = 0; i < fullMatch.length; i++) {
      const ch = fullMatch[i];
      const wx = getCharWuXing(ch);
      if (wx) {
        spans.push({
          index: baseOffset + i,
          char: ch,
          wuxing: wx,
        });
      }
    }
  }
  return spans;
}

/**
 * 将包含干支的字符串渲染到指定 DOM 容器内：
 * 每个天干/地支字符包裹为 `<span class="gz-wx gz-wx-{wuxing}">`，其余分隔符或文字保持原样。
 */
export function renderColoredGanZhi(
  containerEl: HTMLElement,
  text: string,
  enableColor = true
): void {
  containerEl.empty();
  if (!enableColor) {
    containerEl.setText(text);
    return;
  }

  let plainBuffer = "";
  const flushPlain = () => {
    if (plainBuffer) {
      containerEl.appendChild(document.createTextNode(plainBuffer));
      plainBuffer = "";
    }
  };

  for (const ch of text) {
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

/**
 * 生成带五行批注的辅助提示文本，例如 "丙(火)午(火)-庚(金)子(水)-乙(木)卯(木)"
 */
export function formatGanZhiWithWuXingNote(ganzhiStr: string): string {
  let out = "";
  for (const ch of ganzhiStr) {
    const wxCn = getCharWuXingCn(ch);
    out += wxCn ? `${ch}(${wxCn})` : ch;
  }
  return out;
}
