# PowerShell script to commit changes to CheckCells repository
# Run this after installing Git

Write-Host "=== CheckCells Git Commit Helper ===" -ForegroundColor Cyan
Write-Host ""

# Change to project directory
Set-Location "C:\Users\kosel\Downloads\CheckCells-main"

# Check if git is available
try {
    $gitVersion = git --version
    Write-Host "Git found: $gitVersion" -ForegroundColor Green
} catch {
    Write-Host "ERROR: Git is not installed or not in PATH!" -ForegroundColor Red
    Write-Host "Please install Git from https://git-scm.com/download/win" -ForegroundColor Yellow
    exit 1
}

Write-Host ""
Write-Host "Step 1: Checking git status..." -ForegroundColor Cyan
git status

Write-Host ""
Write-Host "Step 2: Initializing repository if needed..." -ForegroundColor Cyan
if (!(Test-Path .git)) {
    git init
    Write-Host "Repository initialized" -ForegroundColor Green
}

Write-Host ""
Write-Host "Step 3: Checking remote..." -ForegroundColor Cyan
$remote = git remote get-url origin 2>$null
if (!$remote) {
    Write-Host "Adding remote repository..." -ForegroundColor Yellow
    git remote add origin https://github.com/vanderleijunior9/CheckCells.git
} else {
    Write-Host "Remote already configured: $remote" -ForegroundColor Green
}

Write-Host ""
Write-Host "=== Ready to commit ===" -ForegroundColor Cyan
Write-Host ""
Write-Host "Next steps:" -ForegroundColor Yellow
Write-Host "1. Review changes: git status"
Write-Host "2. Stage files: git add . (or specific files)"
Write-Host "3. Commit: git commit -m 'Your commit message'"
Write-Host "4. Push: git push -u origin main"
Write-Host ""
Write-Host "Would you like to stage all changes now? (Y/N)" -ForegroundColor Yellow
$response = Read-Host

if ($response -eq 'Y' -or $response -eq 'y') {
    git add .
    Write-Host "Files staged successfully!" -ForegroundColor Green
    Write-Host ""
    Write-Host "Enter your commit message:" -ForegroundColor Yellow
    $commitMessage = Read-Host
    git commit -m $commitMessage
    Write-Host ""
    Write-Host "Commit created successfully!" -ForegroundColor Green
    Write-Host "Run 'git push -u origin main' to push your changes" -ForegroundColor Cyan
}


