# HTML -> .docx + .pdf using Microsoft Word (COM).
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File html2word.ps1 -Html <abs.html> -OutBase <abs path without extension>
# Writes <OutBase>.docx and <OutBase>.pdf. Linked <img> files are embedded into the .docx.
param([Parameter(Mandatory)][string]$Html, [Parameter(Mandatory)][string]$OutBase)

$log = Join-Path $env:TEMP 'hwp-skill-html2word.log'
function Log($m) { Add-Content -LiteralPath $log -Value ("{0:HH:mm:ss} {1}" -f (Get-Date), $m) -Encoding UTF8 }
Set-Content -LiteralPath $log -Value 'start' -Encoding UTF8

$word = New-Object -ComObject Word.Application
$word.Visible = $false
$word.DisplayAlerts = 0
try {
  $doc = $word.Documents.Open($Html, $false, $false, $false)
  Log 'opened'
  $doc.ActiveWindow.View.Type = 3   # print layout
  foreach ($s in @($doc.InlineShapes)) {
    if ($s.LinkFormat) { $s.LinkFormat.SavePictureWithDocument = $true; $s.LinkFormat.BreakLink() }
  }
  Log "pictures embedded: $($doc.InlineShapes.Count)"
  $doc.SaveAs2($OutBase + '.docx', 16)
  Log 'docx saved'
  $doc.ExportAsFixedFormat($OutBase + '.pdf', 17)
  Log "pdf saved; pages: $($doc.ComputeStatistics(2))"
  $doc.Close(0)
} catch {
  Log "error: $($_.Exception.Message)"
  throw
} finally {
  $word.Quit()
  [void][Runtime.InteropServices.Marshal]::ReleaseComObject($word)
  Log 'quit'
}
Get-Content -LiteralPath $log -Encoding UTF8
