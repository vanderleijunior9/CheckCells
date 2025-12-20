@echo off
echo ========================================
echo CheckCells - Git Commit Helper
echo ========================================
echo.

REM Check if git is available
where git >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo ERROR: Git is not installed or not in PATH!
    echo Please install Git from https://git-scm.com/download/win
    echo Or use GitHub Desktop: https://desktop.github.com/
    pause
    exit /b 1
)

echo Git found! Proceeding with commit process...
echo.

REM Check if .git exists
if not exist .git (
    echo Initializing git repository...
    git init
    echo.
)

REM Check/add remote
echo Checking remote repository...
git remote get-url origin >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo Adding remote repository...
    git remote add origin https://github.com/vanderleijunior9/CheckCells.git
) else (
    echo Remote repository already configured.
)
echo.

REM Show status
echo Current status:
git status
echo.

REM Stage files
echo Staging all files...
git add .
echo Files staged!
echo.

REM Prompt for commit message
set /p COMMIT_MSG="Enter your commit message: "
if "%COMMIT_MSG%"=="" (
    set COMMIT_MSG=Update CheckCells project
)

REM Commit
echo.
echo Committing changes...
git commit -m "%COMMIT_MSG%"
echo.

REM Push
echo Pushing to GitHub...
git branch -M main
git push -u origin main

echo.
echo Done!
pause


