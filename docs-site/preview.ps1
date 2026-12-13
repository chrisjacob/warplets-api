[CmdletBinding()]
param([switch]$CheckOnly)

$ErrorActionPreference = 'Stop'
$originalPath = $env:Path
$telemetry = $env:ASTRO_TELEMETRY_DISABLED
Push-Location -LiteralPath $PSScriptRoot
try {
    # Scope runtime selection to this process. Do not change the app's Node setup.
    $runtime = Get-Command node.exe -All -CommandType Application |
        Where-Object { $_.Version -ge [version]'22.23.4' } | Select-Object -First 1
    if (!$runtime) { throw 'The documentation build needs Node 22.23.4 or later on PATH.' }
    $env:Path = (Split-Path -Parent $runtime.Source) + ';' + $originalPath
    $env:ASTRO_TELEMETRY_DISABLED = '1'
    pnpm install --ignore-scripts --frozen-lockfile
    if ($LASTEXITCODE) { throw 'Documentation dependencies failed to install.' }
    pnpm exec node -v
    if ($LASTEXITCODE) { throw 'Could not verify the documentation runtime.' }
    pnpm test
    if ($LASTEXITCODE) { throw 'Documentation checks failed.' }
    pnpm build
    if ($LASTEXITCODE) { throw 'Documentation build or publication checks failed.' }
    if (!$CheckOnly) {
        pnpm preview
        if ($LASTEXITCODE) { throw 'Documentation preview could not start.' }
    }
} finally {
    $env:Path = $originalPath
    $env:ASTRO_TELEMETRY_DISABLED = $telemetry
    Pop-Location
}
