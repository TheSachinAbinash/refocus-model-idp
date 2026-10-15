$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path $PSScriptRoot -Parent
$fontDirectory = Join-Path $repoRoot 'apps/web/public/fonts'
New-Item -ItemType Directory -Force -Path $fontDirectory | Out-Null
$stylesheet = (Invoke-WebRequest -Uri 'https://fonts.googleapis.com/css2?family=Manrope:wght@500;700&family=Noto+Sans+Tamil:wght@400;600&family=Nunito:wght@400;600;700;800&display=swap').Content
$rules = [regex]::Matches($stylesheet, '(?s)@font-face\s*\{.*?\}')
$localRules = foreach ($rule in $rules) {
    $family = [regex]::Match($rule.Value, "font-family: '([^']+)'").Groups[1].Value
    $weight = [regex]::Match($rule.Value, 'font-weight: (\d+)').Groups[1].Value
    $url = [regex]::Match($rule.Value, 'url\(([^)]+)\)').Groups[1].Value
    $filename = ($family.ToLowerInvariant() -replace ' ', '-') + '-' + $weight + '.ttf'
    Invoke-WebRequest -Uri $url -OutFile (Join-Path $fontDirectory $filename)
    $rule.Value.Replace($url, '/fonts/' + $filename)
}
($localRules -join "`n") | Set-Content -Encoding utf8 (Join-Path $fontDirectory 'fonts.css')
foreach ($familyFolder in @('manrope', 'nunito', 'notosanstamil')) {
    Invoke-WebRequest -Uri ('https://raw.githubusercontent.com/google/fonts/main/ofl/' + $familyFolder + '/OFL.txt') -OutFile (Join-Path $fontDirectory ($familyFolder + '-OFL.txt'))
}
Write-Output 'Web fonts and OFL licenses saved locally.'
