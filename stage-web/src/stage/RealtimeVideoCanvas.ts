import { mediaUrl } from '@/lib/api';
import type { AvatarState, Emotion, Motion, RealFrame, StageClipPayload } from '@/types/contract';
import type { AvatarFrame, AvatarRenderer } from './AvatarCanvas';

const DEMO_IMAGE = '/demo/real-ecommerce.webp';
const FADE_SECONDS = 0.12;
export const STAGE_CLIP_FADE_SECONDS = 0.25;
export const PORTRAIT_MESH_COLS = 20;
const MESH_STRIDE = (PORTRAIT_MESH_COLS + 1) * 2;
const VIDEO_FILE = /\.(?:mp4|webm|mov)(?:[?#]|$)/i;
const FACIAL_EXPRESSIONS = ['happy', 'sad', 'angry', 'surprised'] as const;
type FacialExpression = (typeof FACIAL_EXPRESSIONS)[number];

type Clip = { video: HTMLVideoElement; failed: boolean };
type Media = HTMLImageElement | HTMLVideoElement | ImageBitmap;
type StageClipPlayer = {
  video: HTMLVideoElement;
  payload: StageClipPayload;
  readyListener: EventListener;
  endedListener: EventListener;
  errorListener: EventListener;
  durationTimer: number | null;
  started: boolean;
  ended: boolean;
};
type StageClipTransition = 'enter' | 'exit' | null;

type FaceLandmarks = {
  eyeY: number;
  leftEyeX: number;
  rightEyeX: number;
  mouthY: number;
};

const FACE_LANDMARKS: Array<{ suffix: string; landmarks: FaceLandmarks }> = [
  { suffix: '/demo/portrait.webp', landmarks: { eyeY: 0.275, leftEyeX: 0.38, rightEyeX: 0.62, mouthY: 0.392 } },
  { suffix: '/demo/real-ecommerce.webp', landmarks: { eyeY: 0.275, leftEyeX: 0.38, rightEyeX: 0.62, mouthY: 0.392 } },
  { suffix: '/demo/real-story.webp', landmarks: { eyeY: 0.285, leftEyeX: 0.38, rightEyeX: 0.62, mouthY: 0.405 } },
  { suffix: '/demo/real-male.webp', landmarks: { eyeY: 0.315, leftEyeX: 0.38, rightEyeX: 0.62, mouthY: 0.460 } },
  { suffix: '/demo/anime-2d.webp', landmarks: { eyeY: 0.310, leftEyeX: 0.415, rightEyeX: 0.585, mouthY: 0.398 } },
];
const DEFAULT_LANDMARKS: FaceLandmarks = { eyeY: 0.31, leftEyeX: 0.38, rightEyeX: 0.62, mouthY: 0.45 };

export function portraitMeshRows(eyeY: number, mouthY: number): number[] {
  const gap = mouthY - eyeY;
  return [
    0, eyeY * 0.4, eyeY * 0.68, eyeY - 0.066, eyeY - 0.04, eyeY - 0.023, eyeY - 0.011,
    eyeY - 0.004, eyeY, eyeY + 0.004, eyeY + 0.011, eyeY + 0.023,
    eyeY + gap * 0.44, eyeY + gap * 0.65, mouthY - 0.016, mouthY - 0.008,
    mouthY, mouthY + 0.008, mouthY + 0.016, mouthY + 0.034, mouthY + 0.075,
    0.62, 0.74, 0.86, 1,
  ];
}

export function portraitFalloff(distance: number, inner: number, outer: number): number {
  const weight = Math.max(0, Math.min(1, (outer - Math.abs(distance)) / (outer - inner)));
  return weight * weight * (3 - 2 * weight);
}

export function posePortraitMesh(
  grid: Float32Array, rows: number[], width: number, height: number, eyeY: number,
  pose: Pick<AvatarFrame, 'yaw' | 'pitch' | 'tilt' | 'breath'>,
) {
  const centerX = width / 2;
  const centerY = height * eyeY;
  const angle = pose.tilt * 0.32;
  const cosine = Math.cos(angle) - 1;
  const sine = Math.sin(angle);
  for (let row = 0; row < rows.length; row += 1) {
    const v = rows[row];
    const head = portraitFalloff(v - eyeY, 0.19, 0.44);
    const body = portraitFalloff(v, 0.46, 0.85);
    for (let col = 0; col <= PORTRAIT_MESH_COLS; col += 1) {
      const index = row * MESH_STRIDE + col * 2;
      const x = grid[index] - centerX;
      const y = grid[index + 1] - centerY;
      grid[index] += (x * cosine - y * sine + width * pose.yaw * 0.075) * head + x * pose.breath * body * 0.005;
      grid[index + 1] += (x * sine + y * cosine + height * pose.pitch * 0.045) * head - height * pose.breath * body * 0.004;
    }
  }
}

export function drawPortraitMesh(
  c: CanvasRenderingContext2D, image: HTMLImageElement, grid: Float32Array, rows: number[],
) {
  const { naturalWidth: width, naturalHeight: height } = image;
  const sw = width / PORTRAIT_MESH_COLS;
  for (let row = 0; row < rows.length - 1; row += 1) {
    const top = rows[row] * height;
    const bottom = rows[row + 1] * height;
    const sh = bottom - top;
    for (let col = 0; col < PORTRAIT_MESH_COLS; col += 1) {
      const a = row * MESH_STRIDE + col * 2;
      const b = a + 2;
      const d = a + MESH_STRIDE;
      const e = d + 2;
      drawPortraitTriangle(c, image, grid, a, b, d, col * sw, top, sw, sh);
      drawPortraitTriangle(c, image, grid, e, d, b, (col + 1) * sw, bottom, -sw, -sh);
    }
  }
}

function drawPortraitTriangle(
  c: CanvasRenderingContext2D, image: HTMLImageElement, grid: Float32Array,
  a: number, b: number, d: number, sx: number, sy: number, sw: number, sh: number,
) {
  const ax = grid[a], ay = grid[a + 1], bx = grid[b], by = grid[b + 1], dx = grid[d], dy = grid[d + 1];
  const cx = (ax + bx + dx) / 3;
  const cy = (ay + by + dy) / 3;
  const pad = 1.025; // Overlap neighboring clips to hide antialiasing seams.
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
  const width = Math.min(image.naturalWidth, Math.max(sx, sx + sw) + 1) - left;
  const height = Math.min(image.naturalHeight, Math.max(sy, sy + sh) + 1) - top;
  c.drawImage(image, left, top, width, height, left, top, width, height);
  c.restore();
}

export class RealtimeVideoCanvas implements AvatarRenderer {
  private readonly context: CanvasRenderingContext2D;
  private readonly portrait = new Image();
  private readonly clips = new Map<string, Clip>();
  private readonly neural: boolean;
  private readonly grid: Float32Array;
  private readonly rows: number[];
  private readonly mouthVertex: number;
  private readonly stateUrls: AvatarState['video_states'];
  private readonly landmarks: FaceLandmarks;
  private current: Clip | null = null;
  private previous: Clip | null = null;
  private changedAt = 0;
  private pending: RealFrame | null = null;
  private bitmap: ImageBitmap | null = null;
  private decoding = false;
  private generation = 0;
  private latestSequence = 0;
  private stageClipCurrent: StageClipPlayer | null = null;
  private stageClipPending: StageClipPlayer | null = null;
  private stageClipOutgoing: StageClipPlayer | null = null;
  private stageClipTransition: StageClipTransition = null;
  private stageClipChangedAt = 0;
  private stageClipOnEnded: (() => void) | undefined;
  private readonly expressionWeights: Record<FacialExpression, number> = {
    happy: 0,
    sad: 0,
    angry: 0,
    surprised: 0,
  };
  private disposed = false;

  constructor(private readonly canvas: HTMLCanvasElement, config: AvatarState, private readonly notify: (message: string) => void) {
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(canvas.width * pixelRatio);
    canvas.height = Math.round(canvas.height * pixelRatio);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('无法创建真人形象画布。');
    this.context = context;
    this.neural = config.real_driver !== 'realtime-video-canvas';
    this.stateUrls = config.video_states;
    const url = config.model_url ? mediaUrl(config.model_url) : '';
    const imageUrl = url && !VIDEO_FILE.test(url) ? url : DEMO_IMAGE;
    const pathname = new URL(imageUrl, location.href).pathname;
    this.landmarks = FACE_LANDMARKS.find(({ suffix }) => pathname.endsWith(suffix))?.landmarks ?? DEFAULT_LANDMARKS;
    this.rows = portraitMeshRows(this.landmarks.eyeY, this.landmarks.mouthY);
    this.grid = new Float32Array(this.rows.length * MESH_STRIDE);
    this.mouthVertex = this.rows.indexOf(this.landmarks.mouthY) * MESH_STRIDE + PORTRAIT_MESH_COLS;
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

  setStageClip(clip: StageClipPayload | null, onEnded?: () => void) {
    if (this.disposed) return;
    this.stageClipOnEnded = onEnded;

    if (!clip?.active || !clip.video_url) {
      this.cancelPendingStageClip();
      if (this.stageClipCurrent && this.stageClipTransition !== 'exit') {
        this.stageClipTransition = 'exit';
        this.stageClipChangedAt = performance.now() / 1000;
      }
      return;
    }

    const current = this.stageClipCurrent;
    if (current && current.payload.video_url === clip.video_url && !current.ended) {
      current.payload = clip;
      current.video.loop = clip.loop;
      if (this.stageClipTransition === 'exit') {
        this.stageClipTransition = null;
        this.stageClipChangedAt = performance.now() / 1000;
      }
      this.scheduleStageClipDuration(current);
      return;
    }

    if (this.stageClipPending?.payload.video_url === clip.video_url) {
      this.stageClipPending.payload = clip;
      this.stageClipPending.video.loop = clip.loop;
      return;
    }

    const videoUrl = clip.video_url;
    this.cancelPendingStageClip();
    this.stageClipPending = this.createStageClipPlayer(clip, videoUrl);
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
    this.drawBase(frame);
    this.drawStageClip(frame);
  }

  private drawBase(frame: AvatarFrame) {
    if (this.bitmap) {
      this.drawContained(this.bitmap, this.bitmap.width, this.bitmap.height);
      return;
    }

    if (!this.neural && Object.values(this.stateUrls).some(Boolean)) {
      const desired: Motion = frame.motion === 'idle' && frame.speaking ? 'talk' : frame.motion;
      const requested = this.bestClip(desired);
      if (requested && requested !== this.current && requested.video.readyState >= 2) {
        this.previous?.video.pause();
        this.previous = this.current;
        this.current = requested;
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
        this.context.globalAlpha = mix;
        this.drawContained(video, video.videoWidth, video.videoHeight);
        this.context.globalAlpha = 1;
        return;
      }
    }
    this.drawPortrait(frame);
  }

  dispose() {
    this.disposed = true;
    this.setFrame(null);
    this.stageClipOnEnded = undefined;
    this.releaseStageClipPlayer(this.stageClipPending);
    this.releaseStageClipPlayer(this.stageClipOutgoing);
    this.releaseStageClipPlayer(this.stageClipCurrent);
    this.stageClipPending = null;
    this.stageClipOutgoing = null;
    this.stageClipCurrent = null;
    this.portrait.onerror = null;
    this.portrait.removeAttribute('src');
    for (const { video } of this.clips.values()) {
      video.onerror = null;
      video.pause();
      video.removeAttribute('src');
      video.load();
    }
    this.clips.clear();
    this.current = null;
    this.previous = null;
  }

  private createStageClipPlayer(payload: StageClipPayload, videoUrl: string): StageClipPlayer {
    const video = document.createElement('video');
    const player: StageClipPlayer = {
      video,
      payload,
      readyListener: () => this.activateStageClip(player),
      endedListener: () => this.endStageClip(player),
      errorListener: () => this.failStageClip(player),
      durationTimer: null,
      started: false,
      ended: false,
    };
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.loop = payload.loop;
    video.addEventListener('loadeddata', player.readyListener);
    video.addEventListener('canplay', player.readyListener);
    video.addEventListener('ended', player.endedListener);
    video.addEventListener('error', player.errorListener);
    video.src = mediaUrl(videoUrl);
    video.load();
    return player;
  }

  private activateStageClip(player: StageClipPlayer) {
    if (
      this.stageClipPending !== player ||
      player.started ||
      player.video.readyState < 2
    ) {
      return;
    }
    player.started = true;
    player.video.removeEventListener('loadeddata', player.readyListener);
    player.video.removeEventListener('canplay', player.readyListener);
    void player.video.play().then(() => {
      if (this.disposed || this.stageClipPending !== player) return;
      this.stageClipPending = null;
      this.releaseStageClipPlayer(this.stageClipOutgoing);
      this.stageClipOutgoing = this.stageClipCurrent;
      this.stageClipCurrent = player;
      this.stageClipTransition = 'enter';
      this.stageClipChangedAt = performance.now() / 1000;
      this.scheduleStageClipDuration(player);
    }).catch(() => this.failStageClip(player));
  }

  private failStageClip(player: StageClipPlayer) {
    if (this.stageClipPending === player) {
      this.notify('舞台实演视频无法播放，已保留当前形象画面。');
      this.stageClipPending = null;
      this.releaseStageClipPlayer(player);
      if (this.stageClipCurrent?.ended) {
        this.stageClipTransition = 'exit';
        this.stageClipChangedAt = performance.now() / 1000;
        const onEnded = this.stageClipOnEnded;
        this.stageClipOnEnded = undefined;
        onEnded?.();
      }
      return;
    }
    if (this.stageClipCurrent !== player || player.ended) return;
    this.notify('舞台实演视频中断，正在恢复当前形象画面。');
    player.ended = true;
    this.clearStageClipDuration(player);
    if (this.stageClipPending) return;
    this.stageClipTransition = 'exit';
    this.stageClipChangedAt = performance.now() / 1000;
    const onEnded = this.stageClipOnEnded;
    this.stageClipOnEnded = undefined;
    onEnded?.();
  }

  private endStageClip(player: StageClipPlayer) {
    if (
      this.stageClipCurrent !== player ||
      player.payload.loop ||
      player.ended
    ) {
      return;
    }
    player.ended = true;
    this.clearStageClipDuration(player);
    if (this.stageClipPending) return;
    this.stageClipTransition = 'exit';
    this.stageClipChangedAt = performance.now() / 1000;
    const onEnded = this.stageClipOnEnded;
    this.stageClipOnEnded = undefined;
    onEnded?.();
  }

  private scheduleStageClipDuration(player: StageClipPlayer) {
    this.clearStageClipDuration(player);
    const duration = player.payload.duration_sec;
    if (player.payload.loop || duration === null || duration <= 0) return;
    player.durationTimer = window.setTimeout(
      () => this.endStageClip(player),
      duration * 1000,
    );
  }

  private clearStageClipDuration(player: StageClipPlayer) {
    if (player.durationTimer === null) return;
    window.clearTimeout(player.durationTimer);
    player.durationTimer = null;
  }

  private cancelPendingStageClip() {
    this.releaseStageClipPlayer(this.stageClipPending);
    this.stageClipPending = null;
  }

  private releaseStageClipPlayer(player: StageClipPlayer | null) {
    if (!player) return;
    this.clearStageClipDuration(player);
    player.video.removeEventListener('loadeddata', player.readyListener);
    player.video.removeEventListener('canplay', player.readyListener);
    player.video.removeEventListener('ended', player.endedListener);
    player.video.removeEventListener('error', player.errorListener);
    player.video.pause();
    player.video.removeAttribute('src');
    player.video.load();
  }

  private drawStageClip(frame: AvatarFrame) {
    if (this.stageClipTransition === 'enter') {
      const mix = Math.min(
        1,
        Math.max(0, (frame.time - this.stageClipChangedAt) / STAGE_CLIP_FADE_SECONDS),
      );
      this.drawStageClipPlayer(this.stageClipOutgoing, 1 - mix);
      this.drawStageClipPlayer(this.stageClipCurrent, mix);
      if (mix >= 1) {
        this.releaseStageClipPlayer(this.stageClipOutgoing);
        this.stageClipOutgoing = null;
        this.stageClipTransition = null;
      }
      return;
    }

    if (this.stageClipTransition === 'exit') {
      const mix = Math.min(
        1,
        Math.max(0, (frame.time - this.stageClipChangedAt) / STAGE_CLIP_FADE_SECONDS),
      );
      this.drawStageClipPlayer(this.stageClipCurrent, 1 - mix);
      if (mix >= 1) {
        this.releaseStageClipPlayer(this.stageClipCurrent);
        this.stageClipCurrent = null;
        this.releaseStageClipPlayer(this.stageClipOutgoing);
        this.stageClipOutgoing = null;
        this.stageClipTransition = null;
      }
      return;
    }

    this.drawStageClipPlayer(this.stageClipCurrent, 1);
  }

  private drawStageClipPlayer(player: StageClipPlayer | null, alpha: number) {
    if (!player || alpha <= 0 || player.video.readyState < 2) return;
    this.context.globalAlpha = alpha;
    this.drawContained(player.video, player.video.videoWidth, player.video.videoHeight);
    this.context.globalAlpha = 1;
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
    const c = this.context;
    const scale = Math.min(this.canvas.width * 0.86 / width, this.canvas.height * 0.93 / height);
    const expression = this.updateExpressions(frame.emotion, frame.delta);
    const { eyeY, leftEyeX, rightEyeX, mouthY } = this.landmarks;
    const blink = Math.min(1, frame.blink / 0.85);
    const browLift = expression.surprised * 0.008 + expression.happy * 0.002;
    for (let row = 0; row < this.rows.length; row += 1) {
      const v = this.rows[row];
      const eyeDistance = v - eyeY;
      const mouthDistance = v - mouthY;
      const blinkBand = portraitFalloff(eyeDistance, 0.023, 0.067) * blink;
      const lipBand = portraitFalloff(mouthDistance, 0.014, 0.078);
      const browBand = portraitFalloff(eyeDistance + 0.045, 0.01, 0.055);
      const cheekBand = portraitFalloff(eyeDistance - 0.085, 0.015, 0.09);
      const jawBand = portraitFalloff(mouthDistance - 0.072, 0.01, 0.078);
      for (let col = 0; col <= PORTRAIT_MESH_COLS; col += 1) {
        const u = col / PORTRAIT_MESH_COLS;
        const faceX = u - 0.5;
        const eyeX = Math.min(Math.abs(u - leftEyeX), Math.abs(u - rightEyeX));
        const eyes = portraitFalloff(eyeX, 0.025, 0.085);
        const lips = lipBand * portraitFalloff(faceX, 0.04, 0.16) * frame.mouth;
        const cheeks = cheekBand * portraitFalloff(faceX, 0.1, 0.32);
        const jaw = jawBand * portraitFalloff(faceX, 0.04, 0.23);
        const browLower = expression.angry * portraitFalloff(faceX, 0, 0.18) * 0.007 +
          expression.sad * Math.min(1, Math.abs(faceX) * 4) * 0.003;
        const index = row * MESH_STRIDE + col * 2;
        this.grid[index] = width * (u + faceX * lips * (frame.spread * 0.16 - frame.round * 0.12));
        this.grid[index + 1] = height * (v + browBand * eyes * (browLower - browLift) -
          cheeks * expression.happy * 0.003 + jaw * frame.mouth * 0.009 +
          mouthDistance * lips * 0.17 - eyeDistance * blinkBand * eyes * 0.94);
      }
    }
    const speechNod = frame.speaking ? Math.sin(frame.time * 5.8) * frame.mouth * 0.04 : 0;
    posePortraitMesh(this.grid, this.rows, width, height, eyeY, {
      yaw: frame.yaw, pitch: frame.pitch + speechNod, tilt: frame.tilt, breath: frame.breath,
    });
    c.save();
    c.translate((this.canvas.width - width * scale) / 2, this.canvas.height - height * scale);
    c.scale(scale, scale);
    drawPortraitMesh(c, this.portrait, this.grid, this.rows);
    c.translate(this.grid[this.mouthVertex] - width / 2, this.grid[this.mouthVertex + 1] - height * mouthY);
    this.drawMouthDetail(frame, width, height, mouthY);
    c.restore();
  }

  private bestClip(state: Motion): Clip | null {
    const candidates = [
      this.stateUrls[state],
      this.stateUrls.idle,
      this.stateUrls.talk,
      ...Object.values(this.stateUrls),
    ];
    const visited = new Set<string>();
    for (const url of candidates) {
      if (!url || visited.has(url)) continue;
      visited.add(url);
      const clip = this.getClip(url);
      if (!clip.failed) return clip;
    }
    return null;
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
    const centerY = drawHeight * mouthY;
    const width = drawWidth * (0.052 + frame.spread * 0.012 - frame.round * 0.01);
    const height = drawHeight * (0.002 + frame.mouth * 0.017 + frame.round * 0.003);
    const bandWidth = drawWidth * (0.075 + frame.spread * 0.008);
    const bandHeight = drawHeight * 0.026;

    c.save();
    c.translate(centerX, centerY);
    c.beginPath();
    c.ellipse(0, 0, bandWidth, bandHeight, 0, 0, Math.PI * 2);
    c.clip();

    const cavity = c.createRadialGradient(0, -height * 0.12, height * 0.12, 0, 0, Math.max(height * 1.65, drawHeight * 0.002));
    cavity.addColorStop(0, `rgba(45, 19, 27, ${0.4 * frame.mouth})`);
    cavity.addColorStop(0.58, `rgba(83, 43, 51, ${0.28 * frame.mouth})`);
    cavity.addColorStop(1, 'rgba(78, 35, 44, 0)');
    c.fillStyle = cavity;
    c.beginPath();
    c.ellipse(0, 0, width, height, 0, 0, Math.PI * 2);
    c.fill();

    const lowerLip = c.createLinearGradient(0, height * 0.2, 0, bandHeight);
    lowerLip.addColorStop(0, 'rgba(255, 225, 206, 0)');
    lowerLip.addColorStop(1, `rgba(255, 225, 206, ${0.025 + frame.mouth * 0.055})`);
    c.strokeStyle = lowerLip;
    c.lineWidth = Math.max(1, drawWidth * 0.0012);
    c.beginPath();
    c.ellipse(0, height * 0.36, width * 0.78, Math.max(1, height * 0.68), 0, 0.08, Math.PI - 0.08);
    c.stroke();
    c.restore();
  }
}
