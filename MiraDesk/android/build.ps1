param(
  [string]$Sdk = $env:ANDROID_SDK_ROOT,
  [string]$Jdk = $env:JAVA_HOME,
  [string]$Output = (Join-Path $PSScriptRoot "../release/MiraDesk-0.3.0-Android.apk"),
  [string]$Keystore = (Join-Path ([Environment]::GetFolderPath("LocalApplicationData")) "MiraDesk/development-signing.p12")
)
$ErrorActionPreference = "Stop"
if (-not $Sdk -or -not $Jdk) { throw "Set ANDROID_SDK_ROOT and JAVA_HOME (JDK 21) first." }
$env:JAVA_HOME = $Jdk
$tools = Join-Path $Sdk "build-tools/35.0.0"
$platform = Join-Path $Sdk "platforms/android-35/android.jar"
$work = Join-Path ([IO.Path]::GetTempPath()) ("miradesk-apk-" + [guid]::NewGuid().ToString("N"))
$classes = Join-Path $work "classes"
$dex = Join-Path $work "dex"
function Run([string]$exe,[string[]]$arguments) {
  & $exe @arguments
  if ($LASTEXITCODE -ne 0) { throw "$exe exited with $LASTEXITCODE" }
}
try {
  New-Item -ItemType Directory -Path $work,$classes,$dex | Out-Null
  $compiled = Join-Path $work "resources.zip"
  $unsigned = Join-Path $work "unsigned.apk"
  $aligned = Join-Path $work "aligned.apk"
  $jar = Join-Path $work "classes.jar"
  foreach ($item in @("res","src","AndroidManifest.xml")) { Copy-Item -LiteralPath (Join-Path $PSScriptRoot $item) -Destination $work -Recurse }
  Run "$tools/aapt2.exe" @("compile","--dir",(Join-Path $work "res"),"-o",$compiled)
  Run "$tools/aapt2.exe" @("link","-o",$unsigned,"--manifest",(Join-Path $work "AndroidManifest.xml"),"-I",$platform,$compiled)
  $source = @(Get-ChildItem -LiteralPath "$work/src" -Recurse -Filter *.java | ForEach-Object { $_.FullName })
  Run "$Jdk/bin/javac.exe" (@("--release","8","-encoding","UTF-8","-classpath",$platform,"-d",$classes) + $source)
  Run "$Jdk/bin/jar.exe" @("cf",$jar,"-C",$classes,".")
  Run "$tools/d8.bat" @("--min-api","26","--lib",$platform,"--output",$dex,$jar)
  Push-Location $dex
  try { Run "$tools/aapt.exe" @("add",$unsigned,"classes.dex") } finally { Pop-Location }
  Run "$tools/zipalign.exe" @("-f","4",$unsigned,$aligned)
  if (-not (Test-Path -LiteralPath $Keystore)) {
    New-Item -ItemType Directory -Path (Split-Path $Keystore) -Force | Out-Null
    Run "$Jdk/bin/keytool.exe" @("-genkeypair","-keystore",$Keystore,"-storetype","PKCS12","-storepass","android","-keypass","android","-alias","miradesk-dev","-keyalg","RSA","-keysize","3072","-validity","3650","-dname","CN=MiraDesk Development")
  }
  New-Item -ItemType Directory -Path (Split-Path $Output) -Force | Out-Null
  $signed = Join-Path $work "signed.apk"
  Run "$tools/apksigner.bat" @("sign","--ks",$Keystore,"--ks-key-alias","miradesk-dev","--ks-pass","pass:android","--v4-signing-enabled","false","--out",$signed,$aligned)
  Run "$tools/apksigner.bat" @("verify","--verbose",$signed)
  Copy-Item -LiteralPath $signed -Destination $Output -Force
} finally {
  $resolved = [IO.Path]::GetFullPath($work)
  if ([IO.Path]::GetDirectoryName($resolved) -eq [IO.Path]::GetTempPath().TrimEnd('\') -and [IO.Path]::GetFileName($resolved) -match '^miradesk-apk-[0-9a-f]{32}$' -and (Test-Path -LiteralPath $resolved)) {
    Remove-Item -LiteralPath $resolved -Recurse -Force
  }
}
