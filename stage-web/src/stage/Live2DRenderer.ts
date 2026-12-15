import { mediaUrl } from '@/lib/api';
import type { AvatarFrame, AvatarRenderer } from './AvatarCanvas';
import { ProceduralPuppet } from './ProceduralPuppet';

const LAYER_ROLES = ['base', 'head', 'eyes', 'mouth'] as const;
type Role = (typeof LAYER_ROLES)[number];
type Layer = {
  role: Role;
  image: HTMLImageElement;
  x: number;
  y: number;
  width: number;
  height: number;
};

type Composition = {
  width: number;
  height: number;
  layers: Layer[];
};

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function positive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function coordinate(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export class Live2DRenderer implements AvatarRenderer {
  private readonly fallback: ProceduralPuppet;
  private readonly context: CanvasRenderingContext2D;
  private readonly abort = new AbortController();
  private composition: Composition | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    modelUrl: string | null,
    notice: (message: string) => void,
  ) {
    this.fallback = new ProceduralPuppet(canvas);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('无法创建 2D 形象画布。');
    this.context = context;
    if (modelUrl) {
      void this.loadModel(modelUrl).catch(() => {
        if (!this.abort.signal.aborted) {
          notice('Live2D 模型无法读取或只有 Cubism 图集。正在使用内置 2D 形象。');
        }
      });
    }
  }

  private async loadModel(modelUrl: string) {
    const url = new URL(mediaUrl(modelUrl), location.href);
    const response = await fetch(url, { signal: this.abort.signal });
    if (!response.ok) throw new Error('无法读取 model3.json。');
    const model = record(await response.json());
    const references = record(model?.FileReferences);
    // A model3 may include a precomposited preview or explicit 2D layers.
    // Never draw Textures as a portrait.
    const preview = record(references?.Preview);
    const layout = record(references?.Layers);
    const width = layout?.Width;
    const height = layout?.Height;
    if (
      layout &&
      positive(width) &&
      positive(height) &&
      Array.isArray(layout.Items) &&
      layout.Items.length > 0
    ) {
      const layers = await Promise.all(
        layout.Items.map(async (item: unknown): Promise<Layer> => {
          const layer = record(item);
          const role = LAYER_ROLES.find((candidate) => candidate === layer?.Role);
          if (
            !layer ||
            !role ||
            typeof layer.File !== 'string' ||
            !coordinate(layer.X) ||
            !coordinate(layer.Y) ||
            !positive(layer.Width) ||
            !positive(layer.Height)
          ) {
            throw new Error('model3 预览图层配置无效。');
          }
          const {
            File: file,
            X: x,
            Y: y,
            Width: layerWidth,
            Height: layerHeight,
          } = layer;
          return {
            role,
            image: await this.loadImage(file, url),
            x,
            y,
            width: layerWidth,
            height: layerHeight,
          };
        }),
      );
      if (!layers.some(({ role }) => role === 'base')) {
        throw new Error('model3 预览缺少底图。');
      }
      if (!this.abort.signal.aborted) this.composition = { width, height, layers };
    } else {
      const path =
        typeof references?.Preview === 'string'
          ? references.Preview
          : preview?.File;
      if (typeof path !== 'string') throw new Error('model3 没有预合成立绘。');
      const image = await this.loadImage(path, url);
      const { naturalWidth: width, naturalHeight: height } = image;
      if (!this.abort.signal.aborted) {
        this.composition = {
          width,
          height,
          layers: [{ role: 'base', image, x: 0, y: 0, width, height }],
        };
      }
    }
  }

  private async loadImage(path: string, modelUrl: URL) {
    const url = new URL(path, modelUrl);
    if (url.origin !== modelUrl.origin) throw new Error('预览图层必须与模型同源。');
    const image = new Image();
    image.src = url.href;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) {
      throw new Error('预览图层无法解码。');
    }
    return image;
  }

  draw(frame: AvatarFrame) {
    if (!this.composition) {
      this.fallback.draw(frame);
      return;
    }
    const { width, height, layers } = this.composition;
    const c = this.context;
    const scale = Math.min(
      (this.canvas.width * 0.86) / width,
      (this.canvas.height * 0.92) / height,
    );
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    c.save();
    c.translate(
      this.canvas.width / 2 + frame.yaw * 30,
      this.canvas.height - height * scale * 0.5,
    );
    c.rotate(frame.tilt * 0.5);
    c.scale(scale * (1 + frame.breath * 0.004), scale * (1 + frame.breath * 0.004));
    c.translate(-width / 2, -height / 2);
    for (const layer of layers) {
      const { role, image, x, y } = layer;
      c.save();
      c.translate(x + layer.width / 2, y + layer.height / 2);
      if (role === 'eyes') {
        c.scale(1, Math.max(0.06, 1 - frame.blink));
      }
      if (role === 'mouth') {
        c.scale(
          1 + frame.spread * 0.3 - frame.round * 0.2,
          0.65 + frame.mouth * 1.2,
        );
      }
      if (role === 'head') {
        c.rotate(frame.tilt * 0.35);
      }
      c.drawImage(
        image,
        -layer.width / 2,
        -layer.height / 2,
        layer.width,
        layer.height,
      );
      c.restore();
    }
    c.restore();
  }

  dispose() {
    this.abort.abort();
    this.composition = null;
    this.fallback.dispose();
  }
}
