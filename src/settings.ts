import { App, PluginSettingTab, Setting } from "obsidian";
import type GanZhiCalendarPlugin from "./main";

export interface GanZhiCalendarSettings {
  /** 是否启用侧边栏常驻日历面板（支持随时开关） */
  enableSidebarCalendar: boolean;
  /** 是否按干支对应五行（金木水火土）显示代表颜色 */
  enableWuXingColor: boolean;
  /** 是否同时对笔记顶部「笔记属性」及正文中的干支日期进行五行着色 */
  enableNoteWuXingColor: boolean;
  /** 干支连接分隔符，默认为 "-"（输出 "丙午-庚子-乙卯"） */
  ganzhiSeparator: string;
  /** 每周起始日：1 = 周一，0 = 周日 */
  firstDayOfWeek: 0 | 1;
  /** 是否在笔记顶部属性行显示快捷日历图标（点哪行就填哪行） */
  showInlinePropertyButton: boolean;
}

export const DEFAULT_SETTINGS: GanZhiCalendarSettings = {
  enableSidebarCalendar: true,
  enableWuXingColor: true,
  enableNoteWuXingColor: true,
  ganzhiSeparator: "-",
  firstDayOfWeek: 1,
  showInlinePropertyButton: true,
};

export class GanZhiCalendarSettingTab extends PluginSettingTab {
  plugin: GanZhiCalendarPlugin;

  constructor(app: App, plugin: GanZhiCalendarPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    const headerRow = containerEl.createDiv({ cls: "gz-setting-header-row" });
    headerRow.createEl("h2", { text: "公历 / 干支双模日历设置" });
    headerRow.createSpan({
      cls: "gz-version-badge",
      text: `v${this.plugin.manifest.version}`,
    });

    const ruleNote = containerEl.createDiv({ cls: "gz-setting-callout" });
    ruleNote.setText(
      "历法规则（1900 ~ 2099）：换年按「立春」当天换年柱，换月按「十二节气」交节当天换新月柱（不区分具体交节分秒）。在哪里点开日历，确认后即自动插入到对应属性或光标位置。"
    );

    // 五行色卡图例预览
    const legendEl = containerEl.createDiv({ cls: "gz-wuxing-legend" });
    legendEl.createSpan({ cls: "gz-wuxing-legend-title", text: "干支五行配色图例：" });
    const legendItems: Array<{ label: string; detail: string; cls: string }> = [
      { label: "木", detail: "甲乙寅卯", cls: "gz-wx-wood" },
      { label: "火", detail: "丙丁巳午", cls: "gz-wx-fire" },
      { label: "土", detail: "戊己辰戌丑未", cls: "gz-wx-earth" },
      { label: "金", detail: "庚辛申酉", cls: "gz-wx-metal" },
      { label: "水", detail: "壬癸亥子", cls: "gz-wx-water" },
    ];
    for (const item of legendItems) {
      const pill = legendEl.createSpan({ cls: "gz-wuxing-pill" });
      pill.createSpan({ cls: `gz-wx ${item.cls}`, text: `${item.label}（${item.detail}）` });
    }

    new Setting(containerEl)
      .setName("启用侧边栏常驻日历面板")
      .setDesc("开启后在右侧边栏常驻显示公历+干支双历查阅面板；关闭后自动移除侧边栏视图与左侧图标。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.enableSidebarCalendar)
          .onChange(async (value) => {
            this.plugin.settings.enableSidebarCalendar = value;
            await this.plugin.saveSettings();
            await this.plugin.applySidebarVisibility();
          })
      );

    new Setting(containerEl)
      .setName("启用日历干支五行着色")
      .setDesc("按天干地支对应的金、木、水、火、土五种代表颜色高亮显示日历中的所有干支字符。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.enableWuXingColor)
          .onChange(async (value) => {
            this.plugin.settings.enableWuXingColor = value;
            await this.plugin.saveSettings();
            this.plugin.refreshSidebarView();
          })
      );

    new Setting(containerEl)
      .setName("同时为笔记属性与正文中的干支日期着色")
      .setDesc("开启后，笔记顶部「笔记属性」与正文里的干支日期（如 丙午-庚子-乙卯）也会自动呈现五行颜色，且不修改底层纯文本。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.enableNoteWuXingColor)
          .onChange(async (value) => {
            this.plugin.settings.enableNoteWuXingColor = value;
            await this.plugin.saveSettings();
            this.plugin.refreshNoteWuXingDecorations();
          })
      );

    new Setting(containerEl)
      .setName("每周起始日")
      .setDesc("设置日历网格的第一列是星期一还是星期日。")
      .addDropdown((dropdown) =>
        dropdown
          .addOption("1", "星期一")
          .addOption("0", "星期日")
          .setValue(String(this.plugin.settings.firstDayOfWeek))
          .onChange(async (value) => {
            this.plugin.settings.firstDayOfWeek = Number(value) === 0 ? 0 : 1;
            await this.plugin.saveSettings();
            this.plugin.refreshSidebarView();
          })
      );

    new Setting(containerEl)
      .setName("干支连接符")
      .setDesc("年柱、月柱、日柱之间的连接符号，默认为“-”（即 丙午-庚子-乙卯）。")
      .addText((text) =>
        text
          .setPlaceholder("-")
          .setValue(this.plugin.settings.ganzhiSeparator)
          .onChange(async (value) => {
            this.plugin.settings.ganzhiSeparator = value || "-";
            await this.plugin.saveSettings();
            this.plugin.refreshSidebarView();
            this.plugin.refreshNoteWuXingDecorations();
          })
      );

    new Setting(containerEl)
      .setName("在笔记属性栏显示日历图标")
      .setDesc("鼠标悬停或聚焦在笔记顶部属性行时右侧显示日历图标，在哪一行点开即直接填入哪一行。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.showInlinePropertyButton)
          .onChange(async (value) => {
            this.plugin.settings.showInlinePropertyButton = value;
            await this.plugin.saveSettings();
            this.plugin.refreshInlinePropertyButtons();
          })
      );
  }
}
