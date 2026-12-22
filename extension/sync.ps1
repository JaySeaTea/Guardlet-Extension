# Pull latest Guardlet extension rules from GitHub without downloading a new ZIP.
git rev-parse --is-inside-work-tree *> $null
if ($LASTEXITCODE -ne 0) {
  Write-Host "This folder is not inside a git repo yet. Follow the GitHub setup commands in README.md." -ForegroundColor Yellow
  exit 1
}

git pull --ff-only origin main
if ($LASTEXITCODE -eq 0) {
  $rev = git rev-parse --short HEAD
  Write-Host "Updated to $rev. Open chrome://extensions and click Reload on Guardlet." -ForegroundColor Cyan
}
