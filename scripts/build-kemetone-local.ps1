$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$pythonBase = 'C:\Program Files\Python311'
$venv = 'C:\Abkrino\KemeTone-Test\.venv'
$modelSnapshot = 'G:\AI\Models\HuggingFace\hub\models--Rabe3--kemetone\snapshots\9d65fab8cd71bc31a248e53bd18fe94941753aa6'
$g2pPackage = 'C:\Abkrino\KemeTone-Test\package-test\kemetone'
$espeakRoot = 'C:\Abkrino\KemeTone-Test\msi-inspect\eSpeak NG'
$espeakDataRoot = Join-Path $venv 'Lib\site-packages\espeakng_loader\espeak-ng-data'
$destination = Join-Path $repoRoot 'vendor\kemetone-bundle'
$checks = @(@{Path=(Join-Path $pythonBase 'python.exe');Name='Python 3.11 base runtime'},@{Path=(Join-Path $venv 'Lib\site-packages');Name='KemeTone virtualenv packages'},@{Path=(Join-Path $modelSnapshot 'config.json');Name='KemeTone config'},@{Path=(Join-Path $modelSnapshot 'kemetone.pth');Name='KemeTone model weights'},@{Path=(Join-Path $modelSnapshot 'voices\kemetone.pt');Name='KemeTone voice embedding'},@{Path=(Join-Path $g2pPackage 'g2p.py');Name='EgyptianG2P package'},@{Path=(Join-Path $espeakRoot 'libespeak-ng.dll');Name='eSpeak-NG DLL'},@{Path=(Join-Path $espeakDataRoot 'phontab');Name='eSpeak-NG loader data'})
$missing = @($checks | Where-Object { -not (Test-Path $_.Path) })
if ($missing.Count -gt 0) { Write-Error ('Missing local prerequisites: ' + (($missing | ForEach-Object { $_.Name + ' => ' + $_.Path }) -join '; ')) }
if (Test-Path $destination) { Remove-Item $destination -Recurse -Force }
$pythonDest = Join-Path $destination 'python'
New-Item -ItemType Directory -Path $pythonDest -Force | Out-Null
Copy-Item (Join-Path $pythonBase '*') $pythonDest -Recurse -Force
$sitePackages = Join-Path $pythonDest 'Lib\site-packages'
if (Test-Path $sitePackages) { Remove-Item $sitePackages -Recurse -Force }
New-Item -ItemType Directory -Path $sitePackages -Force | Out-Null
Copy-Item (Join-Path $venv 'Lib\site-packages\*') $sitePackages -Recurse -Force
$modelDest = Join-Path $destination 'model'
New-Item -ItemType Directory -Path (Join-Path $modelDest 'voices') -Force | Out-Null
Copy-Item (Join-Path $modelSnapshot 'config.json') $modelDest -Force
Copy-Item (Join-Path $modelSnapshot 'kemetone.pth') $modelDest -Force
Copy-Item (Join-Path $modelSnapshot 'voices\kemetone.pt') (Join-Path $modelDest 'voices\kemetone.pt') -Force
Copy-Item $g2pPackage (Join-Path $modelDest 'kemetone') -Recurse -Force
$espeakDest = Join-Path $destination 'espeak'
New-Item -ItemType Directory -Path $espeakDest -Force | Out-Null
Copy-Item (Join-Path $espeakRoot 'libespeak-ng.dll') $espeakDest -Force
Copy-Item $espeakDataRoot $espeakDest -Recurse -Force
Write-Host 'Checking copied Python runtime and KemeTone dependencies...'
$portablePython = Join-Path $pythonDest 'python.exe'
$modelPathForCheck = $modelDest.Replace('\\','/')
$env:KEMETONE_ESPEAK_LIB = Join-Path $espeakDest 'libespeak-ng.dll'
$env:PATH = $espeakDest + ';' + $env:PATH
$env:KEMETONE_ESPEAK_DATA = Join-Path $espeakDest 'espeak-ng-data'
$env:PHONEMIZER_ESPEAK_LIBRARY = $env:KEMETONE_ESPEAK_LIB
$env:PHONEMIZER_ESPEAK_DATA_PATH = $env:KEMETONE_ESPEAK_DATA
$dllPathForCheck = $env:KEMETONE_ESPEAK_LIB.Replace('\\','/')
$check = & $portablePython -c "import os,sys; dll=r'$dllPathForCheck'; os.add_dll_directory(os.path.dirname(dll)); sys.path.insert(0, r'$modelPathForCheck'); import torch, kokoro, soundfile, numpy, phonemizer, misaki; from kemetone import EgyptianG2P; print('BUNDLE_IMPORTS_OK', torch.__version__); print(EgyptianG2P()('النهارده الجو حلو أوي'))"
if ($LASTEXITCODE -ne 0 -or ($check -join "`n") -notmatch 'BUNDLE_IMPORTS_OK') { Write-Error 'Copied portable runtime failed its dependency/G2P smoke test. Do not build the installer.' }
$env:ABKRINO_KEMETONE_BUNDLE_DIR = $destination
& (Join-Path $PSScriptRoot 'prepare-kemetone-bundle.ps1')
if ($LASTEXITCODE -ne 0) { throw 'KemeTone staging failed.' }
Write-Host 'Local KemeTone runtime bundle built and staged successfully.'
