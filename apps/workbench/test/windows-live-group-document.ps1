param(
  [ValidateSet('sse', 'deepseek')][string]$Mode = 'sse',
  [string]$DailyExe = $env:MIRADESK_TEST_EXE,
  [string]$Shots = $env:DAILY_FULL_DOCUMENT_SHOTS
)

$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw 'Run this test in PowerShell 7 on Windows.' }
if (-not $DailyExe) { throw 'Set MIRADESK_TEST_EXE or pass -DailyExe.' }
$dailyPath = (Resolve-Path -LiteralPath $DailyExe).Path
$vaultFile = [IO.Path]::GetTempFileName()
$clearBytes = $null
$secret = $null
try {
  if ($Mode -eq 'deepseek') {
    $secret = [Environment]::GetEnvironmentVariable('DAILY_LIVE_DEEPSEEK_KEY', 'Process')
    [Environment]::SetEnvironmentVariable('DAILY_LIVE_DEEPSEEK_KEY', $null, 'Process')
    if ([string]::IsNullOrWhiteSpace($secret)) { throw 'No authorized DAILY_LIVE_DEEPSEEK_KEY was supplied. No live request was sent.' }
  } else {
    [Environment]::SetEnvironmentVariable('DAILY_LIVE_DEEPSEEK_KEY', $null, 'Process')
    # A public sentinel used only by the test loopback endpoint.
    $secret = 'document-sse-fixture-only'
  }
  Add-Type -AssemblyName System.Security.Cryptography.ProtectedData
  $clearBytes = [Text.Encoding]::UTF8.GetBytes($secret)
  $secret = $null
  $sealed = [Security.Cryptography.ProtectedData]::Protect(
    $clearBytes, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser
  )
  [Array]::Clear($clearBytes, 0, $clearBytes.Length)
  [IO.File]::WriteAllText($vaultFile, [Convert]::ToBase64String($sealed), [Text.Encoding]::ASCII)
  $env:DAILY_FULL_DOCUMENT_MODE = $Mode
  $env:DAILY_FULL_DOCUMENT_DPAPI_FILE = $vaultFile
  $env:MIRADESK_TEST_EXE = $dailyPath
  $env:DAILY_FULL_DOCUMENT_SHOTS = $Shots
  & node (Join-Path $PSScriptRoot 'windows-live-group-document.mjs')
  exit $LASTEXITCODE
} finally {
  if ($clearBytes) { [Array]::Clear($clearBytes, 0, $clearBytes.Length) }
  $secret = $null
  [IO.File]::Delete($vaultFile)
  [Environment]::SetEnvironmentVariable('DAILY_FULL_DOCUMENT_DPAPI_FILE', $null, 'Process')
}
