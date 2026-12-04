@echo off
setlocal
where py.exe >nul 2>nul
if errorlevel 1 (
  if /i "%~1"=="--json" exit /b 2
  if /i "%~1"=="--share-safe" exit /b 2
  echo Python Launcher py.exe bulunamadi. Bu denetim hicbir sey yuklemez.
  pause
  exit /b 2
)
if /i "%~1"=="--json" goto machine_report
if /i "%~1"=="--share-safe" goto share_safe_report
py.exe -3 -B "%~dp0verify_aura_windows.py"
set "AURA_VERIFY_EXIT=%errorlevel%"
echo.
pause
exit /b %AURA_VERIFY_EXIT%

:share_safe_report
py.exe -3 -B "%~dp0verify_aura_windows.py" --share-safe
exit /b %errorlevel%

:machine_report
py.exe -3 -B "%~dp0verify_aura_windows.py" --json
exit /b %errorlevel%
