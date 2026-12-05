# .docx (or .html/.hwpx) -> .hwp using Hancom Office (HWPFrame.HwpObject COM).
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File docx2hwp.ps1 -Src <abs.docx> -Dst <abs.hwp> [-PreviewPdf <abs.pdf>]
# Logs the HWP page count; -PreviewPdf also exports a PDF rendered by Hancom for visual checking.
param([Parameter(Mandatory)][string]$Src, [Parameter(Mandatory)][string]$Dst, [string]$PreviewPdf)

$log = Join-Path $env:TEMP 'hwp-skill-docx2hwp.log'
function Log($m) { Add-Content -LiteralPath $log -Value ("{0:HH:mm:ss} {1}" -f (Get-Date), $m) -Encoding UTF8 }
Set-Content -LiteralPath $log -Value 'start' -Encoding UTF8

$hwp = New-Object -ComObject HWPFrame.HwpObject
Log 'hwp started'
try {
  # Visible so that a Hancom security ("file access") prompt, if any, can be answered by the user.
  $hwp.XHwpWindows.Item(0).Visible = $true
  $ok = $hwp.Open($Src, '', 'forceopen:true')
  Log "opened: $ok"
  $ok = $hwp.SaveAs($Dst, 'HWP', '')
  Log "saved: $ok"
  Log "pages: $($hwp.PageCount)"
  if ($PreviewPdf) { $ok = $hwp.SaveAs($PreviewPdf, 'PDF', ''); Log "preview pdf: $ok" }
  $hwp.Clear(1)
} catch {
  Log "error: $($_.Exception.Message)"
} finally {
  $hwp.Quit()
  [void][Runtime.InteropServices.Marshal]::ReleaseComObject($hwp)
  Log 'quit'
}
Get-Content -LiteralPath $log -Encoding UTF8
