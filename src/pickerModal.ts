import { App, Editor, Modal, Notice, TFile } from "obsidian";
import { GanZhiCalendarWidget } from "./calendarWidget";
import { DateOutputMode, GanZhiDateInfo, formatByOutputMode } from "./ganzhi";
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
  initialMode?: DateOutputMode;
}

export class GanZhiDatePickerModal extends Modal {
  private plugin: GanZhiCalendarPlugin;
  private modalOpts: GanZhiPickerModalOptions;
  private widget!: GanZhiCalendarWidget;
  private primaryBtnEl!: HTMLButtonElement;
  private altBtnEl!: HTMLButtonElement;
  private actionHintEl!: HTMLElement;

  constructor(app: App, plugin: GanZhiCalendarPlugin, opts: GanZhiPickerModalOptions = {}) {
    super(app);
    this.plugin = plugin;
    this.modalOpts = opts;
  }

  onOpen(): void {
    const { contentEl, modalEl } = this;
    contentEl.empty();
    modalEl.addClass("gz-picker-modal");

    const headerRow = contentEl.createDiv({ cls: "gz-modal-header" });
    headerRow.createEl("h3", {
      cls: "gz-modal-title",
      text: "选择日期（公历 / 节气干支）",
    });

    const initialDate = detectNoteInitialDate(
      this.app,
      this.modalOpts.targetFile ?? null,
      this.modalOpts.propertyName
    );
    const initialMode = this.modalOpts.initialMode ?? this.plugin.settings.defaultOutputMode;

    const calendarContainer = contentEl.createDiv({ cls: "gz-modal-calendar-body" });
    this.widget = new GanZhiCalendarWidget(calendarContainer, {
      initialYear: initialDate.year,
      initialMonth: initialDate.month,
      initialDay: initialDate.day,
      initialMode,
      firstDayOfWeek: this.plugin.settings.firstDayOfWeek,
      ganzhiSeparator: this.plugin.settings.ganzhiSeparator,
      onModeChange: () => this.updateFooterButtons(),
      onSelectDate: () => this.updateFooterButtons(),
      onConfirmDate: (info, mode) => {
        void this.executeConfirm(info, mode);
      },
    });
    this.widget.render();

    const footerEl = contentEl.createDiv({ cls: "gz-modal-footer" });
    this.actionHintEl = footerEl.createDiv({ cls: "gz-modal-hint" });

    const btnRow = footerEl.createDiv({ cls: "gz-modal-btn-row" });

    this.altBtnEl = btnRow.createEl("button", {
      cls: "gz-btn-secondary",
      attr: { type: "button" },
    });
    this.altBtnEl.addEventListener("click", () => {
      const info = this.widget.getSelectedInfo();
      const altMode: DateOutputMode =
        this.widget.getOutputMode() === "solar" ? "ganzhi" : "solar";
      void this.executeConfirm(info, altMode);
    });

    this.primaryBtnEl = btnRow.createEl("button", {
      cls: "gz-btn-primary mod-cta",
      attr: { type: "button" },
    });
    this.primaryBtnEl.addEventListener("click", () => {
      const info = this.widget.getSelectedInfo();
      void this.executeConfirm(info, this.widget.getOutputMode());
    });

    this.updateFooterButtons();
  }

  private updateFooterButtons(): void {
    const info = this.widget.getSelectedInfo();
    const mode = this.widget.getOutputMode();
    const primaryText = formatByOutputMode(info, mode);
    const altMode: DateOutputMode = mode === "solar" ? "ganzhi" : "solar";
    const altText = formatByOutputMode(info, altMode);

    this.primaryBtnEl.setText(`确认插入：${primaryText}`);
    this.altBtnEl.setText(`改填${altMode === "ganzhi" ? "干支" : "公历"}：${altText}`);

    if (this.modalOpts.propertyName) {
      this.actionHintEl.setText(
        `插入位置：笔记属性「${this.modalOpts.propertyName}」（双击日期格可直接填入）`
      );
    } else {
      this.actionHintEl.setText("插入位置：当前光标处（双击日期格可直接插入）");
    }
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
