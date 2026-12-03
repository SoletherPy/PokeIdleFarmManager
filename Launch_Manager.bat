@echo off
cd /d "%~dp0"
py pokeidle_farm_manager.py %*
if errorlevel 1 pause
