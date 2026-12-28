@echo off
rem Opens AIS-DocPar Studio in its own window.
cd /d "%~dp0"
start "" "node_modules\electron\dist\electron.exe" .
