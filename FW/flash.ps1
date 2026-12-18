# Flash only the matching BlueTile USB mass-storage programmer.
# Without -Program the script just identifies the destination and image.
[CmdletBinding()]
param(
    [ValidatePattern('^[A-Za-z]$')]
    [string]$DriveLetter,
    [string]$Image = (Join-Path $PSScriptRoot 'release/TileLab1.bin'),
    [switch]$Program
)
$ErrorActionPreference = 'Stop'
$targets = @(Get-Volume -FileSystemLabel 'BCN002V1' | Where-Object {
    $_.DriveLetter -and (!$DriveLetter -or $_.DriveLetter -eq $DriveLetter)
})
if ($targets.Count -ne 1) { throw 'Expected one BCN002V1 volume. Specify -DriveLetter if necessary.' }
$root = "$($targets[0].DriveLetter):\"
$adapter = Get-Content -LiteralPath (Join-Path $root 'USB_to_SERIAL_version.txt') -Raw
if ($adapter -notmatch '^USB_TO_SERIAL_V') { throw 'Unexpected programmer firmware' }

$path = (Resolve-Path -LiteralPath $Image).Path
$data = [IO.File]::ReadAllBytes($path)
function Test-BlueTileVector([int]$Offset) {
    $stack = [BitConverter]::ToUInt32($data, $Offset)
    $entry = [BitConverter]::ToUInt32($data, $Offset + 4)
    return ($stack -gt 0x20000000 -and $stack -le 0x20006000 -and ($entry -band 1) -eq 1 -and
        $entry -ge (0x10040000 + $Offset) -and $entry -lt (0x10040000 + $data.Length))
}
if ($data.Length -lt 4096 -or $data.Length -gt 0x3e800 -or !(Test-BlueTileVector 0) -or
    !(Test-BlueTileVector 2048) -or ![Text.Encoding]::ASCII.GetString($data).Contains('TileLab1')) {
    throw 'Expected a complete TileLab1 BIN including the ST Reset Manager'
}
$hash = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash
Write-Output "BCN002V1 on $root ($adapter)  $path  SHA256 $hash"
if (!$Program) {
    Write-Output 'No write. Add -Program to replace firmware on this device.'
    return
}
$destination = Join-Path $root ('TL' + $hash.Substring(0,6) + '.BIN')
Copy-Item -LiteralPath $path -Destination $destination
Write-Output 'Transfer complete. Leave USB connected and wait for TileLab1 to advertise.'
Write-Output 'Close any other BLE client, then run python FW/verify_tile.py --sound.'
