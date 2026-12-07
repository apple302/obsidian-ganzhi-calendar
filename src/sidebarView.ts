import { ItemView, Notice, WorkspaceLeaf } from "obsidian";
import { GanZhiCalendarWidget } from "./calendarWidget";
import { DateOutputMode, GanZhiDateInfo, formatByOutputMode } from "./ganzhi";
import { MatchedNoteItem, scanMonthMatchedNotes } from "./noteOperations";
import type GanZhiCalendarPlugin from "./main";

export const VIEW_TYPE_GANZHI_CALENDAR = "ganzhi-calendar-sidebar-view";

export class GanZhiSidebarView extends ItemView {
  private plugin: GanZhiCalendarPlugin;
  private widget!: GanZhiCalendarWidget;
  private detailPanelEl!: HTMLElement;
  private monthMatchesCache: Map<string, MatchedNoteItem[]> = new Map();
  private cachedYearMonthKey = "";

  constructor(leaf: WorkspaceLeaf, plugin: GanZhiCalendarPlugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType(): string {
    return VIEW_TYPE_GANZHI_CALENDAR;
  }

  getDisplayText(): string {
    return "公历干支日历";
  }

  getIcon(): string {
    return "calendar-days";
  }

  async onOpen(): Promise<void> {
    const container = this.containerEl.children[1] as HTMLElement;
    container.empty();
    container.addClass("gz-sidebar-container");

    const invalidateAndRefresh = () => {
      this.cachedYearMonthKey = "";
      if (this.widget) {
        this.widget.render();
        this.renderDetailPanel();
      }
    };

    this.registerEvent(this.app.metadataCache.on("changed", invalidateAndRefresh));
    this.registerEvent(this.app.vault.on("rename", invalidateAndRefresh));
    this.registerEvent(this.app.vault.on("delete", invalidateAndRefresh));

    const now = new Date();
    const calendarBox = container.createDiv({ cls: "gz-sidebar-calendar-box" });
    this.detailPanelEl = container.createDiv({ cls: "gz-sidebar-detail-box" });

    this.widget = new GanZhiCalendarWidget(calendarBox, {
      initialYear: now.getFullYear(),
      initialMonth: now.getMonth() + 1,
      initialDay: now.getDate(),
      initialMode: this.plugin.settings.defaultOutputMode,
      firstDayOfWeek: this.plugin.settings.firstDayOfWeek,
      ganzhiSeparator: this.plugin.settings.ganzhiSeparator,
      getNoteCounts: (year, month) => this.getNoteCountsForMonth(year, month),
      onModeChange: () => this.renderDetailPanel(),
      onSelectDate: () => this.renderDetailPanel(),
      onMonthChange: () => {
        this.cachedYearMonthKey = "";
      },
    });

    this.widget.render();
    this.renderDetailPanel();
  }

  public refreshFromSettings(): void {
    this.cachedYearMonthKey = "";
    if (!this.widget) return;
    this.widget.updateConfig(
      this.plugin.settings.firstDayOfWeek,
      this.plugin.settings.ganzhiSeparator,
      this.plugin.settings.defaultOutputMode
    );
    this.renderDetailPanel();
  }

  private ensureMonthMatches(year: number, month: number): Map<string, MatchedNoteItem[]> {
    const key = `${year}-${month}-${this.plugin.settings.ganzhiSeparator}`;
    if (this.cachedYearMonthKey !== key) {
      this.monthMatchesCache = scanMonthMatchedNotes(
        this.app,
        year,
        month,
        this.plugin.settings
      );
      this.cachedYearMonthKey = key;
    }
    return this.monthMatchesCache;
  }

  private getNoteCountsForMonth(year: number, month: number): Map<string, number> {
    const matches = this.ensureMonthMatches(year, month);
    const counts = new Map<string, number>();
    for (const [solarKey, items] of matches.entries()) {
      counts.set(solarKey, items.length);
    }
    return counts;
  }

  private renderDetailPanel(): void {
    if (!this.detailPanelEl || !this.widget) return;
    this.detailPanelEl.empty();

    const info: GanZhiDateInfo = this.widget.getSelectedInfo();
    const mode: DateOutputMode = this.widget.getOutputMode();
    const currentFormatted = formatByOutputMode(info, mode);

    // 1. 当前选中日期对照卡片（带一键复制）
    const outputCard = this.detailPanelEl.createDiv({ cls: "gz-output-card" });
    const outputTop = outputCard.createDiv({ cls: "gz-output-card-header" });
    outputTop.createSpan({
      cls: "gz-output-badge",
      text: mode === "ganzhi" ? "当前选定（干支）" : "当前选定（公历）",
    });

    const copyLink = outputTop.createEl("button", {
      cls: "gz-link-btn",
      text: "复制",
      attr: { type: "button", title: "复制当前日期文本" },
    });
    copyLink.addEventListener("click", async () => {
      await navigator.clipboard.writeText(currentFormatted);
      new Notice(`已复制：${currentFormatted}`);
    });

    outputCard.createDiv({
      cls: "gz-output-main-value",
      text: currentFormatted,
    });

    const dualCompare = outputCard.createDiv({ cls: "gz-output-compare" });
    dualCompare.setText(
      mode === "ganzhi"
        ? `对应公历：${info.solarString}`
        : `对应干支：${info.ganzhiString}`
    );

    // 2. 当日关联笔记列表（仅展示检索结果，点击可跳转）
    const matches =
      this.ensureMonthMatches(info.year, info.month).get(info.solarString) ?? [];

    const notesSection = this.detailPanelEl.createDiv({ cls: "gz-matched-notes-section" });
    notesSection.createDiv({
      cls: "gz-section-title",
      text: `当日关联笔记（${matches.length}）`,
    });

    if (matches.length === 0) {
      notesSection.createDiv({
        cls: "gz-empty-notes",
        text: "暂无属性或标题匹配该日的笔记",
      });
    } else {
      const listEl = notesSection.createDiv({ cls: "gz-matched-list" });
      for (const item of matches) {
        const row = listEl.createEl("button", {
          cls: "gz-matched-item",
          attr: { type: "button", title: item.file.path },
        });
        row.createSpan({ cls: "gz-matched-name", text: item.file.basename });
        row.createSpan({ cls: "gz-matched-tag", text: item.matchedValue });
        row.addEventListener("click", async () => {
          const leaf = this.app.workspace.getLeaf(false);
          await leaf.openFile(item.file);
        });
      }
    }
  }

  async onClose(): Promise<void> {
    this.containerEl.children[1]?.empty();
  }
}
