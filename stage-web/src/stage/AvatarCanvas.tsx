import { useEffect, useRef, useState } from 'react';
import type { AvatarState, Emotion, Motion, RealFrame, StageClipPayload, Viseme } from '@/types/contract';
import { Live2DRenderer } from './Live2DRenderer';
import { RealtimeVideoCanvas } from './RealtimeVideoCanvas';
import { VrmRenderer } from './VrmRenderer';

export const AVATAR_SIZE = 1080;

export interface AvatarFrame {
  time: number;
  delta: number;
  motionElapsed: number;
  motion: Motion;
  emotion: Emotion;
  blink: number;
  breath: number;
  pitch: number;
  yaw: number;
  tilt: number;
  gesture: number;
  mouth: number;
  round: number;
  spread: number;
  visemes: Record<Viseme, number>;
  speaking: boolean;
  gazeX: number;
  gazeY: number;
}

export interface AvatarRenderer {
  draw(frame: AvatarFrame): void;
  dispose(): void;
}

export interface StagePerformance {
  emotion: Emotion;
  motion: Motion;
  rms: number;
  visemes: Record<Viseme, number>;
  speaking: boolean;
  motionAt: number;
  gazeX: number;
  gazeY: number;
}

interface Props {
  avatar: AvatarState;
  webgl2: boolean;
  shifted: boolean;
  transparent: boolean;
  sample: (now: number) => StagePerformance;
  latestFrame: { current: RealFrame | null };
  stageClip?: StageClipPayload | null;
  onStageClipEnded?: () => void;
  onFps?: (fps: number) => void;
}

function pose(now: number, previous: number, signal: StagePerformance): AvatarFrame {
  const time = now / 1000;
  const elapsed = Math.max(0, now - signal.motionAt) / 1000;
  const phase = time % 4.9;
  const blink = Math.max(0, 1 - Math.abs(phase - 3.6) / 0.11);
  const { motion, emotion, rms, visemes, speaking } = signal;
  const breath = Math.sin(time * 1.9);
  const sway = Math.sin(time * 1.24);
  const bounce = Math.sin(elapsed * 7.2);
  const gesture = Math.min(1, elapsed * 5) * (0.9 + 0.1 * bounce);
  return {
    time,
    delta: Math.min((now - previous) / 1000, 0.05),
    motionElapsed: elapsed,
    motion,
    emotion,
    blink,
    breath,
    pitch: motion === 'nod'
      ? 0.22 * bounce
      : motion === 'shocked'
        ? -0.16 * Math.exp(-elapsed * 3.5)
        : 0.024 * breath,
    yaw: motion === 'point_card' ? 0.18 : motion === 'listen' ? -0.16 : 0.06 * sway,
    tilt: motion === 'listen' ? 0.15 : motion === 'wave' ? -0.1 : 0.027 * sway,
    gesture,
    mouth: Math.min(
      1,
      rms * 1.45 + visemes.aa * 0.43 + (visemes.oh + visemes.ih) * 0.24,
    ),
    round: Math.min(1, visemes.oh * 0.75 + visemes.ou),
    spread: Math.min(1, visemes.ee + visemes.ih * 0.45),
    visemes,
    speaking,
    gazeX: signal.gazeX,
    gazeY: signal.gazeY,
  };
}

export function AvatarCanvas({
  avatar,
  webgl2,
  shifted,
  transparent,
  sample,
  latestFrame,
  stageClip,
  onStageClipEnded,
  onFps,
}: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const realtimeRenderer = useRef<RealtimeVideoCanvas | null>(null);
  const latest = useRef({ avatar, sample, latestFrame, stageClip, onStageClipEnded, onFps });
  const [notice, setNotice] = useState('');
  const isBlocked = !webgl2 && avatar.avatar_type !== 'real_human';
  const realStatesKey = avatar.avatar_type === 'real_human' ? JSON.stringify(avatar.video_states) : '';
  const rendererKey = JSON.stringify([avatar.avatar_type, avatar.real_driver, avatar.model_url, avatar.asset_id, realStatesKey]);

  useEffect(() => {
    latest.current = { avatar, sample, latestFrame, stageClip, onStageClipEnded, onFps };
  }, [avatar, sample, latestFrame, stageClip, onStageClipEnded, onFps]);

  useEffect(() => {
    realtimeRenderer.current?.setStageClip(stageClip ?? null, onStageClipEnded);
  }, [stageClip, onStageClipEnded]);

  useEffect(() => {
    const element = canvas.current;
    setNotice('');
    if (!element || isBlocked) return;

    const config = latest.current.avatar;
    const unresolved =
      config.asset_id &&
      !config.model_url &&
      !Object.values(config.video_states).some(Boolean);
    if (unresolved) setNotice('形象只有资产 ID，未提供读取地址，正在使用内置形象。');

    let renderer: AvatarRenderer;
    let real: RealtimeVideoCanvas | undefined;
    try {
      if (config.avatar_type === 'vrm') {
        renderer = new VrmRenderer(element, config.model_url, setNotice);
      } else if (config.avatar_type === 'live2d') {
        renderer = new Live2DRenderer(element, config.model_url, setNotice);
      } else {
        real = new RealtimeVideoCanvas(element, config, setNotice);
        real.setStageClip(latest.current.stageClip ?? null, latest.current.onStageClipEnded);
        realtimeRenderer.current = real;
        renderer = real;
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '形象渲染无法启动。');
      return;
    }

    let animation = 0;
    let previous = performance.now();
    let measuredAt = previous;
    let frames = 0;
    let previousFrame: RealFrame | null = null;
    const tick = (now: number) => {
      const data = latest.current;
      if (real && data.latestFrame.current !== previousFrame) {
        previousFrame = data.latestFrame.current;
        real.setFrame(previousFrame);
      }
      if (document.hidden || element.clientWidth === 0 || element.clientHeight === 0) {
        previous = now;
        animation = requestAnimationFrame(tick);
        return;
      }
      renderer.draw(pose(now, previous, data.sample(now)));
      previous = now;
      frames += 1;
      if (now - measuredAt >= 1000) {
        data.onFps?.(Math.round((frames * 1000) / (now - measuredAt)));
        frames = 0;
        measuredAt = now;
      }
      animation = requestAnimationFrame(tick);
    };
    animation = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(animation);
      if (realtimeRenderer.current === real) realtimeRenderer.current = null;
      renderer.dispose();
    };
  }, [rendererKey, isBlocked]);

  return (
    <>
      {!isBlocked && (
        <div
          className={`stage-avatar${shifted ? ' stage-avatar--shifted' : ''}`}
        >
          <canvas
            key={rendererKey}
            ref={canvas}
            width={AVATAR_SIZE}
            height={AVATAR_SIZE}
            aria-label="数字人形象"
            style={{
              transform: `translate(${avatar.offset_x}px, ${avatar.offset_y}px) scale(${avatar.scale})`,
            }}
          />
        </div>
      )}
      {isBlocked && (
        <p className="stage-status stage-status--blocking" role="alert">
          当前浏览器不支持 WebGL 2。请切换到真人形象。
        </p>
      )}
      {notice && !transparent && !isBlocked && (
        <p className="stage-asset-notice" role="status">
          {notice}
        </p>
      )}
    </>
  );
}
