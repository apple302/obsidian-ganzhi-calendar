import { App, Notice, normalizePath, requestUrl } from "obsidian";
import { compareSemver, isValidVersionString, normalizeVersionTag } from "./semver";

export { compareSemver, normalizeVersionTag };

export const GITHUB_OWNER = "apple302";
export const GITHUB_REPO = "obsidian-ganzhi-calendar";
export const PLUGIN_ID = "ganzhi-calendar";
const COMMUNITY_PLUGINS_TAB_ID = "community-plugins";

export interface RemoteUpdateInfo {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseNotes?: string;
  checkedAt: number;
}

interface InternalPluginsManager {
  manifests?: Record<string, Record<string, unknown>>;
  plugins?: Record<string, { buildVersion?: string }>;
  disablePlugin?: (id: string) => Promise<void>;
  enablePlugin?: (id: string) => Promise<void>;
}

interface InternalSettings {
  activeTab?: { id: string } | null;
  modalEl?: HTMLElement;
  openTabById?: (id: string) => unknown;
}

export class GanZhiPluginUpdater {
  private app: App;
  private installedVersion: string;
  private cachedInfo: RemoteUpdateInfo | null = null;
  private checkingPromise: Promise<RemoteUpdateInfo | null> | null = null;
  private updating = false;
  private listeners = new Set<(info: RemoteUpdateInfo | null) => void>();

  constructor(app: App, installedVersion: string) {
    this.app = app;
    this.installedVersion = installedVersion;
  }

  public onUpdateStateChange(cb: (info: RemoteUpdateInfo | null) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private notifyListeners(): void {
    for (const cb of this.listeners) {
      try {
        cb(this.cachedInfo);
      } catch {
        // ignore listener errors
      }
    }
  }

  public getCachedUpdateInfo(): RemoteUpdateInfo | null {
    if (!this.cachedInfo) return null;
    const current = this.installedVersion;
    const hasUpdate = compareSemver(this.cachedInfo.latestVersion, current) > 0;
    return {
      ...this.cachedInfo,
      currentVersion: current,
      hasUpdate,
    };
  }

  public isUpdating(): boolean {
    return this.updating;
  }

  /**
   * 检查 GitHub 仓库是否存在比当前已安装版本更新的正式版本
   * @param force 是否忽略 5 分钟缓存强制重新联网检查
   * @param showToastIfLatest 若已是最新版，是否弹出提示
   */
  public async checkForUpdates(
    force = false,
    showToastIfLatest = false
  ): Promise<RemoteUpdateInfo | null> {
    const now = Date.now();
    if (
      !force &&
      this.cachedInfo &&
      now - this.cachedInfo.checkedAt < 5 * 60 * 1000
    ) {
      return this.getCachedUpdateInfo();
    }

    if (this.checkingPromise) {
      return this.checkingPromise;
    }

    this.checkingPromise = this.performRemoteCheck(showToastIfLatest).finally(() => {
      this.checkingPromise = null;
    });

    return this.checkingPromise;
  }

  private async performRemoteCheck(showToastIfLatest: boolean): Promise<RemoteUpdateInfo | null> {
    const currentVersion = this.installedVersion;
    let bestVersion = "";
    let releaseNotes = "";

    // 源 1：GitHub Releases Latest API（实时返回最新发布版本及 Release Notes，国内直连可用）
    try {
      const relRes = await requestUrl({
        url: `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`,
        method: "GET",
        headers: {
          Accept: "application/vnd.github+json",
          "Cache-Control": "no-cache",
        },
        throw: false,
      });
      if (relRes.status === 200 && relRes.json) {
        const tag = normalizeVersionTag(String(relRes.json.tag_name ?? ""));
        if (isValidVersionString(tag)) {
          bestVersion = tag;
          releaseNotes = String(relRes.json.body ?? "").trim();
        }
      }
    } catch {
      // 继续尝试下一个源
    }

    // 源 2：GitHub Tags API（即使刚推送 Tag、GitHub Actions 还在打包中也能第一时间检出新版本号）
    try {
      const tagsRes = await requestUrl({
        url: `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/tags?per_page=10`,
        method: "GET",
        headers: {
          Accept: "application/vnd.github+json",
          "Cache-Control": "no-cache",
        },
        throw: false,
      });
      if (tagsRes.status === 200 && Array.isArray(tagsRes.json)) {
        for (const item of tagsRes.json) {
          const tag = normalizeVersionTag(String(item?.name ?? ""));
          if (isValidVersionString(tag)) {
            if (!bestVersion || compareSemver(tag, bestVersion) > 0) {
              bestVersion = tag;
            }
          }
        }
      }
    } catch {
      // 继续尝试兜底源
    }

    // 源 3：兜底读取 main 分支最新 manifest.json
    if (!bestVersion) {
      try {
        const rawRes = await requestUrl({
          url: `https://raw.githubusercontent.com/${GITHUB_OWNER}/${GITHUB_REPO}/main/manifest.json?t=${Date.now()}`,
          method: "GET",
          throw: false,
        });
        if (rawRes.status === 200 && rawRes.json?.version) {
          const ver = normalizeVersionTag(String(rawRes.json.version));
          if (isValidVersionString(ver)) {
            bestVersion = ver;
          }
        }
      } catch {
        // 全部失败
      }
    }

    if (!bestVersion) {
      if (showToastIfLatest) {
        new Notice("检查更新失败：暂时无法连接到 GitHub，请稍后重试。");
      }
      return null;
    }

    const hasUpdate = compareSemver(bestVersion, currentVersion) > 0;
    this.cachedInfo = {
      currentVersion,
      latestVersion: bestVersion,
      hasUpdate,
      releaseNotes,
      checkedAt: Date.now(),
    };

    this.notifyListeners();

    if (showToastIfLatest) {
      if (hasUpdate) {
        new Notice(`发现新版本 v${bestVersion}（当前 v${currentVersion}），点击「更新」即可一键升级！`);
      } else {
        new Notice(`GanZhi Calendar 已是最新版本（v${currentVersion}）。`);
      }
    }

    return this.getCachedUpdateInfo();
  }

  /**
   * 从多源容灾地址下载指定版本的单个发行文件（优先精确 Tag 的 jsDelivr 全球 CDN -> GitHub Release -> GitHub Raw）
   */
  private async fetchReleaseFile(version: string, fileName: string): Promise<string> {
    const candidateUrls = [
      `https://cdn.jsdelivr.net/gh/${GITHUB_OWNER}/${GITHUB_REPO}@${version}/release/${PLUGIN_ID}/${fileName}`,
      `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/download/${version}/${fileName}`,
      `https://raw.githubusercontent.com/${GITHUB_OWNER}/${GITHUB_REPO}/${version}/release/${PLUGIN_ID}/${fileName}`,
      `https://raw.githubusercontent.com/${GITHUB_OWNER}/${GITHUB_REPO}/main/release/${PLUGIN_ID}/${fileName}?t=${Date.now()}`,
    ];

    for (const url of candidateUrls) {
      try {
        const res = await requestUrl({
          url,
          method: "GET",
          headers: { "Cache-Control": "no-cache" },
          throw: false,
        });
        if (res.status === 200 && res.text && res.text.trim().length > 0) {
          return res.text;
        }
      } catch {
        // 尝试下一个镜像源
      }
    }

    throw new Error(`无法下载更新文件 ${fileName}`);
  }

  /**
   * 一键下载并热更新插件到目标最新版本（写盘前完整校验，完成后自动热重载插件）
   */
  public async performOneClickUpdate(targetVersion?: string): Promise<boolean> {
    if (this.updating) return false;
    this.updating = true;
    this.notifyListeners();

    try {
      let version = targetVersion;
      if (!version) {
        const info = await this.checkForUpdates(true, false);
        if (!info || !info.hasUpdate) {
          new Notice("当前已是最新版本，无需更新。");
          this.updating = false;
          this.notifyListeners();
          return false;
        }
        version = info.latestVersion;
      }

      // 1. 并行下载全部 3 个产物文件到内存中并严格校验，杜绝写坏本地插件
      const [manifestRaw, mainJsRaw, stylesCssRaw] = await Promise.all([
        this.fetchReleaseFile(version, "manifest.json"),
        this.fetchReleaseFile(version, "main.js"),
        this.fetchReleaseFile(version, "styles.css"),
      ]);

      const parsedManifest = JSON.parse(manifestRaw) as Record<string, unknown>;
      if (parsedManifest.id !== PLUGIN_ID || parsedManifest.version !== version) {
        throw new Error(`下载的 manifest.json 与目标版本 v${version} 不匹配`);
      }
      if (mainJsRaw.length < 1000) {
        throw new Error("下载的 main.js 内容不完整");
      }

      // 2. 写入当前仓库插件目录 .obsidian/plugins/ganzhi-calendar/
      const pluginDir = normalizePath(
        `${this.app.vault.configDir}/plugins/${PLUGIN_ID}`
      );
      if (!(await this.app.vault.adapter.exists(pluginDir))) {
        await this.app.vault.adapter.mkdir(pluginDir);
      }

      await this.app.vault.adapter.write(
        normalizePath(`${pluginDir}/manifest.json`),
        manifestRaw
      );
      await this.app.vault.adapter.write(
        normalizePath(`${pluginDir}/main.js`),
        mainJsRaw
      );
      await this.app.vault.adapter.write(
        normalizePath(`${pluginDir}/styles.css`),
        stylesCssRaw
      );

      // 3. 同步更新 Obsidian 内存中的插件名片缓存，使设置列表版本号立即刷新
      const pluginsMgr = (this.app as unknown as { plugins?: InternalPluginsManager }).plugins;
      if (pluginsMgr?.manifests?.[PLUGIN_ID]) {
        Object.assign(pluginsMgr.manifests[PLUGIN_ID], parsedManifest);
      }

      this.installedVersion = version;
      this.cachedInfo = {
        currentVersion: version,
        latestVersion: version,
        hasUpdate: false,
        checkedAt: Date.now(),
      };
      this.updating = false;
      this.notifyListeners();

      // 在当前点击处理结束后重载，并确认正在运行的代码确实已切换。
      setTimeout(() => {
        void this.reloadInstalledVersion(version, pluginsMgr);
      }, 80);

      return true;
    } catch (err) {
      this.updating = false;
      this.notifyListeners();
      const msg = err instanceof Error ? err.message : String(err);
      new Notice(`更新失败：${msg}。请检查网络连接后重试。`, 6000);
      return false;
    }
  }

  private async reloadInstalledVersion(
    version: string,
    pluginsMgr?: InternalPluginsManager
  ): Promise<void> {
    try {
      if (pluginsMgr?.disablePlugin && pluginsMgr.enablePlugin) {
        // Obsidian 会清空正在卸载的插件设置页，先切到重载期间仍可使用的列表。
        const restorePluginTab = this.switchSettingsTab(PLUGIN_ID, COMMUNITY_PLUGINS_TAB_ID);
        await pluginsMgr.disablePlugin(PLUGIN_ID);
        await pluginsMgr.enablePlugin(PLUGIN_ID);

        if (pluginsMgr.plugins?.[PLUGIN_ID]?.buildVersion === version) {
          if (restorePluginTab) {
            this.switchSettingsTab(COMMUNITY_PLUGINS_TAB_ID, PLUGIN_ID);
          }
          new Notice(`GanZhi Calendar 已成功更新至 v${version}！`, 5000);
          return;
        }
      }
    } catch {
      // 新文件已写入，完整退出后重新打开 Obsidian 即可加载。
    }
    new Notice(`GanZhi Calendar 已下载 v${version}。请完全退出并重新打开 Obsidian 以启用新版本。`, 8000);
  }

  private switchSettingsTab(fromId: string, toId: string): boolean {
    const setting = (this.app as App & { setting?: InternalSettings }).setting;
    if (!setting?.modalEl?.isConnected || setting.activeTab?.id !== fromId) return false;

    try {
      setting.openTabById?.(toId);
      return setting.activeTab?.id === toId;
    } catch {
      // 旧版 Obsidian 的内部设置接口可能不同，仍继续重载插件。
      return false;
    }
  }
}
