'use client';

/* eslint-disable @next/next/no-img-element */
import type { CardTheme } from '@rnp/shared';
import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { patternBackground } from './theme-style';

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

function subscribeReducedMotion(onChange: () => void): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) return () => undefined;
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

/** True when the visitor asked the system for less motion. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReducedMotion,
    () => (typeof window !== 'undefined' && window.matchMedia?.(REDUCED_MOTION).matches) || false,
    () => false,
  );
}

/**
 * Whether this device should draw a WebGL scene: never with reduced motion, data saver,
 * few CPU cores or little memory, or without WebGL.
 */
export function canRender3d(reducedMotion: boolean): boolean {
  if (reducedMotion || typeof window === 'undefined') return false;
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { saveData?: boolean };
  };
  if (nav.connection?.saveData) return false;
  if (nav.hardwareConcurrency !== undefined && nav.hardwareConcurrency < 4) return false;
  if (nav.deviceMemory !== undefined && nav.deviceMemory < 4) return false;
  if (webglSupport === undefined) {
    try {
      const canvas = document.createElement('canvas');
      webglSupport = Boolean(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
    } catch {
      webglSupport = false;
    }
  }
  return webglSupport;
}

let webglSupport: boolean | undefined;

/** Pointer tilt: sets --crd-rx/--crd-ry on the element (max 14deg at intensity 1). */
export function useTilt(ref: RefObject<HTMLElement | null>, intensity: number, enabled: boolean) {
  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled || intensity <= 0) return;
    const max = 14 * intensity;
    const move = (event: PointerEvent) => {
      const box = el.getBoundingClientRect();
      const x = (event.clientX - box.left) / box.width - 0.5;
      const y = (event.clientY - box.top) / box.height - 0.5;
      el.style.setProperty('--crd-ry', `${(x * max).toFixed(2)}deg`);
      el.style.setProperty('--crd-rx', `${(-y * max).toFixed(2)}deg`);
    };
    const leave = () => {
      el.style.setProperty('--crd-ry', '0deg');
      el.style.setProperty('--crd-rx', '0deg');
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerleave', leave);
    return () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerleave', leave);
    };
  }, [ref, intensity, enabled]);
}

/** Adds .is-in to every .crd-reveal inside `root` when it scrolls into view. */
export function useScrollReveal(
  root: RefObject<HTMLElement | null>,
  enabled: boolean,
  key: string,
) {
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const items = [...el.querySelectorAll<HTMLElement>('.crd-reveal')];
    if (!enabled || typeof IntersectionObserver === 'undefined') {
      items.forEach((item) => item.classList.add('is-in'));
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-in');
            observer.unobserve(entry.target);
          }
        }
      },
      { rootMargin: '0px 0px -8% 0px' },
    );
    items.forEach((item) => observer.observe(item));
    return () => observer.disconnect();
  }, [root, enabled, key]);
}

/** The page background: solid, gradient, image, pattern, animated gradient, video or particles. */
export function CardBackground({
  theme,
  reducedMotion,
}: {
  theme: CardTheme;
  reducedMotion: boolean;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const bg = theme.background;
  const parallax = reducedMotion ? 0 : theme.effects.parallax;

  useEffect(() => {
    const el = layer.current;
    if (!el || parallax <= 0) return;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        el.style.transform = `translate3d(0, ${(-window.scrollY * parallax * 0.25).toFixed(1)}px, 0) scale(${1 + parallax * 0.15})`;
      });
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
    };
  }, [parallax]);

  const colors = theme.tokens.colors;
  let style: React.CSSProperties = { background: colors.background };
  let inner: React.ReactNode = null;
  let className = 'crd-bg';
  switch (bg.type) {
    case 'solid':
      style = { background: bg.color ?? colors.background };
      break;
    case 'gradient':
      style = { background: bg.gradient ?? colors.background };
      break;
    case 'image':
      inner = bg.src ? <img src={bg.src} alt="" /> : null;
      break;
    case 'pattern':
      style = patternBackground(bg.pattern ?? 'dots', bg.color ?? colors.background, colors.text);
      break;
    case 'animated-gradient': {
      const list = bg.colors ?? [colors.primary, colors.secondary];
      style = { background: `linear-gradient(120deg, ${list.join(', ')})` };
      if (!reducedMotion) className += ' crd-bg--animated';
      break;
    }
    case 'video':
      inner =
        bg.src && !reducedMotion ? (
          <video src={bg.src} autoPlay muted loop playsInline aria-hidden="true" />
        ) : null;
      break;
    case 'particles':
      style = { background: bg.color ?? colors.background };
      inner = reducedMotion ? null : (
        <Particles colors={bg.colors ?? [colors.primary, colors.accent]} speed={bg.speed} />
      );
      break;
  }
  return (
    <div className={className} style={style} aria-hidden="true">
      <div ref={layer} style={{ position: 'absolute', inset: 0 }}>
        {inner}
      </div>
    </div>
  );
}

/** A light 2D canvas of drifting dots (no WebGL). */
function Particles({ colors, speed }: { colors: string[]; speed: 'slow' | 'medium' | 'fast' }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    const factor = { slow: 0.15, medium: 0.3, fast: 0.6 }[speed];
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    let width = 0;
    let height = 0;
    const resize = () => {
      width = el.clientWidth;
      height = el.clientHeight;
      el.width = width * ratio;
      el.height = height * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    resize();
    const count = Math.min(70, Math.round((width * height) / 14000));
    const dots = Array.from({ length: count }, (_, i) => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: 1 + Math.random() * 2.5,
      vx: (Math.random() - 0.5) * factor,
      vy: (Math.random() - 0.5) * factor,
      color: colors[i % colors.length]!,
    }));
    let frame = 0;
    const draw = () => {
      ctx.clearRect(0, 0, width, height);
      for (const d of dots) {
        d.x = (d.x + d.vx + width) % width;
        d.y = (d.y + d.vy + height) % height;
        ctx.globalAlpha = 0.65;
        ctx.fillStyle = d.color;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.fill();
      }
      frame = requestAnimationFrame(draw);
    };
    draw();
    window.addEventListener('resize', resize);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
    };
  }, [colors, speed]);
  return <canvas ref={canvas} />;
}

/**
 * Loads the Three.js scene only when the theme has one and the device can draw it. Renders
 * nothing otherwise, so the card's normal header remains the fallback.
 */
export function ThreeSlot({
  theme,
  title,
  subtitle,
  logoUrl,
  reducedMotion,
}: {
  theme: CardTheme;
  title: string;
  subtitle: string;
  logoUrl: string | null;
  reducedMotion: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'idle' | 'ready' | 'failed'>('idle');
  const config = theme.three;
  const capable = useSyncExternalStore(
    () => () => undefined,
    () => canRender3d(reducedMotion),
    () => false,
  );

  useEffect(() => {
    const el = host.current;
    if (!config || !capable || !el) return;
    let dispose: (() => void) | null = null;
    let cancelled = false;
    import('./three-scene')
      .then(({ mountCardScene }) => {
        if (cancelled) return;
        dispose = mountCardScene(el, { config, theme, title, subtitle, logoUrl });
        setState('ready');
      })
      .catch(() => {
        if (!cancelled) setState('failed');
      });
    return () => {
      cancelled = true;
      dispose?.();
    };
  }, [config, capable, theme, title, subtitle, logoUrl]);

  if (!config || !capable || state === 'failed') return null;
  const hint =
    config.interaction === 'drag'
      ? 'Drag to turn'
      : config.interaction === 'tap-flip'
        ? 'Tap to flip'
        : null;
  return (
    <div
      ref={host}
      className="crd-scene"
      role="img"
      aria-label={`3D ${config.model === 'logo' ? 'logo' : 'card'} for ${title}`}
      data-state={state}
    >
      {hint && state === 'ready' ? <span className="crd-scene-hint">{hint}</span> : null}
    </div>
  );
}
