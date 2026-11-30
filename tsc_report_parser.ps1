$text = Get-Content .\tsc-global-report.txt -Raw
$matches = [regex]::Matches($text, '(?<file>.+?)\((?<line>\d+),(?<col>\d+)\):\s+(?<kind>error|warning)\s+(?<code>TS\d+):\s*(?<msg>.*)', 'Multiline')
Write-Host ('diagnostics=' + $matches.Count)
$files = $matches | ForEach-Object { $_.Groups['file'].Value } | Sort-Object -Unique
Write-Host ('files=' + $files.Count)
Write-Host 'codes='
$matches | Group-Object { $_.Groups['code'].Value } | Sort-Object Count -Descending | ForEach-Object {
    Write-Host ($_.Name + ' ' + $_.Count)
}
Write-Host 'top20='
$matches | Group-Object { $_.Groups['file'].Value } | Sort-Object Count -Descending | Select-Object -First 20 | ForEach-Object {
    Write-Host ($_.Name + ' ' + $_.Count)
}
Write-Host 'dirs='
$matches | ForEach-Object { $_.Groups['file'].Value } | ForEach-Object { (Split-Path $_ -Parent) } | Group-Object | Sort-Object Count -Descending | ForEach-Object {
    Write-Host ($_.Name + ' ' + $_.Count)
}
Write-Host 'sample='
$matches | Select-Object -First 8 | ForEach-Object { Write-Host $_.Value }
