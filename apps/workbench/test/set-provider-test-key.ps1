$ErrorActionPreference = 'Stop'
$value = [Console]::In.ReadToEnd()
Add-Type @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class TestProviderDialog {
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern IntPtr FindWindow(string cls, string title);
  [DllImport("user32.dll")]
  public static extern IntPtr GetWindow(IntPtr hwnd, uint mode);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern int GetClassName(IntPtr hwnd, StringBuilder text, int max);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern IntPtr SendMessage(IntPtr hwnd, uint code, IntPtr param, string value);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern IntPtr SendMessage(IntPtr hwnd, uint code, IntPtr param, StringBuilder value);
  [DllImport("user32.dll")]
  public static extern bool PostMessage(IntPtr hwnd, uint code, IntPtr wParam, IntPtr lParam);
}
'@
$diagnosis = 'Native prompt was not found'
for ($i = 0; $i -lt 80; $i++) {
  $form = [TestProviderDialog]::FindWindow([NullString]::Value, 'Daily API Key')
  if ($form -ne [IntPtr]::Zero) {
    $verified = $false
    $password = [IntPtr]::Zero
    $submit = [IntPtr]::Zero
    for ($ctrl = [TestProviderDialog]::GetWindow($form, 5); $ctrl -ne [IntPtr]::Zero; $ctrl = [TestProviderDialog]::GetWindow($ctrl, 2)) {
      $cls = New-Object Text.StringBuilder 128
      [void][TestProviderDialog]::GetClassName($ctrl, $cls, $cls.Capacity)
      if ($cls.ToString() -match '\.EDIT\.') { $password = $ctrl; continue }
      $label = New-Object Text.StringBuilder 512
      [void][TestProviderDialog]::SendMessage($ctrl, 13, [IntPtr]512, $label)
      if ($label.ToString().Contains('DeepSeek')) { $verified = $true }
      if ($label.ToString() -eq 'OK') { $submit = $ctrl }
    }
    if ($verified -and $password -ne [IntPtr]::Zero -and $submit -ne [IntPtr]::Zero) {
      [void][TestProviderDialog]::SendMessage($password, 12, [IntPtr]::Zero, [string]$value)
      if ([TestProviderDialog]::PostMessage($submit, 245, [IntPtr]::Zero, [IntPtr]::Zero)) { exit 0 }
    }
    $diagnosis = "Native prompt found. FixtureLabel=$verified Password=$($password -ne [IntPtr]::Zero) Submit=$($submit -ne [IntPtr]::Zero)"
  }
  Start-Sleep -Milliseconds 150
}
[Console]::Error.WriteLine($diagnosis)
exit 1
