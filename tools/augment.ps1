$ErrorActionPreference = "Stop"

# 1. JSONを水増し
D:\usr\venv\playwright\Scripts\python.exe tools\augment_drawings.py --input public\drawings --output drawings_augmented --variants 5
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 2. dev サーバーが未起動なら自動起動して AI用画像を生成
$port = 5173
$serverProc = $null
$alreadyRunning = $false
try {
    $c = New-Object Net.Sockets.TcpClient('127.0.0.1', $port)
    $c.Close()
    $alreadyRunning = $true
} catch {
    $alreadyRunning = $false
}

if (-not $alreadyRunning) {
    Write-Host "Starting Vite dev server on port $port..."
    $serverProc = Start-Process -FilePath "node.exe" -ArgumentList "node_modules\vite\bin\vite.js","--host","127.0.0.1","--port","$port","--strictPort" -PassThru -WindowStyle Hidden
    $ready = $false
    for ($i = 0; $i -lt 50; $i++) {
        try {
            $c = New-Object Net.Sockets.TcpClient('127.0.0.1', $port)
            $c.Close()
            $ready = $true
            break
        } catch {
            Start-Sleep -Milliseconds 300
        }
    }
    if (-not $ready) {
        if ($serverProc -ne $null) { Stop-Process -Id $serverProc.Id -Force -ErrorAction SilentlyContinue }
        throw "Vite dev server failed to start on port $port."
    }
}

try {
    D:\usr\venv\playwright\Scripts\python.exe tools\generate_dataset.py --url "http://127.0.0.1:$port/plane/" --input drawings_augmented --output dataset_ai_aug --ai-view
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} finally {
    if ($serverProc -ne $null) {
        Stop-Process -Id $serverProc.Id -Force -ErrorAction SilentlyContinue
    }
}

# 3. Colab へ送る用に UTF-8 でアーカイブ（文字化け防止）
tar -czf dataset_ai_aug.tar.gz dataset_ai_aug
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
