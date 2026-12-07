import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const rootDir = process.cwd();
const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, "manifest.json"), "utf8"));
const pluginId = manifest.id; // "ganzhi-calendar"
const version = manifest.version;

const distRoot = path.join(rootDir, "dist");
const distPluginDir = path.join(distRoot, pluginId);
const trackedReleaseDir = path.join(rootDir, "release", pluginId);

fs.rmSync(distRoot, { recursive: true, force: true });
fs.mkdirSync(distPluginDir, { recursive: true });
fs.rmSync(trackedReleaseDir, { recursive: true, force: true });
fs.mkdirSync(trackedReleaseDir, { recursive: true });

const requiredFiles = ["main.js", "manifest.json", "styles.css"];
for (const file of requiredFiles) {
  const srcPath = path.join(rootDir, file);
  if (!fs.existsSync(srcPath)) {
    throw new Error(`缺少构建产物文件: ${srcPath}`);
  }
  fs.copyFileSync(srcPath, path.join(distPluginDir, file));
  fs.copyFileSync(srcPath, path.join(trackedReleaseDir, file));
}

// 生成便携压缩包，方便上传 GitHub Release
const zipName = `${pluginId}-v${version}.zip`;
const zipPath = path.join(distRoot, zipName);
try {
  execFileSync("zip", ["-r", zipPath, pluginId], { cwd: distRoot, stdio: "inherit" });
  console.log(`\n✅ 已生成跨设备便携安装包: ${zipPath}`);
} catch {
  console.log(`\nℹ️ 未调用系统 zip，已生成可直接拷贝的插件目录: ${distPluginDir}`);
}

console.log(`✅ 已同步更新仓库内置免编译目录: ${trackedReleaseDir}`);
