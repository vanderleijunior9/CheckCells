# PowerShell script to push updates to GitHub
$gitPath = "C:\Program Files\Git\cmd\git.exe"

Write-Host "Staging all changes..." -ForegroundColor Cyan
& $gitPath add .

Write-Host "Committing changes..." -ForegroundColor Cyan
& $gitPath commit -m "Update components and services: camera view, test details, API, PDF generator, and add video storage service"

Write-Host "Checking branch..." -ForegroundColor Cyan
$branch = & $gitPath branch --show-current
Write-Host "Current branch: $branch" -ForegroundColor Yellow

Write-Host "Pushing to GitHub..." -ForegroundColor Cyan
& $gitPath push -u origin $branch

Write-Host "Done!" -ForegroundColor Green


