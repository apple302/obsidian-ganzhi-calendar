import { App, Editor, Modal, Notice, TFile } from "obsidian";
import { GanZhiCalendarWidget } from "./calendarWidget";
import { DateOutputMode, GanZhiDateInfo } from "./ganzhi";
import {
  detectNoteInitialDate,
  insertDateAtEditorCursor,
  writeDateToSpecificProperty,
} from "./noteOperations";
import type { NoteGanZhiLayout } from "./wuxing";
import type GanZhiCalendarPlugin from "./main";

export interface GanZhiPickerModalOptions {
  targetFile?: TFile | null;
  /** 若从某一行笔记属性点开，则直接填入该属性；否则直接插入编辑器当前光标位置 */
  propertyName?: string;
  editor?: Editor;
}

export class GanZhiDatePickerModal extends Modal {
  private plugin: GanZhiCalendarPlugin;
  private modalOpts: GanZhiPickerModalOptions;
  private widget!: GanZhiCalendarWidget;
  private solarBtnEl!: HTMLButtonElement;
  private ganzhiBtnEl!: HTMLButtonElement;
  private selectedLayout: NoteGanZhiLayout = "vertical";

  constructor(app: App, plugin: GanZhiCalendarPlugin, opts: GanZhiPickerModalOptions = {}) {
    super(app);
    this.plugin = plugin;
    this.modalOpts = opts;
    // 始终读取并记住用户上次选择的横向/竖向设置（首次安装默认为「竖向」）
    this.selectedLayout = this.plugin.settings.noteGanZhiLayout;
  }

  onOpen(): void {
    const { contentEl, modalEl } = this;
    contentEl.empty();
    modalEl.addClass("gz-picker-modal");

    const initialDate = detectNoteInitialDate(
      this.app,
      this.modalOpts.targetFile ?? null,
      this.modalOpts.propertyName
    );

    const calendarContainer = contentEl.createDiv({ cls: "gz-modal-calendar-body" });
    this.widget = new GanZhiCalendarWidget(calendarContainer, {
      initialYear: initialDate.year,
      initialMonth: initialDate.month,
      initialDay: initialDate.day,
      firstDayOfWeek: this.plugin.settings.firstDayOfWeek,
      ganzhiSeparator: this.plugin.settings.ganzhiSeparator,
      enableWuXingColor: this.plugin.settings.enableWuXingColor,
      onSelectDate: () => this.updateButtonTooltips(),
    });
    this.widget.render();

    // 底部操作栏：左侧「横向 / 竖向」单选项（默认竖向），右侧「公历 / 干支」插入按钮
    const footerEl = contentEl.createDiv({ cls: "gz-modal-footer" });
    const footerBar = footerEl.createDiv({ cls: "gz-modal-footer-bar" });

    const radioGroup = footerBar.createDiv({ cls: "gz-layout-radios" });
    this.createLayoutRadio(radioGroup, "horizontal", "横向");
    this.createLayoutRadio(radioGroup, "vertical", "竖向");

    const actionsRight = footerBar.createDiv({ cls: "gz-modal-actions-right" });

    this.solarBtnEl = actionsRight.createEl("button", {
      cls: "gz-insert-choice-btn gz-insert-solar-btn",
      text: "公历",
      attr: { type: "button" },
    });
    this.solarBtnEl.addEventListener("click", () => {
      void this.executeConfirm(this.widget.getSelectedInfo(), "solar");
    });

    this.ganzhiBtnEl = actionsRight.createEl("button", {
      cls: "gz-insert-choice-btn gz-insert-ganzhi-btn mod-cta",
      text: "干支",
      attr: { type: "button" },
    });
    this.ganzhiBtnEl.addEventListener("click", () => {
      void this.executeConfirm(this.widget.getSelectedInfo(), "ganzhi");
    });

    this.updateButtonTooltips();
  }

  private createLayoutRadio(
    container: HTMLElement,
    value: NoteGanZhiLayout,
    labelText: string
  ): void {
    const labelEl = container.createEl("label", { cls: "gz-radio-option" });
    const inputEl = labelEl.createEl("input", {
      attr: {
        type: "radio",
        name: "gz-modal-ganzhi-layout",
        value,
      },
    });
    inputEl.checked = this.selectedLayout === value;
    labelEl.createSpan({ cls: "gz-radio-text", text: labelText });

    inputEl.addEventListener("change", async () => {
      if (!inputEl.checked) return;
      this.selectedLayout = value;
      this.updateButtonTooltips();

      // 始终记住用户上次选择的横竖方向，并同步侧边栏单选框状态
      this.plugin.settings.noteGanZhiLayout = value;
      await this.plugin.saveSettings();
      this.plugin.refreshSidebarView();

      // 若处于「全局联动」模式，同时立即刷新笔记中已有干支的显示方向
      if (this.plugin.settings.layoutScopeMode === "global") {
        this.plugin.refreshNoteWuXingDecorations();
      }
    });
  }

  private updateButtonTooltips(): void {
    const info = this.widget.getSelectedInfo();
    const targetDesc = this.modalOpts.propertyName
      ? `笔记属性「${this.modalOpts.propertyName}」`
      : "当前光标处";
    const layoutDesc = this.selectedLayout === "vertical" ? "竖向" : "横向";
    this.solarBtnEl.title = `插入公历「${info.solarString}」到${targetDesc}`;
    this.ganzhiBtnEl.title = `以${layoutDesc}插入干支「${info.ganzhiString}」到${targetDesc}`;
  }

  private async executeConfirm(info: GanZhiDateInfo, mode: DateOutputMode): Promise<void> {
    if (this.modalOpts.propertyName) {
      const file = this.modalOpts.targetFile;
      if (!file) {
        new Notice("未检测到当前打开的笔记。");
        return;
      }
      await writeDateToSpecificProperty(
        this.app,
        file,
        this.modalOpts.propertyName,
        info,
        mode,
        this.selectedLayout
      );
      this.close();
      return;
    }

    const ok = insertDateAtEditorCursor(
      this.app,
      info,
      mode,
      this.modalOpts.editor,
      this.selectedLayout
    );
    if (ok) this.close();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
