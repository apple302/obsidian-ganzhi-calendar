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
import { GanZhiPluginUpdater } from "./updater";
import { version as buildVersion } from "../manifest.json";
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
  readonly buildVersion = buildVersion;
  settings!: GanZhiCalendarSettings;
  updater!: GanZhiPluginUpdater;
  private ribbonIconEl: HTMLElement | null = null;
  private propertyObserver: MutationObserver | null = null;
  private propRefreshScheduled = false;
  private startupUpdateTimer: number | null = null;
  private unsubscribeUpdater: (() => void) | null = null;

  async onload(): Promise<void> {
    await this.loadSettings();

    // 初始化 GitHub 自动更新检测器，并在状态变化时即时刷新「第三方插件」页的升级按钮
    this.updater = new GanZhiPluginUpdater(this.app, this.buildVersion);
    this.unsubscribeUpdater = this.updater.onUpdateStateChange(() => {
      this.refreshCommunityPluginsUpdateUI();
    });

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

    // 7. 布局就绪后初始化侧边栏、属性监听与后台静默更新检查
    this.app.workspace.onLayoutReady(async () => {
      await this.applySidebarVisibility(false);
      this.attachHeaderActionsToMarkdownViews();
      this.setupInlinePropertyObserver();
      this.refreshInlinePropertyButtons();
      this.refreshCommunityPluginsUpdateUI();

      if (this.settings.autoCheckUpdates) {
        this.startupUpdateTimer = window.setTimeout(() => {
          void this.updater.checkForUpdates(false, false);
        }, 3500);
      }
    });
  }

  onunload(): void {
    if (this.startupUpdateTimer !== null) {
      window.clearTimeout(this.startupUpdateTimer);
      this.startupUpdateTimer = null;
    }
    this.unsubscribeUpdater?.();
    this.unsubscribeUpdater = null;
    this.propertyObserver?.disconnect();
    this.propertyObserver = null;
    document
      .querySelectorAll(
        ".gz-inline-prop-btn, .gz-view-header-action, .gz-prop-wuxing-display, .gz-community-update-btn"
      )
      .forEach((el) => {
        el.remove();
      });
    document.querySelectorAll("[data-gz-check-hooked]").forEach((el) => {
      el.removeAttribute("data-gz-check-hooked");
    });
    document
      .querySelectorAll(".metadata-property.has-gz-wuxing, .metadata-property.has-gz-vertical")
      .forEach((el) => {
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
      this.refreshCommunityPluginsUpdateUI();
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
            ".gz-prop-wuxing-display, .gz-inline-prop-btn, .gz-calendar-widget, .gz-community-update-btn"
          )
        ) {
          continue;
        }
        if (
          targetEl.closest(".metadata-container") ||
          targetEl.closest(".mod-settings") ||
          m.type === "childList"
        ) {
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
   * 集成 Obsidian 原生「设置 -> 第三方插件」页面：
   * 1. 联动顶部「检查更新 (Check for updates)」按钮，点击时同步检查本插件 GitHub 更新；
   * 2. 当检测到 GitHub 有新版本时，在「已安装插件」中本插件右侧控制区（••• 左侧蓝框位置）自动渲染原生「升级」按钮。
   */
  public refreshCommunityPluginsUpdateUI(): void {
    const settingsModal = document.querySelector<HTMLElement>(".modal.mod-settings");
    if (!settingsModal) return;

    // 1. 挂载原生「检查更新」按钮联动监听
    const buttons = settingsModal.querySelectorAll<HTMLButtonElement>(
      ".setting-item-control button"
    );
    buttons.forEach((btn) => {
      const text = (btn.textContent ?? "").trim();
      if (
        (text === "检查更新" || text === "Check for updates") &&
        !btn.hasAttribute("data-gz-check-hooked")
      ) {
        btn.setAttribute("data-gz-check-hooked", "true");
        btn.addEventListener(
          "click",
          () => {
            void this.updater.checkForUpdates(true, false);
          },
          { passive: true }
        );
      }
    });

    // 2. 定位「已安装插件」列表中 GanZhi Calendar 所在行
    const settingItems = settingsModal.querySelectorAll<HTMLElement>(
      ".setting-item.mod-toggle, .installed-plugins-container .setting-item"
    );
    let ourPluginRow: HTMLElement | null = null;
    settingItems.forEach((item) => {
      const nameEl = item.querySelector<HTMLElement>(".setting-item-name");
      const nameText = nameEl?.textContent ?? "";
      if (nameText.includes("GanZhi Calendar")) {
        ourPluginRow = item;
      }
    });

    if (!ourPluginRow) return;

    const rowEl: HTMLElement = ourPluginRow;
    const controlEl = rowEl.querySelector<HTMLElement>(".setting-item-control");
    if (!controlEl) return;

    // 打开该页面时若尚未检查过更新，自动后台静默检查一次
    const info = this.updater.getCachedUpdateInfo();
    if (!info && this.settings.autoCheckUpdates) {
      void this.updater.checkForUpdates(false, false);
      return;
    }

    let updateBtn = controlEl.querySelector<HTMLButtonElement>(".gz-community-update-btn");

    if (info?.hasUpdate) {
      if (!updateBtn) {
        updateBtn = document.createElement("button");
        updateBtn.type = "button";
        updateBtn.className = "mod-cta gz-community-update-btn";
        controlEl.prepend(updateBtn);

        updateBtn.addEventListener("click", async (evt) => {
          evt.preventDefault();
          evt.stopPropagation();
          const latest = this.updater.getCachedUpdateInfo();
          if (!latest?.hasUpdate) return;
          const ok = await this.updater.performOneClickUpdate(latest.latestVersion);
          if (ok) {
            // 升级成功后实时更新本行显示的版本号文本，并移除升级按钮
            const nameEl = rowEl.querySelector<HTMLElement>(".setting-item-name");
            if (nameEl) {
              const walker = document.createTreeWalker(nameEl, NodeFilter.SHOW_TEXT);
              let n: Node | null;
              while ((n = walker.nextNode())) {
                if (n.nodeValue && /\bv?\d+\.\d+\.\d+\b/.test(n.nodeValue)) {
                  n.nodeValue = n.nodeValue.replace(
                    /\b(v?)\d+\.\d+\.\d+\b/,
                    `$1${latest.latestVersion}`
                  );
                }
              }
            }
            updateBtn?.remove();
          }
        });
      }

      const isUpdating = this.updater.isUpdating();
      updateBtn.disabled = isUpdating;
      updateBtn.textContent = isUpdating ? "升级中..." : `升级 v${info.latestVersion}`;
      updateBtn.title = info.releaseNotes
        ? `发现新版本 v${info.latestVersion}（点击一键升级）\n\n${info.releaseNotes}`
        : `点击一键升级到最新版本 v${info.latestVersion}`;
    } else {
      updateBtn?.remove();
    }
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
