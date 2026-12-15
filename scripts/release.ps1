<#
.SYNOPSIS
  Commit, tag and push a BreachLab release. The tag is v<version> from build/release.json.

.DESCRIPTION
  1. Applies build/release.json to package.json and refreshes THIRD_PARTY_LICENSES.md.
  2. Commits all changes (if there are any).
  3. Creates the annotated tag v<version> with the release notes as message.
  4. Pushes the branch and the tag. On GitHub the tag starts the release workflow,
     which builds the portable exe and attaches it to a DRAFT release.
  Publish the draft only after your final test: publishing starts publish.yml, which updates
  the Hugging Face model card and the web demo Space.

.EXAMPLE
  .\scripts\release.ps1                 # commit, tag v<version>, push
.EXAMPLE
  .\scripts\release.ps1 -NoPush         # commit and tag locally only
.EXAMPLE
  .\scripts\release.ps1 -Message "BreachLab 2.7.1: web demo, release pipeline"
#>
param(
  [switch]$NoPush,
  [string]$Message = ''
)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)

if (-not (Test-Path '.git')) { throw "This folder is not a Git repository yet. Run 'git init' first." }
$rel = Get-Content 'build/release.json' -Raw -Encoding UTF8 | ConvertFrom-Json
$version = $rel.version
$tag = "v$version"

git rev-parse -q --verify "refs/tags/$tag" *> $null
if ($LASTEXITCODE -eq 0) { throw "The tag $tag already exists. Raise the version in build/release.json first." }

node scripts/apply-release.js
if ($LASTEXITCODE -ne 0) { throw 'apply-release failed' }
node scripts/third-party.js
if ($LASTEXITCODE -ne 0) { throw 'third-party failed' }

git add -A
git diff --cached --quiet
if ($LASTEXITCODE -ne 0) {
  if ($Message -eq '') { $Message = "$($rel.productName) $version" }
  git commit -m $Message
  if ($LASTEXITCODE -ne 0) { throw 'git commit failed' }
} else {
  Write-Host 'Nothing to commit; tagging the current commit.' -ForegroundColor Yellow
}

$notes = ($rel.releaseNotes | ForEach-Object { "- $_" }) -join "`n"
$tagMessage = "$($rel.productName) $version`n`n$notes"
git tag -a $tag -m $tagMessage
if ($LASTEXITCODE -ne 0) { throw 'git tag failed' }
Write-Host "Created tag $tag" -ForegroundColor Green

if (-not $NoPush) {
  git push origin HEAD
  if ($LASTEXITCODE -ne 0) { throw 'git push (branch) failed' }
  git push origin $tag
  if ($LASTEXITCODE -ne 0) { throw 'git push (tag) failed' }
  Write-Host "Pushed the branch and $tag. GitHub builds the exe into a draft release." -ForegroundColor Green
} else {
  Write-Host "Not pushed. Later: git push origin HEAD; git push origin $tag" -ForegroundColor Yellow
}
