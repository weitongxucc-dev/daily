param([ValidateSet('Prompt','Open')][string]$Action)
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.Encoding]::UTF8
[Console]::OutputEncoding = New-Object Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Security
$scope = [Security.Cryptography.DataProtectionScope]::CurrentUser
$inputText = [Console]::In.ReadToEnd()
if ($Action -eq 'Open') {
  $clear = [Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($inputText), $null, $scope)
  try { [Console]::Write([Text.Encoding]::UTF8.GetString($clear)) }
  finally { [Array]::Clear($clear, 0, $clear.Length) }
  exit
}

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$form = New-Object Windows.Forms.Form
$form.Text = 'Daily API Key'
$form.StartPosition = 'CenterScreen'
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
$form.MinimizeBox = $false
$form.TopMost = $true
$form.ClientSize = New-Object Drawing.Size(480, 148)
$label = New-Object Windows.Forms.Label
$label.Text = $inputText
$label.SetBounds(12, 12, 456, 48)
$entry = New-Object Windows.Forms.TextBox
$entry.AccessibleName = 'API Key'
$entry.UseSystemPasswordChar = $true
$entry.MaxLength = 1024
$entry.SetBounds(12, 65, 456, 24)
$ok = New-Object Windows.Forms.Button
$ok.Text = 'OK'
$ok.DialogResult = 'OK'
$ok.SetBounds(305, 106, 78, 28)
$cancel = New-Object Windows.Forms.Button
$cancel.Text = 'Cancel'
$cancel.DialogResult = 'Cancel'
$cancel.SetBounds(390, 106, 78, 28)
$form.Controls.AddRange(@($label,$entry,$ok,$cancel))
$form.AcceptButton = $ok
$form.CancelButton = $cancel
$form.ActiveControl = $entry
try {
  if ($form.ShowDialog() -ne 'OK' -or !$entry.Text.Trim()) { exit }
  $clear = [Text.Encoding]::UTF8.GetBytes($entry.Text.Trim())
  try {
    $cipher = [Security.Cryptography.ProtectedData]::Protect($clear, $null, $scope)
    [Console]::Write([Convert]::ToBase64String($cipher))
  } finally { [Array]::Clear($clear, 0, $clear.Length) }
} finally { $entry.Clear(); $form.Dispose() }
