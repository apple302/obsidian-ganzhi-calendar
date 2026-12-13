import {
  CalendarGridCell,
  GanZhiDateInfo,
  WEEKDAY_CN,
  buildMonthGrid,
  getGanZhiDateInfo,
} from "./ganzhi";
import { formatGanZhiWithWuXingNote, renderColoredGanZhi } from "./wuxing";

export interface CalendarWidgetOptions {
  initialYear: number;
  initialMonth: number;
  initialDay: number;
  firstDayOfWeek: 0 | 1;
  ganzhiSeparator: string;
  enableWuXingColor?: boolean;
  /** 获取某年某月每天关联笔记数量的回调（供侧边栏打点使用） */
  getNoteCounts?: (year: number, month: number) => Map<string, number>;
  /** 单击选中某一天时触发 */
  onSelectDate?: (info: GanZhiDateInfo) => void;
  /** 切换浏览年月时触发 */
  onMonthChange?: (year: number, month: number) => void;
}

export class GanZhiCalendarWidget {
  private containerEl: HTMLElement;
  private opts: CalendarWidgetOptions;

  private viewYear: number;
  private viewMonth: number;
  private selectedYear: number;
  private selectedMonth: number;
  private selectedDay: number;

  constructor(containerEl: HTMLElement, opts: CalendarWidgetOptions) {
    this.containerEl = containerEl;
    this.opts = opts;
    this.viewYear = opts.initialYear;
    this.viewMonth = opts.initialMonth;
    this.selectedYear = opts.initialYear;
    this.selectedMonth = opts.initialMonth;
    this.selectedDay = opts.initialDay;
  }

  public getSelectedInfo(): GanZhiDateInfo {
    return getGanZhiDateInfo(
      this.selectedYear,
      this.selectedMonth,
      this.selectedDay,
      this.opts.ganzhiSeparator
    );
  }

  public updateConfig(
    firstDayOfWeek: 0 | 1,
    ganzhiSeparator: string,
    enableWuXingColor?: boolean
  ): void {
    this.opts.firstDayOfWeek = firstDayOfWeek;
    this.opts.ganzhiSeparator = ganzhiSeparator;
    if (enableWuXingColor !== undefined) {
      this.opts.enableWuXingColor = enableWuXingColor;
    }
    this.render();
  }

  public jumpToToday(): void {
    const now = new Date();
    this.viewYear = now.getFullYear();
    this.viewMonth = now.getMonth() + 1;
    this.selectedYear = this.viewYear;
    this.selectedMonth = this.viewMonth;
    this.selectedDay = now.getDate();
    this.render();
    this.opts.onMonthChange?.(this.viewYear, this.viewMonth);
    this.opts.onSelectDate?.(this.getSelectedInfo());
  }

  public getViewYearMonth(): { year: number; month: number } {
    return { year: this.viewYear, month: this.viewMonth };
  }

  public render(): void {
    this.containerEl.empty();
    this.containerEl.addClass("gz-calendar-widget");

    const selectedInfo = this.getSelectedInfo();
    const useColor = this.opts.enableWuXingColor !== false;

    // 1. 年月导航栏（支持前后翻页 + 1900~2099 下拉直达 + 回到今天）
    const navBar = this.containerEl.createDiv({ cls: "gz-nav-bar" });

    const leftNav = navBar.createDiv({ cls: "gz-nav-group" });
    const prevYearBtn = leftNav.createEl("button", {
      cls: "gz-nav-icon-btn",
      text: "«",
      attr: { type: "button", title: "上一年" },
    });
    prevYearBtn.addEventListener("click", () => this.shiftMonth(-12));

    const prevMonthBtn = leftNav.createEl("button", {
      cls: "gz-nav-icon-btn",
      text: "‹",
      attr: { type: "button", title: "上一月" },
    });
    prevMonthBtn.addEventListener("click", () => this.shiftMonth(-1));

    const MIN_YEAR = 1900;
    const MAX_YEAR = 2099;
    const centerSelectors = navBar.createDiv({ cls: "gz-nav-selectors" });
    const yearSelect = centerSelectors.createEl("select", {
      cls: "gz-select gz-year-select",
      attr: { "aria-label": "选择年份" },
    });
    const startY = Math.min(MIN_YEAR, this.viewYear);
    const endY = Math.max(MAX_YEAR, this.viewYear);
    for (let y = startY; y <= endY; y++) {
      const opt = yearSelect.createEl("option", {
        value: String(y),
        text: `${y}年`,
      });
      if (y === this.viewYear) opt.selected = true;
    }
    yearSelect.addEventListener("change", () => {
      this.setViewYearMonth(Number(yearSelect.value), this.viewMonth);
    });

    const monthSelect = centerSelectors.createEl("select", {
      cls: "gz-select gz-month-select",
      attr: { "aria-label": "选择月份" },
    });
    for (let m = 1; m <= 12; m++) {
      const opt = monthSelect.createEl("option", {
        value: String(m),
        text: `${m}月`,
      });
      if (m === this.viewMonth) opt.selected = true;
    }
    monthSelect.addEventListener("change", () => {
      this.setViewYearMonth(this.viewYear, Number(monthSelect.value));
    });

    const rightNav = navBar.createDiv({ cls: "gz-nav-group" });
    const nextMonthBtn = rightNav.createEl("button", {
      cls: "gz-nav-icon-btn",
      text: "›",
      attr: { type: "button", title: "下一月" },
    });
    nextMonthBtn.addEventListener("click", () => this.shiftMonth(1));

    const nextYearBtn = rightNav.createEl("button", {
      cls: "gz-nav-icon-btn",
      text: "»",
      attr: { type: "button", title: "下一年" },
    });
    nextYearBtn.addEventListener("click", () => this.shiftMonth(12));

    const todayBtn = rightNav.createEl("button", {
      cls: "gz-today-btn",
      text: "今",
      attr: { type: "button", title: "回到今天" },
    });
    todayBtn.addEventListener("click", () => this.jumpToToday());

    // 2. 当前选中日的干支（五行着色）与节气副标题横幅
    const subBanner = this.containerEl.createDiv({ cls: "gz-sub-banner" });
    const pillarsSpan = subBanner.createSpan({ cls: "gz-sub-pillars" });
    renderColoredGanZhi(
      pillarsSpan,
      `${selectedInfo.yearGanZhi}年 · ${selectedInfo.monthGanZhi}月 · ${selectedInfo.dayGanZhi}日`,
      useColor
    );

    const metaRight = subBanner.createSpan({ cls: "gz-sub-lunar" });
    if (selectedInfo.jieQi) {
      metaRight.createSpan({
        cls: `gz-jieqi-badge ${selectedInfo.isJieBoundary ? "is-boundary" : ""}`,
        text: selectedInfo.jieQi,
      });
    }
    metaRight.createSpan({
      text: `农历${selectedInfo.lunarMonthDay} ${selectedInfo.weekdayCn}`,
    });

    // 3. 星期表头
    const weekdayRow = this.containerEl.createDiv({ cls: "gz-weekday-row" });
    for (let i = 0; i < 7; i++) {
      const wdIdx = (this.opts.firstDayOfWeek + i) % 7;
      const isWeekend = wdIdx === 0 || wdIdx === 6;
      weekdayRow.createDiv({
        cls: `gz-weekday-cell ${isWeekend ? "is-weekend" : ""}`,
        text: WEEKDAY_CN[wdIdx],
      });
    }

    // 4. 42 格统一双历网格
    const cells = buildMonthGrid(
      this.viewYear,
      this.viewMonth,
      this.opts.firstDayOfWeek,
      this.opts.ganzhiSeparator
    );
    const noteCounts = this.opts.getNoteCounts?.(this.viewYear, this.viewMonth);

    const gridEl = this.containerEl.createDiv({ cls: "gz-days-grid" });
    for (const cell of cells) {
      this.renderDayCell(gridEl, cell, noteCounts, useColor);
    }
  }

  private renderDayCell(
    gridEl: HTMLElement,
    cell: CalendarGridCell,
    noteCounts: Map<string, number> | undefined,
    useColor: boolean
  ): void {
    const { info, isCurrentMonth, isToday } = cell;
    const isSelected =
      info.year === this.selectedYear &&
      info.month === this.selectedMonth &&
      info.day === this.selectedDay;
    const isWeekend = info.weekday === 0 || info.weekday === 6;

    const classes = ["gz-day-cell"];
    if (!isCurrentMonth) classes.push("is-outside");
    if (isToday) classes.push("is-today");
    if (isSelected) classes.push("is-selected");
    if (isWeekend) classes.push("is-weekend");
    if (info.isJieBoundary) classes.push("is-jie-boundary");

    const tooltipParts = [
      `公历：${info.solarString}（${info.weekdayCn}）`,
      `干支：${formatGanZhiWithWuXingNote(info.ganzhiString)}`,
      `农历：${info.lunarMonthDay}`,
    ];
    if (info.jieQi) {
      tooltipParts.push(
        `节气：${info.jieQi}${info.isJieBoundary ? "（换月交节日）" : ""}`
      );
    }

    const cellEl = gridEl.createEl("button", {
      cls: classes.join(" "),
      attr: {
        type: "button",
        title: tooltipParts.join("\n"),
      },
    });

    const topRow = cellEl.createDiv({ cls: "gz-cell-top" });
    topRow.createSpan({ cls: "gz-cell-day-num", text: String(info.day) });
    if (info.jieQi) {
      topRow.createSpan({
        cls: `gz-cell-jieqi-tag ${info.isJieBoundary ? "is-jie" : "is-qi"}`,
        text: info.jieQi,
      });
    }

    const subEl = cellEl.createDiv({ cls: "gz-cell-sub" });
    renderColoredGanZhi(subEl, info.dayGanZhi, useColor);

    const count = isCurrentMonth ? noteCounts?.get(info.solarString) ?? 0 : 0;
    const dotsRow = cellEl.createDiv({ cls: "gz-cell-dots" });
    if (count > 0) {
      const dotNum = Math.min(count, 3);
      for (let i = 0; i < dotNum; i++) {
        dotsRow.createSpan({ cls: "gz-note-dot" });
      }
    }

    cellEl.addEventListener("click", () => {
      this.selectedYear = info.year;
      this.selectedMonth = info.month;
      this.selectedDay = info.day;
      const monthShifted = info.year !== this.viewYear || info.month !== this.viewMonth;
      this.viewYear = info.year;
      this.viewMonth = info.month;
      this.render();
      if (monthShifted) {
        this.opts.onMonthChange?.(this.viewYear, this.viewMonth);
      }
      this.opts.onSelectDate?.(info);
    });
  }

  private shiftMonth(deltaMonths: number): void {
    const target = new Date(this.viewYear, this.viewMonth - 1 + deltaMonths, 1, 12, 0, 0);
    this.setViewYearMonth(target.getFullYear(), target.getMonth() + 1);
  }

  private setViewYearMonth(year: number, month: number): void {
    const clampedYear = Math.max(1900, Math.min(2099, year));
    this.viewYear = clampedYear;
    this.viewMonth = month;
    const maxDay = new Date(clampedYear, month, 0).getDate();
    this.selectedYear = clampedYear;
    this.selectedMonth = month;
    this.selectedDay = Math.min(this.selectedDay, maxDay);
    this.render();
    this.opts.onMonthChange?.(this.viewYear, this.viewMonth);
    this.opts.onSelectDate?.(this.getSelectedInfo());
  }
}
