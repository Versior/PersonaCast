import { mediaUrl } from '@/lib/api';
import type { AvatarFrame, AvatarRenderer } from './AvatarCanvas';
import { ProceduralPuppet } from './ProceduralPuppet';
import {
  drawPortraitMesh,
  portraitFalloff,
  portraitMeshRows,
  posePortraitMesh,
  PORTRAIT_MESH_COLS,
} from './RealtimeVideoCanvas';

const LAYER_ROLES = ['base', 'head', 'eyes', 'mouth'] as const;
const DEFAULT_LIVE2D_ILLUSTRATION = '/demo/anime-2d.webp';
const ILLUSTRATION_EYE_Y = 0.310;
const ILLUSTRATION_MOUTH_Y = 0.398;
const MESH_STRIDE = (PORTRAIT_MESH_COLS + 1) * 2;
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
  private fallback: ProceduralPuppet | null = null;
  private readonly context: CanvasRenderingContext2D;
  private readonly abort = new AbortController();
  private readonly images = new Set<HTMLImageElement>();
  private readonly expressionWeights = { happy: 0, sad: 0, angry: 0, surprised: 0 };
  private readonly smooth = { mouth: 0, blink: 0, spread: 0, round: 0, yaw: 0, tilt: 0, breath: 0 };
  private readonly notice: (message: string) => void;
  private readonly meshRows = portraitMeshRows(ILLUSTRATION_EYE_Y, ILLUSTRATION_MOUTH_Y);
  private readonly grid = new Float32Array(this.meshRows.length * MESH_STRIDE);
  private readonly mouthVertex = this.meshRows.indexOf(ILLUSTRATION_MOUTH_Y) * MESH_STRIDE + PORTRAIT_MESH_COLS;
  private composition: Composition | null = null;
  private illustration: HTMLImageElement | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    modelUrl: string | null,
    notice: (message: string) => void,
  ) {
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(canvas.width * pixelRatio);
    canvas.height = Math.round(canvas.height * pixelRatio);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('无法创建 2D 形象画布。');
    this.context = context;
    this.notice = notice;
    if (modelUrl) {
      void this.loadModel(modelUrl).catch(() => {
        if (!this.abort.signal.aborted) {
          this.releaseImages();
          notice('Live2D 模型无法读取或只有 Cubism 图集，正在使用内置插画。');
          void this.loadIllustration();
        }
      });
    } else {
      void this.loadIllustration();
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
    this.images.add(image);
    image.src = url.href;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) {
      throw new Error('预览图层无法解码。');
    }
    return image;
  }

  private async loadIllustration() {
    try {
      const image = await this.loadImage(DEFAULT_LIVE2D_ILLUSTRATION, new URL(location.href));
      if (this.abort.signal.aborted) return;
      this.illustration = image;
      this.composition = {
        width: image.naturalWidth,
        height: image.naturalHeight,
        layers: [{ role: 'base', image, x: 0, y: 0, width: image.naturalWidth, height: image.naturalHeight }],
      };
    } catch {
      if (this.abort.signal.aborted) return;
      this.fallback = new ProceduralPuppet(this.canvas);
      this.notice('内置 2D 插画无法解码，正在使用程序化形象。');
    }
  }

  draw(frame: AvatarFrame) {
    if (this.fallback) {
      this.fallback.draw(frame);
      return;
    }
    if (!this.composition) {
      this.context.clearRect(0, 0, this.canvas.width, this.canvas.height);
      return;
    }
    this.smoothFrame(frame);
    if (this.illustration) {
      this.drawIllustration(this.illustration);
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
      this.canvas.width / 2 + this.smooth.yaw * 30,
      this.canvas.height - height * scale * 0.5,
    );
    c.rotate(this.smooth.tilt * 0.45);
    c.scale(scale * (1 + this.smooth.breath * 0.003), scale * (1 + this.smooth.breath * 0.003));
    c.translate(-width / 2, -height / 2);
    for (const layer of layers) {
      const { role, image, x, y } = layer;
      c.save();
      c.translate(x + layer.width / 2, y + layer.height / 2);
      if (role === 'eyes') {
        c.scale(1, Math.max(0.08, 1 - this.smooth.blink * 0.92));
      }
      if (role === 'mouth') {
        c.scale(
          1 + this.smooth.spread * 0.16 - this.smooth.round * 0.12,
          0.78 + this.smooth.mouth * 0.65,
        );
      }
      if (role === 'head') {
        c.rotate(this.smooth.tilt * 0.3);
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
    this.illustration = null;
    this.fallback?.dispose();
    this.fallback = null;
    this.releaseImages();
  }

  private releaseImages() {
    for (const image of this.images) {
      image.onload = null;
      image.onerror = null;
      image.removeAttribute('src');
    }
    this.images.clear();
  }

  private drawIllustration(image: HTMLImageElement) {
    const { naturalWidth: width, naturalHeight: height } = image;
    if (!width || !height) return;
    const c = this.context;
    const scale = Math.min(this.canvas.width * 0.86 / width, this.canvas.height * 0.92 / height);
    const drawHeight = height * scale;
    const blink = Math.min(1, this.smooth.blink + this.expressionWeights.sad * 0.18 + this.expressionWeights.angry * 0.06);
    for (let row = 0; row < this.meshRows.length; row += 1) {
      const v = this.meshRows[row];
      const eyeDistance = v - ILLUSTRATION_EYE_Y;
      const mouthDistance = v - ILLUSTRATION_MOUTH_Y;
      const eyes = portraitFalloff(eyeDistance, 0.01, 0.064) * blink;
      const mouth = portraitFalloff(mouthDistance, 0.012, 0.07);
      const brows = portraitFalloff(eyeDistance + 0.045, 0.008, 0.05);
      for (let col = 0; col <= PORTRAIT_MESH_COLS; col += 1) {
        const u = col / PORTRAIT_MESH_COLS;
        const faceX = u - 0.5;
        const eyeX = Math.min(Math.abs(u - 0.415), Math.abs(u - 0.585));
        const eye = portraitFalloff(eyeX, 0.032, 0.076);
        const lip = mouth * portraitFalloff(faceX, 0.035, 0.15);
        const brow = brows * Math.min(1, portraitFalloff(u - 0.415, 0.025, 0.09) + portraitFalloff(u - 0.585, 0.025, 0.09));
        const index = row * MESH_STRIDE + col * 2;
        const mouthSpread = this.smooth.spread * 0.06 - this.smooth.round * 0.04 + this.expressionWeights.happy * 0.025;
        const browMotion = this.expressionWeights.angry * 0.08 - this.expressionWeights.sad * 0.035;
        this.grid[index] = width * (u + faceX * lip * mouthSpread);
        this.grid[index + 1] = height * (
          v +
          mouthDistance * lip * this.smooth.mouth * (0.18 + this.expressionWeights.surprised * 0.035) -
          eyeDistance * eyes * eye * 0.94 +
          (v - (ILLUSTRATION_EYE_Y - 0.045)) * brow * browMotion
        );
      }
    }
    posePortraitMesh(this.grid, this.meshRows, width, height, ILLUSTRATION_EYE_Y, {
      yaw: this.smooth.yaw,
      pitch: 0,
      tilt: this.smooth.tilt,
      breath: this.smooth.breath,
    });

    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    c.save();
    c.translate((this.canvas.width - width * scale) / 2, this.canvas.height - drawHeight);
    c.scale(scale, scale);
    drawPortraitMesh(c, image, this.grid, this.meshRows);
    c.translate(this.grid[this.mouthVertex] - width / 2, this.grid[this.mouthVertex + 1] - height * ILLUSTRATION_MOUTH_Y);
    this.drawIllustrationMouth(width, height);
    c.restore();
  }

  private drawIllustrationMouth(width: number, height: number) {
    if (this.smooth.mouth < 0.02) return;
    const c = this.context;
    const centerX = width * 0.5;
    const centerY = height * ILLUSTRATION_MOUTH_Y;
    const mouthWidth = width * (0.065 + this.smooth.spread * 0.01);
    const mouthHeight = height * (0.002 + this.smooth.mouth * 0.012);
    c.save();
    c.translate(centerX, centerY);
    c.scale(mouthWidth, mouthHeight);
    const cavity = c.createRadialGradient(0, 0, 0.08, 0, 0, 1);
    cavity.addColorStop(0, `rgba(89, 39, 59, ${this.smooth.mouth * 0.2})`);
    cavity.addColorStop(0.72, `rgba(126, 63, 82, ${this.smooth.mouth * 0.08})`);
    cavity.addColorStop(1, 'rgba(126, 63, 82, 0)');
    c.fillStyle = cavity;
    c.beginPath();
    c.ellipse(0, 0, 1, 1, 0, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = `rgba(255, 224, 218, ${this.smooth.mouth * 0.09})`;
    c.lineWidth = 0.055;
    c.beginPath();
    c.ellipse(0, 0.24, 0.78, 0.58, 0, 0.08, Math.PI - 0.08);
    c.stroke();
    c.restore();
  }

  private smoothFrame(frame: AvatarFrame) {
    const amount = 1 - Math.exp(-16 * frame.delta);
    this.smooth.mouth += (frame.mouth - this.smooth.mouth) * amount;
    this.smooth.blink += (frame.blink - this.smooth.blink) * amount;
    this.smooth.spread += (frame.spread - this.smooth.spread) * amount;
    this.smooth.round += (frame.round - this.smooth.round) * amount;
    this.smooth.yaw += (frame.yaw - this.smooth.yaw) * amount;
    this.smooth.tilt += (frame.tilt - this.smooth.tilt) * amount;
    this.smooth.breath += (frame.breath - this.smooth.breath) * amount;
    const targets = {
      happy: frame.emotion === 'happy' || frame.emotion === 'excited' ? 1 : 0,
      sad: frame.emotion === 'sad' ? 1 : 0,
      angry: frame.emotion === 'angry' ? 1 : 0,
      surprised: frame.emotion === 'surprised' ? 1 : 0,
    };
    for (const key of Object.keys(targets) as Array<keyof typeof targets>) {
      this.expressionWeights[key] += (targets[key] - this.expressionWeights[key]) * amount;
    }
  }

}
