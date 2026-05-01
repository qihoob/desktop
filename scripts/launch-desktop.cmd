@echo off
setlocal

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0launch-desktop.ps1"
if errorlevel 1 (
  echo.
  echo [launcher] Startup failed.
  pause
  exit /b 1
)

exit /b 0
