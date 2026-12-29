param([long]$WindowHandle, [string]$Output)
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class WindowIconReview {
 [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr hwnd, uint msg, IntPtr wparam, IntPtr lparam);
}
"@
$reviewIconHandle = [WindowIconReview]::SendMessage([IntPtr]$WindowHandle, 0x7f, [IntPtr]1, [IntPtr]::Zero)
if ($reviewIconHandle -eq [IntPtr]::Zero) { throw 'Window has no explicit large icon' }
$reviewIcon = [System.Drawing.Icon]::FromHandle($reviewIconHandle)
$reviewBitmap = $reviewIcon.ToBitmap()
try { $reviewBitmap.Save($Output, [System.Drawing.Imaging.ImageFormat]::Png) } finally { $reviewBitmap.Dispose() }
