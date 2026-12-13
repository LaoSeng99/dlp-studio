# Fills and confirms the system "Select Folder" dialog that dlp-studio has open. Called by drive-real.cjs.
param([Parameter(Mandatory)][string]$Target, [int]$TimeoutMs = 10000)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -Namespace DlpStudio -Name User32 -MemberDefinition @'
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr h, int m, IntPtr w, string l);
[DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, int m, IntPtr w, IntPtr l);
'@
$A = [System.Windows.Automation.AutomationElement]
$S = [System.Windows.Automation.TreeScope]

# UIA puts the dialog under the Tauri window, not under the desktop root, so search Descendants.
$cond = New-Object System.Windows.Automation.PropertyCondition($A::ClassNameProperty, '#32770')
$dlg = $null
$until = (Get-Date).AddMilliseconds($TimeoutMs)
while (-not $dlg -and (Get-Date) -lt $until) {
  $dlg = $A::RootElement.FindFirst($S::Descendants, $cond)
  if (-not $dlg) { Start-Sleep -Milliseconds 250 }
}
if (-not $dlg) { throw "no #32770 dialog within $TimeoutMs ms" }
$proc = (Get-Process -Id $dlg.Current.ProcessId).ProcessName
if ($proc -ne 'dlp-studio') { throw "dialog belongs to $proc, not dlp-studio" }
Write-Host "dialog: '$($dlg.Current.Name)' class=$($dlg.Current.ClassName) process=$proc"

# The Win32 controls show up as Pane without Value/Invoke patterns, so drive them by message.
$kids = $dlg.FindAll($S::Children, [System.Windows.Automation.Condition]::TrueCondition)
$edit = $kids | Where-Object { $_.Current.AutomationId -eq '1152' }
$ok = $kids | Where-Object { $_.Current.AutomationId -eq '1' }
if (-not $edit -or -not $ok) { throw 'folder edit (1152) or OK button (1) not found' }
$WM_SETTEXT = 0x000C; $BM_CLICK = 0x00F5
[void][DlpStudio.User32]::SendMessage([IntPtr]$edit.Current.NativeWindowHandle, $WM_SETTEXT, [IntPtr]::Zero, $Target)
Start-Sleep -Milliseconds 300
[void][DlpStudio.User32]::SendMessage([IntPtr]$ok.Current.NativeWindowHandle, $BM_CLICK, [IntPtr]::Zero, [IntPtr]::Zero)
Write-Host "picked $Target"
