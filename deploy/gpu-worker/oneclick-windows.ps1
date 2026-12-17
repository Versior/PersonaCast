param(
    [ValidateSet("auto", "docker", "conda")]
    [string]$Mode = "auto",

    [ValidateSet("musetalk", "wav2lip")]
    [string]$Model = "musetalk",

    [string]$AvatarId = "avator_1",

    [ValidateRange(1, 65535)]
    [int]$Port = 8010,

    [string]$WorkDir = "",

    [switch]$SkipInstall
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = "Stop"

try {
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    $OutputEncoding = $utf8NoBom
    [Console]::OutputEncoding = $utf8NoBom
}
catch {
    # 某些非交互宿主不允许修改控制台编码，不影响部署流程。
}

function Write-InfoMessage {
    param([Parameter(Mandatory = $true)][string]$Message)
    Write-Host "[信息] $Message" -ForegroundColor Cyan
}

function Write-WarnMessage {
    param([Parameter(Mandatory = $true)][string]$Message)
    Write-Host "[警告] $Message" -ForegroundColor Yellow
}

function Write-ErrorMessage {
    param([Parameter(Mandatory = $true)][string]$Message)
    Write-Host "[错误] $Message" -ForegroundColor Red
}

function Test-NativeCommand {
    param(
        [Parameter(Mandatory = $true)][string]$FilePath,
        [Parameter(Mandatory = $true)][string[]]$Arguments
    )

    $previousPreference = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        & $FilePath @Arguments *> $null
        return ($LASTEXITCODE -eq 0)
    }
    catch {
        return $false
    }
    finally {
        $ErrorActionPreference = $previousPreference
    }
}

function Resolve-PowerShellPath {
    param([Parameter(Mandatory = $true)][string]$Path)

    return $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Path)
}

function Resolve-PythonExecutable {
    if (-not [string]::IsNullOrWhiteSpace($env:CONDA_PREFIX)) {
        $activePython = Join-Path $env:CONDA_PREFIX "python.exe"
        if (Test-Path -LiteralPath $activePython -PathType Leaf) {
            return (Resolve-Path -LiteralPath $activePython).ProviderPath
        }
    }

    $pythonCommand = Get-Command python -ErrorAction SilentlyContinue
    if ($null -ne $pythonCommand) {
        if (Test-NativeCommand -FilePath $pythonCommand.Source -Arguments @("--version")) {
            return $pythonCommand.Source
        }
    }

    $condaCommand = Get-Command conda -ErrorAction SilentlyContinue
    if ($null -ne $condaCommand) {
        $previousPreference = $ErrorActionPreference
        $condaBaseOutput = @()
        $condaExitCode = 1
        $ErrorActionPreference = "Continue"
        try {
            $condaBaseOutput = & $condaCommand.Source info --base 2>$null
            $condaExitCode = $LASTEXITCODE
        }
        finally {
            $ErrorActionPreference = $previousPreference
        }

        if ($condaExitCode -eq 0) {
            $condaBase = @(
                $condaBaseOutput |
                    Where-Object { -not [string]::IsNullOrWhiteSpace($_) } |
                    Select-Object -First 1
            )
            if ($condaBase.Count -gt 0) {
                $candidate = Join-Path ([string]$condaBase[0]).Trim() "python.exe"
                if (Test-Path -LiteralPath $candidate -PathType Leaf) {
                    return (Resolve-Path -LiteralPath $candidate).ProviderPath
                }
            }
        }
    }

    return $null
}

function Get-LanIPv4Addresses {
    $addresses = @()
    try {
        $addresses = @(
            Get-NetIPAddress -AddressFamily IPv4 -ErrorAction Stop |
                Where-Object {
                    $_.IPAddress -notlike "127.*" -and
                    $_.IPAddress -notlike "169.254.*" -and
                    $_.AddressState -eq "Preferred"
                } |
                Select-Object -ExpandProperty IPAddress -Unique
        )
    }
    catch {
        try {
            $hostEntry = [System.Net.Dns]::GetHostEntry([System.Net.Dns]::GetHostName())
            $addresses = @(
                $hostEntry.AddressList |
                    Where-Object {
                        $_.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork -and
                        $_.IPAddressToString -notlike "127.*" -and
                        $_.IPAddressToString -notlike "169.254.*"
                    } |
                    ForEach-Object { $_.IPAddressToString } |
                    Select-Object -Unique
            )
        }
        catch {
            $addresses = @()
        }
    }

    return $addresses
}

function Write-ConnectionUrls {
    param([Parameter(Mandatory = $true)][int]$ListenPort)

    Write-InfoMessage ("同一台电脑的 PersonaCast 服务地址：http://127.0.0.1:{0}" -f $ListenPort)
    $lanAddresses = @(Get-LanIPv4Addresses)
    if ($lanAddresses.Count -eq 0) {
        Write-WarnMessage "未检测到可用局域网 IPv4，请运行 ipconfig 查看实际网卡地址。"
        return
    }

    foreach ($address in $lanAddresses) {
        Write-InfoMessage ("另一台 Mac / Windows 的 PersonaCast 服务地址：http://{0}:{1}" -f $address, $ListenPort)
    }
    Write-WarnMessage ("从另一台电脑连接时，请在 Windows 防火墙中放行专用网络的 TCP {0}；WebRTC 媒体还需允许 UDP/ICE 或配置 TURN。" -f $ListenPort)
}

function Start-DockerMode {
    param(
        [Parameter(Mandatory = $true)][string]$ScriptDirectory,
        [Parameter(Mandatory = $true)][string]$ComposePath,
        [Parameter(Mandatory = $true)][string]$DockerExecutable,
        [Parameter(Mandatory = $true)][string]$AvatarName,
        [Parameter(Mandatory = $true)][string]$ModelName,
        [Parameter(Mandatory = $true)][int]$ListenPort
    )

    $avatarRoot = Join-Path $ScriptDirectory "avatars"
    $modelsRoot = Join-Path $ScriptDirectory "models"
    New-Item -ItemType Directory -Force -Path $avatarRoot, $modelsRoot | Out-Null

    $avatarPath = Join-Path $avatarRoot $AvatarName
    if (-not (Test-Path -LiteralPath $avatarPath -PathType Container)) {
        Write-WarnMessage "未找到头像目录：$avatarPath"
        Write-WarnMessage "请在 WSL2 中运行 prepare-videos.sh 生成头像，或把预生成的头像文件夹放到 $avatarRoot\$AvatarName。"
    }

    $env:LIVETALKING_MODEL = $ModelName
    $env:LIVETALKING_AVATAR_ID = $AvatarName
    $env:LIVETALKING_PORT = [string]$ListenPort

    Write-InfoMessage "启动 Docker Compose 服务..."
    Push-Location -LiteralPath $ScriptDirectory
    try {
        & $DockerExecutable compose -f $ComposePath up -d
        if ($LASTEXITCODE -ne 0) {
            throw "docker compose up 失败，退出码 $LASTEXITCODE。请检查 Docker Desktop、WSL2 GPU 集成和镜像拉取。"
        }

        Write-InfoMessage "容器状态："
        & $DockerExecutable compose -f $ComposePath ps
        if ($LASTEXITCODE -ne 0) {
            Write-WarnMessage "无法读取容器状态，可手动执行 docker compose ps 检查。"
        }
    }
    finally {
        Pop-Location
    }

    Write-InfoMessage ("查看日志：docker compose -f `"{0}`" logs -f livetalking" -f $ComposePath)
    Write-InfoMessage "Compose 已配置健康检查；首次模型预热可能需要 1–3 分钟。"
    Write-ConnectionUrls -ListenPort $ListenPort
}

function Start-CondaMode {
    param(
        [Parameter(Mandatory = $true)][string]$ScriptDirectory,
        [Parameter(Mandatory = $true)][string]$WorkspaceDirectory,
        [Parameter(Mandatory = $true)][string]$PythonExecutable,
        [Parameter(Mandatory = $true)][string]$GitExecutable,
        [Parameter(Mandatory = $true)][string]$AvatarName,
        [Parameter(Mandatory = $true)][string]$ModelName,
        [Parameter(Mandatory = $true)][int]$ListenPort,
        [Parameter(Mandatory = $true)][bool]$SkipDependencyInstall
    )

    if ([string]::IsNullOrWhiteSpace($env:HF_ENDPOINT)) {
        $env:HF_ENDPOINT = "https://hf-mirror.com"
    }
    if ([string]::IsNullOrWhiteSpace($env:PIP_INDEX_URL)) {
        $env:PIP_INDEX_URL = "https://pypi.tuna.tsinghua.edu.cn/simple"
    }
    if ([string]::IsNullOrWhiteSpace($env:PIP_TRUSTED_HOST)) {
        $env:PIP_TRUSTED_HOST = "pypi.tuna.tsinghua.edu.cn"
    }

    $liveTalkingDir = Join-Path $WorkspaceDirectory "LiveTalking"
    if (-not [string]::IsNullOrWhiteSpace($env:LIVETALKING_DIR)) {
        $liveTalkingDir = Resolve-PowerShellPath $env:LIVETALKING_DIR
    }

    if (-not (Test-Path -LiteralPath (Join-Path $liveTalkingDir "app.py") -PathType Leaf)) {
        if (Test-Path -LiteralPath $liveTalkingDir) {
            if (-not (Test-Path -LiteralPath $liveTalkingDir -PathType Container)) {
                throw "LIVETALKING_DIR 已存在但不是目录：$liveTalkingDir"
            }
            $existingEntries = @(Get-ChildItem -LiteralPath $liveTalkingDir -Force | Select-Object -First 1)
            if ($existingEntries.Count -gt 0) {
                throw "目录已存在但不是 LiveTalking 克隆：$liveTalkingDir。为避免覆盖现有文件，请清空该目录或设置新的 LIVETALKING_DIR。"
            }
        }
        else {
            $parentDirectory = Split-Path -Parent $liveTalkingDir
            if (-not [string]::IsNullOrWhiteSpace($parentDirectory)) {
                New-Item -ItemType Directory -Force -Path $parentDirectory | Out-Null
            }
        }

        Write-InfoMessage "克隆 LiveTalking 到 $liveTalkingDir..."
        & $GitExecutable clone --depth 1 "https://github.com/lipku/LiveTalking.git" $liveTalkingDir
        if ($LASTEXITCODE -ne 0) {
            throw "克隆 LiveTalking 失败。请检查 Git 与 GitHub 网络连接后重试。"
        }
    }
    else {
        Write-InfoMessage "复用已有 LiveTalking：$liveTalkingDir"
    }

    $liveTalkingDir = (Resolve-Path -LiteralPath $liveTalkingDir).ProviderPath

    if ($SkipDependencyInstall) {
        Write-InfoMessage "已指定 -SkipInstall，跳过 requirements.txt 安装。"
    }
    else {
        $requirementsPath = Join-Path $liveTalkingDir "requirements.txt"
        if (-not (Test-Path -LiteralPath $requirementsPath -PathType Leaf)) {
            throw "未找到依赖清单：$requirementsPath"
        }
        Write-InfoMessage "安装 LiveTalking Python 依赖..."
        & $PythonExecutable -m pip install -r $requirementsPath
        if ($LASTEXITCODE -ne 0) {
            throw "Python 依赖安装失败，退出码 $LASTEXITCODE。请检查镜像源、网络和 CUDA 版 PyTorch。"
        }
    }

    $avatarDir = Join-Path $ScriptDirectory "avatars"
    New-Item -ItemType Directory -Force -Path $avatarDir | Out-Null
    $dataDir = Join-Path $liveTalkingDir "data"
    $liveAvatarDir = Join-Path $dataDir "avatars"

    if (Test-Path -LiteralPath $liveAvatarDir) {
        if (-not (Test-Path -LiteralPath $liveAvatarDir -PathType Container)) {
            throw "LiveTalking 的 data\avatars 已存在但不是目录：$liveAvatarDir"
        }
        Write-InfoMessage "复用已有 LiveTalking 头像目录：$liveAvatarDir"
    }
    else {
        New-Item -ItemType Directory -Force -Path $dataDir | Out-Null
        try {
            New-Item -ItemType Junction -Path $liveAvatarDir -Target $avatarDir -ErrorAction Stop | Out-Null
            Write-InfoMessage "已建立头像目录链接：$liveAvatarDir -> $avatarDir"
        }
        catch {
            throw "无法创建 data\avatars 到 $avatarDir 的目录链接。请启用 Windows 开发者模式或使用管理员 PowerShell，也可以手动准备 $liveAvatarDir。原始错误：$($_.Exception.Message)"
        }
    }

    $scriptAvatarPath = Join-Path $avatarDir $AvatarName
    $liveAvatarPath = Join-Path $liveAvatarDir $AvatarName
    if (-not (Test-Path -LiteralPath $liveAvatarPath) -and
        (Test-Path -LiteralPath $scriptAvatarPath -PathType Container)) {
        try {
            New-Item -ItemType Junction -Path $liveAvatarPath -Target $scriptAvatarPath -ErrorAction Stop | Out-Null
            Write-InfoMessage "已建立头像目录链接：$liveAvatarPath -> $scriptAvatarPath"
        }
        catch {
            throw "无法把 $scriptAvatarPath 链接到 LiveTalking 的 $liveAvatarPath。请手动复制头像目录或修复 data\avatars 目录链接。原始错误：$($_.Exception.Message)"
        }
    }

    if (-not (Test-Path -LiteralPath $scriptAvatarPath -PathType Container) -and
        -not (Test-Path -LiteralPath $liveAvatarPath -PathType Container)) {
        Write-WarnMessage "未找到头像目录：$scriptAvatarPath"
        Write-WarnMessage "请先在 WSL2 运行 prepare-videos.sh，或把预生成头像放到 $avatarDir\$AvatarName。"
    }

    $configCandidates = @(
        (Join-Path $avatarDir "custom_video.json"),
        (Join-Path $avatarDir "action_config.json"),
        (Join-Path $liveAvatarDir "custom_video.json"),
        (Join-Path $liveAvatarDir "action_config.json")
    )
    $customConfig = $null
    foreach ($candidate in $configCandidates) {
        if (Test-Path -LiteralPath $candidate -PathType Leaf) {
            $customConfig = (Resolve-Path -LiteralPath $candidate).ProviderPath
            break
        }
    }

    if ($null -ne $customConfig) {
        Write-InfoMessage "检测到动作配置：$customConfig"
    }
    else {
        Write-WarnMessage "未找到 avatars\custom_video.json 或 action_config.json；LiveTalking 将只使用默认动作。"
    }

    $customConfigFlag = "--customvideo_config"
    foreach ($sourceName in @("config.py", "app.py")) {
        $sourcePath = Join-Path $liveTalkingDir $sourceName
        if (-not (Test-Path -LiteralPath $sourcePath -PathType Leaf)) {
            continue
        }
        $sourceText = Get-Content -LiteralPath $sourcePath -Raw -Encoding UTF8
        if ($null -eq $sourceText) {
            continue
        }
        if ($sourceText.Contains("--customvideo_config")) {
            $customConfigFlag = "--customvideo_config"
            break
        }
        if ($sourceText.Contains("--customopt")) {
            $customConfigFlag = "--customopt"
            break
        }
    }

    $appArguments = @(
        "app.py",
        "--transport", "webrtc",
        "--model", $ModelName,
        "--avatar_id", $AvatarName,
        "--listenport", [string]$ListenPort
    )
    if ($null -ne $customConfig) {
        $appArguments += @($customConfigFlag, $customConfig)
    }

    Write-ConnectionUrls -ListenPort $ListenPort
    Write-InfoMessage ("启动 LiveTalking：{0} {1}" -f $PythonExecutable, ($appArguments -join " "))

    $appExitCode = 0
    Push-Location -LiteralPath $liveTalkingDir
    try {
        & $PythonExecutable @appArguments
        $appExitCode = $LASTEXITCODE
    }
    finally {
        Pop-Location
    }

    if ($appExitCode -ne 0) {
        throw "LiveTalking 已退出，退出码 $appExitCode。请查看上方日志。"
    }
}

try {
    if ([string]::IsNullOrWhiteSpace($PSScriptRoot)) {
        throw "无法确定脚本所在目录。请通过 -File 参数运行本脚本。"
    }

    $scriptDir = (Resolve-Path -LiteralPath $PSScriptRoot).ProviderPath
    if ([string]::IsNullOrWhiteSpace($AvatarId) -or
        $AvatarId -match "[\\/]" -or
        $AvatarId -eq "." -or
        $AvatarId -eq "..") {
        throw "AvatarId 必须是非空目录名，且不能包含斜杠：$AvatarId"
    }

    if ([string]::IsNullOrWhiteSpace($WorkDir)) {
        $WorkDir = $scriptDir
    }
    $workDirPath = Resolve-PowerShellPath $WorkDir
    if (-not (Test-Path -LiteralPath $workDirPath -PathType Container)) {
        New-Item -ItemType Directory -Force -Path $workDirPath | Out-Null
    }
    $workDirPath = (Resolve-Path -LiteralPath $workDirPath).ProviderPath

    Write-InfoMessage "脚本目录：$scriptDir"
    Write-InfoMessage "工作目录：$workDirPath"

    $nvidiaSmi = Get-Command nvidia-smi -ErrorAction SilentlyContinue
    if ($null -eq $nvidiaSmi) {
        throw "未找到 nvidia-smi。请安装 NVIDIA 显卡驱动，或在带 NVIDIA RTX 显卡的 Windows 主机上运行。"
    }

    $previousPreference = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        $gpuOutput = & $nvidiaSmi.Source --query-gpu=name,memory.total --format=csv,noheader,nounits 2>$null
        $gpuExitCode = $LASTEXITCODE
    }
    finally {
        $ErrorActionPreference = $previousPreference
    }
    if ($gpuExitCode -ne 0) {
        throw "nvidia-smi 无法读取 GPU 信息，退出码 $gpuExitCode。"
    }

    $gpuLines = @(
        $gpuOutput |
            Where-Object { -not [string]::IsNullOrWhiteSpace($_) } |
            Select-Object -First 1
    )
    if ($gpuLines.Count -eq 0) {
        throw "nvidia-smi 未返回 GPU 名称与显存。"
    }

    $gpuParts = ([string]$gpuLines[0]) -split ",", 2
    if ($gpuParts.Count -lt 2) {
        throw "无法解析 nvidia-smi 输出：$($gpuLines[0])"
    }

    $vramMib = 0.0
    $parsedVram = [double]::TryParse(
        $gpuParts[1].Trim(),
        [System.Globalization.NumberStyles]::Float,
        [System.Globalization.CultureInfo]::InvariantCulture,
        [ref]$vramMib
    )
    if (-not $parsedVram) {
        throw "无法解析 GPU 显存：$($gpuParts[1])"
    }

    $vramGb = [math]::Round($vramMib / 1024.0, 1)
    Write-InfoMessage ("检测到 GPU：{0}，显存约 {1} GB" -f ([string]$gpuParts[0]).Trim(), $vramGb)
    if ($Model -eq "musetalk" -and $vramMib -lt 10240) {
        Write-WarnMessage "当前显存低于 10 GB，运行 MuseTalk 可能显存不足；建议改用 -Model wav2lip。"
    }

    $dockerCommand = Get-Command docker -ErrorAction SilentlyContinue
    $dockerComposeReady = $false
    $dockerDaemonReady = $false
    if ($null -ne $dockerCommand) {
        $dockerComposeReady = Test-NativeCommand -FilePath $dockerCommand.Source -Arguments @("compose", "version")
        if ($dockerComposeReady) {
            $dockerDaemonReady = Test-NativeCommand -FilePath $dockerCommand.Source -Arguments @("info")
        }
    }

    $gitCommand = Get-Command git -ErrorAction SilentlyContinue
    $condaCommand = Get-Command conda -ErrorAction SilentlyContinue
    $pythonExecutable = Resolve-PythonExecutable
    $composeFile = Join-Path $scriptDir "docker-compose.livetalking.yml"
    $composeFileExists = Test-Path -LiteralPath $composeFile -PathType Leaf

    $dockerComposeStatus = if ($dockerComposeReady) { "可用" } else { "不可用" }
    $dockerDaemonStatus = if ($dockerDaemonReady) { "运行中" } else { "不可用" }
    $pythonStatus = if ($null -ne $pythonExecutable) { "可用" } else { "不可用" }
    $condaStatus = if ($null -ne $condaCommand) { "可用" } else { "不可用" }
    $gitStatus = if ($null -ne $gitCommand) { "可用" } else { "不可用" }
    Write-InfoMessage "环境检测：Docker Compose=$dockerComposeStatus，Docker daemon=$dockerDaemonStatus，Python=$pythonStatus，Conda=$condaStatus，Git=$gitStatus"

    $effectiveMode = $Mode
    if ($Mode -eq "auto") {
        if ($dockerComposeReady -and $dockerDaemonReady -and $composeFileExists) {
            $effectiveMode = "docker"
        }
        elseif ($null -ne $pythonExecutable -and $null -ne $gitCommand) {
            $effectiveMode = "conda"
        }
        else {
            throw "未找到可用的部署环境。请安装 Docker Desktop + WSL2，或安装 Miniconda/Python + Git 后重试。"
        }
    }

    if ($effectiveMode -eq "docker") {
        if ($null -eq $dockerCommand -or -not $dockerComposeReady) {
            throw "Docker 模式不可用。请安装 Docker Desktop 并确保 docker compose version 可执行。"
        }
        if (-not $dockerDaemonReady) {
            throw "Docker daemon 未运行。请启动 Docker Desktop，并确认 WSL2 backend 与 GPU 集成已开启。"
        }
        if (-not $composeFileExists) {
            throw "未找到 Compose 文件：$composeFile"
        }

        Write-InfoMessage "部署模式：docker"
        Start-DockerMode `
            -ScriptDirectory $scriptDir `
            -ComposePath $composeFile `
            -DockerExecutable $dockerCommand.Source `
            -AvatarName $AvatarId `
            -ModelName $Model `
            -ListenPort $Port
    }
    else {
        if ($null -eq $pythonExecutable) {
            throw "Conda/Python 模式不可用。请安装 Miniconda 或 Python，并确保 python --version 可执行。"
        }
        if ($null -eq $gitCommand) {
            throw "Conda/Python 模式需要 Git。请安装 Git for Windows 后重试。"
        }

        Write-InfoMessage "部署模式：conda"
        Start-CondaMode `
            -ScriptDirectory $scriptDir `
            -WorkspaceDirectory $workDirPath `
            -PythonExecutable $pythonExecutable `
            -GitExecutable $gitCommand.Source `
            -AvatarName $AvatarId `
            -ModelName $Model `
            -ListenPort $Port `
            -SkipDependencyInstall ([bool]$SkipInstall)
    }
}
catch {
    Write-ErrorMessage $_.Exception.Message
    exit 1
}
