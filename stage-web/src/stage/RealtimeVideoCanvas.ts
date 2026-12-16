import { mediaUrl } from '@/lib/api';
import type { AvatarState, Emotion, Motion, RealFrame } from '@/types/contract';
import type { AvatarFrame, AvatarRenderer } from './AvatarCanvas';

const DEMO_IMAGE = '/demo/portrait.webp';
const DEMO_IDLE = '/demo/avatar-idle.webm';
const FADE_SECONDS = 0.12;
const COLS = 12;
const ROWS = 16;
const VIDEO_FILE = /\.(?:mp4|webm|mov)(?:[?#]|$)/i;
const FACIAL_EXPRESSIONS = ['happy', 'sad', 'angry', 'surprised'] as const;
type FacialExpression = (typeof FACIAL_EXPRESSIONS)[number];

type Clip = { video: HTMLVideoElement; failed: boolean };
type Media = HTMLImageElement | HTMLVideoElement | ImageBitmap;

export class RealtimeVideoCanvas implements AvatarRenderer {
  private readonly context: CanvasRenderingContext2D;
  private readonly portrait = new Image();
  private readonly clips = new Map<string, Clip>();
  private readonly idleUrl: string;
  private readonly neural: boolean;
  private readonly grid = new Float32Array((COLS + 1) * (ROWS + 1) * 2);
  private readonly stateUrls: AvatarState['video_states'];
  private readonly demoFace: boolean;
  private requested: Clip | null = null;
  private current: Clip | null = null;
  private previous: Clip | null = null;
  private changedAt = 0;
  private pending: RealFrame | null = null;
  private bitmap: ImageBitmap | null = null;
  private decoding = false;
  private generation = 0;
  private latestSequence = 0;
  private readonly expressionWeights: Record<FacialExpression, number> = {
    happy: 0,
    sad: 0,
    angry: 0,
    surprised: 0,
  };
  private disposed = false;

  constructor(private readonly canvas: HTMLCanvasElement, config: AvatarState, private readonly notify: (message: string) => void) {
    const context = canvas.getContext('2d');
    if (!context) throw new Error('无法创建真人形象画布。');
    this.context = context;
    this.neural = config.real_driver !== 'realtime-video-canvas';
    this.stateUrls = config.video_states;
    const url = config.model_url ? mediaUrl(config.model_url) : '';
    this.idleUrl = config.video_states.idle || (VIDEO_FILE.test(url) ? url : DEMO_IDLE);
    const imageUrl = url && !VIDEO_FILE.test(url) ? url : DEMO_IMAGE;
    this.demoFace = new URL(imageUrl, location.href).pathname === DEMO_IMAGE;
    this.portrait.onerror = () => {
      if (!this.disposed) this.notify('真人肖像无法读取。');
    };
    this.portrait.src = imageUrl;
  }

  setFrame(frame: RealFrame | null) {
    if (!this.neural) return;
    if (!frame) {
      this.generation += 1;
      this.latestSequence = 0;
      this.pending = null;
      this.bitmap?.close();
      this.bitmap = null;
      return;
    }
    if (frame.frame_seq <= this.latestSequence) return;
    this.latestSequence = frame.frame_seq;
    this.pending = frame;
    void this.decodeFrame();
  }

  private async decodeFrame() {
    if (this.decoding || !this.pending || this.disposed) return;
    const generation = this.generation;
    const frame = this.pending;
    this.pending = null;
    this.decoding = true;
    try {
      const binary = atob(frame.frame_b64);
      const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: frame.mime }));
      if (generation === this.generation && frame.frame_seq === this.latestSequence && !this.disposed) {
        this.bitmap?.close();
        this.bitmap = bitmap;
      } else {
        bitmap.close();
      }
    } catch {
      if (generation === this.generation && !this.disposed) this.notify('本地神经驱动帧解码失败。');
    } finally {
      this.decoding = false;
      if (this.pending) void this.decodeFrame();
    }
  }

  draw(frame: AvatarFrame) {
    const c = this.context;
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (this.bitmap) {
      this.drawContained(this.bitmap, this.bitmap.width, this.bitmap.height);
      return;
    }

    if (!this.neural && Object.values(this.stateUrls).some(Boolean)) {
      const desired: Motion = frame.motion === 'idle' && frame.speaking ? 'talk' : frame.motion;
      this.requested = this.bestClip(desired);
      if (this.requested !== this.current && !this.requested.failed && this.requested.video.readyState >= 2) {
        this.previous?.video.pause();
        this.previous = this.current;
        this.current = this.requested;
        this.changedAt = frame.time;
        this.current.video.currentTime = 0;
        const current = this.current;
        void current.video.play().catch(() => {
          if (!this.disposed) this.markFailed(current);
        });
      }
      if (this.current && !this.current.failed) {
        const mix = Math.min(1, (frame.time - this.changedAt) / FADE_SECONDS);
        if (mix < 1) {
          const previous = this.previous?.video;
          if (previous) this.drawContained(previous, previous.videoWidth, previous.videoHeight);
          else this.drawPortrait(frame);
        } else if (this.previous) {
          this.previous.video.pause();
          this.previous = null;
        }
        const video = this.current.video;
        c.globalAlpha = mix;
        this.drawContained(video, video.videoWidth, video.videoHeight);
        c.globalAlpha = 1;
        return;
      }
    }
    this.drawPortrait(frame);
  }

  dispose() {
    this.disposed = true;
    this.setFrame(null);
    this.portrait.onerror = null;
    for (const { video } of this.clips.values()) {
      video.onerror = null;
      video.pause();
      video.removeAttribute('src');
      video.load();
    }
    this.clips.clear();
  }

  private markFailed(clip: Clip) {
    if (!clip.failed) this.notify('真人视频无法播放，正在使用可用的待机视频或肖像。');
    clip.failed = true;
  }

  private getClip(url: string) {
    const existing = this.clips.get(url);
    if (existing) return existing;
    const video = document.createElement('video');
    const clip: Clip = { video, failed: false };
    video.loop = true;
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.onerror = () => this.markFailed(clip);
    video.src = mediaUrl(url);
    this.clips.set(url, clip);
    return clip;
  }

  private drawContained(media: Media, width: number, height: number) {
    if (!width || !height) return;
    const scale = Math.min(this.canvas.width * 0.88 / width, this.canvas.height * 0.93 / height);
    this.context.drawImage(
      media,
      (this.canvas.width - width * scale) / 2,
      this.canvas.height - height * scale,
      width * scale,
      height * scale,
    );
  }

  private drawPortrait(frame: AvatarFrame) {
    const { naturalWidth: width, naturalHeight: height } = this.portrait;
    if (!width || !height) return;
    if (this.neural) {
      this.drawContained(this.portrait, width, height);
      return;
    }
    const c = this.context;
    const scale = Math.min(this.canvas.width * 0.86 / width, this.canvas.height * 0.93 / height);
    const drawWidth = width * scale;
    const drawHeight = height * scale;
    const expression = this.updateExpressions(frame.emotion, frame.delta);
    const speechNod = frame.speaking ? Math.sin(frame.time * 5.8) * frame.mouth * 0.008 : 0;
    c.save();
    c.translate(this.canvas.width / 2, this.canvas.height - drawHeight * 0.52 + speechNod * drawHeight);
    c.rotate(frame.tilt * 0.18);
    c.scale(1 + frame.breath * 0.004, 1 + frame.breath * 0.004);
    c.translate(-drawWidth / 2, -drawHeight * 0.48);
    const forehead = this.demoFace ? 0.43 : 0.37;
    const mouth = this.demoFace ? 0.62 : 0.54;
    const jaw = mouth + 0.09;
    const band = (distance: number, radius: number) => Math.max(0, 1 - Math.abs(distance / radius));
    for (let row = 0; row <= ROWS; row += 1) {
      const v = row / ROWS;
      for (let column = 0; column <= COLS; column += 1) {
        const u = column / COLS;
        const head = band(u - 0.5, 0.46) * band(v - 0.44, 0.44);
        const lips = band(u - 0.5, 0.19) * band(v - mouth, 0.095);
        const eyes = band(v - forehead, 0.07) * Math.max(band(u - 0.37, 0.13), band(u - 0.63, 0.13));
        const eyeCorners = Math.max(band(u - 0.37, 0.15), band(u - 0.63, 0.15));
        const browRegion = band(v - (forehead - 0.055), 0.06) * eyeCorners;
        const innerBrow = band(u - 0.5, 0.19);
        const outerBrow = Math.min(1, Math.abs(u - 0.5) * 3.5);
        const cheek = band(v - (forehead + 0.14), 0.12) * band(u - 0.5, 0.34);
        const chin = band(v - jaw, 0.13) * band(u - 0.5, 0.25);
        const browLift = expression.surprised * 0.014 + expression.happy * 0.004;
        const browLower = expression.angry * innerBrow * 0.012 + expression.sad * outerBrow * 0.004;
        const index = (row * (COLS + 1) + column) * 2;
        this.grid[index] = drawWidth * (u + head * frame.yaw * 0.13 + (u - 0.5) * lips * (frame.spread * 0.45 - frame.round * 0.55));
        this.grid[index + 1] =
          drawHeight *
          (v +
            head * (frame.pitch * 0.09 + frame.breath * 0.006) +
            browRegion * (-browLift + browLower) -
            cheek * expression.happy * 0.006 +
            eyeCorners * expression.happy * (Math.abs(u - 0.5) * -0.006) +
            frame.mouth *
              (chin * 0.024 + (v - mouth) * lips * 0.48) -
            (v - forehead) * eyes * frame.blink * 0.85);
      }
    }
    const sw = width / COLS;
    const sh = height / ROWS;
    for (let row = 0; row < ROWS; row += 1) {
      for (let col = 0; col < COLS; col += 1) {
        const a = (row * (COLS + 1) + col) * 2;
        const b = a + 2;
        const d = a + (COLS + 1) * 2;
        const e = d + 2;
        this.drawTriangle(a, b, d, col * sw, row * sh, sw, sh);
        this.drawTriangle(e, d, b, (col + 1) * sw, (row + 1) * sh, -sw, -sh);
      }
    }
    this.drawMouthDetail(frame, drawWidth, drawHeight, mouth);
    c.restore();
  }

  private bestClip(state: Motion): Clip {
    const candidates = [
      this.stateUrls[state],
      this.stateUrls.idle,
      this.stateUrls.talk,
      ...Object.values(this.stateUrls),
      this.idleUrl,
    ];
    const visited = new Set<string>();
    for (const url of candidates) {
      if (!url || visited.has(url)) continue;
      visited.add(url);
      const clip = this.getClip(url);
      if (!clip.failed) return clip;
    }
    return this.getClip(this.idleUrl);
  }

  private updateExpressions(emotion: Emotion, delta: number) {
    const amount = 1 - Math.exp(-8 * delta);
    const targets = {
      happy: emotion === 'happy' || emotion === 'excited' ? 1 : 0,
      sad: emotion === 'sad' ? 1 : 0,
      angry: emotion === 'angry' ? 1 : 0,
      surprised: emotion === 'surprised' ? 1 : 0,
    };
    for (const key of FACIAL_EXPRESSIONS) {
      this.expressionWeights[key] += (targets[key] - this.expressionWeights[key]) * amount;
    }
    return this.expressionWeights;
  }

  private drawMouthDetail(frame: AvatarFrame, drawWidth: number, drawHeight: number, mouthY: number) {
    if (frame.mouth <= 0.015) return;
    const c = this.context;
    const centerX = drawWidth * 0.5;
    const centerY = drawHeight * (mouthY - 0.48);
    const width = drawWidth * (0.078 + frame.spread * 0.018 - frame.round * 0.018);
    const height = drawHeight * (0.004 + frame.mouth * 0.028 + frame.round * 0.006);
    const bandWidth = drawWidth * (0.105 + frame.spread * 0.01);
    const bandHeight = drawHeight * 0.041;

    c.save();
    c.translate(centerX, centerY);
    c.beginPath();
    c.ellipse(0, 0, bandWidth, bandHeight, 0, 0, Math.PI * 2);
    c.clip();

    const cavity = c.createRadialGradient(0, -height * 0.2, height * 0.12, 0, 0, height * 1.5);
    cavity.addColorStop(0, `rgba(31, 9, 16, ${0.76 * frame.mouth})`);
    cavity.addColorStop(0.68, `rgba(72, 24, 37, ${0.72 * frame.mouth})`);
    cavity.addColorStop(1, 'rgba(78, 35, 44, 0)');
    c.fillStyle = cavity;
    c.beginPath();
    c.ellipse(0, 0, width, height, 0, 0, Math.PI * 2);
    c.fill();

    const lowerLip = c.createLinearGradient(0, height * 0.2, 0, bandHeight);
    lowerLip.addColorStop(0, 'rgba(255, 225, 206, 0)');
    lowerLip.addColorStop(1, `rgba(255, 225, 206, ${0.08 + frame.mouth * 0.13})`);
    c.strokeStyle = lowerLip;
    c.lineWidth = Math.max(1, drawWidth * 0.002);
    c.beginPath();
    c.ellipse(0, height * 0.36, width * 0.78, Math.max(1, height * 0.68), 0, 0.08, Math.PI - 0.08);
    c.stroke();
    c.restore();
  }

  private drawTriangle(a: number, b: number, d: number, sx: number, sy: number, sw: number, sh: number) {
    const g = this.grid;
    const c = this.context;
    const ax = g[a], ay = g[a + 1], bx = g[b], by = g[b + 1], dx = g[d], dy = g[d + 1];
    const cx = (ax + bx + dx) / 3;
    const cy = (ay + by + dy) / 3;
    const pad = 1.025; // A narrow overlap hides antialiasing seams between triangles.
    c.save();
    c.beginPath();
    c.moveTo(cx + (ax - cx) * pad, cy + (ay - cy) * pad);
    c.lineTo(cx + (bx - cx) * pad, cy + (by - cy) * pad);
    c.lineTo(cx + (dx - cx) * pad, cy + (dy - cy) * pad);
    c.closePath();
    c.clip();
    const m11 = (bx - ax) / sw;
    const m12 = (by - ay) / sw;
    const m21 = (dx - ax) / sh;
    const m22 = (dy - ay) / sh;
    c.transform(m11, m12, m21, m22, ax - m11 * sx - m21 * sy, ay - m12 * sx - m22 * sy);
    const left = Math.max(0, Math.min(sx, sx + sw) - 1);
    const top = Math.max(0, Math.min(sy, sy + sh) - 1);
    const width = Math.min(this.portrait.naturalWidth, Math.max(sx, sx + sw) + 1) - left;
    const height = Math.min(this.portrait.naturalHeight, Math.max(sy, sy + sh) + 1) - top;
    c.drawImage(this.portrait, left, top, width, height, left, top, width, height);
    c.restore();
  }
}
