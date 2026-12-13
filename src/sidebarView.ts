import { ItemView, Notice, WorkspaceLeaf } from "obsidian";
import { GanZhiCalendarWidget } from "./calendarWidget";
import { GanZhiDateInfo } from "./ganzhi";
import { MatchedNoteItem, scanMonthMatchedNotes } from "./noteOperations";
import {
  NoteGanZhiLayout,
  attachGanZhiLayoutMarker,
  isPureGanZhiValue,
  renderColoredGanZhi,
} from "./wuxing";
import type GanZhiCalendarPlugin from "./main";

export const VIEW_TYPE_GANZHI_CALENDAR = "ganzhi-calendar-sidebar-view";

export class GanZhiSidebarView extends ItemView {
  private plugin: GanZhiCalendarPlugin;
  private widget!: GanZhiCalendarWidget;
  private detailPanelEl!: HTMLElement;
  private monthMatchesCache: Map<string, MatchedNoteItem[]> = new Map();
  private cachedYearMonthKey = "";
  private sidebarLayout: NoteGanZhiLayout = "vertical";

  constructor(leaf: WorkspaceLeaf, plugin: GanZhiCalendarPlugin) {
    super(leaf);
    this.plugin = plugin;
    this.sidebarLayout = this.plugin.settings.noteGanZhiLayout;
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
      firstDayOfWeek: this.plugin.settings.firstDayOfWeek,
      ganzhiSeparator: this.plugin.settings.ganzhiSeparator,
      enableWuXingColor: this.plugin.settings.enableWuXingColor,
      getNoteCounts: (year, month) => this.getNoteCountsForMonth(year, month),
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
    this.sidebarLayout = this.plugin.settings.noteGanZhiLayout;
    if (!this.widget) return;
    this.widget.updateConfig(
      this.plugin.settings.firstDayOfWeek,
      this.plugin.settings.ganzhiSeparator,
      this.plugin.settings.enableWuXingColor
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

    this.sidebarLayout = this.plugin.settings.noteGanZhiLayout;

    const info: GanZhiDateInfo = this.widget.getSelectedInfo();
    const useColor = this.plugin.settings.enableWuXingColor;

    // 1. 统一展示选中日期的公历与干支（各自可一键复制）+ 干支横向/竖向单选栏
    const outputCard = this.detailPanelEl.createDiv({ cls: "gz-output-card" });

    const solarRow = outputCard.createDiv({ cls: "gz-dual-line" });
    const solarLeft = solarRow.createDiv({ cls: "gz-dual-line-left" });
    solarLeft.createSpan({ cls: "gz-dual-line-label", text: "公历" });
    solarLeft.createSpan({ cls: "gz-dual-line-val", text: info.solarString });
    const copySolarBtn = solarRow.createEl("button", {
      cls: "gz-link-btn",
      text: "复制",
      attr: { type: "button", title: `复制公历：${info.solarString}` },
    });
    copySolarBtn.addEventListener("click", async () => {
      await navigator.clipboard.writeText(info.solarString);
      new Notice(`已复制：${info.solarString}`);
    });

    const gzRow = outputCard.createDiv({ cls: "gz-dual-line" });
    const gzLeft = gzRow.createDiv({ cls: "gz-dual-line-left" });
    gzLeft.createSpan({ cls: "gz-dual-line-label", text: "干支" });
    const gzValSpan = gzLeft.createSpan({ cls: "gz-dual-line-val" });
    renderColoredGanZhi(gzValSpan, info.ganzhiString, useColor);
    const copyGzBtn = gzRow.createEl("button", {
      cls: "gz-link-btn",
      text: "复制",
      attr: { type: "button", title: `按当前所选方向复制干支：${info.ganzhiString}` },
    });
    copyGzBtn.addEventListener("click", async () => {
      const markedText = attachGanZhiLayoutMarker(info.ganzhiString, this.sidebarLayout);
      await navigator.clipboard.writeText(markedText);
      const dirText = this.sidebarLayout === "vertical" ? "竖向" : "横向";
      new Notice(`已复制（${dirText}）：${info.ganzhiString}`);
    });

    // 侧边栏干支展示方向单选栏（横向 / 竖向，默认竖向）
    const layoutRow = outputCard.createDiv({ cls: "gz-sidebar-layout-row" });
    layoutRow.createSpan({
      cls: "gz-dual-line-label",
      text:
        this.plugin.settings.layoutScopeMode === "global"
          ? "笔记干支"
          : "复制方向",
    });

    const radioGroup = layoutRow.createDiv({ cls: "gz-layout-radios" });
    this.createSidebarRadio(radioGroup, "horizontal", "横向");
    this.createSidebarRadio(radioGroup, "vertical", "竖向");

    // 2. 当日关联笔记列表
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
        const tagSpan = row.createSpan({ cls: "gz-matched-tag" });
        if (isPureGanZhiValue(item.matchedValue, this.plugin.settings.ganzhiSeparator)) {
          renderColoredGanZhi(tagSpan, item.matchedValue, useColor);
        } else {
          tagSpan.setText(item.matchedValue);
        }
        row.addEventListener("click", async () => {
          const leaf = this.app.workspace.getLeaf(false);
          await leaf.openFile(item.file);
        });
      }
    }
  }

  private createSidebarRadio(
    container: HTMLElement,
    value: NoteGanZhiLayout,
    labelText: string
  ): void {
    const labelEl = container.createEl("label", { cls: "gz-radio-option" });
    const inputEl = labelEl.createEl("input", {
      attr: {
        type: "radio",
        name: "gz-sidebar-ganzhi-layout",
        value,
      },
    });
    inputEl.checked = this.sidebarLayout === value;
    labelEl.createSpan({ cls: "gz-radio-text", text: labelText });

    inputEl.addEventListener("change", async () => {
      if (!inputEl.checked) return;
      this.sidebarLayout = value;

      // 始终记住用户上次选择的横竖方向
      this.plugin.settings.noteGanZhiLayout = value;
      await this.plugin.saveSettings();

      if (this.plugin.settings.layoutScopeMode === "global") {
        this.plugin.refreshNoteWuXingDecorations();
      }
    });
  }

  async onClose(): Promise<void> {
    this.containerEl.children[1]?.empty();
  }
}
