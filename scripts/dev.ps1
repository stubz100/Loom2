# loom2 dev: one command for the whole stack. `npx tauri dev` runs the Vite dev server (beforeDevCommand),
# builds and opens the shell, and the shell spawns the orchestrator (which spawns the engine on the first job).
#   scripts/dev.ps1            # app, in the new version (storyboard first, D288); File > Back to today's loom2 leads to the other one
#   scripts/dev.ps1 -Today     # app, in today's version
#   scripts/dev.ps1 -Browser   # orchestrator on 8766 with a fixed token + Vite only; open the printed URL in a browser
param([switch]$Browser, [switch]$Today, [string]$Suite)
$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent $PSScriptRoot
if ($Suite) { $env:LOOM2_START_SUITE = $Suite }   # open today's version on a suite's layer (catalogue: the Bin; generate, edit: World; animate, stage: Shots; models: the sheet)
# Which version opens; the stamp makes it hold for this start only, so a reload keeps what was chosen in the app since (studioStore.ts)
$env:VITE_LOOM2_START = "$(if ($Today -or $Suite) { 'today' } else { 'new' })@$([DateTime]::Now.Ticks)"
if ($Browser) {
    $env:LOOM2_TOKEN = "devtoken"
    $env:PYTHONIOENCODING = "utf-8"
    $state = Join-Path $repo ".loom2_state"
    if (Get-NetTCPConnection -LocalPort 8766 -State Listen -ErrorAction SilentlyContinue) {
        throw "[loom2] port 8766 is already listening: an earlier orchestrator is still up (stop it first, or the URL below would talk to it — V50)"
    }
    # V51: Start-Process joins the list with spaces and quotes nothing, so the state path is quoted here
    $orch = Start-Process -FilePath (Join-Path $repo "orchestrator\.venv\Scripts\python.exe") -ArgumentList @("-m", "loom2.main", "--port", "8766", "--state", ('"{0}"' -f $state)) `
        -WorkingDirectory (Join-Path $repo "orchestrator") -NoNewWindow -PassThru
    Write-Host "[loom2] orchestrator on http://127.0.0.1:8766 (token devtoken), pid $($orch.Id)"
    Write-Host "[loom2] open http://127.0.0.1:1420/?token=devtoken&port=8766  (add &next=0&suite=models to deep-link into today's version)"
    Set-Location (Join-Path $repo "frontend")
    try { npm run dev }
    finally {                                         # V50: the orchestrator does not outlive the Vite server it was started for
        if ($orch -and -not $orch.HasExited) { Stop-Process -Id $orch.Id -Force -ErrorAction SilentlyContinue; Write-Host "[loom2] orchestrator stopped" }
        Remove-Item Env:VITE_LOOM2_START, Env:LOOM2_START_SUITE -ErrorAction SilentlyContinue     # not for the next command in this window
    }
} else {
    Set-Location (Join-Path $repo "frontend")
    try { npx tauri dev }
    finally { Remove-Item Env:VITE_LOOM2_START, Env:LOOM2_START_SUITE -ErrorAction SilentlyContinue }
}
