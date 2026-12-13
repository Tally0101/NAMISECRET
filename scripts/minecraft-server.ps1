# NAMI: a private Minecraft Java server on this PC that Nami can join.
#   .\scripts\minecraft-server.ps1 -Version 1.21.11                     new world
#   .\scripts\minecraft-server.ps1 -Version 1.21.11 -World "My World"   copy a singleplayer world in (first run only)
#
# Why a server: "Open to LAN" asks every player to sign in with a Microsoft account, and Nami
# doesn't have one. This server lets offline players in, but it only listens on 127.0.0.1, so
# nobody outside this PC can join it. You join it in Minecraft: Multiplayer > Direct Connection > localhost
#
# Downloads the official server.jar from Mojang (checked against Mojang's SHA-1) and uses Java
# from PATH or the one the Minecraft Launcher installed. You accept Minecraft's EULA yourself.
param([Parameter(Mandatory = $true)][string]$Version, [string]$World = "", [int]$MemoryGB = 2)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$dir = Join-Path $root "minecraft-server\$Version"
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$jar = Join-Path $dir "server.jar"

# 1. the official server.jar for this version
$manifest = Invoke-RestMethod "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json"
$entry = $manifest.versions | Where-Object { $_.id -eq $Version } | Select-Object -First 1
if (-not $entry) { Write-Host "Minecraft $Version not found. Latest release: $($manifest.latest.release)" -ForegroundColor Red; exit 1 }
$meta = Invoke-RestMethod $entry.url
$needJava = [int]$meta.javaVersion.majorVersion
if (-not (Test-Path $jar) -or ((Get-FileHash $jar -Algorithm SHA1).Hash -ne $meta.downloads.server.sha1.ToUpper())) {
  Write-Host "Downloading the Minecraft $Version server from Mojang..."
  Invoke-WebRequest $meta.downloads.server.url -OutFile $jar
  if ((Get-FileHash $jar -Algorithm SHA1).Hash -ne $meta.downloads.server.sha1.ToUpper()) {
    Remove-Item $jar; Write-Host "Download check failed, try again." -ForegroundColor Red; exit 1
  }
}

# 2. Java (PATH first, then the Minecraft Launcher's own copy)
function JavaMajor($exe) {
  $v = (& $exe -version 2>&1 | Select-Object -First 1) -as [string]
  if ($v -match '"(\d+)(\.(\d+))?') { $m = [int]$Matches[1]; if ($m -eq 1) { return [int]$Matches[3] } return $m }
  return 0
}
$candidates = @()
$onPath = Get-Command java -ErrorAction SilentlyContinue
if ($onPath) { $candidates += $onPath.Source }
foreach ($base in @("$env:APPDATA\.minecraft\runtime", "${env:ProgramFiles(x86)}\Minecraft Launcher\runtime",
                    "$env:LOCALAPPDATA\Packages\Microsoft.4297127D64EC6_8wekyb3d8bbwe\LocalCache\Local\runtime")) {
  if (Test-Path $base) { $candidates += Get-ChildItem $base -Recurse -Filter java.exe -ErrorAction SilentlyContinue | ForEach-Object FullName }
}
$java = $candidates | Where-Object { (JavaMajor $_) -ge $needJava } | Select-Object -First 1
if (-not $java) {
  Write-Host "Minecraft $Version needs Java $needJava. Start that version once in the Minecraft Launcher (it installs Java), or install Java $needJava, then run this again." -ForegroundColor Red
  exit 1
}

# 3. Minecraft's EULA: your choice, never accepted for you
$eula = Join-Path $dir "eula.txt"
if (-not ((Test-Path $eula) -and ((Get-Content $eula) -match "eula=true"))) {
  Write-Host "Running a Minecraft server means agreeing to Minecraft's EULA: https://aka.ms/MinecraftEULA"
  $ans = Read-Host "Type yes to agree"
  if ($ans -ne "yes") { Write-Host "Okay, not starting." ; exit 0 }
  Set-Content $eula "eula=true"
}

# 4. settings: only this PC, offline players allowed (so Nami can join)
$props = Join-Path $dir "server.properties"
$want = [ordered]@{ "online-mode" = "false"; "server-ip" = "127.0.0.1"; "enforce-secure-profile" = "false";
                    "motd" = "NAMI and Tally"; "spawn-protection" = "0" }
$lines = if (Test-Path $props) { Get-Content $props } else { @() }
foreach ($k in $want.Keys) {
  $lines = @($lines | Where-Object { $_ -notmatch "^$([regex]::Escape($k))=" }) + "$k=$($want[$k])"
}
Set-Content $props $lines

# 5. optional: your singleplayer world (copied, the original stays untouched)
if ($World) {
  $src = Join-Path $env:APPDATA ".minecraft\saves\$World"
  $dst = Join-Path $dir "world"
  if (-not (Test-Path $src)) { Write-Host "No singleplayer world called '$World' in .minecraft\saves." -ForegroundColor Red; exit 1 }
  if (Test-Path $dst) { Write-Host "This server already has a world; keeping it (delete minecraft-server\$Version\world to copy again)." -ForegroundColor Yellow }
  else { Copy-Item $src $dst -Recurse; Write-Host "Copied '$World'. Your inventory there doesn't come along (servers keep players separately)." }
}

Write-Host ""
Write-Host "Starting Minecraft $Version. In Minecraft: Multiplayer > Direct Connection > localhost" -ForegroundColor Cyan
Write-Host "In NAMI: the Play button > Minecraft > server 127.0.0.1, port 25565, your Minecraft name > Let Nami join" -ForegroundColor Cyan
Write-Host "Type 'stop' here to close the server." -ForegroundColor Cyan
Set-Location $dir
& $java "-Xmx$($MemoryGB)G" -jar server.jar nogui
