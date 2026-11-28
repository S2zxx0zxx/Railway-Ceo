#!/usr/bin/env pwsh
<#
.SYNOPSIS
Reproducible C08 Android physical-device benchmark harness for Railway CEO (Capacitor + WebGL2 + OPFS/IDB).
Fails closed with BLOCKED status when no physical Android device is connected via ADB (does not substitute emulators).
#>
param(
  [string]$PackageId = "app.theceo.companysimulator",
  [string]$OutJson = "ANDROID_BENCHMARK_OUTPUT.json",
  [string]$AdbExe = $(if ($env:ANDROID_HOME) { Join-Path $env:ANDROID_HOME "platform-tools\adb.exe" } elseif ($env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA "Android\Sdk\platform-tools\adb.exe" } else { "adb" })
)

$ErrorActionPreference = "Stop"

if (-not (Get-Command $AdbExe -ErrorAction SilentlyContinue) -and -not (Test-Path $AdbExe)) {
  throw "ADB executable not found at $AdbExe"
}

$prevPref = $ErrorActionPreference
$ErrorActionPreference = "Continue"
$rawDevices = & $AdbExe devices -l 2>&1
$ErrorActionPreference = $prevPref
$deviceLines = @($rawDevices | Select-String -Pattern "^\S+\s+device\b" | ForEach-Object { $_.Line })
$physicalDevices = @($deviceLines | Where-Object { $_ -notmatch "^emulator-" })

if ($physicalDevices.Count -eq 0) {
  $report = [ordered]@{
    schemaVersion = 1
    task = "C08"
    status = "BLOCKED"
    reason = "NO_PHYSICAL_ANDROID_DEVICE_CONNECTED"
    actualC08MobileAcceptanceClaimed = $false
    adbDevicesOutput = @($rawDevices | ForEach-Object { "$_" })
    emulatorsDetectedButExcludedFromPhysicalAcceptance = @($deviceLines | Where-Object { $_ -match "^emulator-" })
    capturedAtUtc = (Get-Date).ToUniversalTime().ToString("o")
  }
  $jsonOut = $report | ConvertTo-Json -Depth 5
  [System.IO.File]::WriteAllText((Join-Path (Get-Location) $OutJson), $jsonOut + "`n", [System.Text.UTF8Encoding]::new($false))
  Write-Output "PHYSICAL_ANDROID_BENCHMARK_BLOCKED: no physical device connected (see $OutJson)"
  exit 2
}

$serial = ($physicalDevices[0] -split "\s+")[0]
$model = (& $AdbExe -s $serial shell getprop ro.product.model).Trim()
$manufacturer = (& $AdbExe -s $serial shell getprop ro.product.manufacturer).Trim()
$androidVersion = (& $AdbExe -s $serial shell getprop ro.build.version.release).Trim()
$sdkInt = (& $AdbExe -s $serial shell getprop ro.build.version.sdk).Trim()
$abi = (& $AdbExe -s $serial shell getprop ro.product.cpu.abi).Trim()

& $AdbExe -s $serial shell dumpsys gfxinfo $PackageId reset | Out-Null
& $AdbExe -s $serial shell am start -W -n "$PackageId/.MainActivity" | Out-Null
Start-Sleep -Seconds 5

$gfxRaw = & $AdbExe -s $serial shell dumpsys gfxinfo $PackageId framestats
$memRaw = & $AdbExe -s $serial shell dumpsys meminfo $PackageId
$dfRaw = & $AdbExe -s $serial shell df -k /data

$result = [ordered]@{
  schemaVersion = 1
  task = "C08"
  status = "EXECUTED_ON_PHYSICAL_DEVICE"
  physicalDeviceVerified = $true
  serial = $serial
  device = [ordered]@{
    manufacturer = $manufacturer
    model = $model
    androidVersion = $androidVersion
    sdkInt = $sdkInt
    abi = $abi
  }
  gfxinfoSummary = @($gfxRaw | Select-String -Pattern "Total frames|Janky frames|percentile|Number") | ForEach-Object { $_.Line.Trim() }
  meminfoSummary = @($memRaw | Select-String -Pattern "TOTAL|Native Heap|Dalvik Heap|GL mtrack|EGL mtrack") | ForEach-Object { $_.Line.Trim() }
  storageDataDf = @($dfRaw | ForEach-Object { "$_" })
  capturedAtUtc = (Get-Date).ToUniversalTime().ToString("o")
}
$jsonRes = $result | ConvertTo-Json -Depth 5
[System.IO.File]::WriteAllText((Join-Path (Get-Location) $OutJson), $jsonRes + "`n", [System.Text.UTF8Encoding]::new($false))
Write-Output "PHYSICAL_ANDROID_BENCHMARK_CAPTURED: $model ($androidVersion) -> $OutJson"
