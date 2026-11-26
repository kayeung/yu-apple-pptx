# 宇苹果：用办公软件把 PPTX 重渲染为逐页 PNG，供目检与 visual-diff 使用。
# 用法：powershell -ExecutionPolicy Bypass -File scripts/render-office.ps1 -Pptx out\pptx\deck.pptx -OutDir out\office
# -ProgId 默认 Kwpp.Application（WPS 演示）；装有 Microsoft PowerPoint 时改为 PowerPoint.Application。
param(
  [Parameter(Mandatory=$true)][string]$Pptx,
  [Parameter(Mandatory=$true)][string]$OutDir,
  [int]$Width = 1920,
  [string]$ProgId = 'Kwpp.Application'
)
$ErrorActionPreference = 'Stop'
$pptxPath = (Resolve-Path -LiteralPath $Pptx).Path
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$outPath = (Resolve-Path -LiteralPath $OutDir).Path
$app = New-Object -ComObject $ProgId
try {
  $pres = $app.Presentations.Open($pptxPath, $true, $false, $false)
  try {
    $height = [int][Math]::Round($Width * 9 / 16)
    $pres.Export($outPath, 'PNG', $Width, $height)
    Write-Output ("RENDER_OK {0} slides -> {1}" -f $pres.Slides.Count, $outPath)
  } finally { $pres.Close() }
} finally { $app.Quit() }
