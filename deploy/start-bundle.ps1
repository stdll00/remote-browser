#Requires -Version 5.1
# Run from a private folder on NTFS with Docker Desktop in Linux container mode.
param([switch]$Nvidia)
$ErrorActionPreference = "Stop"
function New-HostSecret {
    $bytes = New-Object byte[] 32
    $generator = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $generator.GetBytes($bytes) } finally { $generator.Dispose() }
    return [BitConverter]::ToString($bytes).Replace("-", "").ToLowerInvariant()
}

Push-Location -LiteralPath $PSScriptRoot
try {
    $platform = (Get-Content -LiteralPath ./PLATFORM -Raw).Trim()
    $engine = docker version --format '{{.Server.Os}}/{{.Server.Arch}}'
    if ($LASTEXITCODE -ne 0 -or $engine -ne $platform) {
        throw "This archive needs a $platform engine. Check Docker Desktop and your Docker context."
    }
    docker image load --input images.tar
    if ($LASTEXITCODE -ne 0) { throw "Image import failed." }

    if (-not (Test-Path -LiteralPath .env)) {
        $password = New-HostSecret
        $settings = @(
            "MIRROR_ACCESS_PASSWORD=$password"
            "MIRROR_ACCESS_SECRET=$(New-HostSecret)"
            "MIRROR_AUTH_SECRET=$(New-HostSecret)"
            "REMOTE_BROWSER_PORT=8080"
        )
        $identity = [Security.Principal.WindowsIdentity]::GetCurrent().User
        $permissions = New-Object Security.AccessControl.FileSecurity
        $permissions.SetOwner($identity)
        $permissions.SetAccessRuleProtection($true, $false)
        $permissions.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($identity, "FullControl", "Allow"))
        $credentials = New-Item -Path .env -ItemType File
        Set-Acl -LiteralPath $credentials.FullName -AclObject $permissions
        Set-Content -LiteralPath $credentials.FullName -Value $settings -Encoding ASCII
        Write-Host "Password: $password"
        Write-Host "Keep the generated .env file private."
    }

    $composeFiles = @("-f", "compose.yml")
    if ($Nvidia) { $composeFiles += @("-f", "compose.nvidia.yml") }
    docker compose @composeFiles up --detach --no-build --pull never --wait --wait-timeout 180
    if ($LASTEXITCODE -ne 0) { throw "Host startup failed. Check docker compose ps." }
    if ($Nvidia) {
        docker compose @composeFiles logs --no-log-prefix --tail=20 gateway | Select-String "Host WebGPU"
    }
    $endpoint = docker compose @composeFiles port gateway 3000
    if ($LASTEXITCODE -ne 0 -or $endpoint -notmatch '^127\.0\.0\.1:(\d+)$') {
        throw "Could not confirm a loopback gateway."
    }
    Write-Host "Open http://localhost:$($Matches[1])"
} finally {
    Pop-Location
}
