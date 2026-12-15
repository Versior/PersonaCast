# PersonaCast 本地模型目录

PersonaCast 默认使用零权重形象，不下载模型也能开播。这里的五个目录只用于可选神经驱动；后端不会在运行时联网下载、补全或修改权重。

## 目录解析顺序

1. 环境变量 `PERSONACAST_MODELS_DIR`。
2. 开发态仓库根目录下的 `models/`。
3. 打包态用户数据目录下的 `models/`：
   - macOS：`~/Library/Application Support/PersonaCast/models/`
   - Windows：`%APPDATA%\PersonaCast\models\`

每个驱动目录名必须与 `RealDriver` 完全一致，且目录中的 `manifest.json` 必须声明同一个驱动名。

```text
models/
├── musetalk-mlx/
│   ├── manifest.json
│   ├── model.safetensors
│   ├── config.json
│   └── preprocessor_config.json
├── onnx-coreml/
│   ├── manifest.json
│   ├── model.onnx
│   ├── model.onnx.data
│   ├── config.json
│   └── preprocessor_config.json
├── musetalk-cuda/
│   ├── manifest.json
│   ├── model.onnx
│   ├── model.onnx.data
│   ├── metadata.json
│   └── preprocessor_config.json
├── ditto-cuda/
│   ├── manifest.json
│   ├── model.onnx
│   ├── model.onnx.data
│   ├── config.json
│   └── preprocessor_config.json
└── onnx-directml/
    ├── manifest.json
    ├── model.onnx
    ├── model.onnx.data
    ├── metadata.json
    └── preprocessor_config.json
```

`manifest.json` 的核心字段固定如下：

```json
{
  "schema_version": 1,
  "driver": "musetalk-mlx",
  "display_name": "MuseTalk 1.5 (MLX)",
  "entry": "model.safetensors",
  "files": ["model.safetensors", "config.json", "preprocessor_config.json"]
}
```

- `schema_version` 必须为 `1`。
- `driver` 必须等于目录名，且不能是 `realtime-video-canvas`。
- `entry` 必须出现在 `files` 中。
- `files` 中的相对路径不能包含 `..`，实际文件必须存在且大小大于 `0`。
- 任一条件不满足时，硬件探测会将对应驱动标记为不可用。

清单还带有 `metadata`，记录上游来源、转换方式、硬件门槛与参考文件大小。运行时不依赖这些附加信息，它们用于离线部署与人工核验。

## 五套驱动

| 目录 | 上游模型 | 平台与加速器 | 建议硬件 | 参考占用 |
| :--- | :--- | :--- | :--- | :--- |
| `musetalk-mlx` | MuseTalk 1.5 | macOS arm64 / MLX | 16GB 统一内存起，32GB 更稳 | 约 4.32GB |
| `onnx-coreml` | Ultralight Digital Human 转 CoreML ONNX | macOS arm64 / CoreMLExecutionProvider | 16GB 统一内存起 | 约 1.85GB |
| `musetalk-cuda` | MuseTalk 1.5 转 CUDA ONNX | Windows x64 / CUDAExecutionProvider | 6GB 显存起，8GB 更稳 | 约 4.96GB |
| `ditto-cuda` | Ditto TalkingHead 转 CUDA ONNX | Windows x64 / CUDAExecutionProvider | 8GB 显存起，12GB 更稳 | 约 5.96GB |
| `onnx-directml` | Ultralight Digital Human 转 DirectML ONNX | Windows x64 / DmlExecutionProvider | 4GB 显存，或 16GB 系统内存 | 约 478MB |

上游入口：

- MuseTalk：<https://github.com/TMElyralab/MuseTalk>
- Ultralight Digital Human：<https://github.com/anliyuan/Ultralight-Digital-Human>
- Ditto TalkingHead：<https://github.com/antgroup/ditto-talkinghead>

清单中的 Hugging Face 与 ModelScope 地址指向公开上游或发布方仓库。平台专用 ONNX/MLX 文件通常是本地转换产物，不等同于上游原始 PyTorch checkpoint。生产部署应固定上游 revision，并保存自己的校验清单。

## 离线镜像

PersonaCast Sidecar 不负责下载权重。可以先用 Hugging Face CLI、ModelScope SDK、`hf-mirror.com` 或内部对象存储，在另一台机器准备好文件，再复制到目标目录。

可选环境变量：

```dotenv
MODEL_MIRROR=
HF_ENDPOINT=
MODELSCOPE_ENDPOINT=
```

示例：

```bash
export HF_ENDPOINT="https://hf-mirror.com"
huggingface-cli download TMElyralab/MuseTalk --local-dir ./upstream-musetalk
```

完成格式转换后，只把清单声明的文件放入对应驱动目录。不要放入无关 checkpoint、训练日志或缓存目录。

## 校验与安全

放置文件后逐个核对大小和 SHA-256。macOS：

```bash
shasum -a 256 model.safetensors config.json preprocessor_config.json
```

Windows PowerShell：

```powershell
Get-FileHash .\model.onnx -Algorithm SHA256
Get-FileHash .\model.onnx.data -Algorithm SHA256
```

把结果与内部镜像发布记录或上游官方校验值对比。清单里的文件大小是转换包的参考值，不是安全校验值；不要仅凭目录存在就认定权重可信。

额外约束：

- 不执行模型目录中的脚本、Pickle 或自定义加载代码。
- 只接受 ONNX、SafeTensors 与 JSON 配置等文档声明的格式。
- 不把权重提交到 Git，也不把权重、缓存或 `node_modules` 打进 Electron 安装包。
- 上游许可与商用条款以各发布方仓库为准。分发转换包前，应由发布负责人单独确认许可。
- 驱动初始化连续失败两次时，PersonaCast 会回退到 `realtime-video-canvas`，不会阻塞直播。

## 故障定位

- `models_detected[driver]=false`：先检查目录名、`driver`、`entry`、`files` 和文件大小。
- CoreML 不可用：确认 macOS arm64、ONNX Runtime 包含 `CoreMLExecutionProvider`，并检查系统版本。
- CUDA 不可用：确认 NVIDIA 驱动、`nvidia-smi` 与 ONNX Runtime 的 CUDA provider。
- DirectML 不可用：确认安装了 DirectML 版 ONNX Runtime，且没有与 `onnxruntime-gpu` 混装。
- MLX 不可用：确认 macOS 13.5 及以上，并通过 CI/官方 wheel 环境安装 `mlx`。
