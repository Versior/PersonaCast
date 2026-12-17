import { useEffect, useRef } from 'react';
import type { StageParticleEffect } from '@/types/contract';

interface StageParticlesProps {
  effect: StageParticleEffect;
  width?: string | number;
  height?: string | number;
  className?: string;
}

interface Particle {
  x: number;
  y: number;
  radius: number;
  speed: number;
  phase: number;
}

export function StageParticles({
  effect,
  width = '100%',
  height = '100%',
  className = 'stage-particles',
}: StageParticlesProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context || effect === 'none') return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const particles: Particle[] = Array.from({ length: 48 }, (_, index) => ({
      x: ((index * 73.7) % 100) / 100,
      y: ((index * 41.3) % 100) / 100,
      radius: effect === 'starlight' ? 1 + (index % 3) * 0.65 : 1.2 + (index % 4) * 0.55,
      speed: 0.0008 + (index % 5) * 0.00025,
      phase: index * 1.71,
    }));
    let frame = 0;
    let width = 1;
    let height = 1;
    let lastTime = 0;

    const resize = () => {
      width = Math.max(1, canvas.clientWidth);
      height = Math.max(1, canvas.clientHeight);
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
    };

    const draw = (time: number) => {
      if (document.hidden || reducedMotion.matches) {
        frame = 0;
        return;
      }
      const elapsed = lastTime === 0 ? 0 : Math.min(time - lastTime, 40);
      lastTime = time;
      context.clearRect(0, 0, width, height);
      for (const particle of particles) {
        particle.y = (particle.y - particle.speed * elapsed + 1) % 1;
        const shimmer = 0.28 + (Math.sin(time * 0.001 + particle.phase) + 1) * 0.25;
        context.beginPath();
        context.arc(particle.x * width, particle.y * height, particle.radius, 0, Math.PI * 2);
        context.fillStyle = effect === 'starlight'
          ? `rgba(218, 233, 255, ${shimmer})`
          : `rgba(255, 195, 128, ${shimmer * 0.7})`;
        context.shadowBlur = effect === 'starlight' ? 10 : 7;
        context.shadowColor = effect === 'starlight' ? '#a8caff' : '#ffb66e';
        context.fill();
      }
      context.shadowBlur = 0;
      frame = window.requestAnimationFrame(draw);
    };

    const start = () => {
      if (frame === 0 && !document.hidden && !reducedMotion.matches) {
        lastTime = 0;
        frame = window.requestAnimationFrame(draw);
      }
    };
    const stop = () => {
      if (frame !== 0) window.cancelAnimationFrame(frame);
      frame = 0;
      context.clearRect(0, 0, width, height);
    };
    const onVisibilityChange = () => {
      if (document.hidden) stop();
      else start();
    };
    const onMotionChange = () => {
      if (reducedMotion.matches) stop();
      else start();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();
    document.addEventListener('visibilitychange', onVisibilityChange);
    reducedMotion.addEventListener('change', onMotionChange);
    start();

    return () => {
      stop();
      observer.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      reducedMotion.removeEventListener('change', onMotionChange);
    };
  }, [effect]);

  if (effect === 'none') return null;
  return (
    <canvas
      ref={canvasRef}
      className={className}
      style={{ width, height }}
      aria-hidden="true"
    />
  );
}
