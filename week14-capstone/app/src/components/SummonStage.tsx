import React, { useEffect, useRef } from "react";
import * as THREE from "three";
import gsap from "gsap";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import type { ExtractionTier, NovelInfo } from "../data/types";
import { isCalm } from "../motion";
import { DISPLAY, canvasTexture } from "../three/book";
import { createRitual } from "../three/rituals";
import { TIER_COLOR, TIER_RANK, openingPlan } from "../three/tiers";

export type StagePhase = "seal" | "opening" | "ambient";

interface SummonStageProps {
  novel: NovelInfo;
  tiers: ExtractionTier[];
  phase: StagePhase;
  /** 0..1, насколько выполнен жест, срывающий печать. */
  chargeRef: React.MutableRefObject<number>;
  /** Сцену целиком закрывает герой: кадры не нужны. */
  paused: boolean;
  onBurst: () => void;
}

const SKY_FRAG = /* glsl */ `
  uniform float uTime, uPower, uAspect;
  uniform vec3 uColor, uStock;
  varying vec2 vUv;
  float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float noise(vec2 p){
    vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y);
  }
  float fbm(vec2 p){ float v = 0., a = .5; for(int i = 0; i < 4; i++){ v += a * noise(p); p = p * 2.03 + 7.1; a *= .5; } return v; }
  float stars(vec2 p, float d){
    vec2 i = floor(p), f = fract(p) - .5; float h = hash(i);
    vec2 o = vec2(hash(i + 3.1), hash(i + 9.7)) - .5;
    float tw = .55 + .45 * sin(uTime * (1. + h * 2.) + h * 40.);
    return step(d, h) * tw * smoothstep(.09, 0., length(f - o * .7));
  }
  void main(){
    vec2 p = (vUv - vec2(.5, .53)) * vec2(uAspect, 1.);
    float r = length(p);
    vec2 dir = p / max(r, .001);
    vec2 q = p * 1.7 + vec2(uTime * .012, -uTime * .02);
    float cloud = fbm(q + fbm(q * 1.4 + uTime * .02) * 1.3);
    vec3 col = uStock * .32;
    col += mix(uStock, uColor, .42) * pow(cloud, 2.8) * .95;
    col += uColor * exp(-r * 3.4) * (.12 + uPower * .5);
    float ray = noise(dir * 5. + uTime * .16) * noise(dir * 13. - uTime * .22);
    col += uColor * pow(ray, 2.) * 2.1 * uPower * smoothstep(1.25, .08, r);
    col += (stars(p * 17., .86) + stars(p * 34. + 5., .9) * .6) * mix(vec3(1.), uColor, .3) * .8;
    col *= 1. - smoothstep(.45, 1.25, r) * .72;
    gl_FragColor = vec4(col, 1.);
  }
`;

const SPARK_VERT = /* glsl */ `
  attribute vec4 aSeed;
  uniform float uTime, uPower, uScale;
  varying float vA;
  void main(){
    float life = fract(aSeed.x + uTime * (.05 + aSeed.y * .07));
    float ang = aSeed.z * 6.283 + life * (1.5 + aSeed.w * 2.5);
    float rad = (1.1 + aSeed.w * 4.4) * (.35 + life);
    vec3 p = vec3(cos(ang) * rad, -3.6 + life * 8., sin(ang) * rad * .55 - .8);
    vec4 mv = modelViewMatrix * vec4(p, 1.);
    vA = sin(life * 3.1416) * (.3 + uPower * .7);
    gl_PointSize = min(uScale * (.03 + aSeed.y * .055) / -mv.z, 26.);
    gl_Position = projectionMatrix * mv;
  }
`;
const SPARK_FRAG = /* glsl */ `
  uniform vec3 uColor; varying float vA;
  void main(){ float d = length(gl_PointCoord - .5); gl_FragColor = vec4(uColor * 1.5, smoothstep(.5, .0, d) * vA); }
`;

/** Печать: тонкие окружности, деления, звезда и название тома по кругу. */
function sealTexture(title: string) {
  return canvasTexture(1024, 1024, (c) => {
    c.translate(512, 512);
    c.strokeStyle = c.fillStyle = "#fff";
    const ring = (r: number, w: number) => {
      c.lineWidth = w;
      c.beginPath();
      c.arc(0, 0, r, 0, Math.PI * 2);
      c.stroke();
    };
    ring(500, 3);
    ring(486, 1.5);
    ring(404, 2);
    ring(330, 4);
    ring(318, 1.5);
    for (let i = 0; i < 120; i++) {
      c.save();
      c.rotate((i / 120) * Math.PI * 2);
      c.fillRect(-1, -486, i % 10 ? 2 : 4, i % 10 ? 10 : 22);
      c.restore();
    }
    c.lineWidth = 2;
    for (const skip of [3, 5]) {
      c.beginPath();
      for (let i = 0; i <= 12; i++) {
        const a = (i * skip * Math.PI * 2) / 12;
        c.lineTo(Math.sin(a) * 318, -Math.cos(a) * 318);
      }
      c.stroke();
    }
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI * 2) / 12;
      c.beginPath();
      c.arc(Math.sin(a) * 367, -Math.cos(a) * 367, i % 3 ? 5 : 13, 0, Math.PI * 2);
      if (i % 3) c.fill();
      else c.stroke();
    }
    c.font = `700 46px ${DISPLAY}`;
    c.textAlign = "center";
    const text = `${title.toUpperCase()}  ✦  `;
    const line = text.repeat(Math.max(1, Math.round(72 / text.length)));
    [...line].forEach((ch, i) => {
      c.save();
      c.rotate((i / line.length) * Math.PI * 2);
      c.fillText(ch, 0, -428);
      c.restore();
    });
  });
}

const PAGES = 84;

export const SummonStage: React.FC<SummonStageProps> = ({ novel, tiers, phase, chargeRef, paused, onBurst }) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const live = useRef({ phase, paused, onBurst });
  live.current = { phase, paused, onBurst };

  useEffect(() => {
    const host = hostRef.current!;
    const best = tiers.reduce<ExtractionTier>((a, b) => (TIER_RANK[b] > TIER_RANK[a] ? b : a), "MISS");
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ powerPreference: "high-performance" });
    } catch {
      // Без WebGL остаётся вёрстка: переходим к картам сразу после раскрытия.
      const id = window.setInterval(() => {
        if (live.current.phase === "opening") {
          window.clearInterval(id);
          live.current.onBurst();
        }
      }, 200);
      return () => window.clearInterval(id);
    }
    renderer.debug.checkShaderErrors = import.meta.env.DEV;
    host.appendChild(renderer.domElement);

    const disposables: { dispose(): void }[] = [];
    const keep = <T extends { dispose(): void }>(x: T) => {
      disposables.push(x);
      return x;
    };
    let disposed = false;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 80);
    const color = new THREE.Color(novel.accent);
    const colorGoal = color.clone();

    // Небо
    const sky = {
      uTime: { value: 0 },
      uPower: { value: 0 },
      uAspect: { value: 1 },
      uColor: { value: color },
      uStock: { value: new THREE.Color(novel.bg) },
    };
    const skyMesh = new THREE.Mesh(
      keep(new THREE.PlaneGeometry(2, 2)),
      keep(
        new THREE.ShaderMaterial({
          uniforms: sky,
          vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 1., 1.); }",
          fragmentShader: SKY_FRAG,
          depthTest: false,
          depthWrite: false,
        })
      )
    );
    skyMesh.frustumCulled = false;
    skyMesh.renderOrder = -10;
    scene.add(skyMesh);

    // Предмет, которым срывают печать этого тома
    const world = new THREE.Group();
    scene.add(world);
    const ritual = createRitual(novel, keep);
    world.add(ritual.group);
    scene.add(new THREE.HemisphereLight(0xfff4e2, 0x241c30, 1.7));
    const key = new THREE.DirectionalLight(0xfff0d8, 2.1);
    key.position.set(-3, 5, 6);
    scene.add(key);
    const inner = new THREE.PointLight(0xffffff, 0, 14, 1.6);
    inner.position.set(0.4, 0, 1.6);
    const rim = new THREE.PointLight(0xffffff, 26, 16, 2);
    rim.position.set(2.6, 2, -2.4);
    world.add(inner, rim);

    // Печати
    const additive = (map: THREE.Texture, opacity: number) =>
      keep(
        new THREE.MeshBasicMaterial({
          map,
          color,
          transparent: true,
          opacity,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
    const quad = keep(new THREE.PlaneGeometry(1, 1));
    const seals: { mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>; speed: number; size: number }[] = [];
    void document.fonts
      .load(`700 40px ${DISPLAY}`, novel.title)
      .catch(() => null)
      .then(() => {
        if (disposed) return;
        const tex = keep(sealTexture(novel.title));
        for (const [size, z, speed] of [
          [5.6, -0.9, 0.16],
          [9.4, -2.4, -0.09],
          [15, -4.6, 0.05],
        ]) {
          const mesh = new THREE.Mesh(quad, additive(tex, 0));
          mesh.position.z = z;
          world.add(mesh);
          seals.push({ mesh, speed, size });
        }
      });

    // Мягкие вспышки, столп света и следы метеоров
    const glowTex = keep(
      canvasTexture(256, 256, (c) => {
        const g = c.createRadialGradient(128, 128, 0, 128, 128, 128);
        g.addColorStop(0, "rgba(255,255,255,1)");
        g.addColorStop(0.25, "rgba(255,255,255,.42)");
        g.addColorStop(1, "rgba(255,255,255,0)");
        c.fillStyle = g;
        c.fillRect(0, 0, 256, 256);
      })
    );
    const beamTex = keep(
      canvasTexture(128, 256, (c) => {
        const img = c.createImageData(128, 256);
        for (let y = 0; y < 256; y++)
          for (let x = 0; x < 128; x++) {
            const u = 1 - Math.abs(x / 63.5 - 1);
            const v = Math.min(1, y / 120) * Math.min(1, (255 - y) / 24);
            const i = (y * 128 + x) * 4;
            img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
            img.data[i + 3] = 255 * u ** 2.4 * v;
          }
        c.putImageData(img, 0, 0);
      })
    );
    const glow = new THREE.Mesh(quad, additive(glowTex, 0));
    glow.position.set(0.2, 0, 0.5);
    const beam = new THREE.Mesh(quad, additive(beamTex, 0));
    beam.position.set(0, 3.4, -0.5);
    world.add(glow, beam);

    const meteors = tiers.map((tier, i) => {
      const mat = additive(beamTex, 0);
      mat.color = new THREE.Color(TIER_COLOR[tier]);
      const mesh = new THREE.Mesh(quad, mat);
      const spread = tiers.length > 1 ? (i - (tiers.length - 1) / 2) * 0.42 : 0;
      world.add(mesh);
      return { mesh, angle: spread };
    });

    // Вихрь страниц
    const pageGeo = keep(new THREE.PlaneGeometry(0.42, 0.6, 5, 1));
    const pp = pageGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pp.count; i++) pp.setZ(i, Math.sin(pp.getX(i) * 7) * 0.06);
    pageGeo.computeVertexNormals();
    const pageMat = keep(
      new THREE.MeshStandardMaterial({ color: 0xe9e1cf, side: THREE.DoubleSide, roughness: 1, emissive: color, emissiveIntensity: 0.12 })
    );
    const pages = new THREE.InstancedMesh(pageGeo, pageMat, PAGES);
    pages.frustumCulled = false;
    pages.visible = false;
    world.add(pages);
    const dummy = new THREE.Object3D();
    const drift = Array.from({ length: PAGES }, () => ({
      at: Math.random(),
      ang: Math.random() * Math.PI * 2,
      rad: 0.7 + Math.random() * 0.7,
      size: 0.6 + Math.random() * 0.7,
    }));

    // Искры
    const SPARKS = 420;
    const sparkGeo = keep(new THREE.BufferGeometry());
    const seeds = new Float32Array(SPARKS * 4).map(() => Math.random());
    sparkGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(SPARKS * 3), 3));
    sparkGeo.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 4));
    const spark = { uTime: { value: 0 }, uPower: { value: 0 }, uScale: { value: 800 }, uColor: { value: color } };
    const sparks = new THREE.Points(
      sparkGeo,
      keep(
        new THREE.ShaderMaterial({
          uniforms: spark,
          vertexShader: SPARK_VERT,
          fragmentShader: SPARK_FRAG,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      )
    );
    sparks.frustumCulled = false;
    world.add(sparks);

    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.6, 0.86);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());

    // Если видеокарта не успевает, снижаем плотность пикселей, а не частоту кадров.
    let ratio = Math.min(window.devicePixelRatio, 1.25);
    let baseZ = 10;
    const resize = () => {
      const w = host.clientWidth || 1;
      const h = host.clientHeight || 1;
      renderer.setPixelRatio(ratio);
      renderer.setSize(w, h);
      composer.setPixelRatio(ratio);
      composer.setSize(w, h);
      camera.aspect = sky.uAspect.value = w / h;
      baseZ = camera.aspect < 0.8 ? 13.5 : 10;
      camera.updateProjectionMatrix();
      spark.uScale.value = h * ratio;
    };
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    resize();

    const s = { open: 0, power: 0, vortex: 0, beam: 0, push: 0, shake: 0, meteor: 0, flash: 0, book: 1 };
    let timeline: gsap.core.Timeline | null = null;
    const startOpening = () => {
      const calm = isCalm();
      const plan = openingPlan(best);
      colorGoal.set(TIER_COLOR[best === "MISS" ? "MISS" : "R"]);
      timeline = gsap.timeline({ onComplete: () => live.current.onBurst() });
      timeline.to(s, { open: 2.45, duration: 1.1, ease: "power3.out" }, 0);
      timeline.to(s, { power: 0.45, beam: 0.55, duration: 0.9, ease: "power2.out" }, 0.1);
      timeline.to(s, { vortex: 1, duration: 1.2, ease: "power1.out" }, 0.25);
      plan.steps.forEach(({ at, tier }, i) => {
        timeline!.call(() => void colorGoal.set(TIER_COLOR[tier]), [], at);
        timeline!.fromTo(s, { flash: calm ? 0.2 : 0.8 }, { flash: 0, duration: 0.7, ease: "power2.out", immediateRender: false }, at);
        if (!calm) timeline!.fromTo(s, { shake: 0.13 }, { shake: 0.02, duration: 0.6, immediateRender: false }, at);
        timeline!.to(s, { power: 0.72 + i * 0.28, beam: 0.8 + i * 0.3, duration: 0.35, ease: "power2.out" }, at);
      });
      if (!calm) timeline.to(s, { push: 3.1, duration: plan.burst, ease: "power2.in" }, 0);
      timeline.to(s, { meteor: 1, duration: 0.85, ease: "power2.in" }, plan.burst - 0.85);
      timeline.to(s, { flash: calm ? 0.35 : 1.25, power: 1.3, duration: 0.22, ease: "power3.in" }, plan.burst - 0.22);
    };

    let raf = 0;
    let last = performance.now();
    let time = 0;
    let shownPhase: StagePhase = "seal";
    let slow = 0;
    let measured = 0;
    let spin = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const raw = now - last;
      last = now;
      const { phase: ph, paused: isPaused } = live.current;
      if (isPaused || document.hidden) return;
      const dt = Math.min(0.05, raw / 1000);
      const calm = isCalm();
      time += dt * (calm ? 0.35 : 1);

      if (raw < 250 && ratio > 0.65) {
        measured++;
        if (raw > 24) slow++;
        if (measured === 24) {
          if (slow > 10) {
            ratio = Math.max(0.65, ratio * 0.75);
            resize();
          }
          measured = slow = 0;
        }
      }

      if (ph !== shownPhase) {
        shownPhase = ph;
        if (ph === "opening") startOpening();
        if (ph === "ambient") {
          timeline?.kill();
          colorGoal.set(TIER_COLOR[best]);
          color.copy(colorGoal);
          Object.assign(s, { open: 0, power: 0.16, vortex: 0, beam: 0, push: 0, shake: 0, meteor: 0, flash: 0, book: 0 });
        }
      }

      const charge = ph === "seal" ? chargeRef.current : ph === "opening" ? 1 : 0;
      color.lerp(colorGoal, 1 - Math.exp(-7 * dt));
      const glowing = charge * 0.35 + s.power;
      sky.uTime.value = spark.uTime.value = time;
      sky.uPower.value = glowing + s.flash * 0.6;
      spark.uPower.value = Math.min(1.4, glowing + 0.1);
      bloom.strength = 0.3 + glowing * 0.22 + s.flash * 0.6;

      const jitter = calm ? 0 : charge * (ph === "seal" ? 0.022 : 0) + s.shake;
      ritual.group.visible = s.book > 0;
      ritual.group.scale.setScalar(camera.aspect < 0.8 ? 0.84 : 1);
      if (ritual.group.visible) {
        ritual.group.position.set(
          (Math.random() - 0.5) * jitter,
          0.5 + Math.sin(time * 1.1) * 0.05 + (Math.random() - 0.5) * jitter,
          0
        );
        // Пока печать не тронута, предмет сам показывает, куда его тянуть.
        const nudge = ph === "seal" && !calm ? Math.max(0, Math.sin(time * 1.9)) ** 6 * 0.07 * (1 - Math.min(1, charge * 8)) : 0;
        ritual.update(Math.min(1, charge + nudge), s.open / 2.45, time, dt, color);
      }
      inner.color.copy(color);
      rim.color.copy(color);
      inner.intensity = s.open * 1.5 * (0.4 + s.power);
      glow.material.opacity = Math.min(1, charge * 0.14 + s.open * 0.06 + s.flash * 0.85);
      glow.scale.setScalar(5 + s.power * 3 + s.flash * 15);
      glow.material.color.copy(color);
      beam.material.color.copy(color);
      pageMat.emissive.copy(color);
      beam.material.opacity = Math.min(1, s.beam);
      beam.scale.set(1.6 + s.beam * 2.6, 15, 1);

      spin += dt * (calm ? 0.4 : 1) * (1 + charge * 5 + s.power * 3);
      seals.forEach(({ mesh, speed, size }, i) => {
        mesh.rotation.z = spin * speed;
        mesh.material.color.copy(color);
        mesh.scale.setScalar(size * (1 + s.power * 0.12));
        const show = ph === "ambient" ? 0.1 : 0.2 + glowing * 0.5;
        mesh.material.opacity = Math.min(0.85, show * [1, 0.55, 0.3][i]);
      });

      pages.visible = s.vortex > 0.01;
      if (pages.visible) {
        for (let i = 0; i < PAGES; i++) {
          const d = drift[i];
          const life = (d.at + time * 0.3) % 1;
          const ang = d.ang + life * 5;
          const rad = (1.1 + life * 4) * d.rad;
          dummy.position.set(Math.cos(ang) * rad, -2.6 + life * 6.6, Math.sin(ang) * rad * 0.42 - 0.6);
          dummy.rotation.set(ang * 1.3 + i, ang, life * 7 + i);
          dummy.scale.setScalar(Math.sin(life * Math.PI) * s.vortex * d.size);
          dummy.updateMatrix();
          pages.setMatrixAt(i, dummy.matrix);
        }
        pages.instanceMatrix.needsUpdate = true;
      }

      for (const { mesh, angle } of meteors) {
        const m = s.meteor;
        mesh.visible = m > 0.001 && m < 0.999;
        const dist = m * 5.4;
        mesh.position.set(Math.sin(angle) * dist, 0.2 + Math.cos(angle) * dist * 0.8, 0.8);
        mesh.rotation.z = -angle;
        mesh.scale.set(0.35 + m * 0.4, 1 + m * 3.6, 1);
        mesh.material.opacity = Math.min(1, m * 3);
      }

      camera.position.set(
        Math.sin(time * 0.3) * 0.25 + (Math.random() - 0.5) * s.shake,
        0.2 + (Math.random() - 0.5) * s.shake,
        baseZ - charge * 0.5 - s.push
      );
      camera.lookAt(0, 0.15, 0);
      composer.render(dt);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      timeline?.kill();
      ro.disconnect();
      pages.dispose();
      disposables.forEach((d) => d.dispose());
      bloom.dispose();
      composer.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, [novel, tiers, chargeRef]);

  return <div ref={hostRef} className="summon__stage" aria-hidden="true" />;
};
