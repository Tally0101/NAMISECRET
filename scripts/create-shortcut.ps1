# NAMI — put a "NAMI" shortcut on your desktop (and in the Start menu).
#   powershell -ExecutionPolicy Bypass -File .\scripts\create-shortcut.ps1
# Double-clicking it starts NAMI's backend and opens her in her own window.
# Closing the small console window it opens stops NAMI.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$runner = Join-Path $root "scripts\run.ps1"
$icon = Join-Path $root "frontend\src-tauri\icons\icon.ico"

$shell = New-Object -ComObject WScript.Shell
$targets = @(
  (Join-Path ([Environment]::GetFolderPath("Desktop")) "NAMI.lnk"),
  (Join-Path ([Environment]::GetFolderPath("Programs")) "NAMI.lnk")
)
foreach ($path in $targets) {
  $lnk = $shell.CreateShortcut($path)
  $lnk.TargetPath = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
  $lnk.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$runner`" -App"
  $lnk.WorkingDirectory = $root
  if (Test-Path $icon) { $lnk.IconLocation = "$icon,0" }
  $lnk.Description = "Video call with Nami"
  $lnk.WindowStyle = 7   # console starts minimized; it holds the server
  $lnk.Save()
  Write-Host "Created $path" -ForegroundColor Magenta
}
