#!/usr/bin/env bash
set -euo pipefail

# ============================================================================
# 一键安装 GanZhi Calendar 插件到指定的 Obsidian 笔记库（Mac / Linux）
# 用法: ./install-to-vault.sh "/你的/Obsidian笔记库路径"
# ============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PLUGIN_ID="ganzhi-calendar"
DIST_DIR="${SCRIPT_DIR}/dist/${PLUGIN_ID}"
RELEASE_DIR="${SCRIPT_DIR}/release/${PLUGIN_ID}"

if [ $# -lt 1 ]; then
  echo "用法: ./install-to-vault.sh \"/你的/Obsidian笔记库根目录\""
  echo "示例: ./install-to-vault.sh \"/Users/appleman/Documents/MyObsidianVault\""
  exit 1
fi

VAULT_PATH="$1"

if [ ! -d "${VAULT_PATH}" ]; then
  echo "❌ 错误：找不到目录 ${VAULT_PATH}"
  exit 1
fi

if [ -f "${DIST_DIR}/main.js" ]; then
  SOURCE_DIR="${DIST_DIR}"
elif [ -f "${RELEASE_DIR}/main.js" ]; then
  SOURCE_DIR="${RELEASE_DIR}"
else
  echo "▶ 正在构建插件产物..."
  (cd "${SCRIPT_DIR}" && npm run pack)
  SOURCE_DIR="${DIST_DIR}"
fi

TARGET_PLUGIN_DIR="${VAULT_PATH}/.obsidian/plugins/${PLUGIN_ID}"
mkdir -p "${TARGET_PLUGIN_DIR}"

cp -f "${SOURCE_DIR}/main.js" "${TARGET_PLUGIN_DIR}/main.js"
cp -f "${SOURCE_DIR}/manifest.json" "${TARGET_PLUGIN_DIR}/manifest.json"
cp -f "${SOURCE_DIR}/styles.css" "${TARGET_PLUGIN_DIR}/styles.css"

echo "✅ 已成功安装插件到: ${TARGET_PLUGIN_DIR}"
echo "👉 下一步：打开 Obsidian -> 设置 -> 第三方插件 -> 点击「刷新」并开启「GanZhi Calendar (公历干支双模日历)」即可！"
