# Build Travel Assistant offline APK.
# 1) Rebuild mobile bundle + copy web assets into android assets
# 2) Download Android cmdline-tools + platform/build-tools if missing
# 3) Download Gradle if missing
# 4) gradle assembleDebug / assembleRelease
# Output: android/app/build/outputs/apk/
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$Android = Join-Path $Root "android"
$Tools = Join-Path $Root ".android-sdk"
$GradleDir = Join-Path $Root ".gradle-dist"

Write-Host "==> 1) Rebuild offline bundle"
node (Join-Path $Root "scripts\build-mobile-bundle.js")

Write-Host "==> 2) Copy assets"
$Assets = Join-Path $Android "app\src\main\assets"
New-Item -ItemType Directory -Force -Path $Assets | Out-Null
Copy-Item (Join-Path $Root "index.html") (Join-Path $Assets "index.html") -Force
Copy-Item (Join-Path $Root "mobile\*") (Join-Path $Assets "mobile\") -Recurse -Force
# ensure asset paths match: index.html expects mobile/*
Write-Host "Assets ready at $Assets"

function Ensure-Dir($p) { New-Item -ItemType Directory -Force -Path $p | Out-Null }

Write-Host "==> 3) Android SDK"
$SdkRoot = Join-Path $Tools "sdk"
$Cmdline = Join-Path $Tools "cmdline-tools"
if (-not (Test-Path (Join-Path $SdkRoot "platforms\android-34"))) {
  Ensure-Dir $Tools
  $zip = Join-Path $Tools "cmdline-tools.zip"
  if (-not (Test-Path $zip)) {
    Write-Host "Downloading Android cmdline-tools..."
    $url = "https://dl.google.com/android/repository/commandlinetools-win-11076708_latest.zip"
    Invoke-WebRequest -Uri $url -OutFile $zip
  }
  if (Test-Path $Cmdline) { Remove-Item $Cmdline -Recurse -Force }
  Expand-Archive $zip -DestinationPath $Tools -Force
  # zip contains cmdline-tools/
  $bat = Join-Path $Cmdline "bin\sdkmanager.bat"
  if (-not (Test-Path $bat)) {
    # sometimes nested
    Get-ChildItem $Tools -Directory | ForEach-Object { Write-Host "found dir $($_.Name)" }
    $bat = Get-ChildItem $Tools -Recurse -Filter sdkmanager.bat | Select-Object -First 1 -ExpandProperty FullName
  }
  $env:ANDROID_HOME = $SdkRoot
  $env:ANDROID_SDK_ROOT = $SdkRoot
  Ensure-Dir $SdkRoot
  # Auto-accept Android SDK licenses (non-interactive)
  $lic = Join-Path $SdkRoot "licenses"
  Ensure-Dir $lic
  Set-Content -Path (Join-Path $lic "android-sdk-license") -Value "8933bad161af4178b1185d1a37fbf41ea5269c55`nd56f5187479451eabf01fb78af6dfcb131a6481e`n24333f8a63b6825ea9c5514f83c2829b004d1fee" -Encoding ascii
  Set-Content -Path (Join-Path $lic "android-sdk-preview-license") -Value "84831b9409646a918e30573bab4c9c91346d8abd" -Encoding ascii
  Set-Content -Path (Join-Path $lic "android-sdk-arm-dbt-license") -Value "859f317696f67ef3d7f30a50a5560e7834b43903" -Encoding ascii
  Write-Host "Installing platform 34 + build-tools..."
  $yes = "y`n" * 50
  $yes | & $bat --sdk_root=$SdkRoot "platform-tools" "platforms;android-34" "build-tools;34.0.0"
}
$env:ANDROID_HOME = $SdkRoot
$env:ANDROID_SDK_ROOT = $SdkRoot

Write-Host "==> 4) Gradle"
$GradleVer = "8.5"
$GradleHome = Join-Path $GradleDir "gradle-$GradleVer"
if (-not (Test-Path (Join-Path $GradleHome "bin\gradle.bat"))) {
  Ensure-Dir $GradleDir
  $gzip = Join-Path $GradleDir "gradle-$GradleVer-bin.zip"
  if (-not (Test-Path $gzip)) {
    Write-Host "Downloading Gradle $GradleVer..."
    Invoke-WebRequest -Uri "https://services.gradle.org/distributions/gradle-$GradleVer-bin.zip" -OutFile $gzip
  }
  Expand-Archive $gzip -DestinationPath $GradleDir -Force
}
$gradle = Join-Path $GradleHome "bin\gradle.bat"

Write-Host "==> 5) Build APK"
Set-Location $Android
& $gradle assembleDebug assembleRelease --no-daemon

Write-Host "==> APK outputs:"
Get-ChildItem (Join-Path $Android "app\build\outputs\apk") -Recurse -Filter *.apk | ForEach-Object { Write-Host $_.FullName }
