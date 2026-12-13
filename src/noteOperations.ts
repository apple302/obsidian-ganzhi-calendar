import { App, Editor, MarkdownView, Notice, TFile, normalizePath } from "obsidian";
import {
  DateOutputMode,
  GanZhiDateInfo,
  formatByOutputMode,
  getGanZhiDateInfo,
  parseSolarDateString,
} from "./ganzhi";
import type { GanZhiCalendarSettings } from "./settings";
import {
  NoteGanZhiLayout,
  attachGanZhiLayoutMarker,
  stripGanZhiMarkers,
} from "./wuxing";

export interface MatchedNoteItem {
  file: TFile;
  matchedValue: string;
  matchSource: "frontmatter" | "filename";
}

interface InternalMetadataTypeManager {
  types?: Record<string, string>;
  properties?: Record<string, { name?: string; type?: string; widget?: string }>;
  getTypeInfo?: (name: string) => { expected?: { type?: string }; inferred?: { type?: string } };
  getAssignedType?: (name: string) => string | undefined;
  setType?: (name: string, type: string) => Promise<void> | void;
}

/**
 * 获取当前处于活动状态的 Markdown 文件
 */
export function getTargetMarkdownFile(app: App): TFile | null {
  const activeFile = app.workspace.getActiveFile();
  if (activeFile && activeFile.extension === "md") {
    return activeFile;
  }
  const mdView = app.workspace.getActiveViewOfType(MarkdownView);
  if (mdView?.file) {
    return mdView.file;
  }
  return null;
}

/**
 * 从目标属性（优先）或笔记现有属性/文件名中读取已有公历日期，以便打开日历时自动定位到该日期
 */
export function detectNoteInitialDate(
  app: App,
  file: TFile | null,
  explicitPropertyName?: string
): { year: number; month: number; day: number } {
  const now = new Date();
  const fallback = {
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate(),
  };

  if (!file) return fallback;

  const cache = app.metadataCache.getFileCache(file);
  const fm = cache?.frontmatter;
  if (fm) {
    if (explicitPropertyName && fm[explicitPropertyName] !== undefined) {
      const parsed = parseSolarDateString(fm[explicitPropertyName]);
      if (parsed) return parsed;
    }
    for (const [key, val] of Object.entries(fm)) {
      if (key === "position") continue;
      const parsed = parseSolarDateString(val);
      if (parsed) return parsed;
    }
  }

  const fromTitle = parseSolarDateString(file.basename);
  if (fromTitle) return fromTitle;

  return fallback;
}

/**
 * 若目标属性在 Obsidian 中被设为了原生 date / datetime 类型，写入干支汉字前自动转为 text 类型，
 * 避免原生 <input type="date"> 无法渲染中文字符而显示空白“年/月/日”。
 */
async function ensurePropertySupportsText(app: App, propName: string): Promise<boolean> {
  if (!propName) return false;
  const lower = propName.toLowerCase();
  const mtm = (app as unknown as { metadataTypeManager?: InternalMetadataTypeManager })
    .metadataTypeManager;

  const currentType =
    mtm?.getAssignedType?.(lower) ??
    mtm?.getTypeInfo?.(lower)?.expected?.type ??
    mtm?.types?.[lower] ??
    mtm?.types?.[propName] ??
    mtm?.properties?.[lower]?.type ??
    mtm?.properties?.[lower]?.widget;

  let hasDateDomInput = false;
  document.querySelectorAll(".metadata-property").forEach((row) => {
    const key = (
      row.getAttribute("data-property-key") ||
      row.querySelector<HTMLInputElement>(".metadata-property-key-input")?.value ||
      ""
    )
      .trim()
      .toLowerCase();
    if (key === lower && row.querySelector('input[type="date"], input[type="datetime-local"]')) {
      hasDateDomInput = true;
    }
  });

  if (currentType !== "date" && currentType !== "datetime" && !hasDateDomInput) {
    return false;
  }

  if (typeof mtm?.setType === "function") {
    try {
      await mtm.setType(propName, "text");
      return true;
    } catch {
      // 走下方 types.json 兜底
    }
  }

  try {
    const typesPath = normalizePath(`${app.vault.configDir}/types.json`);
    if (await app.vault.adapter.exists(typesPath)) {
      const raw = await app.vault.adapter.read(typesPath);
      const parsed = JSON.parse(raw) as { types?: Record<string, string> };
      if (parsed && typeof parsed === "object") {
        parsed.types = parsed.types ?? {};
        for (const k of Object.keys(parsed.types)) {
          if (k.toLowerCase() === lower) {
            parsed.types[k] = "text";
          }
        }
        parsed.types[propName] = "text";
        await app.vault.adapter.write(typesPath, JSON.stringify(parsed, null, 2));
        return true;
      }
    }
  } catch {
    // 忽略
  }

  return false;
}

/**
 * 将选定的日期写入被点击的那一行笔记属性（Frontmatter）
 */
export async function writeDateToSpecificProperty(
  app: App,
  file: TFile,
  propertyName: string,
  info: GanZhiDateInfo,
  mode: DateOutputMode,
  ganzhiLayout: NoteGanZhiLayout = "vertical"
): Promise<void> {
  const baseValue = formatByOutputMode(info, mode);
  const outputValue =
    mode === "ganzhi" ? attachGanZhiLayoutMarker(baseValue, ganzhiLayout) : baseValue;

  if (mode === "ganzhi") {
    await ensurePropertySupportsText(app, propertyName);
  }

  await app.fileManager.processFrontMatter(file, (frontmatter) => {
    frontmatter[propertyName] = outputValue;
  });
}

/**
 * 将选定日期（公历或干支）直接插入到当前编辑器光标处
 */
export function insertDateAtEditorCursor(
  app: App,
  info: GanZhiDateInfo,
  mode: DateOutputMode,
  explicitEditor?: Editor,
  ganzhiLayout: NoteGanZhiLayout = "vertical"
): boolean {
  const baseText = formatByOutputMode(info, mode);
  const text =
    mode === "ganzhi" ? attachGanZhiLayoutMarker(baseText, ganzhiLayout) : baseText;
  const editor = explicitEditor ?? app.workspace.getActiveViewOfType(MarkdownView)?.editor;
  if (!editor) {
    new Notice("请先将光标放在需要插入日期的位置。");
    return false;
  }
  editor.replaceSelection(text);
  return true;
}

/**
 * 扫描仓库内某年月所有笔记的关联情况（自动匹配任意属性或文件名中的公历 "2026-12-07" 或干支 "丙午-庚子-乙卯"）
 */
export function scanMonthMatchedNotes(
  app: App,
  year: number,
  month: number,
  settings: GanZhiCalendarSettings
): Map<string, MatchedNoteItem[]> {
  const daysInMonth = new Date(year, month, 0).getDate();
  const solarToKey = new Map<string, string>();
  const ganzhiToKeys = new Map<string, string[]>();

  for (let d = 1; d <= daysInMonth; d++) {
    const info = getGanZhiDateInfo(year, month, d, settings.ganzhiSeparator);
    solarToKey.set(info.solarString, info.solarString);
    const list = ganzhiToKeys.get(info.ganzhiString) ?? [];
    list.push(info.solarString);
    ganzhiToKeys.set(info.ganzhiString, list);
  }

  const result = new Map<string, MatchedNoteItem[]>();
  const addMatch = (solarKey: string, item: MatchedNoteItem) => {
    const arr = result.get(solarKey) ?? [];
    if (!arr.some((x) => x.file.path === item.file.path)) {
      arr.push(item);
      result.set(solarKey, arr);
    }
  };

  const files = app.vault.getMarkdownFiles();
  for (const file of files) {
    const cache = app.metadataCache.getFileCache(file);
    const fm = cache?.frontmatter;
    let matchedInFm = false;

    if (fm) {
      for (const [propKey, rawVal] of Object.entries(fm)) {
        if (propKey === "position" || rawVal === undefined || rawVal === null) continue;
        if (typeof rawVal !== "string" && typeof rawVal !== "number" && !(rawVal instanceof Date)) {
          continue;
        }
        const strVal = stripGanZhiMarkers(String(rawVal).trim());
        if (!strVal) continue;

        const parsedSolar = parseSolarDateString(strVal);
        if (parsedSolar && parsedSolar.year === year && parsedSolar.month === month) {
          const normalized = `${String(parsedSolar.year).padStart(4, "0")}-${String(
            parsedSolar.month
          ).padStart(2, "0")}-${String(parsedSolar.day).padStart(2, "0")}`;
          if (solarToKey.has(normalized)) {
            addMatch(normalized, {
              file,
              matchedValue: strVal,
              matchSource: "frontmatter",
            });
            matchedInFm = true;
          }
        }

        const gzDays = ganzhiToKeys.get(strVal);
        if (gzDays) {
          for (const sk of gzDays) {
            addMatch(sk, {
              file,
              matchedValue: strVal,
              matchSource: "frontmatter",
            });
            matchedInFm = true;
          }
        }
      }
    }

    if (!matchedInFm) {
      const base = stripGanZhiMarkers(file.basename.trim());
      const parsedTitle = parseSolarDateString(base);
      if (parsedTitle && parsedTitle.year === year && parsedTitle.month === month) {
        const normalized = `${String(parsedTitle.year).padStart(4, "0")}-${String(
          parsedTitle.month
        ).padStart(2, "0")}-${String(parsedTitle.day).padStart(2, "0")}`;
        if (solarToKey.has(normalized)) {
          addMatch(normalized, {
            file,
            matchedValue: base,
            matchSource: "filename",
          });
        }
      } else {
        const gzDays = ganzhiToKeys.get(base);
        if (gzDays) {
          for (const sk of gzDays) {
            addMatch(sk, {
              file,
              matchedValue: base,
              matchSource: "filename",
            });
          }
        }
      }
    }
  }

  return result;
}
