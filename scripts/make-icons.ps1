# Makes the phone/PWA icons in src/ui/brand from logo.png (run once; the PNGs are committed).
Add-Type -AssemblyName System.Drawing
$brand = Join-Path $PSScriptRoot "..\src\ui\brand"
$logo = [System.Drawing.Image]::FromFile((Resolve-Path (Join-Path $brand "logo.png")))
function Make([string]$name, [int]$size, [double]$fill, [bool]$solid) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = "AntiAlias"; $g.InterpolationMode = "HighQualityBicubic"; $g.PixelOffsetMode = "HighQuality"
  if ($solid) { $g.Clear([System.Drawing.ColorTranslator]::FromHtml("#FAF7F0")) } else { $g.Clear([System.Drawing.Color]::Transparent) }
  $d = [int]($size * $fill); $o = [int](($size - $d) / 2)
  $g.DrawImage($logo, $o, $o, $d, $d)
  $g.Dispose()
  $bmp.Save((Join-Path (Resolve-Path $brand) $name), [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}
Make "icon-192.png" 192 0.92 $false
Make "icon-512.png" 512 0.92 $false
Make "icon-maskable-512.png" 512 0.6 $true   # inside the 80% safe zone, on the ivory background
$logo.Dispose()
