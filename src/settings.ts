import { App, PluginSettingTab, Setting } from "obsidian";
import type GanZhiCalendarPlugin from "./main";
import type { DateOutputMode } from "./ganzhi";

export interface GanZhiCalendarSettings {
  /** 是否启用侧边栏常驻日历面板（支持随时开关） */
  enableSidebarCalendar: boolean;
  /** 默认选择的输出格式："solar" -> "2026-12-07", "ganzhi" -> "丙午-庚子-乙卯" */
  defaultOutputMode: DateOutputMode;
  /** 干支连接分隔符，默认为 "-"（输出 "丙午-庚子-乙卯"） */
  ganzhiSeparator: string;
  /** 每周起始日：1 = 周一，0 = 周日 */
  firstDayOfWeek: 0 | 1;
  /** 是否在笔记顶部属性行显示快捷日历图标（点哪行就填哪行） */
  showInlinePropertyButton: boolean;
}

export const DEFAULT_SETTINGS: GanZhiCalendarSettings = {
  enableSidebarCalendar: true,
  defaultOutputMode: "solar",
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

    containerEl.createEl("h2", { text: "公历 / 干支双模日历设置" });

    const ruleNote = containerEl.createDiv({ cls: "gz-setting-callout" });
    ruleNote.setText(
      "历法规则（1900 ~ 2099）：换年按「立春」当天换年柱，换月按「十二节气」交节当天换新月柱（不区分具体交节分秒）。在哪里点开日历，确认后即自动插入到对应属性或光标位置。"
    );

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
      .setName("默认日期输出格式")
      .setDesc("打开日历选择器时默认高亮的输出格式（在日历顶部也可随时点击切换公历或干支）。")
      .addDropdown((dropdown) =>
        dropdown
          .addOption("solar", "公历数字格式（2026-12-07）")
          .addOption("ganzhi", "干支纪年格式（丙午-庚子-乙卯）")
          .setValue(this.plugin.settings.defaultOutputMode)
          .onChange(async (value) => {
            this.plugin.settings.defaultOutputMode = value as DateOutputMode;
            await this.plugin.saveSettings();
            this.plugin.refreshSidebarView();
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
