@echo off
setlocal
where py.exe >nul 2>nul
if errorlevel 1 (
  echo Python Launcher py.exe bulunamadi. Bu denetim hicbir sey yuklemez.
  pause
  exit /b 2
)
py.exe -3 -B "%~dp0verify_aura_windows.py"
set "AURA_VERIFY_EXIT=%errorlevel%"
echo.
pause
exit /b %AURA_VERIFY_EXIT%
