import React, { useEffect, useRef } from "react";
import * as THREE from "three";
import gsap from "gsap";

export type ExtractionTier = "MISS" | "R" | "SR" | "SSR";

interface LimbusWebGLStageProps {
  tier: ExtractionTier;
  launched: boolean;
  leverProgressRef: React.MutableRefObject<number>;
  skipped: boolean;
  onStatusChange: (stamp: string, isOverload?: boolean) => void;
  onFlash: (color: string, opacity: number, durationMs?: number) => void;
  onShatter: () => void;
  onRevealReady: () => void;
}

const TIER_PALETTE: Record<
  ExtractionTier,
  {
    primary: number;
    secondary: number;
    core: number;
    flashHex: string;
    label: string;
  }
> = {
  MISS: {
    primary: 0x64748b,
    secondary: 0x334155,
    core: 0x94a3b8,
    flashHex: "#94a3b8",
    label: "ЗЕРКАЛО ПОТУСКНЕЛО // ПУСТОЙ ОСКОЛОК [0]",
  },
  R: {
    primary: 0x14f1d9,
    secondary: 0x0284c7,
    core: 0xccfbf1,
    flashHex: "#99f6e4",
    label: "ИЗВЛЕЧЕНИЕ // 00 · ИДЕНТИЧНОСТЬ [R]",
  },
  SR: {
    primary: 0xff1e56,
    secondary: 0x9333ea,
    core: 0xffccd5,
    flashHex: "#fb7185",
    label: "РЕЗОНАНС ЗЕРКАЛА // 000 · ЭЛИТА [SR]",
  },
  SSR: {
    primary: 0xffb800,
    secondary: 0xff1744,
    core: 0xfffbeb,
    flashHex: "#fef08a",
    label: "⚠ E.G.O OVERLOAD // ЗОЛОТОЙ РАЗЛОМ [SSR]!",
  },
};

/* ─────────────────────────── Fast Pre-Baked Procedural Textures ─────────────────────────── */

function createGlowTexture(): THREE.CanvasTexture {
  const s = 128;
  const c = document.createElement("canvas");
  c.width = s;
  c.height = s;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.22, "rgba(255,255,255,0.75)");
  g.addColorStop(0.55, "rgba(255,255,255,0.18)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  return new THREE.CanvasTexture(c);
}

function createDanteClockTexture(): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d")!;
  const cx = size / 2;
  const cy = size / 2;

  ctx.clearRect(0, 0, size, size);
  ctx.shadowColor = "#ffffff";
  ctx.shadowBlur = 12;

  // Outer glowing gothic rings
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.arc(cx, cy, 232, 0, Math.PI * 2);
  ctx.stroke();

  ctx.lineWidth = 2;
  ctx.globalAlpha = 0.8;
  ctx.beginPath();
  ctx.arc(cx, cy, 220, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, 170, 0, Math.PI * 2);
  ctx.stroke();

  // Escapement ticks
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    const major = i % 5 === 0;
    const r0 = major ? 206 : 213;
    ctx.lineWidth = major ? 3 : 1.2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * 220, cy + Math.sin(a) * 220);
    ctx.stroke();
  }

  // 12-pointed Limbus inner sigil
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 12; i++) {
    const a1 = (i / 12) * Math.PI * 2;
    const a2 = ((i + 5) / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a1) * 168, cy + Math.sin(a1) * 168);
    ctx.lineTo(cx + Math.cos(a2) * 168, cy + Math.sin(a2) * 168);
    ctx.stroke();
  }

  // Roman numerals XII .. XI
  const ROMAN = ["XII", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"];
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#ffffff";
  ctx.font = "700 28px Georgia, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    ctx.save();
    ctx.translate(cx + Math.cos(a) * 194, cy + Math.sin(a) * 194);
    ctx.rotate(a + Math.PI / 2);
    ctx.fillText(ROMAN[i], 0, 0);
    ctx.restore();
  }

  return new THREE.CanvasTexture(c);
}

function createTunnelStreakTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;

  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, w, h);

  // Soft swirling nebula bands + crisp anime speed streaks (zero per-pixel fBM cost!)
  for (let i = 0; i < 110; i++) {
    const x = Math.random() * w;
    const y = Math.random() * h;
    const len = 45 + Math.random() * 190;
    const lw = 1 + Math.random() * 4.5;
    const grad = ctx.createLinearGradient(x, y, x, y + len);
    const alpha = 0.14 + Math.random() * 0.55;
    grad.addColorStop(0, "rgba(255,255,255,0)");
    grad.addColorStop(0.5, `rgba(255,255,255,${alpha.toFixed(2)})`);
    grad.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, lw, len);
    // Seamless vertical wrap
    if (y + len > h) {
      ctx.fillRect(x, y - h, lw, len);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  return tex;
}

function createCrackTexture(): THREE.CanvasTexture {
  const s = 512;
  const c = document.createElement("canvas");
  c.width = s;
  c.height = s;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, s, s);

  const cx = s / 2;
  const cy = s / 2;
  ctx.strokeStyle = "#ffffff";
  ctx.shadowColor = "#ffffff";
  ctx.shadowBlur = 10;

  // Draw 12 jagged branching fracture bolts from center
  for (let i = 0; i < 12; i++) {
    let ang = (i / 12) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
    let x = cx;
    let y = cy;
    ctx.lineWidth = i % 2 === 0 ? 4.5 : 2.5;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let step = 0; step < 7; step++) {
      const dist = 26 + Math.random() * 34;
      ang += (Math.random() - 0.5) * 0.55;
      x += Math.cos(ang) * dist;
      y += Math.sin(ang) * dist;
      ctx.lineTo(x, y);
      if (step === 2 || step === 4) {
        const bx = x + Math.cos(ang + 0.7) * 55;
        const by = y + Math.sin(ang + 0.7) * 55;
        ctx.moveTo(x, y);
        ctx.lineTo(bx, by);
        ctx.moveTo(x, y);
      }
    }
    ctx.stroke();
  }

  return new THREE.CanvasTexture(c);
}

/* ─────────────────────────── Ultra-Fast 1-Pass WebGL Component ─────────────────────────── */
export const LimbusWebGLStage: React.FC<LimbusWebGLStageProps> = ({
  tier,
  launched,
  leverProgressRef,
  skipped,
  onStatusChange,
  onFlash,
  onShatter,
  onRevealReady,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const skipTriggerRef = useRef<(() => void) | null>(null);
  const launchTriggerRef = useRef<(() => void) | null>(null);

  // Keep latest callbacks in refs so WebGL NEVER re-initializes on React re-renders!
  const cbRef = useRef({ onStatusChange, onFlash, onShatter, onRevealReady });
  cbRef.current = { onStatusChange, onFlash, onShatter, onRevealReady };

  useEffect(() => {
    if (launched && launchTriggerRef.current) {
      launchTriggerRef.current();
    }
  }, [launched]);

  useEffect(() => {
    if (skipped && skipTriggerRef.current) {
      skipTriggerRef.current();
    }
  }, [skipped]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const palette = TIER_PALETTE[tier];
    let width = window.innerWidth;
    let height = window.innerHeight;

    // 1. Lightweight Single-Pass WebGLRenderer (DPR=1 = 4x faster on HiDPI laptops, locked 60fps!)
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: false,
        powerPreference: "high-performance",
        alpha: false,
        stencil: false,
      });
    } catch {
      cbRef.current.onShatter();
      cbRef.current.onRevealReady();
      return;
    }

    renderer.setPixelRatio(1);
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.25;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x06030a);
    scene.fog = new THREE.FogExp2(0x06030a, 0.03);

    const camera = new THREE.PerspectiveCamera(58, width / height, 0.1, 120);
    camera.position.set(0, 0, 14.2);

    // Minimal fast lighting (1 ambient + 1 point light)
    scene.add(new THREE.AmbientLight(0x3a2438, 1.5));
    const coreLight = new THREE.PointLight(0xe11d48, 18, 40, 1.2);
    coreLight.position.set(0, 0, 3);
    scene.add(coreLight);

    // Pre-baked textures (total startup < 4ms!)
    const glowTex = createGlowTexture();
    const clockTex = createDanteClockTexture();
    const tunnelTex = createTunnelStreakTexture();
    const crackTex = createCrackTexture();

    // 2. Fast Scrolling Mirror Vortex Tunnel (1 texture lookup per pixel!)
    const tunnelGeo = new THREE.CylinderGeometry(16, 16, 68, 28, 1, true);
    tunnelGeo.rotateX(Math.PI / 2);
    const tunnelMat = new THREE.MeshBasicMaterial({
      map: tunnelTex,
      color: new THREE.Color(0xe11d48),
      side: THREE.BackSide,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const tunnelMesh = new THREE.Mesh(tunnelGeo, tunnelMat);
    tunnelMesh.position.z = -16;
    scene.add(tunnelMesh);

    // 3. Additive Core Bloom Halo Sprite (zero post-processing cost, blinding HDR look!)
    const haloMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: new THREE.Color(0xe11d48),
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const haloSprite = new THREE.Sprite(haloMat);
    haloSprite.scale.set(9.5, 9.5, 1);
    haloSprite.position.set(0, 0, -0.4);
    scene.add(haloSprite);

    const hotCoreMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: new THREE.Color(0xfffbeb),
      transparent: true,
      opacity: 0.35,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const hotCoreSprite = new THREE.Sprite(hotCoreMat);
    hotCoreSprite.scale.set(4.5, 4.5, 1);
    hotCoreSprite.position.set(0, 0, 0.5);
    scene.add(hotCoreSprite);

    // 4. Dante's XII 3D Clockwork Assembly
    const clockGroup = new THREE.Group();
    clockGroup.position.set(0, 0, -2.5);
    scene.add(clockGroup);

    const dialGeo = new THREE.PlaneGeometry(11.6, 11.6);
    const dialMat = new THREE.MeshBasicMaterial({
      map: clockTex,
      color: new THREE.Color(0xff3b5c),
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const dialMesh = new THREE.Mesh(dialGeo, dialMat);
    clockGroup.add(dialMesh);

    // Lightweight metallic gears (MeshLambertMaterial = super fast!)
    const gearMat = new THREE.MeshLambertMaterial({
      color: 0x4b332f,
      emissive: new THREE.Color(0x991b1b),
      emissiveIntensity: 0.55,
    });
    const outerGear = new THREE.Group();
    const outerRingGeo = new THREE.TorusGeometry(5.55, 0.14, 8, 44);
    outerGear.add(new THREE.Mesh(outerRingGeo, gearMat));
    const toothGeo = new THREE.BoxGeometry(0.28, 0.6, 0.22);
    const outerTeeth = new THREE.InstancedMesh(toothGeo, gearMat, 20);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      dummy.position.set(Math.cos(a) * 5.85, Math.sin(a) * 5.85, 0);
      dummy.rotation.set(0, 0, a - Math.PI / 2);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      outerTeeth.setMatrixAt(i, dummy.matrix);
    }
    outerGear.add(outerTeeth);
    clockGroup.add(outerGear);

    const innerGear = new THREE.Group();
    innerGear.position.z = 0.25;
    const innerRingGeo = new THREE.TorusGeometry(3.65, 0.11, 8, 36);
    innerGear.add(new THREE.Mesh(innerRingGeo, gearMat));
    const innerTeeth = new THREE.InstancedMesh(toothGeo, gearMat, 12);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      dummy.position.set(Math.cos(a) * 3.9, Math.sin(a) * 3.9, 0);
      dummy.rotation.set(0, 0, a - Math.PI / 2);
      dummy.scale.set(0.85, 0.8, 0.85);
      dummy.updateMatrix();
      innerTeeth.setMatrixAt(i, dummy.matrix);
    }
    innerGear.add(innerTeeth);
    clockGroup.add(innerGear);

    // Dante's Glowing Clock Hand
    const handGroup = new THREE.Group();
    handGroup.position.z = 0.4;
    const handGeo = new THREE.ConeGeometry(0.12, 4.4, 4);
    handGeo.translate(0, 1.9, 0);
    const handMat = new THREE.MeshBasicMaterial({ color: 0xfff3c4 });
    handGroup.add(new THREE.Mesh(handGeo, handMat));
    clockGroup.add(handGroup);

    // 5. Central 3D Faceted Obsidian Mirror Monolith + Glowing Crack Overlay
    const mirrorGroup = new THREE.Group();
    mirrorGroup.position.set(0, 0, 0.2);
    scene.add(mirrorGroup);

    const mirrorGeo = new THREE.OctahedronGeometry(2.15, 0);
    mirrorGeo.scale(0.68, 1.3, 0.42);
    const mirrorBodyMat = new THREE.MeshLambertMaterial({
      color: 0x100c1c,
      emissive: new THREE.Color(0x4c0519),
      emissiveIntensity: 0.7,
    });
    mirrorGroup.add(new THREE.Mesh(mirrorGeo, mirrorBodyMat));

    const mirrorEdgesGeo = new THREE.EdgesGeometry(mirrorGeo);
    const mirrorEdgesMat = new THREE.LineBasicMaterial({
      color: 0xffd166,
      transparent: true,
      opacity: 0.95,
    });
    mirrorGroup.add(new THREE.LineSegments(mirrorEdgesGeo, mirrorEdgesMat));

    // Glowing fracture plane layered flush on the mirror face (1 fast texture lookup!)
    const crackPlaneGeo = new THREE.PlaneGeometry(3.2, 5.2);
    const crackPlaneMat = new THREE.MeshBasicMaterial({
      map: crackTex,
      color: new THREE.Color(0xfffbeb),
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const crackPlane = new THREE.Mesh(crackPlaneGeo, crackPlaneMat);
    crackPlane.position.z = 0.95;
    mirrorGroup.add(crackPlane);

    // 6. 6 Heavy 3D Interlocked Metal Chains (72 InstancedMesh Torus links)
    const CHAIN_COUNT = 6;
    const LINKS_PER_CHAIN = 12;
    const TOTAL_LINKS = CHAIN_COUNT * LINKS_PER_CHAIN;
    const linkGeo = new THREE.TorusGeometry(0.22, 0.068, 6, 12);
    linkGeo.scale(1.45, 0.85, 1);
    const chainMat = new THREE.MeshLambertMaterial({
      color: 0x333846,
      emissive: new THREE.Color(0x991b1b),
      emissiveIntensity: 0.45,
    });
    const chainMesh = new THREE.InstancedMesh(linkGeo, chainMat, TOTAL_LINKS);
    scene.add(chainMesh);

    const chainAnchors = [
      new THREE.Vector3(-11.5, 6.8, 3.0),
      new THREE.Vector3(11.5, 6.8, 3.0),
      new THREE.Vector3(-11.5, -6.8, 3.0),
      new THREE.Vector3(11.5, -6.8, 3.0),
      new THREE.Vector3(-13.0, 0.0, 1.5),
      new THREE.Vector3(13.0, 0.0, 1.5),
    ];

    const linkStates = Array.from({ length: TOTAL_LINKS }, (_, idx) => ({
      chainIdx: Math.floor(idx / LINKS_PER_CHAIN),
      t: (idx % LINKS_PER_CHAIN) / (LINKS_PER_CHAIN - 1),
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      rot: new THREE.Euler(),
      vrot: new THREE.Vector3(
        (Math.random() - 0.5) * 9,
        (Math.random() - 0.5) * 9,
        (Math.random() - 0.5) * 9
      ),
    }));

    // 7. 10 Volumetric Additive 3D God-Ray Cones
    const godRaysGroup = new THREE.Group();
    const rayGeo = new THREE.ConeGeometry(1.1, 13, 10, 1, true);
    rayGeo.translate(0, 6.5, 0);
    const godRayMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xffb800),
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    for (let i = 0; i < 10; i++) {
      const ray = new THREE.Mesh(rayGeo, godRayMat);
      ray.rotation.z = (i / 10) * Math.PI * 2;
      ray.rotation.x = (Math.random() - 0.5) * 0.6;
      ray.scale.set(0.55 + Math.random() * 0.6, 0.8 + Math.random() * 0.5, 0.55);
      godRaysGroup.add(ray);
    }
    scene.add(godRaysGroup);

    // 8. Fast 3D Expanding Shockwave Ring (0.05ms instead of full-screen post-processing!)
    const ringGeo = new THREE.RingGeometry(0.72, 1.0, 48);
    const ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xfffbeb),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const shockRing = new THREE.Mesh(ringGeo, ringMat);
    shockRing.position.z = 1.2;
    scene.add(shockRing);

    // 9. 52 Exploding 3D Mirror Crystal Shards
    const SHARD_COUNT = 52;
    const shardGeo = new THREE.TetrahedronGeometry(0.46, 0);
    shardGeo.scale(1.65, 0.72, 0.22);
    const shardMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      emissive: new THREE.Color(palette.primary),
      emissiveIntensity: 1.1,
    });
    const shardMesh = new THREE.InstancedMesh(shardGeo, shardMat, SHARD_COUNT);
    shardMesh.visible = false;
    scene.add(shardMesh);

    const shardData = Array.from({ length: SHARD_COUNT }, () => {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const speed = 8 + Math.random() * 18;
      return {
        pos: new THREE.Vector3(
          (Math.random() - 0.5) * 1.6,
          (Math.random() - 0.5) * 2.6,
          (Math.random() - 0.5) * 0.6
        ),
        vel: new THREE.Vector3(
          Math.sin(phi) * Math.cos(theta) * speed,
          Math.sin(phi) * Math.sin(theta) * speed + 1.5,
          Math.abs(Math.cos(phi)) * speed * 1.15 + 4
        ),
        rot: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6),
        vrot: new THREE.Vector3(
          (Math.random() - 0.5) * 10,
          (Math.random() - 0.5) * 10,
          (Math.random() - 0.5) * 10
        ),
        scale: 0.5 + Math.random() * 1.4,
      };
    });

    // 10. 360 Crisp Glowing GPU Sparks (additive soft sprite points — blazing fast!)
    const SPARK_COUNT = 360;
    const sparkPos = new Float32Array(SPARK_COUNT * 3);
    const sparkMeta = Array.from({ length: SPARK_COUNT }, () => ({
      angle: Math.random() * Math.PI * 2,
      radius: 1.6 + Math.random() * 13,
      z: (Math.random() - 0.5) * 22,
      speed: 0.7 + Math.random() * 2.3,
      burstVel: new THREE.Vector3(
        (Math.random() - 0.5) * 24,
        (Math.random() - 0.5) * 24,
        (Math.random() - 0.2) * 18
      ),
    }));
    for (let i = 0; i < SPARK_COUNT; i++) {
      const m = sparkMeta[i];
      sparkPos[i * 3] = Math.cos(m.angle) * m.radius;
      sparkPos[i * 3 + 1] = Math.sin(m.angle) * m.radius;
      sparkPos[i * 3 + 2] = m.z;
    }
    const sparkGeo = new THREE.BufferGeometry();
    sparkGeo.setAttribute("position", new THREE.BufferAttribute(sparkPos, 3));
    const sparkMat = new THREE.PointsMaterial({
      map: glowTex,
      color: new THREE.Color(0xff4d6d),
      size: 0.62,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    const sparkPoints = new THREE.Points(sparkGeo, sparkMat);
    scene.add(sparkPoints);

    // 11. 5 Arcing 3D Lightning Bolts
    const BOLT_COUNT = 5;
    const BOLT_SEGS = 10;
    const boltMat = new THREE.LineBasicMaterial({
      color: 0xfff3b0,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
    });
    const bolts: THREE.Line[] = [];
    for (let b = 0; b < BOLT_COUNT; b++) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(BOLT_SEGS * 3), 3));
      const line = new THREE.Line(g, boltMat);
      scene.add(line);
      bolts.push(line);
    }

    const updateBolts = () => {
      for (let b = 0; b < BOLT_COUNT; b++) {
        const attr = bolts[b].geometry.getAttribute("position") as THREE.BufferAttribute;
        const arr = attr.array as Float32Array;
        const baseAngle = (b / BOLT_COUNT) * Math.PI * 2 + Math.random() * 0.45;
        const reach = 5.2 + Math.random() * 2.2;
        for (let s = 0; s < BOLT_SEGS; s++) {
          const frac = s / (BOLT_SEGS - 1);
          const jitter = frac > 0.08 && frac < 0.92 ? 0.55 : 0;
          arr[s * 3] = Math.cos(baseAngle) * reach * frac + (Math.random() - 0.5) * jitter;
          arr[s * 3 + 1] = Math.sin(baseAngle) * reach * frac + (Math.random() - 0.5) * jitter;
          arr[s * 3 + 2] = 0.4 + (Math.random() - 0.5) * jitter * 0.5;
        }
        attr.needsUpdate = true;
      }
    };

    // 12. Animation State & GSAP Choreography
    const animState = {
      launched: false,
      chainTension: 0.08,
      chainBroken: false,
      shattered: false,
      idleMode: false,
      sparkMode: "inward" as "inward" | "burst" | "drift",
      gearSpeed: 0.55,
      handAngle: 0.0,
      camShake: 0.0,
      boltIntensity: 0.0,
      tunnelSpeed: 0.38,
      mirrorShake: 0.0,
    };

    const setTheme = (hexPrimary: number, hexCore: number) => {
      const c1 = new THREE.Color(hexPrimary);
      const cCore = new THREE.Color(hexCore);
      gsap.to(tunnelMat.color, { r: c1.r, g: c1.g, b: c1.b, duration: 0.35 });
      gsap.to(haloMat.color, { r: c1.r, g: c1.g, b: c1.b, duration: 0.35 });
      gsap.to(dialMat.color, { r: c1.r, g: c1.g, b: c1.b, duration: 0.35 });
      gsap.to(godRayMat.color, { r: c1.r, g: c1.g, b: c1.b, duration: 0.35 });
      gsap.to(sparkMat.color, { r: c1.r, g: c1.g, b: c1.b, duration: 0.35 });
      gsap.to(coreLight.color, { r: c1.r, g: c1.g, b: c1.b, duration: 0.35 });
      gsap.to(gearMat.emissive, { r: c1.r, g: c1.g, b: c1.b, duration: 0.35 });
      gsap.to(chainMat.emissive, { r: c1.r, g: c1.g, b: c1.b, duration: 0.35 });
      gsap.to(mirrorBodyMat.emissive, { r: c1.r, g: c1.g, b: c1.b, duration: 0.35 });
      mirrorEdgesMat.color.copy(cCore);
      crackPlaneMat.color.copy(cCore);
      boltMat.color.copy(cCore);
      ringMat.color.copy(cCore);
    };

    const fireShockRing = (maxScale = 18, duration = 0.62) => {
      shockRing.scale.setScalar(0.8);
      ringMat.opacity = 0.92;
      gsap.to(shockRing.scale, { x: maxScale, y: maxScale, z: 1, duration, ease: "power2.out" });
      gsap.to(ringMat, { opacity: 0, duration, ease: "power2.out" });
    };

    const enterRevealedBackdrop = () => {
      animState.shattered = true;
      animState.chainBroken = true;
      animState.idleMode = true;
      animState.sparkMode = "drift";
      mirrorGroup.visible = false;
      chainMesh.visible = false;
      shardMesh.visible = false;
      godRaysGroup.visible = false;
      boltMat.opacity = 0;
      setTheme(palette.primary, palette.core);
      haloSprite.scale.set(13, 13, 1);
      haloMat.opacity = tier === "MISS" ? 0.22 : tier === "SSR" ? 0.62 : 0.42;
      hotCoreMat.opacity = 0.0;
      tunnelMat.opacity = tier === "MISS" ? 0.18 : 0.36;
      animState.tunnelSpeed = 0.18;
      animState.gearSpeed = 0.22;
      animState.camShake = 0;
      camera.position.set(0, 0, 9.4);
      camera.fov = 56;
      camera.updateProjectionMatrix();
    };

    const tl = gsap.timeline({ paused: true });

    launchTriggerRef.current = () => {
      if (animState.launched) return;
      animState.launched = true;
      tl.play(0);
    };

    skipTriggerRef.current = () => {
      animState.launched = true;
      tl.kill();
      enterRevealedBackdrop();
      cbRef.current.onRevealReady();
    };

    // Initial Standby before lever is pulled
    cbRef.current.onStatusChange("МЕФИСТОФЕЛЬ // ПОТЯНИТЕ РЫЧАГ ВНИЗ ДЛЯ РАЗЛОМА", false);

    // ACT I (0.0s -> 0.55s): Lever locked — sudden surge down Mephistopheles Corridor
    tl.call(
      () => cbRef.current.onStatusChange("МЕФИСТОФЕЛЬ // ЗАПУСК ЗЕРКАЛЬНОГО ДВИГАТЕЛЯ…", false),
      undefined,
      0
    )
      .to(camera.position, { z: 7.4, duration: 0.55, ease: "power3.out" }, 0)
      .to(
        camera,
        { fov: 68, duration: 0.55, ease: "power2.inOut", onUpdate: () => camera.updateProjectionMatrix() },
        0
      )
      .to(animState, { chainTension: 1.0, gearSpeed: 2.8, handAngle: -Math.PI * 1.9, duration: 0.55, ease: "power2.in" }, 0)
      .to(crackPlaneMat, { opacity: 0.65, duration: 0.4 }, 0.1)
      .to(haloSprite.scale, { x: 13, y: 13, duration: 0.5 }, 0);

    // ACT II (0.55s -> 1.15s): First Fracture (Teal Fake-Out for SSR, or direct tier color)
    tl.call(
      () => {
        if (tier === "SSR") {
          setTheme(0x14f1d9, 0xccfbf1);
          cbRef.current.onStatusChange("СИНХРОНИЗАЦИЯ // ОБНАРУЖЕНА ИДЕНТИЧНОСТЬ [00]…", false);
        } else if (tier === "MISS") {
          setTheme(0x475569, 0x94a3b8);
          cbRef.current.onStatusChange("СИГНАЛ ЗАТУХАЕТ // ОТРАЖЕНИЕ НЕСТАБИЛЬНО…", false);
        } else {
          setTheme(palette.primary, palette.core);
          cbRef.current.onStatusChange(palette.label, false);
        }
      },
      undefined,
      0.55
    )
      .to(godRayMat, { opacity: tier === "MISS" ? 0.08 : 0.4, duration: 0.45 }, 0.55)
      .to(animState, { handAngle: -Math.PI * 2.8, camShake: 0.14, mirrorShake: 0.16, duration: 0.55 }, 0.55)
      .to(chainMat, { emissiveIntensity: tier === "MISS" ? 0.15 : 1.6, duration: 0.45 }, 0.58);

    // ACT III: LIMBUS FAKE-OUT OVERLOAD (for SSR at 1.15s -> 1.92s)
    const shatterTime = tier === "SSR" ? 1.92 : 1.42;

    if (tier === "SSR") {
      tl.call(
        () => {
          cbRef.current.onStatusChange(palette.label, true);
          setTheme(palette.primary, palette.core);
          fireShockRing(14, 0.5);
          cbRef.current.onFlash("#ffb800", 0.55, 200);
        },
        undefined,
        1.15
      )
        .to(animState, { gearSpeed: 5.8, handAngle: -Math.PI * 5.6, camShake: 0.38, boltIntensity: 1.0, tunnelSpeed: 2.6, mirrorShake: 0.35, duration: 0.72, ease: "power3.in" }, 1.15)
        .to(crackPlaneMat, { opacity: 1.0, duration: 0.45 }, 1.15)
        .to(godRayMat, { opacity: 0.75, duration: 0.5 }, 1.15)
        .to(haloSprite.scale, { x: 18, y: 18, duration: 0.65, ease: "power2.in" }, 1.15)
        .to(haloMat, { opacity: 0.95, duration: 0.55 }, 1.15)
        .to(hotCoreSprite.scale, { x: 11, y: 11, duration: 0.65, ease: "power2.in" }, 1.15)
        .to(hotCoreMat, { opacity: 0.95, duration: 0.55 }, 1.15)
        .to(camera.position, { z: 6.1, duration: 0.72, ease: "power2.in" }, 1.15);
    } else {
      tl.to(crackPlaneMat, { opacity: tier === "MISS" ? 0.5 : 0.95, duration: 0.32 }, 1.08)
        .to(animState, { camShake: tier === "MISS" ? 0.08 : 0.24, boltIntensity: tier === "SR" ? 0.85 : 0.25, mirrorShake: 0.25, duration: 0.32 }, 1.08)
        .to(haloSprite.scale, { x: tier === "MISS" ? 7 : 15, y: tier === "MISS" ? 7 : 15, duration: 0.32 }, 1.08)
        .to(hotCoreMat, { opacity: tier === "MISS" ? 0.15 : 0.8, duration: 0.32 }, 1.08)
        .to(camera.position, { z: 6.6, duration: 0.32 }, 1.08);
    }

    // ACT IV: FULL MIRROR SHATTER -> 52 3D SHARDS + SHOCKWAVE RING + HDR FLASH!
    tl.call(
      () => {
        animState.shattered = true;
        animState.chainBroken = true;
        animState.sparkMode = "burst";
        animState.boltIntensity = 0;
        boltMat.opacity = 0;

        mirrorGroup.visible = false;
        shardMesh.visible = true;
        shardMat.emissive.setHex(palette.primary);

        for (const ls of linkStates) {
          const dir = ls.pos.clone().normalize();
          ls.vel.copy(dir).multiplyScalar(9 + Math.random() * 14);
          ls.vel.z += 3 + Math.random() * 5;
        }

        fireShockRing(22, 0.7);
        cbRef.current.onFlash(palette.flashHex, tier === "SSR" ? 0.98 : tier === "MISS" ? 0.45 : 0.85, 340);
        cbRef.current.onShatter();
      },
      undefined,
      shatterTime
    )
      .to(godRayMat, { opacity: 0.0, duration: 0.4 }, shatterTime)
      .to(hotCoreMat, { opacity: 0.0, duration: 0.45 }, shatterTime + 0.05)
      .to(haloMat, { opacity: tier === "MISS" ? 0.22 : tier === "SSR" ? 0.62 : 0.42, duration: 0.7 }, shatterTime + 0.1)
      .to(haloSprite.scale, { x: 13, y: 13, duration: 0.7 }, shatterTime + 0.1)
      .to(camera.position, { z: 9.4, duration: 0.75, ease: "power3.out" }, shatterTime)
      .to(
        camera,
        { fov: 56, duration: 0.75, ease: "power3.out", onUpdate: () => camera.updateProjectionMatrix() },
        shatterTime
      )
      .to(animState, { camShake: 0, gearSpeed: 0.22, tunnelSpeed: 0.18, duration: 0.7, ease: "power2.out" }, shatterTime + 0.1)
      .to(tunnelMat, { opacity: tier === "MISS" ? 0.18 : 0.36, duration: 0.7 }, shatterTime + 0.1)
      .call(
        () => {
          animState.sparkMode = "drift";
          animState.idleMode = true;
          cbRef.current.onRevealReady();
        },
        undefined,
        shatterTime + 0.32
      );

    // 13. Silky 60fps Single-Pass Render Loop
    const timer = new THREE.Timer();
    timer.connect(document);

    const onResize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
    };
    window.addEventListener("resize", onResize);

    const tmpTarget = new THREE.Vector3();
    const tmpQuat = new THREE.Quaternion();
    const upVec = new THREE.Vector3(0, 1, 0);
    let lastIdleFrame = 0;

    const animate = () => {
      timer.update();
      const elapsed = timer.getElapsed();

      // Throttle gentle background to ~30fps AFTER card is revealed so HoloCard hover is ultra-snappy!
      if (animState.idleMode && !shardMesh.visible && !chainMesh.visible) {
        if (elapsed - lastIdleFrame < 0.032) return;
        lastIdleFrame = elapsed;
      }

      const dt = Math.min(timer.getDelta(), 0.05);

      // Interactive Mephistopheles Lever Tension (while waiting for user pull!)
      if (!animState.launched) {
        const p = Math.max(0, Math.min(1, leverProgressRef.current));
        animState.chainTension = 0.08 + p * 0.92;
        animState.gearSpeed = 0.55 + p * 4.4;
        animState.tunnelSpeed = 0.35 + p * 2.1;
        animState.mirrorShake = p * 0.22;
        animState.camShake = p > 0.25 ? (p - 0.25) * 0.16 : 0;
        animState.handAngle = -p * Math.PI * 1.65;
        crackPlaneMat.opacity = p * 0.62;
        chainMat.emissiveIntensity = 0.35 + p * 1.45;
        haloSprite.scale.setScalar(9.5 + p * 4.8);
        camera.position.z += ((13.8 - p * 4.4) - camera.position.z) * 0.18;
      }

      // Scroll tunnel streaks (just UV offset — 0 GPU overhead!)
      tunnelTex.offset.y -= dt * animState.tunnelSpeed;
      tunnelMesh.rotation.z += dt * 0.12 * animState.gearSpeed;

      // Rotate Dante clockwork
      outerGear.rotation.z += dt * 0.32 * animState.gearSpeed;
      innerGear.rotation.z -= dt * 0.54 * animState.gearSpeed;
      dialMesh.rotation.z += dt * 0.06 * animState.gearSpeed;
      handGroup.rotation.z = animState.handAngle;

      // Mirror hover + vibration
      if (mirrorGroup.visible) {
        mirrorGroup.rotation.y = Math.sin(elapsed * 1.6) * 0.35;
        mirrorGroup.position.x = (Math.random() - 0.5) * animState.mirrorShake;
        mirrorGroup.position.y = (Math.random() - 0.5) * animState.mirrorShake;
        godRaysGroup.rotation.z += dt * 0.55;
      }

      // Arcing lightning bolts
      if (animState.boltIntensity > 0.02) {
        boltMat.opacity = animState.boltIntensity * (0.55 + Math.random() * 0.45);
        updateBolts();
      } else {
        boltMat.opacity = 0;
      }

      // Update 72 3D Chain Links
      if (chainMesh.visible) {
        let anyVisible = false;
        for (let i = 0; i < TOTAL_LINKS; i++) {
          const ls = linkStates[i];
          if (!animState.chainBroken) {
            anyVisible = true;
            const anchor = chainAnchors[ls.chainIdx];
            const endPt = anchor.clone().normalize().multiplyScalar(1.35);
            endPt.z = 0.2;
            ls.pos.lerpVectors(anchor, endPt, ls.t);
            const sag = Math.sin(ls.t * Math.PI) * (1.0 - animState.chainTension * 0.85) * 0.9;
            ls.pos.y -= sag;
            if (animState.chainTension > 0.3) {
              const vib = (animState.chainTension - 0.3) * 0.14;
              ls.pos.x += (Math.random() - 0.5) * vib;
              ls.pos.y += (Math.random() - 0.5) * vib;
            }
            tmpTarget.subVectors(endPt, anchor).normalize();
            tmpQuat.setFromUnitVectors(upVec, tmpTarget);
            dummy.position.copy(ls.pos);
            dummy.quaternion.copy(tmpQuat);
            if (i % 2 === 1) dummy.rotateY(Math.PI / 2);
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();
            chainMesh.setMatrixAt(i, dummy.matrix);
          } else {
            ls.vel.y -= 17 * dt;
            ls.pos.addScaledVector(ls.vel, dt);
            ls.rot.x += ls.vrot.x * dt;
            ls.rot.y += ls.vrot.y * dt;
            ls.rot.z += ls.vrot.z * dt;
            if (ls.pos.lengthSq() < 420) anyVisible = true;
            dummy.position.copy(ls.pos);
            dummy.rotation.copy(ls.rot);
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();
            chainMesh.setMatrixAt(i, dummy.matrix);
          }
        }
        chainMesh.instanceMatrix.needsUpdate = true;
        if (animState.chainBroken && !anyVisible) chainMesh.visible = false;
      }

      // Update 52 exploding 3D shards
      if (shardMesh.visible) {
        let vis = 0;
        for (let i = 0; i < SHARD_COUNT; i++) {
          const sd = shardData[i];
          sd.vel.y -= 10 * dt;
          sd.pos.addScaledVector(sd.vel, dt);
          sd.rot.x += sd.vrot.x * dt;
          sd.rot.y += sd.vrot.y * dt;
          sd.rot.z += sd.vrot.z * dt;
          if (sd.pos.z < 16 && sd.pos.y > -18) vis++;
          dummy.position.copy(sd.pos);
          dummy.rotation.copy(sd.rot);
          dummy.scale.setScalar(sd.scale);
          dummy.updateMatrix();
          shardMesh.setMatrixAt(i, dummy.matrix);
        }
        shardMesh.instanceMatrix.needsUpdate = true;
        if (vis === 0) shardMesh.visible = false;
      }

      // Update 360 glowing sparks
      const posAttr = sparkGeo.getAttribute("position") as THREE.BufferAttribute;
      const pArr = posAttr.array as Float32Array;
      for (let i = 0; i < SPARK_COUNT; i++) {
        const m = sparkMeta[i];
        if (animState.sparkMode === "inward") {
          m.angle += dt * m.speed * 1.4;
          m.radius -= dt * m.speed * 2.5;
          if (m.radius < 0.4) m.radius = 12 + Math.random() * 4;
          pArr[i * 3] = Math.cos(m.angle) * m.radius;
          pArr[i * 3 + 1] = Math.sin(m.angle) * m.radius;
          pArr[i * 3 + 2] = m.z * (m.radius / 13);
        } else if (animState.sparkMode === "burst") {
          pArr[i * 3] += m.burstVel.x * dt;
          pArr[i * 3 + 1] += m.burstVel.y * dt;
          pArr[i * 3 + 2] += m.burstVel.z * dt;
          m.burstVel.multiplyScalar(0.95);
        } else {
          pArr[i * 3 + 1] += dt * (0.5 + m.speed * 0.45);
          pArr[i * 3] += Math.sin(elapsed + m.angle) * dt * 0.3;
          if (pArr[i * 3 + 1] > 10) {
            pArr[i * 3 + 1] = -10;
            pArr[i * 3] = (Math.random() - 0.5) * 18;
            pArr[i * 3 + 2] = -5 + Math.random() * 6;
          }
        }
      }
      posAttr.needsUpdate = true;

      // Camera shake
      if (animState.camShake > 0.002) {
        camera.position.x = (Math.random() - 0.5) * animState.camShake;
        camera.position.y = (Math.random() - 0.5) * animState.camShake;
      } else {
        camera.position.x *= 0.85;
        camera.position.y *= 0.85;
      }
      camera.lookAt(0, 0, 0);

      renderer.render(scene, camera);
    };

    renderer.setAnimationLoop(animate);

    return () => {
      skipTriggerRef.current = null;
      tl.kill();
      renderer.setAnimationLoop(null);
      window.removeEventListener("resize", onResize);
      timer.dispose();

      glowTex.dispose();
      clockTex.dispose();
      tunnelTex.dispose();
      crackTex.dispose();
      tunnelGeo.dispose();
      tunnelMat.dispose();
      haloMat.dispose();
      hotCoreMat.dispose();
      dialGeo.dispose();
      dialMat.dispose();
      gearMat.dispose();
      outerRingGeo.dispose();
      innerRingGeo.dispose();
      toothGeo.dispose();
      handGeo.dispose();
      handMat.dispose();
      mirrorGeo.dispose();
      mirrorBodyMat.dispose();
      mirrorEdgesGeo.dispose();
      mirrorEdgesMat.dispose();
      crackPlaneGeo.dispose();
      crackPlaneMat.dispose();
      linkGeo.dispose();
      chainMat.dispose();
      rayGeo.dispose();
      godRayMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      shardGeo.dispose();
      shardMat.dispose();
      sparkGeo.dispose();
      sparkMat.dispose();
      boltMat.dispose();
      bolts.forEach((b) => b.geometry.dispose());
      renderer.dispose();
    };
  }, [tier]);

  return <div ref={containerRef} className="limbus-webgl-host" />;
};
