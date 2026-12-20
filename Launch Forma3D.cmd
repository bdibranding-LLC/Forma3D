@echo off
setlocal
cd /d "%~dp0"
title Forma3D - 3D Studio
where node.exe >nul 2>&1
if errorlevel 1 (
 echo Node.js 24 is required to start Forma3D.
 pause
 exit /b 1
)
if not exist "dist\index.html" (
 echo The Forma3D build is missing. See README.md.
 pause
 exit /b 1
)
powershell.exe -NoProfile -Command "try { if ((Invoke-RestMethod -Uri 'http://127.0.0.1:47831/api/health' -TimeoutSec 2).app -eq 'Forma') { exit 0 } } catch {}; exit 1"
if not errorlevel 1 (
 start "" "http://127.0.0.1:47831/"
 exit /b 0
)
echo Keep this window open while using Forma3D. Close it to stop the server.
start "" /b powershell.exe -NoProfile -WindowStyle Hidden -Command "for ($i=0; $i -lt 30; $i++) { try { if ((Invoke-RestMethod -Uri 'http://127.0.0.1:47831/api/health' -TimeoutSec 1).app -eq 'Forma') { Start-Process 'http://127.0.0.1:47831/'; break } } catch {}; Start-Sleep -Milliseconds 400 }"
node.exe server\index.mjs
if errorlevel 1 pause
