# One small watcher for two things, so only one PowerShell process runs:
# - with -Vk: prints "key" each time that key goes down while the game window is in front
#   (the Journal key);
# - with -Focus 1: prints "focus game" when the game window comes to the front and
#   "focus other" when another program's window does (the in-game markers scan less and
#   hide while the game is behind). Windows of the overlay itself (process -ParentPid) are
#   ignored: clicking the overlay's Settings doesn't count as leaving the game.
# It only asks Windows whether the key is down (GetAsyncKeyState) and which window is in
# front, so the key still reaches the game as normal; nothing is hooked or injected.
# Exits when the overlay process does.
param([int]$Vk = 0, [string]$Title = 'HUNGER', [int]$ParentPid = 0, [int]$Focus = 0)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class HoKeyWatch {
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);

  static bool Held(int vk) { return (GetAsyncKeyState(vk) & 0x8000) != 0; }

  // Which window is in front: 1 = the game (title starts with the game's title and doesn't
  // mention "overlay"), 2 = one of the overlay's own windows, 0 = anything else.
  static int Front(string title, int parentPid, StringBuilder sb) {
    IntPtr h = GetForegroundWindow();
    if (h == IntPtr.Zero) return 0;
    uint pid;
    GetWindowThreadProcessId(h, out pid);
    if (parentPid > 0 && pid == (uint)parentPid) return 2;
    sb.Clear();
    GetWindowText(h, sb, sb.Capacity);
    string t = sb.ToString().Trim();
    return t.StartsWith(title, StringComparison.OrdinalIgnoreCase) && t.IndexOf("overlay", StringComparison.OrdinalIgnoreCase) < 0 ? 1 : 0;
  }

  static void Say(string line) {
    Console.Out.WriteLine(line);
    Console.Out.Flush();
  }

  public static void Run(int vk, string title, int parentPid, bool focus) {
    Process parent = parentPid > 0 ? Process.GetProcessById(parentPid) : null;
    var sb = new StringBuilder(256);
    bool down = vk > 0 && Held(vk);
    int front = -1; // last game/other state printed; own windows leave it as it is
    for (int tick = 0; ; tick++) {
      if (vk > 0) {
        bool now = Held(vk);
        // Ctrl/Alt/Win + key is a shortcut, not the game's key.
        if (now && !down && !Held(0x11) && !Held(0x12) && !Held(0x5B) && !Held(0x5C) && Front(title, 0, sb) == 1) Say("key");
        down = now;
      }
      // Every 100 ms is quick enough to hide the markers as you alt-tab away.
      if (focus && tick % 4 == 0) {
        int f = Front(title, parentPid, sb);
        if (f != 2 && f != front) {
          front = f;
          Say(f == 1 ? "focus game" : "focus other");
        }
      }
      if (parent != null && tick % 50 == 0 && parent.HasExited) return;
      Thread.Sleep(25);
    }
  }
}
'@
[HoKeyWatch]::Run($Vk, $Title, $ParentPid, $Focus -ne 0)
