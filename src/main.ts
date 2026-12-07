import { MarkdownView, Plugin, WorkspaceLeaf, setIcon } from "obsidian";
import { DateOutputMode, getGanZhiFromDate } from "./ganzhi";
import { getTargetMarkdownFile, insertDateAtEditorCursor } from "./noteOperations";
import { GanZhiDatePickerModal } from "./pickerModal";
import {
  DEFAULT_SETTINGS,
  GanZhiCalendarSettingTab,
  GanZhiCalendarSettings,
} from "./settings";
import { GanZhiSidebarView, VIEW_TYPE_GANZHI_CALENDAR } from "./sidebarView";

/** 不适合挂载日期选择器的内置多值/布尔属性名或类型 */
const EXCLUDED_PROPERTY_KEYS = new Set(["tags", "tag", "aliases", "alias", "cssclasses", "cssclass"]);
const EXCLUDED_PROPERTY_TYPES = new Set(["tags", "aliases", "multitext", "checkbox", "number"]);

export default class GanZhiCalendarPlugin extends Plugin {
  settings!: GanZhiCalendarSettings;
  private ribbonIconEl: HTMLElement | null = null;
  private propertyObserver: MutationObserver | null = null;

  async onload(): Promise<void> {
    await this.loadSettings();

    // 1. 注册侧边栏日历视图
    this.registerView(
      VIEW_TYPE_GANZHI_CALENDAR,
      (leaf: WorkspaceLeaf) => new GanZhiSidebarView(leaf, this)
    );

    // 2. 注册设置页
    this.addSettingTab(new GanZhiCalendarSettingTab(this.app, this));

    // 3. 核心命令：在哪里唤出，就在哪里插入（若当前焦点在某行属性上则填入该属性，否则插入编辑器光标处）
    this.addCommand({
      id: "open-ganzhi-date-picker",
      name: "在当前位置打开公历 / 干支日历选择器",
      callback: () => {
        this.openPickerAtCurrentContext();
      },
    });

    this.addCommand({
      id: "insert-today-solar",
      name: "在当前光标处快速插入今日公历（YYYY-MM-DD）",
      editorCallback: (editor) => {
        const info = getGanZhiFromDate(new Date(), this.settings.ganzhiSeparator);
        insertDateAtEditorCursor(this.app, info, "solar", editor);
      },
    });

    this.addCommand({
      id: "insert-today-ganzhi",
      name: "在当前光标处快速插入今日干支（年柱-月柱-日柱）",
      editorCallback: (editor) => {
        const info = getGanZhiFromDate(new Date(), this.settings.ganzhiSeparator);
        insertDateAtEditorCursor(this.app, info, "ganzhi", editor);
      },
    });

    this.addCommand({
      id: "toggle-sidebar-calendar",
      name: "开启 / 关闭侧边栏常驻公历干支日历面板",
      callback: async () => {
        this.settings.enableSidebarCalendar = !this.settings.enableSidebarCalendar;
        await this.saveSettings();
        await this.applySidebarVisibility(true);
      },
    });

    // 4. 正文编辑器右键菜单：在右键光标所在位置直接打开日历并插入
    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu, editor, info) => {
        menu.addItem((item) => {
          item
            .setTitle("在此处插入公历 / 干支日期...")
            .setIcon("calendar-days")
            .onClick(() => {
              new GanZhiDatePickerModal(this.app, this, {
                targetFile: info.file,
                editor,
              }).open();
            });
        });
      })
    );

    // 5. 挂载笔记右上角图标与属性行内联日历图标
    this.registerEvent(
      this.app.workspace.on("layout-change", () => {
        this.attachHeaderActionsToMarkdownViews();
        this.refreshInlinePropertyButtons();
      })
    );
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () => {
        this.attachHeaderActionsToMarkdownViews();
        this.refreshInlinePropertyButtons();
      })
    );

    // 6. 布局就绪后初始化侧边栏与属性监听
    this.app.workspace.onLayoutReady(async () => {
      await this.applySidebarVisibility(false);
      this.attachHeaderActionsToMarkdownViews();
      this.setupInlinePropertyObserver();
      this.refreshInlinePropertyButtons();
    });
  }

  onunload(): void {
    this.propertyObserver?.disconnect();
    this.propertyObserver = null;
    document.querySelectorAll(".gz-inline-prop-btn, .gz-view-header-action").forEach((el) => {
      el.remove();
    });
    this.app.workspace.detachLeavesOfType(VIEW_TYPE_GANZHI_CALENDAR);
  }

  /**
   * 自动感知当前上下文：
   * - 如果焦点正处于顶部「笔记属性」某一行内，直接填入那一行属性；
   * - 否则直接插入到正文当前光标位置。
   */
  private openPickerAtCurrentContext(explicitView?: MarkdownView): void {
    const activeEl = document.activeElement;
    const focusedPropRow =
      activeEl instanceof HTMLElement ? activeEl.closest(".metadata-property") : null;

    const mdView = explicitView ?? this.app.workspace.getActiveViewOfType(MarkdownView);
    const file = mdView?.file ?? getTargetMarkdownFile(this.app);

    if (focusedPropRow) {
      const propName = this.extractPropertyNameFromRow(focusedPropRow);
      if (propName && !EXCLUDED_PROPERTY_KEYS.has(propName.toLowerCase())) {
        new GanZhiDatePickerModal(this.app, this, {
          targetFile: file,
          propertyName: propName,
        }).open();
        return;
      }
    }

    new GanZhiDatePickerModal(this.app, this, {
      targetFile: file,
      editor: mdView?.editor,
    }).open();
  }

  private extractPropertyNameFromRow(row: Element): string {
    const keyAttr = row.getAttribute("data-property-key")?.trim();
    const keyInput = row.querySelector<HTMLInputElement>(".metadata-property-key-input");
    return (keyAttr || keyInput?.value || "").trim();
  }

  public async applySidebarVisibility(revealIfEnabled = true): Promise<void> {
    if (this.settings.enableSidebarCalendar) {
      if (!this.ribbonIconEl) {
        this.ribbonIconEl = this.addRibbonIcon(
          "calendar-days",
          "打开公历 / 干支双模日历面板",
          () => {
            void this.activateSidebarView(true);
          }
        );
      }
      await this.activateSidebarView(revealIfEnabled);
    } else {
      if (this.ribbonIconEl) {
        this.ribbonIconEl.remove();
        this.ribbonIconEl = null;
      }
      this.app.workspace.detachLeavesOfType(VIEW_TYPE_GANZHI_CALENDAR);
    }
  }

  public async activateSidebarView(reveal = true): Promise<void> {
    const { workspace } = this.app;
    let leaf: WorkspaceLeaf | null = null;
    const leaves = workspace.getLeavesOfType(VIEW_TYPE_GANZHI_CALENDAR);

    if (leaves.length > 0) {
      leaf = leaves[0];
    } else {
      leaf = workspace.getRightLeaf(false);
      if (leaf) {
        await leaf.setViewState({
          type: VIEW_TYPE_GANZHI_CALENDAR,
          active: true,
        });
      }
    }

    if (leaf && reveal) {
      workspace.revealLeaf(leaf);
    }
  }

  public refreshSidebarView(): void {
    const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_GANZHI_CALENDAR);
    for (const leaf of leaves) {
      if (leaf.view instanceof GanZhiSidebarView) {
        leaf.view.refreshFromSettings();
      }
    }
  }

  /**
   * 笔记右上角日历图标：保留鼠标按下前的当前焦点上下文（属性行或正文光标），点开即就地插入
   */
  private attachHeaderActionsToMarkdownViews(): void {
    const leaves = this.app.workspace.getLeavesOfType("markdown");
    for (const leaf of leaves) {
      const view = leaf.view;
      if (!(view instanceof MarkdownView)) continue;
      const actionsContainer = view.containerEl.querySelector(".view-actions");
      if (!actionsContainer) continue;
      if (actionsContainer.querySelector(".gz-view-header-action")) continue;

      const btn = document.createElement("button");
      btn.className = "clickable-icon view-action gz-view-header-action";
      btn.setAttribute("aria-label", "在当前光标或焦点属性处插入公历 / 干支日期");
      setIcon(btn, "calendar-days");

      // 使用 mousedown 阻止焦点丢失，从而准确识别用户原先正停留在哪一行属性或正文光标处
      btn.addEventListener("mousedown", (evt) => {
        evt.preventDefault();
      });

      btn.addEventListener("click", (evt) => {
        evt.preventDefault();
        evt.stopPropagation();
        this.openPickerAtCurrentContext(view);
      });

      actionsContainer.prepend(btn);
    }
  }

  private setupInlinePropertyObserver(): void {
    this.propertyObserver?.disconnect();
    this.propertyObserver = new MutationObserver(() => {
      this.refreshInlinePropertyButtons();
    });
    this.propertyObserver.observe(document.body, {
      childList: true,
      subtree: true,
    });
  }

  /**
   * 在每一行单值属性（文本 / 日期）右侧提供轻巧的日历图标，鼠标悬停或聚焦该行时显现，点哪行就填哪行
   */
  public refreshInlinePropertyButtons(): void {
    if (!this.settings.showInlinePropertyButton) {
      document.querySelectorAll(".gz-inline-prop-btn").forEach((el) => el.remove());
      return;
    }

    const propRows = document.querySelectorAll(".metadata-property");
    propRows.forEach((row) => {
      const propName = this.extractPropertyNameFromRow(row);
      const propType = (row.getAttribute("data-property-type") || "").toLowerCase();

      const isExcluded =
        !propName ||
        EXCLUDED_PROPERTY_KEYS.has(propName.toLowerCase()) ||
        EXCLUDED_PROPERTY_TYPES.has(propType) ||
        Boolean(row.querySelector('input[type="checkbox"], input[type="number"]'));

      if (isExcluded) {
        row.querySelector(".gz-inline-prop-btn")?.remove();
        return;
      }

      const valueContainer = row.querySelector(".metadata-property-value");
      if (!valueContainer || valueContainer.querySelector(".gz-inline-prop-btn")) {
        return;
      }

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "clickable-icon gz-inline-prop-btn";
      btn.setAttribute("aria-label", `选择公历 / 干支日期填入「${propName}」`);
      btn.title = `点击选择公历或干支日期填入「${propName}」`;
      setIcon(btn, "calendar-days");

      btn.addEventListener("click", (evt) => {
        evt.preventDefault();
        evt.stopPropagation();
        const latestPropName = this.extractPropertyNameFromRow(row) || propName;
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
        const file = getTargetMarkdownFile(this.app);
        const currentText = valueContainer.textContent?.trim() ?? "";
        const looksLikeGanZhi = /[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]/.test(
          currentText
        );
        const preferredMode: DateOutputMode = looksLikeGanZhi
          ? "ganzhi"
          : this.settings.defaultOutputMode;

        new GanZhiDatePickerModal(this.app, this, {
          targetFile: file,
          propertyName: latestPropName,
          initialMode: preferredMode,
        }).open();
      });

      valueContainer.appendChild(btn);
    });
  }

  async loadSettings(): Promise<void> {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }
}
