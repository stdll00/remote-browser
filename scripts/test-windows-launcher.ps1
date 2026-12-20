# Check the real Windows ACL, secrets and launcher flow without a Linux VM on the runner.
$ErrorActionPreference = "Stop"
$testDir = Join-Path $env:RUNNER_TEMP ([Guid]::NewGuid().ToString())
New-Item -Path $testDir -ItemType Directory | Out-Null
Copy-Item deploy/start-bundle.ps1 "$testDir/start.ps1"
Set-Content "$testDir/PLATFORM" "linux/arm64"
function docker {
    $global:LASTEXITCODE = 0
    switch ($args -join " ") {
        "version --format {{.Server.Os}}/{{.Server.Arch}}" { return "linux/amd64" }
        "image load --input images.tar" { return }
        "compose -f compose.yml up --detach --no-build --pull never --wait --wait-timeout 180" { return }
        "compose -f compose.yml port gateway 3000" { return "127.0.0.1:8080" }
        "compose -f compose.yml -f compose.nvidia.yml up --detach --no-build --pull never --wait --wait-timeout 180" { return }
        "compose -f compose.yml -f compose.nvidia.yml port gateway 3000" { return "127.0.0.1:8080" }
        "compose -f compose.yml -f compose.nvidia.yml logs --no-log-prefix --tail=20 gateway" { return 'Host WebGPU {"status":"unavailable"}' }
        default { throw "Unexpected Docker command" }
    }
}
try {
    & "$testDir/start.ps1" 6>$null
    throw "Wrong CPU accepted"
} catch {
    if ($_.Exception.Message -notmatch "needs a linux/arm64 engine") { throw }
}
if (Test-Path "$testDir/.env") { throw "Created credentials for wrong architecture" }
Set-Content "$testDir/PLATFORM" "linux/amd64"
& "$testDir/start.ps1" 6>$null
$credentials = Get-Content "$testDir/.env"
$keys = @($credentials | Where-Object { $_ -match '^MIRROR_[A-Z_]+=[a-f0-9]{64}$' } | ForEach-Object { $_.Split('=')[1] } | Sort-Object -Unique)
if ($keys.Count -ne 3) { throw "Expected three independent secrets" }
$acl = Get-Acl -LiteralPath "$testDir/.env"
if (-not $acl.AreAccessRulesProtected -or $acl.Access.Count -ne 1) { throw "Unprotected .env" }
& "$testDir/start.ps1" 6>$null
if (Compare-Object $credentials (Get-Content "$testDir/.env")) { throw "Credentials changed on restart" }
$report = & "$testDir/start.ps1" -Nvidia 6>$null
if ("$report" -notmatch "Host WebGPU") { throw "Missing host WebGPU report" }
