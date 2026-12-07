import { Solar } from "lunar-typescript";

export const TIAN_GAN = ["甲", "乙", "丙", "丁", "戊", "己", "庚", "辛", "壬", "癸"] as const;
export const DI_ZHI = ["子", "丑", "寅", "卯", "辰", "巳", "午", "未", "申", "酉", "戌", "亥"] as const;
export const WEEKDAY_CN = ["日", "一", "二", "三", "四", "五", "六"] as const;

/**
 * 公历 1~12 月份各自对应的“节”（十二节气，用于划分干支月柱，其中 2 月立春同时划分干支年柱）
 */
const MONTH_JIE_NAMES: readonly string[] = [
  "小寒", // 1月 -> 丑月（仍属上一干支年）
  "立春", // 2月 -> 寅月（新干支年起点）
  "惊蛰", // 3月 -> 卯月
  "清明", // 4月 -> 辰月
  "立夏", // 5月 -> 巳月
  "芒种", // 6月 -> 午月
  "小暑", // 7月 -> 未月
  "立秋", // 8月 -> 申月
  "白露", // 9月 -> 酉月
  "寒露", // 10月 -> 戌月
  "立冬", // 11月 -> 亥月
  "大雪", // 12月 -> 子月
];

export type DateOutputMode = "solar" | "ganzhi";

export interface GanZhiDateInfo {
  year: number;
  month: number;
  day: number;
  /** 公历标准字符串，例如 "2026-12-07" */
  solarString: string;
  /** 年柱，例如 "丙午" */
  yearGanZhi: string;
  /** 月柱，例如 "庚子" */
  monthGanZhi: string;
  /** 日柱，例如 "乙卯" */
  dayGanZhi: string;
  /** 完整干支日期字符串，例如 "丙午-庚子-乙卯" */
  ganzhiString: string;
  /** 当天节气名称（若无则为空字符串），例如 "大雪" */
  jieQi: string;
  /** 是否为换月/换年的十二“节”当天 */
  isJieBoundary: boolean;
  /** 民俗农历月日文本（用于日历辅助展示），例如 "十月廿九" */
  lunarMonthDay: string;
  /** 民俗农历日短文本，初一显示月份，其余显示初几/廿几 */
  lunarShortText: string;
  /** 星期几（0=周日, 1=周一 ... 6=周六） */
  weekday: number;
  /** 中文星期，例如 "星期一" */
  weekdayCn: string;
}

/**
 * 缓存每个公历年份 1~12 月中“十二节”所在的公历日（1~31）
 * 规则：仅按交节所在公历自然日判断，不区分当天具体交节时分秒
 */
const yearJieDaysCache = new Map<number, number[]>();

function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

/**
 * 获取某公历年 1~12 月每个月对应的“节”所在的日期（日号 1~31）
 */
export function getYearJieDays(year: number): number[] {
  const cached = yearJieDaysCache.get(year);
  if (cached) {
    return cached;
  }

  const jieDays: number[] = [];
  for (let month = 1; month <= 12; month++) {
    const targetJie = MONTH_JIE_NAMES[month - 1];
    let foundDay = -1;
    // 十二节固定落在每月 1~15 日之间（通常为 3~9 日）
    for (let day = 1; day <= 15; day++) {
      const jq = Solar.fromYmd(year, month, day).getLunar().getJieQi();
      if (jq === targetJie) {
        foundDay = day;
        break;
      }
    }
    if (foundDay === -1) {
      // 极端年份兜底扫描整月
      const daysInMonth = new Date(year, month, 0).getDate();
      for (let day = 16; day <= daysInMonth; day++) {
        const jq = Solar.fromYmd(year, month, day).getLunar().getJieQi();
        if (jq === targetJie) {
          foundDay = day;
          break;
        }
      }
    }
    if (foundDay === -1) {
      throw new Error(`无法定位 ${year} 年 ${month} 月的节气「${targetJie}」`);
    }
    jieDays.push(foundDay);
  }

  yearJieDaysCache.set(year, jieDays);
  return jieDays;
}

/**
 * 根据干支纪年对应的公历基准年（如 2026 -> 丙午）计算年干索引与年支索引
 */
function getYearStemBranchIndices(ganzhiYearNumber: number): { stemIdx: number; branchIdx: number } {
  const offset = ganzhiYearNumber - 4;
  return {
    stemIdx: mod(offset, 10),
    branchIdx: mod(offset, 12),
  };
}

/**
 * 格式化公历 YYYY-MM-DD（支持分隔符自定义，默认 "-"）
 */
export function formatSolarYmd(year: number, month: number, day: number, separator = "-"): string {
  const y = String(year).padStart(4, "0");
  const m = String(month).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${y}${separator}${m}${separator}${d}`;
}

/**
 * 核心计算函数：输入公历年、月（1-12）、日（1-31），返回完整公历与干支信息。
 * 严格遵循：
 * 1. 换年按「立春」当天换年柱（不区分当天具体交节分秒）
 * 2. 换月按「十二节气」交节当天换新月柱（不区分当天具体交节分秒）
 * 3. 日柱取该公历自然日标准干支
 */
export function getGanZhiDateInfo(year: number, month: number, day: number, separator = "-"): GanZhiDateInfo {
  const jieDays = getYearJieDays(year);
  const monthJieDay = jieDays[month - 1];

  let ganzhiYearNum: number;
  // monthOffset: 0=寅月(正月), 1=卯月 ... 9=亥月, 10=子月, 11=丑月
  let monthOffset: number;

  if (month === 1) {
    // 1月在立春前，年柱必属上一年；小寒前为子月(10)，小寒当天及之后为丑月(11)
    ganzhiYearNum = year - 1;
    monthOffset = day < monthJieDay ? 10 : 11;
  } else if (month === 2) {
    // 2月立春前仍属上一年丑月(11)；立春当天及之后切换为新一年寅月(0)
    if (day < monthJieDay) {
      ganzhiYearNum = year - 1;
      monthOffset = 11;
    } else {
      ganzhiYearNum = year;
      monthOffset = 0;
    }
  } else {
    // 3~12月均在立春之后，年柱属当年；当月交节前为上一节气月(month - 3)，交节当天及之后为新节气月(month - 2)
    ganzhiYearNum = year;
    monthOffset = day < monthJieDay ? month - 3 : month - 2;
  }

  const { stemIdx: yearStemIdx, branchIdx: yearBranchIdx } = getYearStemBranchIndices(ganzhiYearNum);
  const yearGanZhi = `${TIAN_GAN[yearStemIdx]}${DI_ZHI[yearBranchIdx]}`;

  // 五虎遁推月干：甲己之年丙作首(2)，乙庚之岁戊为头(4)，丙辛之岁寻庚上(6)，丁壬壬寅顺水流(8)，戊癸之年甲寅好(0)
  const firstMonthStemIdx = mod((yearStemIdx % 5) * 2 + 2, 10);
  const monthStemIdx = mod(firstMonthStemIdx + monthOffset, 10);
  const monthBranchIdx = mod(2 + monthOffset, 12); // 寅在十二地支中索引为 2
  const monthGanZhi = `${TIAN_GAN[monthStemIdx]}${DI_ZHI[monthBranchIdx]}`;

  // 取正午 12:00:00 计算日干支与农历展示文本，彻底规避早晚子时跨日歧义
  const solarNoon = Solar.fromYmdHms(year, month, day, 12, 0, 0);
  const lunar = solarNoon.getLunar();
  const dayGanZhi = lunar.getDayInGanZhi();
  const jieQi = Solar.fromYmd(year, month, day).getLunar().getJieQi() || "";
  const isJieBoundary = day === monthJieDay;

  const monthInChinese = `${lunar.getMonthInChinese()}月`;
  const dayInChinese = lunar.getDayInChinese();
  const lunarMonthDay = `${monthInChinese}${dayInChinese}`;
  const lunarShortText = lunar.getDay() === 1 ? monthInChinese : dayInChinese;

  const jsDate = new Date(year, month - 1, day, 12, 0, 0);
  const weekday = jsDate.getDay();

  return {
    year,
    month,
    day,
    solarString: formatSolarYmd(year, month, day, "-"),
    yearGanZhi,
    monthGanZhi,
    dayGanZhi,
    ganzhiString: `${yearGanZhi}${separator}${monthGanZhi}${separator}${dayGanZhi}`,
    jieQi,
    isJieBoundary,
    lunarMonthDay,
    lunarShortText,
    weekday,
    weekdayCn: `星期${WEEKDAY_CN[weekday]}`,
  };
}

/**
 * 从 Date 对象获取 GanZhiDateInfo
 */
export function getGanZhiFromDate(date: Date, separator = "-"): GanZhiDateInfo {
  return getGanZhiDateInfo(date.getFullYear(), date.getMonth() + 1, date.getDate(), separator);
}

/**
 * 尝试解析公历日期字符串（支持 YYYY-MM-DD 或 YYYY/MM/DD）
 */
export function parseSolarDateString(raw: unknown): { year: number; month: number; day: number } | null {
  if (!raw) return null;
  if (raw instanceof Date && !isNaN(raw.getTime())) {
    return {
      year: raw.getFullYear(),
      month: raw.getMonth() + 1,
      day: raw.getDate(),
    };
  }
  const str = String(raw).trim();
  const match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(str);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const check = new Date(year, month - 1, day);
  if (check.getFullYear() !== year || check.getMonth() !== month - 1 || check.getDate() !== day) {
    return null;
  }
  return { year, month, day };
}

/**
 * 根据输出模式格式化最终文本
 */
export function formatByOutputMode(info: GanZhiDateInfo, mode: DateOutputMode): string {
  return mode === "ganzhi" ? info.ganzhiString : info.solarString;
}

/**
 * 生成某公历年月的 6 周（42 格）日历网格数据
 * @param firstDayOfWeek 0 = 周日开始, 1 = 周一开始
 */
export interface CalendarGridCell {
  info: GanZhiDateInfo;
  isCurrentMonth: boolean;
  isToday: boolean;
}

export function buildMonthGrid(year: number, month: number, firstDayOfWeek: 0 | 1 = 1, separator = "-"): CalendarGridCell[] {
  const firstOfMonth = new Date(year, month - 1, 1, 12, 0, 0);
  const startWeekday = firstOfMonth.getDay(); // 0..6
  const leadingDays = mod(startWeekday - firstDayOfWeek, 7);

  const today = new Date();
  const todayY = today.getFullYear();
  const todayM = today.getMonth() + 1;
  const todayD = today.getDate();

  const cells: CalendarGridCell[] = [];
  for (let i = 0; i < 42; i++) {
    const cellDate = new Date(year, month - 1, 1 - leadingDays + i, 12, 0, 0);
    const cy = cellDate.getFullYear();
    const cm = cellDate.getMonth() + 1;
    const cd = cellDate.getDate();
    cells.push({
      info: getGanZhiDateInfo(cy, cm, cd, separator),
      isCurrentMonth: cy === year && cm === month,
      isToday: cy === todayY && cm === todayM && cd === todayD,
    });
  }
  return cells;
}
