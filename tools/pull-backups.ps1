# Copies the Pi's nightly FreeFinance backups to this PC and keeps the newest 30.
# The backups contain financial data, so the folder is restricted to the current Windows user.
# Keep it out of synced folders such as Google Drive.
param(
  [string]$PiHost = 'rasp-pi@192.168.100.156',
  [string]$Destination = "$env:USERPROFILE\FreefinanceBackups",
  [int]$Keep = 30
)
$ErrorActionPreference = 'Stop'
if (-not (Test-Path $Destination)) { New-Item -ItemType Directory -Path $Destination | Out-Null }
icacls $Destination /inheritance:r /grant:r "${env:USERNAME}:(OI)(CI)F" | Out-Null

$names = ssh -o BatchMode=yes -o ConnectTimeout=10 $PiHost 'ls -1 ~/freefinance-backups/ | grep -E "^freefinance-[0-9]{8}\.tar\.gz$"'
if ($LASTEXITCODE -ne 0) { throw 'Could not reach the Pi' }
foreach ($name in $names) {
  $target = Join-Path $Destination $name
  if (Test-Path $target) { continue }
  scp -q -o BatchMode=yes "${PiHost}:freefinance-backups/$name" "$target.part"
  if ($LASTEXITCODE -ne 0) { Remove-Item "$target.part" -ErrorAction SilentlyContinue; throw "Copy failed: $name" }
  Move-Item "$target.part" $target
  Write-Output "Copied $name"
}
Get-ChildItem $Destination -Filter 'freefinance-*.tar.gz' | Sort-Object Name -Descending | Select-Object -Skip $Keep | Remove-Item
