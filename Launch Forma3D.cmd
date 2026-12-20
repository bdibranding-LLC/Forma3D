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
node.exe tools\launch.mjs
if errorlevel 1 (
 pause
 exit /b 1
)
