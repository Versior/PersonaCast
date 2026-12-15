$ErrorActionPreference = "Stop"

$ScriptDirectory = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepositoryRoot = (Resolve-Path (Join-Path $ScriptDirectory "../..")).Path
$BackendRoot = Join-Path $RepositoryRoot "backend"
$PythonBin = if ($env:PYTHON_BIN) { $env:PYTHON_BIN } else { "python" }
$ExecutablePath = Join-Path $BackendRoot "dist/personacast-backend/personacast-backend.exe"

if (-not ((Test-Path (Join-Path $BackendRoot "static/index.html") -PathType Leaf) -or ((Test-Path (Join-Path $BackendRoot "static/stage.html") -PathType Leaf) -and (Test-Path (Join-Path $BackendRoot "static/console.html") -PathType Leaf)))) {
    throw "Missing backend/static entrypoints. Need index.html or both stage.html and console.html. Run node deploy/scripts/prepare-static.mjs first."
}

if (-not (Test-Path (Join-Path $BackendRoot "main.py") -PathType Leaf)) {
    throw "Missing backend/main.py. Cannot build the PersonaCast sidecar."
}

if (-not (Test-Path (Join-Path $BackendRoot "personacast-backend.spec") -PathType Leaf)) {
    throw "Missing backend/personacast-backend.spec. Cannot build the PersonaCast sidecar."
}

& $PythonBin -c "import PyInstaller" 2>$null
if ($LASTEXITCODE -ne 0) {
    throw "PyInstaller is unavailable for $PythonBin. Install build dependencies in CI first."
}

New-Item -ItemType Directory -Force -Path (Join-Path $BackendRoot "dist") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $BackendRoot "build/pyinstaller") | Out-Null

Write-Host "Building PersonaCast sidecar with $PythonBin"
Push-Location $BackendRoot
try {
    & $PythonBin -m PyInstaller --clean --noconfirm --distpath (Join-Path $BackendRoot "dist") --workpath (Join-Path $BackendRoot "build/pyinstaller") (Join-Path $BackendRoot "personacast-backend.spec")
    if ($LASTEXITCODE -ne 0) {
        throw "PyInstaller exited with code $LASTEXITCODE."
    }
} finally {
    Pop-Location
}

if (-not (Test-Path $ExecutablePath -PathType Leaf)) {
    throw "Sidecar build did not produce executable: $ExecutablePath"
}

$Executable = Get-Item $ExecutablePath
if ($Executable.Length -le 0) {
    throw "Sidecar executable is empty: $ExecutablePath"
}

Write-Host "Sidecar ready: $ExecutablePath"
