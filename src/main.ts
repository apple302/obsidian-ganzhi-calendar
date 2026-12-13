import { MarkdownView, Plugin, WorkspaceLeaf, setIcon } from "obsidian";
import {
  createGanZhiEditorExtension,
  highlightGanZhiInElement,
} from "./editorDecoration";
import { getGanZhiFromDate } from "./ganzhi";
import { getTargetMarkdownFile, insertDateAtEditorCursor } from "./noteOperations";
import { GanZhiDatePickerModal } from "./pickerModal";
import {
  DEFAULT_SETTINGS,
  GanZhiCalendarSettingTab,
  GanZhiCalendarSettings,
} from "./settings";
import { GanZhiSidebarView, VIEW_TYPE_GANZHI_CALENDAR } from "./sidebarView";
import {
  createVerticalPillarsElement,
  extractGanZhiLayoutMarker,
  renderColoredGanZhi,
  resolveEffectiveGanZhiLayout,
  splitValidGanZhiPillars,
} from "./wuxing";

/** 不适合挂载日期选择器的内置多值/布尔属性名或类型 */
const EXCLUDED_PROPERTY_KEYS = new Set(["tags", "tag", "aliases", "alias", "cssclasses", "cssclass"]);
const EXCLUDED_PROPERTY_TYPES = new Set(["tags", "aliases", "multitext", "checkbox", "number"]);

export default class GanZhiCalendarPlugin extends Plugin {
  settings!: GanZhiCalendarSettings;
  private ribbonIconEl: HTMLElement | null = null;
  private propertyObserver: MutationObserver | null = null;
  private propRefreshScheduled = false;

  async onload(): Promise<void> {
    await this.loadSettings();

    // 1. 注册侧边栏日历视图
    this.registerView(
      VIEW_TYPE_GANZHI_CALENDAR,
      (leaf: WorkspaceLeaf) => new GanZhiSidebarView(leaf, this)
    );

    // 2. 注册设置页
    this.addSettingTab(new GanZhiCalendarSettingTab(this.app, this));

    // 3. 注册正文干支日期竖向/横向与五行着色扩展（支持单次独立生效与全局联动双模式）
    const getNoteDisplayConfig = () => ({
      colorEnabled: this.settings.enableNoteWuXingColor,
      scopeMode: this.settings.layoutScopeMode,
      globalLayout: this.settings.noteGanZhiLayout,
      separator: this.settings.ganzhiSeparator,
    });

    this.registerEditorExtension(createGanZhiEditorExtension(getNoteDisplayConfig));

    this.registerMarkdownPostProcessor((el) => {
      highlightGanZhiInElement(el, getNoteDisplayConfig);
    });

    // 4. 核心命令：在哪里唤出，就在哪里插入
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
        insertDateAtEditorCursor(
          this.app,
          info,
          "ganzhi",
          editor,
          this.settings.noteGanZhiLayout
        );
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

    // 5. 正文编辑器右键菜单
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

    // 6. 挂载笔记右上角图标与属性行内联日历图标及属性五行着色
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
    this.registerEvent(
      this.app.metadataCache.on("changed", () => {
        this.schedulePropertyRefresh();
      })
    );

    // 7. 布局就绪后初始化侧边栏与属性监听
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
    document
      .querySelectorAll(".gz-inline-prop-btn, .gz-view-header-action, .gz-prop-wuxing-display")
      .forEach((el) => {
        el.remove();
      });
    document.querySelectorAll(".metadata-property.has-gz-wuxing, .metadata-property.has-gz-vertical").forEach((el) => {
      el.classList.remove("has-gz-wuxing", "has-gz-vertical");
    });
    this.app.workspace.detachLeavesOfType(VIEW_TYPE_GANZHI_CALENDAR);
  }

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
   * 刷新笔记属性栏与正文的干支版式（竖版/横版）及五行着色显示
   */
  public refreshNoteWuXingDecorations(): void {
    this.refreshInlinePropertyButtons();
    this.app.workspace.updateOptions();
    // 若当前存在阅读视图，触发重绘以即时切换横/竖版
    this.app.workspace.getLeavesOfType("markdown").forEach((leaf) => {
      if (leaf.view instanceof MarkdownView && leaf.view.getMode() === "preview") {
        leaf.view.previewMode.rerender(true);
      }
    });
  }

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

  private schedulePropertyRefresh(): void {
    if (this.propRefreshScheduled) return;
    this.propRefreshScheduled = true;
    requestAnimationFrame(() => {
      this.propRefreshScheduled = false;
      this.refreshInlinePropertyButtons();
    });
  }

  private setupInlinePropertyObserver(): void {
    this.propertyObserver?.disconnect();
    this.propertyObserver = new MutationObserver((mutations) => {
      for (const m of mutations) {
        const targetEl =
          m.target instanceof HTMLElement ? m.target : m.target.parentElement;
        if (!targetEl) continue;
        // 忽略插件自身创建的节点变动，避免循环触发
        if (
          targetEl.closest(
            ".gz-prop-wuxing-display, .gz-inline-prop-btn, .gz-calendar-widget"
          )
        ) {
          continue;
        }
        if (targetEl.closest(".metadata-container") || m.type === "childList") {
          this.schedulePropertyRefresh();
          break;
        }
      }
    });
    this.propertyObserver.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }

  /**
   * 1. 在每一行单值属性右侧提供轻巧的日历图标（点哪行就填哪行）
   * 2. 对值为干支（如「丙午-庚子-乙卯」或「丙午」）的属性行渲染非破坏性五行五色视图
   */
  public refreshInlinePropertyButtons(): void {
    const propRows = document.querySelectorAll(".metadata-property");
    propRows.forEach((row) => {
      const propName = this.extractPropertyNameFromRow(row);
      const propType = (row.getAttribute("data-property-type") || "").toLowerCase();

      const isExcluded =
        !propName ||
        EXCLUDED_PROPERTY_KEYS.has(propName.toLowerCase()) ||
        EXCLUDED_PROPERTY_TYPES.has(propType) ||
        Boolean(row.querySelector('input[type="checkbox"], input[type="number"]'));

      const valueContainer = row.querySelector<HTMLElement>(".metadata-property-value");
      if (!valueContainer) return;

      // A. 处理属性值的干支版式（支持单次独立横竖标记与全局联动）与五行五色非破坏性展示层
      const longtextEl = valueContainer.querySelector<HTMLElement>(".metadata-input-longtext");
      let wuxingOverlay = valueContainer.querySelector<HTMLElement>(".gz-prop-wuxing-display");

      const useColor = this.settings.enableNoteWuXingColor;

      if (!isExcluded && longtextEl) {
        const rawText = (longtextEl.textContent ?? "").trim();
        const pillars = splitValidGanZhiPillars(rawText, this.settings.ganzhiSeparator);
        const markerLayout = extractGanZhiLayoutMarker(rawText);
        const effectiveLayout = resolveEffectiveGanZhiLayout(
          markerLayout,
          this.settings.layoutScopeMode,
          this.settings.noteGanZhiLayout
        );
        const isVertical = effectiveLayout === "vertical";

        if (pillars && (isVertical || useColor)) {
          if (!wuxingOverlay) {
            wuxingOverlay = document.createElement("div");
            wuxingOverlay.className = "gz-prop-wuxing-display";
            wuxingOverlay.addEventListener("click", (e) => {
              e.preventDefault();
              longtextEl.focus();
            });
            valueContainer.insertBefore(wuxingOverlay, longtextEl);
          }
          const cacheKey = `${rawText}|${effectiveLayout}|${useColor}`;
          if (wuxingOverlay.getAttribute("data-gz-rendered") !== cacheKey) {
            wuxingOverlay.setAttribute("data-gz-rendered", cacheKey);
            wuxingOverlay.empty();
            if (isVertical) {
              wuxingOverlay.appendChild(
                createVerticalPillarsElement(pillars, useColor, "gz-in-prop")
              );
            } else {
              renderColoredGanZhi(wuxingOverlay, rawText, useColor);
            }
          }
          row.classList.add("has-gz-wuxing");
          row.classList.toggle("has-gz-vertical", isVertical);
        } else {
          wuxingOverlay?.remove();
          row.classList.remove("has-gz-wuxing", "has-gz-vertical");
        }
      } else {
        wuxingOverlay?.remove();
        row.classList.remove("has-gz-wuxing", "has-gz-vertical");
      }

      // B. 处理属性行右侧日历小图标
      if (!this.settings.showInlinePropertyButton || isExcluded) {
        row.querySelector(".gz-inline-prop-btn")?.remove();
        return;
      }

      if (valueContainer.querySelector(".gz-inline-prop-btn")) {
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

        new GanZhiDatePickerModal(this.app, this, {
          targetFile: file,
          propertyName: latestPropName,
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
