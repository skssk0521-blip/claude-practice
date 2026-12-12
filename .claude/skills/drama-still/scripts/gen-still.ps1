# Generate drama-tone stills on fal.ai (default model: Nano Banana 3, text-to-image).
# Keep this file ASCII-only: Windows PowerShell 5.1 misreads non-ASCII in BOM-less scripts.
# Paths with Korean characters must come in as arguments, never as literals in this file.
param(
  [Parameter(Mandatory = $true)][string]$PromptFile,   # UTF-8 text file holding the English prompt
  [Parameter(Mandatory = $true)][string]$OutFile,      # e.g. ...\Week-3\class\drama-ep1-s4_nano-banana-3.png ; extra images get _2, _3 ...
  [int]$Count = 2,
  [string]$AspectRatio = '4:3',                         # 4:3 for stills, 16:9 for wide shots
  [string]$Resolution = '2K',                           # 1K | 2K | 4K
  [string]$Thinking = 'high',                           # minimal | medium | high
  [string]$Model = 'google/nano-banana-3',
  [string]$EnvFile = ''                                 # defaults to the nearest .env above the output folder
)
$ErrorActionPreference = 'Stop'

# 1. Find the key (FAL_API_KEY or FAL_KEY) without printing it
if (-not $EnvFile) {
  $d = Split-Path -Parent ([IO.Path]::GetFullPath($OutFile))
  while ($d -and -not (Test-Path (Join-Path $d '.env'))) { $d = Split-Path -Parent $d }
  if ($d) { $EnvFile = Join-Path $d '.env' }
}
$key = $env:FAL_KEY
if ($EnvFile -and (Test-Path $EnvFile)) {
  $line = Get-Content $EnvFile | Where-Object { $_ -match '^(FAL_API_KEY|FAL_KEY)=' } | Select-Object -First 1
  if ($line) { $key = ($line -replace '^[A-Z_]+=', '').Trim().Trim('"') }
}
if (-not $key) { throw 'No fal key: put FAL_API_KEY=... in the project .env' }
$h = @{ Authorization = "Key $key" }

# 2. Build the request
$prompt = (Get-Content $PromptFile -Raw -Encoding UTF8).Trim()
$body = @{ prompt = $prompt; num_images = $Count; output_format = 'png' }
if ($Model -like 'google/nano-banana*') {
  $body.aspect_ratio = $AspectRatio; $body.resolution = $Resolution; $body.thinking_level = $Thinking
} else {
  $body.image_size = 'landscape_4_3'   # Seedream and other fal models
}
$bytes = [Text.Encoding]::UTF8.GetBytes(($body | ConvertTo-Json -Compress))

# 3. Queue, poll, fetch
$sub = Invoke-RestMethod -Method Post -Uri "https://queue.fal.run/$Model" -Headers $h -ContentType 'application/json; charset=utf-8' -Body $bytes
for ($i = 0; $i -lt 150; $i++) {
  Start-Sleep -Seconds 3
  $st = Invoke-RestMethod -Uri $sub.status_url -Headers $h
  if ($st.status -eq 'COMPLETED') { break }
}
if ($st.status -ne 'COMPLETED') { throw "Timed out; request id $($sub.request_id)" }
$res = Invoke-RestMethod -Uri $sub.response_url -Headers $h

# 4. Save every image
$n = 0
foreach ($im in $res.images) {
  $f = if ($n -eq 0) { $OutFile } else { $OutFile -replace '\.png$', "_$($n + 1).png" }
  Invoke-WebRequest -Uri $im.url -OutFile $f -UseBasicParsing
  "saved: $f ($($im.width)x$($im.height))"
  $n++
}
if ($res.usage -and $res.usage.cost) { 'cost: $' + [math]::Round($res.usage.cost, 3) }
