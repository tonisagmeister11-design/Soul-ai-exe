# Soul – PC control helper (Windows PowerShell 5.1). Reads one JSON command per line on stdin,
# writes one JSON result per line on stdout. Started and stopped by SOUL; only performs the
# actions SOUL's permission manager has already approved.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[Console]::InputEncoding = [System.Text.Encoding]::UTF8

Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Threading;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class SoulPc {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int i);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll", SetLastError=true)] public static extern uint SendInput(uint n, INPUT[] inputs, int size);

  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L; public int T; public int R; public int B; }
  [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] public struct HARDWAREINPUT { public uint uMsg; public ushort wParamL; public ushort wParamH; }
  [StructLayout(LayoutKind.Explicit)] public struct InputUnion { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; [FieldOffset(0)] public HARDWAREINPUT hi; }
  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public InputUnion U; }

  static void Send(INPUT i) { SendInput(1, new INPUT[] { i }, Marshal.SizeOf(typeof(INPUT))); }
  public static void MouseFlag(uint flags, uint data) {
    INPUT i = new INPUT(); i.type = 0; i.U.mi.dwFlags = flags; i.U.mi.mouseData = data; Send(i);
  }
  public static void Key(ushort vk, bool up, bool ext) {
    INPUT i = new INPUT(); i.type = 1; i.U.ki.wVk = vk; i.U.ki.dwFlags = (up ? 2u : 0u) | (ext ? 1u : 0u); Send(i);
  }
  public static void TypeText(string s, int delayMs) {
    foreach (char c in s) {
      if (c == '\r') continue;
      if (c == '\n') { Key(0x0D, false, false); Key(0x0D, true, false); }
      else {
        INPUT d = new INPUT(); d.type = 1; d.U.ki.wScan = c; d.U.ki.dwFlags = 4; Send(d);
        INPUT u = new INPUT(); u.type = 1; u.U.ki.wScan = c; u.U.ki.dwFlags = 6; Send(u);
      }
      if (delayMs > 0) Thread.Sleep(delayMs);
    }
  }
  public static void MoveAbs(int x, int y) {
    // Real input events (instead of only moving the cursor) so drawing programs receive every point of a stroke.
    int vx = GetSystemMetrics(76), vy = GetSystemMetrics(77), vw = GetSystemMetrics(78), vh = GetSystemMetrics(79);
    INPUT i = new INPUT(); i.type = 0; i.U.mi.dx = (int)Math.Round((x - vx) * 65535.0 / Math.Max(1, vw - 1)); i.U.mi.dy = (int)Math.Round((y - vy) * 65535.0 / Math.Max(1, vh - 1));
    i.U.mi.dwFlags = 0x0001 | 0x8000 | 0x4000 | 0x2000; Send(i); // 0x2000: Windows must not merge several moves into one, or curves and fills become zigzags
  }
  public static void Stroke(int[] pts, int stepDelay) {
    if (pts.Length < 2) return;
    MoveAbs(pts[0], pts[1]); Thread.Sleep(12); MouseFlag(0x0002, 0); Thread.Sleep(8);
    if (pts.Length == 2) { MoveAbs(pts[0] + 1, pts[1]); Thread.Sleep(4); }
    for (int k = 2; k + 1 < pts.Length; k += 2) { MoveAbs(pts[k], pts[k + 1]); Thread.Sleep(Math.Max(2, stepDelay)); }
    Thread.Sleep(6); MouseFlag(0x0004, 0); Thread.Sleep(10);
  }
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h, int x, int y, int w, int hh, bool repaint);
  public static List<object[]> Windows() {
    var list = new List<object[]>();
    EnumWindows(delegate (IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h)) return true;
      int len = GetWindowTextLength(h); if (len == 0) return true;
      var sb = new StringBuilder(len + 1); GetWindowText(h, sb, sb.Capacity);
      uint pid; GetWindowThreadProcessId(h, out pid);
      RECT r; GetWindowRect(h, out r);
      list.Add(new object[] { h.ToInt64(), sb.ToString(), (int)pid, r.L, r.T, r.R, r.B, IsIconic(h) });
      return true;
    }, IntPtr.Zero);
    return list;
  }
}
"@

[void][SoulPc]::SetProcessDPIAware()

function Out-Json($obj) { [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress -Depth 6)); [Console]::Out.Flush() }

function Get-SoulWindows {
  $procs = @{}; Get-Process | ForEach-Object { $procs[$_.Id] = $_.ProcessName }
  [SoulPc]::Windows() | ForEach-Object {
    [pscustomobject]@{ handle = $_[0]; title = $_[1]; pid = $_[2]; process = $procs[[int]$_[2]]; x = $_[3]; y = $_[4]; width = ($_[5] - $_[3]); height = ($_[6] - $_[4]); minimized = $_[7] }
  } | Where-Object { $_.title -and $_.width -gt 0 }
}

function Invoke-Focus($title) {
  $w = Get-SoulWindows | Where-Object { $_.title -like "*$title*" -or $_.process -like "*$title*" } | Select-Object -First 1
  if (-not $w) { throw "Kein Fenster gefunden: $title" }
  $h = [IntPtr]::new([long]$w.handle)
  if ([SoulPc]::IsIconic($h)) { [void][SoulPc]::ShowWindow($h, 9) }
  [SoulPc]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero); [SoulPc]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
  [void][SoulPc]::SetForegroundWindow($h)
  Start-Sleep -Milliseconds 150
  return $w
}

# UI Automation: the same accessibility tree screen readers use. Gives every visible control a number and a position.
$script:uiaReady = $false
$script:bareWindow = 0
function Initialize-Uia {
  if ($script:uiaReady) { return }
  Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, WindowsBase
  Add-Type -ReferencedAssemblies 'UIAutomationClient', 'UIAutomationTypes', 'WindowsBase' -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Windows.Automation;
public static class SoulUia {
  public static List<object[]> Scan(IntPtr h, int max, int budgetMs) {
    var res = new List<object[]>(); var sw = Stopwatch.StartNew();
    var cr = new CacheRequest(); cr.AutomationElementMode = AutomationElementMode.Full;
    cr.Add(AutomationElement.NameProperty); cr.Add(AutomationElement.ControlTypeProperty); cr.Add(AutomationElement.BoundingRectangleProperty);
    cr.Add(AutomationElement.IsOffscreenProperty); cr.Add(AutomationElement.IsEnabledProperty); cr.Add(AutomationElement.IsPasswordProperty); cr.Add(AutomationElement.AutomationIdProperty);
    AutomationElement root; using (cr.Activate()) { root = AutomationElement.FromHandle(h); }
    var w = TreeWalker.ControlViewWalker; var q = new Queue<AutomationElement>(); q.Enqueue(root);
    while (q.Count > 0 && res.Count < max && sw.ElapsedMilliseconds < budgetMs) {
      var e = q.Dequeue(); AutomationElement c = null;
      try { c = w.GetFirstChild(e, cr); } catch { }
      while (c != null && res.Count < max && sw.ElapsedMilliseconds < budgetMs) {
        try {
          var r = c.Cached.BoundingRectangle; bool off = c.Cached.IsOffscreen;
          if (!off || r.IsEmpty) q.Enqueue(c);
          if (!off && !r.IsEmpty && r.Width >= 4 && r.Height >= 4) {
            string type = c.Cached.ControlType.ProgrammaticName.Replace("ControlType.", ""); string name = c.Cached.Name ?? ""; string val = "";
            if (!c.Cached.IsPassword && (type == "Edit" || type == "ComboBox" || type == "Document")) { object vp; if (c.TryGetCurrentPattern(ValuePattern.Pattern, out vp)) { val = ((ValuePattern)vp).Current.Value ?? ""; } else if (c.TryGetCurrentPattern(TextPattern.Pattern, out vp)) { val = ((TextPattern)vp).DocumentRange.GetText(400) ?? ""; } if (val.Length > 400) val = val.Substring(0, 400); }
            string state = ""; object tp; if ((type == "CheckBox" || type == "Button") && c.TryGetCurrentPattern(TogglePattern.Pattern, out tp)) state = ((TogglePattern)tp).Current.ToggleState.ToString();
            res.Add(new object[] { type, name.Length > 90 ? name.Substring(0, 90) : name, (int)r.X, (int)r.Y, (int)r.Width, (int)r.Height, c.Cached.IsEnabled, val, state, c.Cached.AutomationId ?? "" });
          }
        } catch { }
        try { c = w.GetNextSibling(c, cr); } catch { c = null; }
      }
    }
    return res;
  }
}
"@
  $script:uiaReady = $true
}
function Get-ActiveWindow {
  $h = [SoulPc]::GetForegroundWindow(); $id = $h.ToInt64()
  $w = Get-SoulWindows | Where-Object { $_.handle -eq $id } | Select-Object -First 1
  if ($w) { return $w }
  return [pscustomobject]@{ handle = $id; title = ''; pid = 0; process = ''; x = 0; y = 0; width = [SoulPc]::GetSystemMetrics(0); height = [SoulPc]::GetSystemMetrics(1); minimized = $false }
}

function Invoke-OpenApp($target, $arguments) {
  $a = @{ FilePath = $null }
  if ($arguments) { $a.ArgumentList = $arguments }
  if (Test-Path -LiteralPath $target) { $a.FilePath = $target; Start-Process @a; return "Pfad gestartet: $target" }
  $cmd = Get-Command $target -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($cmd) { $a.FilePath = $cmd.Source; if (-not $a.FilePath) { $a.FilePath = $target }; Start-Process @a; return "Gestartet: $($a.FilePath)" }
  $menus = @("$env:ProgramData\Microsoft\Windows\Start Menu\Programs", "$env:APPDATA\Microsoft\Windows\Start Menu\Programs")
  $lnk = Get-ChildItem -Path $menus -Recurse -Filter *.lnk -ErrorAction SilentlyContinue | Where-Object { $_.BaseName -like "*$target*" } | Sort-Object { $_.BaseName.Length } | Select-Object -First 1
  if ($lnk) { $a.FilePath = $lnk.FullName; Start-Process @a; return "Gestartet über Startmenü: $($lnk.BaseName)" }
  try {
    $app = Get-StartApps | Where-Object { $_.Name -like "*$target*" } | Sort-Object { $_.Name.Length } | Select-Object -First 1
    if ($app) { Start-Process "explorer.exe" -ArgumentList ("shell:AppsFolder\" + $app.AppID); return "Gestartet (App): $($app.Name)" }
  } catch {}
  try { if ($arguments) { Start-Process $target -ArgumentList $arguments } else { Start-Process $target }; return "Gestartet: $target" } catch {}
  throw "Programm nicht gefunden: $target"
}

Out-Json @{ id = 0; ok = $true; result = @{ ready = $true; width = [SoulPc]::GetSystemMetrics(0); height = [SoulPc]::GetSystemMetrics(1) } }

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  if (-not $line.Trim()) { continue }
  $req = $null
  try {
    $req = $line | ConvertFrom-Json
    $r = $null
    switch ($req.cmd) {
      'ping'    { $r = 'pong' }
      'windows' { $r = @(Get-SoulWindows) }
      'focus'   { $r = Invoke-Focus $req.title }
      'open'    { $r = Invoke-OpenApp $req.target $req.args }
      'move'    { [void][SoulPc]::SetCursorPos([int]$req.x, [int]$req.y); $r = 'ok' }
      'click'   {
        [void][SoulPc]::SetCursorPos([int]$req.x, [int]$req.y); Start-Sleep -Milliseconds 40
        $down = 0x0002; $up = 0x0004
        if ($req.button -eq 'right') { $down = 0x0008; $up = 0x0010 } elseif ($req.button -eq 'middle') { $down = 0x0020; $up = 0x0040 }
        $n = 1; if ($req.double) { $n = 2 }; if ($req.count) { $n = [int]$req.count }
        for ($i = 0; $i -lt $n; $i++) { [SoulPc]::MouseFlag($down, 0); [SoulPc]::MouseFlag($up, 0); Start-Sleep -Milliseconds 60 }
        $r = 'ok'
      }
      'drag'    {
        [void][SoulPc]::SetCursorPos([int]$req.x, [int]$req.y); [SoulPc]::MouseFlag(0x0002, 0)
        for ($i = 1; $i -le 20; $i++) { $px = [int]($req.x + ($req.x2 - $req.x) * $i / 20); $py = [int]($req.y + ($req.y2 - $req.y) * $i / 20); [void][SoulPc]::SetCursorPos($px, $py); Start-Sleep -Milliseconds 15 }
        [SoulPc]::MouseFlag(0x0004, 0); $r = 'ok'
      }
      'stroke'  {
        foreach ($st in $req.strokes) { [SoulPc]::Stroke([int[]]@($st), [int]$req.delay) }
        $r = @($req.strokes).Count
      }
      'button'  { $f = 0x0002; if ($req.up) { $f = 0x0004 }; if ($null -ne $req.x) { [SoulPc]::MoveAbs([int]$req.x, [int]$req.y); Start-Sleep -Milliseconds 30 }; [SoulPc]::MouseFlag($f, 0); $r = 'ok' }
      'active'  { $r = Get-ActiveWindow }
      'elements' {
        Initialize-Uia
        $max = 140; if ($req.max) { $max = [int]$req.max }
        $aw = Get-ActiveWindow
        $list = @()
        # A program that has just started does not show its controls at once: look again instead of reporting an empty window.
        for ($round = 0; $round -lt 3; $round++) {
          if ($round -gt 0) { Start-Sleep -Milliseconds (500 * $round); $aw = Get-ActiveWindow }
          $list = @([SoulUia]::Scan([IntPtr]::new([long]$aw.handle), $max, 4000) | ForEach-Object { ,@($_[0], $_[1], $_[2], $_[3], $_[4], $_[5], $_[6], $_[7], $_[8], $_[9]) })
          if ($list.Count -gt 0 -or $script:bareWindow -eq $aw.handle) { break }
        }
        $script:bareWindow = if ($list.Count -eq 0) { $aw.handle } else { 0 } # games and the like never show any: do not wait for them each time
        $r = @{ window = $aw; items = $list }
      }
      'window'  {
        $w = if ($req.title) { Invoke-Focus $req.title } else { Get-ActiveWindow }
        $h = [IntPtr]::new([long]$w.handle)
        switch ($req.action) {
          'minimize' { [void][SoulPc]::ShowWindow($h, 6) } 'maximize' { [void][SoulPc]::ShowWindow($h, 3) } 'restore' { [void][SoulPc]::ShowWindow($h, 9) }
          'close' { [void][SoulPc]::PostMessage($h, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) }
          'move' { [void][SoulPc]::MoveWindow($h, [int]$req.x, [int]$req.y, [int]$req.width, [int]$req.height, $true) }
        }
        Start-Sleep -Milliseconds 200; $r = $w
      }
      'scroll'  {
        if ($null -ne $req.x) { [void][SoulPc]::SetCursorPos([int]$req.x, [int]$req.y) }
        $delta = [int]$req.amount * 120
        [SoulPc]::MouseFlag(0x0800, [uint32]([BitConverter]::ToUInt32([BitConverter]::GetBytes([int32]$delta), 0))); $r = 'ok'
      }
      'type'    { [SoulPc]::TypeText([string]$req.text, [int]$req.delay); $r = 'ok' }
      'keys'    {
        $vks = @($req.vks); $ext = @($req.ext)
        for ($i = 0; $i -lt $vks.Count; $i++) { [SoulPc]::Key([uint16]$vks[$i], $false, [bool]$ext[$i]); Start-Sleep -Milliseconds 20 }
        if ($req.hold) { Start-Sleep -Milliseconds ([int]$req.hold) }
        for ($i = $vks.Count - 1; $i -ge 0; $i--) { [SoulPc]::Key([uint16]$vks[$i], $true, [bool]$ext[$i]); Start-Sleep -Milliseconds 20 }
        $r = 'ok'
      }
      'keydown' { $vks = @($req.vks); $ext = @($req.ext); for ($i = 0; $i -lt $vks.Count; $i++) { [SoulPc]::Key([uint16]$vks[$i], $false, [bool]$ext[$i]) }; $r = 'ok' }
      'keyup'   { $vks = @($req.vks); $ext = @($req.ext); for ($i = $vks.Count - 1; $i -ge 0; $i--) { [SoulPc]::Key([uint16]$vks[$i], $true, [bool]$ext[$i]) }; $r = 'ok' }
      'cursor'  { $p = New-Object SoulPc+POINT; [void][SoulPc]::GetCursorPos([ref]$p); $r = @{ x = $p.X; y = $p.Y } }
      'sysinfo' {
        $os = Get-CimInstance Win32_OperatingSystem
        $cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
        $gpu = @(Get-CimInstance Win32_VideoController | ForEach-Object { $_.Name })
        $disks = @(Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" | ForEach-Object { @{ drive = $_.DeviceID; freeGB = [math]::Round($_.FreeSpace / 1GB, 1); sizeGB = [math]::Round($_.Size / 1GB, 1) } })
        $r = @{ os = $os.Caption; version = $os.Version; cpu = $cpu.Name; cores = $cpu.NumberOfLogicalProcessors; gpus = $gpu; ramGB = [math]::Round($os.TotalVisibleMemorySize / 1MB, 1); freeRamGB = [math]::Round($os.FreePhysicalMemory / 1MB, 1); disks = $disks }
      }
      'exit'    { Out-Json @{ id = $req.id; ok = $true; result = 'bye' }; exit 0 }
      default   { throw "Unbekannter Befehl: $($req.cmd)" }
    }
    Out-Json @{ id = $req.id; ok = $true; result = $r }
  } catch {
    $rid = 0; if ($req) { $rid = $req.id }
    Out-Json @{ id = $rid; ok = $false; error = $_.Exception.Message }
  }
}
