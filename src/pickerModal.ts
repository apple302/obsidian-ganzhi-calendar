import { App, Editor, Modal, Notice, TFile } from "obsidian";
import { GanZhiCalendarWidget } from "./calendarWidget";
import { DateOutputMode, GanZhiDateInfo } from "./ganzhi";
import {
  detectNoteInitialDate,
  insertDateAtEditorCursor,
  writeDateToSpecificProperty,
} from "./noteOperations";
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

  constructor(app: App, plugin: GanZhiCalendarPlugin, opts: GanZhiPickerModalOptions = {}) {
    super(app);
    this.plugin = plugin;
    this.modalOpts = opts;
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

    // 底部极简双按钮：左侧「公历」，右侧「干支」
    const footerEl = contentEl.createDiv({ cls: "gz-modal-footer" });
    const btnRow = footerEl.createDiv({ cls: "gz-modal-btn-row" });

    this.solarBtnEl = btnRow.createEl("button", {
      cls: "gz-insert-choice-btn gz-insert-solar-btn",
      text: "公历",
      attr: { type: "button" },
    });
    this.solarBtnEl.addEventListener("click", () => {
      void this.executeConfirm(this.widget.getSelectedInfo(), "solar");
    });

    this.ganzhiBtnEl = btnRow.createEl("button", {
      cls: "gz-insert-choice-btn gz-insert-ganzhi-btn mod-cta",
      text: "干支",
      attr: { type: "button" },
    });
    this.ganzhiBtnEl.addEventListener("click", () => {
      void this.executeConfirm(this.widget.getSelectedInfo(), "ganzhi");
    });

    this.updateButtonTooltips();
  }

  private updateButtonTooltips(): void {
    const info = this.widget.getSelectedInfo();
    const targetDesc = this.modalOpts.propertyName
      ? `笔记属性「${this.modalOpts.propertyName}」`
      : "当前光标处";
    this.solarBtnEl.title = `插入公历「${info.solarString}」到${targetDesc}`;
    this.ganzhiBtnEl.title = `插入干支「${info.ganzhiString}」到${targetDesc}`;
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
        mode
      );
      this.close();
      return;
    }

    const ok = insertDateAtEditorCursor(this.app, info, mode, this.modalOpts.editor);
    if (ok) this.close();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
