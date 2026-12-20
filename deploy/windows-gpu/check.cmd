@echo off
setlocal
cd /d "%~dp0"
".\node.exe" scripts\native-gpu.mjs --check
set "status=%errorlevel%"
if not defined CI pause
exit /b %status%
