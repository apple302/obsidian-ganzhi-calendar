@echo off
chcp 65001 >nul
setlocal

REM ============================================================================
REM 一键安装 GanZhi Calendar 插件到指定的 Obsidian 笔记库（Windows）
REM 用法: install-to-vault.bat "D:\你的\Obsidian笔记库路径"
REM ============================================================================

if "%~1"=="" (
  echo 用法: install-to-vault.bat "D:\你的\Obsidian笔记库根目录"
  exit /b 1
)

set "SCRIPT_DIR=%~dp0"
set "PLUGIN_ID=ganzhi-calendar"
set "DIST_DIR=%SCRIPT_DIR%dist\%PLUGIN_ID%"
set "RELEASE_DIR=%SCRIPT_DIR%release\%PLUGIN_ID%"
set "VAULT_PATH=%~1"
set "TARGET_DIR=%VAULT_PATH%\.obsidian\plugins\%PLUGIN_ID%"

if not exist "%VAULT_PATH%" (
  echo 错误：找不到目录 "%VAULT_PATH%"
  exit /b 1
)

set "SOURCE_DIR=%RELEASE_DIR%"
if exist "%DIST_DIR%\main.js" set "SOURCE_DIR=%DIST_DIR%"

if not exist "%TARGET_DIR%" mkdir "%TARGET_DIR%"

copy /Y "%SOURCE_DIR%\main.js" "%TARGET_DIR%\main.js" >nul
copy /Y "%SOURCE_DIR%\manifest.json" "%TARGET_DIR%\manifest.json" >nul
copy /Y "%SOURCE_DIR%\styles.css" "%TARGET_DIR%\styles.css" >nul

echo 已成功安装插件到: "%TARGET_DIR%"
echo 下一步：打开 Obsidian -^> 设置 -^> 第三方插件 -^> 刷新并启用 GanZhi Calendar 即可！
