param([switch]$SkipBuild)
$ErrorActionPreference = 'Stop'
$repository = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Push-Location -LiteralPath $repository
try {
  if (-not $SkipBuild) {
    foreach ($script in @('notices','typecheck','build','build:edge','build:site')) {
      & npm.cmd run $script
      if ($LASTEXITCODE -ne 0) { throw "Failed: npm run $script" }
    }
  }
  $version = (Get-Content -LiteralPath 'package.json' -Raw | ConvertFrom-Json).version
  $stamp = (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [guid]::NewGuid().ToString().Substring(0,8)
  $candidateRoot = Join-Path $repository '.output/release-candidates'
  $candidate = Join-Path $candidateRoot $stamp
  New-Item -ItemType Directory -Path $candidate -Force | Out-Null
  $archives = @()
  foreach ($browser in @('chrome','edge')) {
    $build = (Resolve-Path (Join-Path $repository ".output/$browser-mv3")).Path
    $manifest = Get-Content -LiteralPath (Join-Path $build 'manifest.json') -Raw | ConvertFrom-Json
    if ($manifest.version -ne $version) { throw "Version mismatch for $browser" }
    if (-not (Test-Path -LiteralPath (Join-Path $build 'THIRD_PARTY_NOTICES.txt'))) { throw 'Distributable notices missing' }
    $archive = Join-Path $candidate "inkwell-$version-$browser-candidate.zip"
    Compress-Archive -Path (Join-Path $build '*') -DestinationPath $archive -CompressionLevel Optimal
    $extracted = Join-Path $candidate "$browser-extracted"
    Expand-Archive -LiteralPath $archive -DestinationPath $extracted
    $sourceFiles = @(Get-ChildItem -LiteralPath $build -File -Recurse)
    $archiveFiles = @(Get-ChildItem -LiteralPath $extracted -File -Recurse)
    if ($sourceFiles.Count -ne $archiveFiles.Count) { throw "Archive file-count mismatch for $browser" }
    foreach ($file in $sourceFiles) {
      $relative = [System.IO.Path]::GetRelativePath($build,$file.FullName)
      $copy = Join-Path $extracted $relative
      if ((Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash -ne (Get-FileHash -LiteralPath $copy -Algorithm SHA256).Hash) { throw "Archive mismatch: $relative" }
    }
    $archives += [pscustomobject]@{browser=$browser;version=$version;archive=$archive;extracted=$extracted;sha256=(Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash;files=$sourceFiles.Count}
  }
  $archives | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $candidate 'archives.json') -Encoding utf8
  $archives | ForEach-Object {
    '{0}  {1}' -f $_.sha256.ToLowerInvariant(), [System.IO.Path]::GetFileName($_.archive)
  } | Set-Content -LiteralPath (Join-Path $candidate 'SHA256SUMS.txt') -Encoding ascii
  $archives | Format-Table browser,version,files,sha256
  Write-Output "Candidate directory: $candidate"
  Write-Output 'These are unpublished candidates. Test each extracted archive and satisfy docs/RELEASE_CHECKLIST.md before publishing a beta.'
} finally { Pop-Location }
