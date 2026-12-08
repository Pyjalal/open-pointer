param([Parameter(Mandatory=$true)][long]$WindowHandle)
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class PhysicalDock {
  [StructLayout(LayoutKind.Sequential)]
  public struct Rect { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr window);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Rect rect);
  [DllImport("user32.dll")] public static extern int GetWindowRgnBox(IntPtr window, out Rect rect);
}
'@
$handle = [IntPtr]$WindowHandle
$previous = [PhysicalDock]::SetThreadDpiAwarenessContext([IntPtr](-4))
if ($previous -eq [IntPtr]::Zero) { throw 'Per-monitor DPI-aware measurement unavailable.' }
try {
    $window = [PhysicalDock+Rect]::new()
    $region = [PhysicalDock+Rect]::new()
    if (-not [PhysicalDock]::GetWindowRect($handle, [ref]$window)) { throw 'Window is no longer available.' }
    $shape = [PhysicalDock]::GetWindowRgnBox($handle, [ref]$region)
    [pscustomobject]@{
        dpi = [PhysicalDock]::GetDpiForWindow($handle)
        width = $window.Right - $window.Left
        height = $window.Bottom - $window.Top
        shape = $shape
        left = $region.Left
        top = $region.Top
        right = $region.Right
        bottom = $region.Bottom
    } | ConvertTo-Json -Compress
} finally {
    [void][PhysicalDock]::SetThreadDpiAwarenessContext($previous)
}
