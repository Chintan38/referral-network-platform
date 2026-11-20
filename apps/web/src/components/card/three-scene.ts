/**
 * The Three.js scene of 3D themes. Loaded with a dynamic import only on capable devices, so
 * Three.js never reaches visitors who cannot or should not see it.
 */
import type { CardTheme } from '@rnp/shared';
import * as THREE from 'three';
import { readableOn } from './theme-style';

type SceneConfig = NonNullable<CardTheme['three']>;

export interface CardSceneOptions {
  config: SceneConfig;
  theme: CardTheme;
  title: string;
  subtitle: string;
  logoUrl: string | null;
}

function faceTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  draw(ctx);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join('') || '•'
  );
}

function material(config: SceneConfig, base: string, map: THREE.Texture | null): THREE.Material {
  const color = new THREE.Color(config.color ?? base);
  switch (config.material) {
    case 'paper':
      return new THREE.MeshStandardMaterial({
        color: map ? 0xffffff : color,
        map,
        roughness: 0.92,
        metalness: 0,
      });
    case 'plastic':
      return new THREE.MeshStandardMaterial({
        color: map ? 0xffffff : color,
        map,
        roughness: 0.35,
        metalness: 0.05,
      });
    case 'metal':
      return new THREE.MeshStandardMaterial({
        color: map ? 0xdddddd : color,
        map,
        roughness: 0.25,
        metalness: 0.9,
      });
    case 'gold-embossed':
      return new THREE.MeshStandardMaterial({
        color: new THREE.Color(config.color ?? '#d4a017'),
        map,
        bumpMap: map,
        bumpScale: 2,
        roughness: 0.3,
        metalness: 1,
      });
    case 'glass':
      return new THREE.MeshPhysicalMaterial({
        color,
        map,
        roughness: 0.05,
        metalness: 0,
        transmission: 0.85,
        thickness: 0.4,
        transparent: true,
        opacity: 0.9,
      });
  }
}

function addLights(scene: THREE.Scene, lighting: SceneConfig['lighting']) {
  if (lighting === 'soft') {
    scene.add(new THREE.HemisphereLight(0xffffff, 0x444466, 2.2));
    return;
  }
  if (lighting === 'dramatic') {
    scene.add(new THREE.AmbientLight(0xffffff, 0.25));
    const spot = new THREE.SpotLight(0xffffff, 60, 20, Math.PI / 6, 0.4);
    spot.position.set(3, 4, 5);
    scene.add(spot);
    return;
  }
  scene.add(new THREE.AmbientLight(0xffffff, 0.8));
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(3, 3, 5);
  const rim = new THREE.DirectionalLight(0xffffff, 1);
  rim.position.set(-4, -2, -3);
  scene.add(key, rim);
}

/** Mounts the scene into `host` and returns a function that removes it and frees the GPU. */
export function mountCardScene(host: HTMLElement, options: CardSceneOptions): () => void {
  const { config, theme, title, subtitle } = options;
  const colors = theme.tokens.colors;
  const width = Math.max(host.clientWidth, 200);
  const height = Math.max(host.clientHeight, 200);

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: 'low-power',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  host.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 100);
  camera.position.set(0, 0, 6.2);
  addLights(scene, config.lighting);

  const fontHeading = `'${theme.tokens.fonts.heading}', Georgia, serif`;
  const fontBody = `'${theme.tokens.fonts.body}', system-ui, sans-serif`;
  const disposables: Array<{ dispose: () => void }> = [];
  let object: THREE.Object3D;

  if (config.model === 'card') {
    const front = faceTexture(1024, 640, (ctx) => {
      const g = ctx.createLinearGradient(0, 0, 1024, 640);
      g.addColorStop(0, colors.primary);
      g.addColorStop(1, colors.secondary);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 1024, 640);
      const ink = readableOn(colors.primary);
      ctx.fillStyle = ink;
      ctx.font = `700 76px ${fontHeading}`;
      ctx.fillText(title.slice(0, 22), 72, 380);
      ctx.globalAlpha = 0.85;
      ctx.font = `500 40px ${fontBody}`;
      ctx.fillText(subtitle.slice(0, 40), 72, 450);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = colors.accent;
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(72, 490);
      ctx.lineTo(260, 490);
      ctx.stroke();
      ctx.font = `700 64px ${fontHeading}`;
      ctx.fillText(initials(title), 72, 150);
    });
    const back = faceTexture(1024, 640, (ctx) => {
      ctx.fillStyle = colors.surface;
      ctx.fillRect(0, 0, 1024, 640);
      ctx.fillStyle = colors.primary;
      ctx.font = `700 200px ${fontHeading}`;
      ctx.textAlign = 'center';
      ctx.fillText(initials(title), 512, 390);
    });
    const edge = material(config, colors.primary, null);
    const faceFront = material(config, colors.primary, front);
    const faceBack = material(config, colors.surface, back);
    const geometry = new THREE.BoxGeometry(3.4, 2.12, 0.05);
    const mesh = new THREE.Mesh(geometry, [edge, edge, edge, edge, faceFront, faceBack]);
    disposables.push(geometry, front, back, edge, faceFront, faceBack);
    object = mesh;
  } else {
    // A coin-like logo: an extruded disc with the logo or initials on its faces.
    const depth = 0.08 + config.logoExtrusion * 0.5;
    const face = faceTexture(512, 512, (ctx) => {
      ctx.fillStyle = config.color ?? colors.primary;
      ctx.fillRect(0, 0, 512, 512);
      ctx.fillStyle = readableOn(config.color ?? colors.primary);
      ctx.font = `700 190px ${fontHeading}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(initials(title), 256, 270);
    });
    if (options.logoUrl) {
      const image = new Image();
      image.onload = () => {
        const ctx = (face.image as HTMLCanvasElement).getContext('2d')!;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, 512, 512);
        const scale = Math.min(380 / image.width, 380 / image.height);
        const w = image.width * scale;
        const h = image.height * scale;
        ctx.drawImage(image, 256 - w / 2, 256 - h / 2, w, h);
        face.needsUpdate = true;
      };
      image.src = options.logoUrl;
    }
    const side = material(config, colors.primary, null);
    const cap = material(config, colors.primary, face);
    const geometry = new THREE.CylinderGeometry(1.15, 1.15, depth, 64);
    geometry.rotateX(Math.PI / 2);
    const mesh = new THREE.Mesh(geometry, [side, cap, cap]);
    disposables.push(geometry, face, side, cap);
    object = mesh;
  }
  scene.add(object);

  // Interaction
  let targetX = 0;
  let targetY = 0;
  let flipped = false;
  let dragging = false;
  let lastX = 0;
  let spin = 0;
  const el = renderer.domElement;
  const onPointerMove = (event: PointerEvent) => {
    const box = el.getBoundingClientRect();
    if (config.interaction === 'pointer') {
      targetY = ((event.clientX - box.left) / box.width - 0.5) * 0.9;
      targetX = ((event.clientY - box.top) / box.height - 0.5) * 0.6;
    } else if (config.interaction === 'drag' && dragging) {
      spin += (event.clientX - lastX) * 0.01;
      lastX = event.clientX;
    }
  };
  const onPointerDown = (event: PointerEvent) => {
    if (config.interaction === 'drag') {
      dragging = true;
      lastX = event.clientX;
      el.setPointerCapture(event.pointerId);
    }
  };
  const onPointerUp = () => {
    dragging = false;
  };
  const onClick = () => {
    if (config.interaction === 'tap-flip') flipped = !flipped;
  };
  el.addEventListener('pointermove', onPointerMove);
  el.addEventListener('pointerdown', onPointerDown);
  el.addEventListener('pointerup', onPointerUp);
  el.addEventListener('click', onClick);

  // Pause when off screen.
  let visible = true;
  const io = new IntersectionObserver(([entry]) => {
    visible = entry?.isIntersecting ?? true;
  });
  io.observe(host);

  const resize = new ResizeObserver(() => {
    const w = Math.max(host.clientWidth, 200);
    const h = Math.max(host.clientHeight, 200);
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  });
  resize.observe(host);

  const clock = new THREE.Clock();
  let frame = 0;
  const tick = () => {
    frame = requestAnimationFrame(tick);
    if (!visible) return;
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;
    if (config.interaction === 'drag') {
      if (!dragging) spin += dt * config.rotationSpeed * 0.6;
      object.rotation.y = spin;
    } else if (config.interaction === 'tap-flip') {
      const goal = flipped ? Math.PI : 0;
      object.rotation.y +=
        (goal + Math.sin(t * 0.8) * 0.12 * config.rotationSpeed - object.rotation.y) * 0.08;
    } else if (config.interaction === 'pointer') {
      object.rotation.y +=
        (targetY + Math.sin(t * 0.6) * 0.15 * config.rotationSpeed - object.rotation.y) * 0.08;
      object.rotation.x += (targetX - object.rotation.x) * 0.08;
    } else {
      object.rotation.y += dt * config.rotationSpeed * 0.6;
    }
    object.position.y = Math.sin(t * 1.2) * 0.06;
    renderer.render(scene, camera);
  };
  tick();

  return () => {
    cancelAnimationFrame(frame);
    io.disconnect();
    resize.disconnect();
    el.removeEventListener('pointermove', onPointerMove);
    el.removeEventListener('pointerdown', onPointerDown);
    el.removeEventListener('pointerup', onPointerUp);
    el.removeEventListener('click', onClick);
    disposables.forEach((d) => d.dispose());
    renderer.dispose();
    el.remove();
  };
}
