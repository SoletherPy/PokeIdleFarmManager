@echo off
setlocal
cd /d "%~dp0"

if not "%POKEIDLE_MANAGER_SKIP_UPDATE%"=="1" call :update_from_official_repository

py pokeidle_farm_manager.py %*
set "exit_code=%ERRORLEVEL%"
if errorlevel 1 pause
endlocal & exit /b %exit_code%

:update_from_official_repository
set "EXPECTED_ORIGIN=https://github.com/SoletherPy/PokeIdleFarmManager.git"
set "GIT_TERMINAL_PROMPT=0"

where git >nul 2>&1 || exit /b 0
git rev-parse --is-inside-work-tree >nul 2>&1 || exit /b 0

set "ORIGIN_URL="
for /f "usebackq delims=" %%R in (`git config --get remote.origin.url`) do set "ORIGIN_URL=%%R"
if /i not "%ORIGIN_URL%"=="%EXPECTED_ORIGIN%" exit /b 0

for /f "delims=" %%S in ('git status --porcelain') do exit /b 0
git fetch --quiet origin main >nul 2>&1 || exit /b 0
git merge-base --is-ancestor HEAD origin/main >nul 2>&1 || exit /b 0
git diff --quiet HEAD origin/main >nul 2>&1 || (
    echo Updating PokeIdle Farm Manager...
    git merge --ff-only --quiet origin/main >nul 2>&1
)
exit /b 0
