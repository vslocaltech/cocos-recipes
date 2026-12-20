# Compilador de APK debug para coco's recipes (Tauri v2 + Android)
# Ejecutar cuando quieras generar el archivo .apk listo para instalar en el celular.

$ErrorActionPreference = "Stop"

$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:NDK_HOME = "$env:LOCALAPPDATA\Android\Sdk\ndk\27.3.13750724"
$ndkBin = "$env:NDK_HOME\toolchains\llvm\prebuilt\windows-x86_64\bin"
$clang = Get-ChildItem $ndkBin -Filter "aarch64-linux-android*-clang.cmd" | Sort-Object Name | Select-Object -First 1
$env:CC_aarch64_linux_android = $clang.FullName
$env:AR_aarch64_linux_android = "$ndkBin\llvm-ar.exe"

$AppDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Write-Host "=== coco's recipes · Build Android APK ===" -ForegroundColor Magenta

Write-Host "[1/3] Ejecutando tests del motor en Rust..." -ForegroundColor Cyan
Push-Location (Join-Path $AppDir "src-tauri")
cargo test
if ($LASTEXITCODE -ne 0) { Pop-Location; throw "Fallaron los tests en Rust." }
Pop-Location

Write-Host "[2/3] Compilando frontend (TypeScript + Vite)..." -ForegroundColor Cyan
Push-Location $AppDir
npm run build
if ($LASTEXITCODE -ne 0) { Pop-Location; throw "Falló la compilación del frontend." }

Write-Host "[3/3] Generando APK debug para Android (arm64)..." -ForegroundColor Cyan
npx tauri android build --apk --debug --target aarch64
if ($LASTEXITCODE -ne 0) { Pop-Location; throw "Falló la compilación del APK." }
Pop-Location

$srcApk = Join-Path $AppDir "src-tauri\gen\android\app\build\outputs\apk\universal\debug\app-universal-debug.apk"
$dstApk = Join-Path $AppDir "cocos-recipes.apk"
if (Test-Path $srcApk) { Copy-Item $srcApk $dstApk -Force }

$ApkDir = Join-Path $AppDir "src-tauri\gen\android\app\build\outputs\apk"
Write-Host ""
Write-Host "APK generado en:" -ForegroundColor Green
Get-ChildItem -Path $ApkDir -Recurse -Filter "*.apk" | ForEach-Object {
  Write-Host "  -> $($_.FullName)" -ForegroundColor Yellow
}
