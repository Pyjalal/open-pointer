param([Parameter(Mandatory=$true)][int] $OwnerPid)

$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class OpenPointerFullscreen {
    [StructLayout(LayoutKind.Sequential)]
    private struct Rect { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)]
    private struct MonitorInfo { public int Size; public Rect Monitor, Work; public int Flags; }
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] private static extern IntPtr GetShellWindow();
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern int GetClassName(IntPtr window, StringBuilder name, int capacity);
    [DllImport("user32.dll")] private static extern IntPtr MonitorFromWindow(IntPtr window, int mode);
    [DllImport("user32.dll", CharSet=CharSet.Auto)] private static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo info);
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr window, out Rect bounds);
    [DllImport("user32.dll")] private static extern bool IsZoomed(IntPtr window);
    [DllImport("user32.dll")] private static extern int GetWindowLong(IntPtr window, int index);
    [DllImport("user32.dll")] private static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("dwmapi.dll")] private static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out Rect bounds, int size);

    public static void UsePhysicalPixels() {
        SetThreadDpiAwarenessContext(new IntPtr(-4));
    }

    public static string ForegroundKey(int ownerPid) {
        IntPtr active = GetForegroundWindow();
        if (active == IntPtr.Zero || active == GetShellWindow()) return "";
        uint pid;
        GetWindowThreadProcessId(active, out pid);
        if (pid == ownerPid) return "self";
        var name = new StringBuilder(120);
        GetClassName(active, name, name.Capacity);
        if (name.ToString() == "Progman" || name.ToString() == "WorkerW" || name.ToString() == "Shell_TrayWnd") return "";
        return pid + ":" + active.ToInt64();
    }

    public static string ActiveMonitor(int ownerPid) {
        IntPtr active = GetForegroundWindow();
        if (active == IntPtr.Zero || active == GetShellWindow()) return "";
        uint pid;
        GetWindowThreadProcessId(active, out pid);
        if (pid == ownerPid) return "";
        var name = new StringBuilder(120);
        GetClassName(active, name, name.Capacity);
        if (name.ToString() == "Progman" || name.ToString() == "WorkerW" || name.ToString() == "Shell_TrayWnd") return "";
        var info = new MonitorInfo();
        info.Size = Marshal.SizeOf(typeof(MonitorInfo));
        if (!GetMonitorInfo(MonitorFromWindow(active, 2), ref info)) return "";
        Rect bounds;
        if (DwmGetWindowAttribute(active, 9, out bounds, Marshal.SizeOf(typeof(Rect))) != 0 &&
            !GetWindowRect(active, out bounds)) return "";
        Rect display = info.Monitor;
        if (Math.Abs(bounds.Left - display.Left) > 4 || Math.Abs(bounds.Top - display.Top) > 4 ||
            Math.Abs(bounds.Right - display.Right) > 4 || Math.Abs(bounds.Bottom - display.Bottom) > 4) return "";
        if (IsZoomed(active) && (GetWindowLong(active, -16) & 0x00C00000) == 0x00C00000) return "";
        return ((display.Left + display.Right) / 2) + "," + ((display.Top + display.Bottom) / 2);
    }
}
'@

$owner = [System.Diagnostics.Process]::GetProcessById($OwnerPid)
[OpenPointerFullscreen]::UsePhysicalPixels()
$previous = $null
$previousFocus = $null
while (-not $owner.HasExited) {
    $focus = [OpenPointerFullscreen]::ForegroundKey($OwnerPid)
    if ($focus -ne $previousFocus) {
        [Console]::WriteLine('focus ' + $(if ($focus) { $focus } else { 'none' }))
        $previousFocus = $focus
    }
    $position = [OpenPointerFullscreen]::ActiveMonitor($OwnerPid)
    if ($position -ne $previous) {
        [Console]::WriteLine($(if ($position) { $position } else { 'none' }))
        $previous = $position
    }
    Start-Sleep -Milliseconds 240
}
