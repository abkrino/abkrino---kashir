$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$source = if ($env:ABKRINO_KEMETONE_BUNDLE_DIR) { $env:ABKRINO_KEMETONE_BUNDLE_DIR } else { Join-Path $repoRoot 'vendor\kemetone-bundle' }
$destination = Join-Path $repoRoot 'resources\kemetone'
$required = @('python\python.exe','model\config.json','model\kemetone.pth','model\voices\kemetone.pt','model\kemetone\__init__.py','espeak\libespeak-ng.dll','espeak\espeak-ng-data\phontab')
$missing = @($required | Where-Object { -not (Test-Path (Join-Path $source $_) -PathType Leaf) })
if ($missing.Count -gt 0) { Write-Error ("KemeTone bundle is incomplete at {0}. Missing: {1}" -f $source, ($missing -join ', ')) }
$python = Join-Path $source 'python\python.exe'
$pythonCheck = & $python -c "import torch, kokoro, soundfile, numpy, phonemizer, misaki; print('KEMETONE_DEPENDENCIES_OK')"
if ($LASTEXITCODE -ne 0 -or ($pythonCheck -join "`n") -notmatch 'KEMETONE_DEPENDENCIES_OK') { Write-Error 'Bundled Python is missing one or more pinned KemeTone runtime dependencies.' }
if (Test-Path $destination) { Remove-Item $destination -Recurse -Force }
New-Item -ItemType Directory -Path $destination -Force | Out-Null
Copy-Item (Join-Path $source '*') $destination -Recurse -Force
Copy-Item (Join-Path $PSScriptRoot '..\electron\kemetone-worker.py') (Join-Path $destination 'worker.py') -Force
$allRequired = @('worker.py') + $required
$copiedMissing = @($allRequired | Where-Object { -not (Test-Path (Join-Path $destination $_) -PathType Leaf) })
if ($copiedMissing.Count -gt 0) { Write-Error ("KemeTone bundle copy verification failed: " + ($copiedMissing -join ', ')) }
$bytes = (Get-ChildItem $destination -File -Recurse | Measure-Object Length -Sum).Sum
Write-Host ("KemeTone bundle staged: {0:N0} bytes" -f $bytes)
