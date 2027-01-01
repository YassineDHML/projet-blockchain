# Ouvre une vraie console, y exécute une commande et enregistre l'image de la fenêtre.
# powershell -File outils/capture-console.ps1 -Commande "npm run net:status" -Sortie rapport/captures/x.png
param(
  [Parameter(Mandatory)] [string] $Commande,
  [Parameter(Mandatory)] [string] $Sortie,
  [int] $Colonnes = 120, [int] $Lignes = 30, [int] $DelaiMax = 120,
  # La police Consolas n'a pas le glyphe de Mocha U+2714 : l'afficher avec U+221A, présent dans la police.
  [switch] $Coches
)
$ErrorActionPreference = 'Stop'
$execution = if ($Coches) { "`$env:FORCE_COLOR = '1'; $Commande | ForEach-Object { `$_.Replace([char]0x2714, [char]0x221A) }" } else { $Commande }
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing @'
using System; using System.Drawing; using System.Runtime.InteropServices;
public static class Fenetre {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h, IntPtr dc, uint f);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT r, int s);
  public static void Capturer(IntPtr h, string fichier) {
    RECT r, v; GetWindowRect(h, out r);
    if (DwmGetWindowAttribute(h, 9, out v, 16) != 0) v = r;   // bords visibles, sans l'ombre
    using (var b = new Bitmap(r.R - r.L, r.B - r.T)) {
      using (var g = Graphics.FromImage(b)) { var dc = g.GetHdc(); PrintWindow(h, dc, 2); g.ReleaseHdc(dc); }
      using (var c = b.Clone(new Rectangle(v.L - r.L, v.T - r.T, v.R - v.L, v.B - v.T), b.PixelFormat)) c.Save(fichier);
    }
  }
}
'@
[void][Fenetre]::SetProcessDPIAware()
$temoin = Join-Path $env:TEMP ("capture-" + [guid]::NewGuid() + ".txt")
$script = @"
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class Police {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct INFO { public uint cb; public uint n; public short X, Y; public int fam, poids; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string nom; }
  [DllImport("kernel32.dll")] static extern IntPtr GetStdHandle(int n);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool SetCurrentConsoleFontEx(IntPtr h, bool m, ref INFO i);
  [DllImport("kernel32.dll")] public static extern IntPtr GetConsoleWindow();
  public static void Fixer(string nom, short taille) { var i = new INFO { Y = taille, fam = 54, poids = 400, nom = nom }; i.cb = (uint)Marshal.SizeOf(i); SetCurrentConsoleFontEx(GetStdHandle(-11), false, ref i); }
}
'@
[Police]::Fixer('Consolas', 20)
[Console]::OutputEncoding = [Text.Encoding]::UTF8
`$ui = `$Host.UI.RawUI
`$ui.BackgroundColor = 'Black'; `$ui.ForegroundColor = 'Gray'
`$ui.WindowTitle = 'PowerShell'
`$ui.BufferSize = New-Object Management.Automation.Host.Size($Colonnes, 400)
`$ui.WindowSize = New-Object Management.Automation.Host.Size($Colonnes, $Lignes)
Clear-Host
Set-Location -LiteralPath '$((Get-Location).Path)'
Write-Host 'PS> ' -NoNewline -ForegroundColor Green
Write-Host @'
$Commande
'@
$execution
`$ui.WindowPosition = New-Object Management.Automation.Host.Coordinates(0, 0)
[Console]::CursorVisible = `$false
Set-Content -LiteralPath '$temoin' -Value ([Police]::GetConsoleWindow().ToInt64())
Start-Sleep 60
"@
$code = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($script))
$p = Start-Process conhost.exe -ArgumentList "powershell.exe -NoProfile -ExecutionPolicy Bypass -EncodedCommand $code" -PassThru
try {
  $fin = (Get-Date).AddSeconds($DelaiMax)
  while (-not (Test-Path -LiteralPath $temoin)) { if ((Get-Date) -gt $fin) { throw "Commande trop longue" }; Start-Sleep -Milliseconds 200 }
  $fenetre = [IntPtr][long](Get-Content -LiteralPath $temoin)
  [void][Fenetre]::ShowWindow($fenetre, 4)   # restaure une fenêtre réduite, sans prendre le focus
  Start-Sleep -Milliseconds 500
  $chemin = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Sortie)
  [Fenetre]::Capturer($fenetre, $chemin)
  Write-Output "$Sortie : $((Get-Item $chemin).Length) octets"
} finally {
  Get-CimInstance Win32_Process -Filter "ParentProcessId=$($p.Id)" | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath $temoin -ErrorAction SilentlyContinue
}
