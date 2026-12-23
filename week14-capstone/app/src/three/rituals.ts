import * as THREE from "three";
import type { NovelInfo } from "../data/types";
import { DISPLAY, canvasTexture } from "./book";

type Keep = <T extends { dispose(): void }>(x: T) => T;

export interface Ritual {
  group: THREE.Group;
  /**
   * c — насколько выполнен жест (0..1), o — раскрытие после него (0..1),
   * light — текущий цвет света редкости.
   */
  update(c: number, o: number, t: number, dt: number, light: THREE.Color): void;
}

const mix = THREE.MathUtils.lerp;
const ramp = (x: number, a: number, b: number) => THREE.MathUtils.smoothstep(x, a, b);

/** Мелкие помощники: каждая геометрия и материал сразу попадают в список на очистку. */
function workshop(keep: Keep) {
  const std = (color: THREE.ColorRepresentation, roughness = 0.6, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}) =>
    keep(new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra }));
  const lit = (extra: THREE.MeshBasicMaterialParameters = {}) => keep(new THREE.MeshBasicMaterial({ color: 0, ...extra }));
  const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(keep(geo), mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };
  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
  const rod = (r: number, h: number, r2 = r, seg = 28) => new THREE.CylinderGeometry(r, r2, h, seg);
  const tex = (w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) => keep(canvasTexture(w, h, draw));
  return { std, lit, add, box, rod, tex };
}

function star(c: CanvasRenderingContext2D, x: number, y: number, r: number, points = 4, waist = 0.28) {
  c.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const a = (i * Math.PI) / points;
    const k = i % 2 ? r * waist : r;
    c.lineTo(x + Math.sin(a) * k, y - Math.cos(a) * k);
  }
  c.closePath();
  c.fill();
}

function circle(c: CanvasRenderingContext2D, x: number, y: number, r: number, fill = false) {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  if (fill) c.fill();
  else c.stroke();
}

function label(c: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, max = 9999) {
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.font = `800 ${size}px ${DISPLAY}`;
  c.fillText(text, x, y, max);
}

/** Шероховатость и потёртости поверх заливки. */
function grain(c: CanvasRenderingContext2D, w: number, h: number, n: number, dark: string, pale: string, long = 40) {
  for (let i = 0; i < n; i++) {
    c.fillStyle = i % 2 ? dark : pale;
    c.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 2 + Math.random() * long);
  }
}

// ───────────── Повелитель тайн: карта Таро ─────────────
function tarot(novel: NovelInfo, keep: Keep): Ritual {
  const { std, add, box, tex } = workshop(keep);
  const group = new THREE.Group();
  const frame = (c: CanvasRenderingContext2D) => {
    c.lineWidth = 8;
    c.strokeRect(26, 26, 460, 780);
    c.lineWidth = 2.5;
    c.strokeRect(42, 42, 428, 748);
    for (const [x, y] of [[42, 42], [470, 42], [42, 790], [470, 790]]) star(c, x, y, 26);
  };
  const back = tex(512, 832, (c) => {
    c.fillStyle = "#1d1430";
    c.fillRect(0, 0, 512, 832);
    c.strokeStyle = c.fillStyle = novel.accent;
    frame(c);
    c.globalAlpha = 0.5;
    c.lineWidth = 2;
    for (let i = 0; i < 48; i++) {
      const a = (i * Math.PI) / 24;
      c.beginPath();
      c.moveTo(256 + Math.cos(a) * 128, 416 + Math.sin(a) * 128);
      c.lineTo(256 + Math.cos(a) * (i % 2 ? 176 : 206), 416 + Math.sin(a) * (i % 2 ? 176 : 206));
      c.stroke();
    }
    c.globalAlpha = 1;
    c.lineWidth = 5;
    circle(c, 256, 416, 120);
    // Всевидящий глаз
    c.beginPath();
    c.moveTo(152, 416);
    c.quadraticCurveTo(256, 322, 360, 416);
    c.quadraticCurveTo(256, 510, 152, 416);
    c.stroke();
    circle(c, 256, 416, 36);
    circle(c, 256, 416, 15, true);
    for (const y of [142, 690]) {
      star(c, 256, y, 44, 8, 0.45);
      star(c, 166, y, 16);
      star(c, 346, y, 16);
    }
  });
  const face = tex(512, 832, (c) => {
    c.fillStyle = "#efe2c4";
    c.fillRect(0, 0, 512, 832);
    c.strokeStyle = c.fillStyle = "#38235c";
    frame(c);
    label(c, "0", 256, 106, 84);
    label(c, "ШУТ", 256, 726, 96);
    c.fillStyle = "#d9a441";
    circle(c, 256, 384, 128, true);
    for (let i = 0; i < 24; i++) {
      c.save();
      c.translate(256, 384);
      c.rotate((i * Math.PI) / 12);
      c.beginPath();
      c.moveTo(-9, -142);
      c.lineTo(0, i % 2 ? -176 : -204);
      c.lineTo(9, -142);
      c.fill();
      c.restore();
    }
    // Господин в цилиндре и с маской
    c.fillStyle = "#1d1430";
    c.fillRect(186, 294, 140, 14);
    c.fillRect(210, 206, 92, 92);
    c.beginPath();
    c.ellipse(256, 350, 44, 56, 0, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.moveTo(126, 610);
    c.quadraticCurveTo(146, 414, 256, 402);
    c.quadraticCurveTo(366, 414, 386, 610);
    c.fill();
    c.fillStyle = "#efe2c4";
    c.beginPath();
    c.arc(256, 346, 34, -Math.PI / 2, Math.PI / 2);
    c.fill();
    c.fillStyle = "#b03a4c";
    star(c, 272, 344, 13);
    c.fillRect(210, 280, 92, 12);
  });
  const edge = std("#caa75a", 0.4, 0.5);
  const mats = [edge, edge, edge, edge, std("#fff", 0.62, 0, { map: back }), std("#fff", 0.7, 0, { map: face })];
  const geo = box(1.3, 2.11, 0.03);
  const cards = [0, 1, 2, 3, 4].map((i) => {
    const pivot = new THREE.Group();
    pivot.position.set(0, -2.6, i === 2 ? 0.2 : -Math.abs(i - 2) * 0.05 + i * 0.012);
    group.add(pivot);
    return { pivot, card: add(pivot, geo, mats, 0, 2.7), side: i - 2 };
  });
  return {
    group,
    update(c, o, t) {
      for (const { pivot, card, side } of cards) {
        if (side === 0) {
          card.position.y = 2.7 + c * 1.05 - o * 0.95;
          card.position.z = c * 0.35 + o * 1.3;
          card.rotation.y = o * Math.PI;
          card.rotation.z = Math.sin(t * 9) * 0.012 * c * (1 - o);
          card.scale.setScalar(1 + o * 0.22);
        } else {
          pivot.rotation.z = -side * (0.21 + c * 0.05 + o * 0.42);
          card.position.y = 2.7 - o * 1.4 + Math.sin(t * 1.4 + side) * 0.025;
        }
      }
      group.rotation.set(-0.08, Math.sin(t * 0.5) * 0.08, 0);
    },
  };
}

// ───────────── Пассивки: гонг ─────────────
function gong(novel: NovelInfo, keep: Keep): Ritual {
  const { std, lit, add, box, rod, tex } = workshop(keep);
  const group = new THREE.Group();
  const lacquer = std("#8f1f14", 0.42);
  const gold = std("#d9a03c", 0.36, 0.55);
  for (const x of [-1.72, 1.72]) {
    add(group, rod(0.1, 3.5), lacquer, x, 0, -0.1);
    add(group, box(0.34, 0.16, 0.9), lacquer, x, -1.75, -0.1);
    add(group, rod(0.13, 0.12), gold, x, 1.5, -0.1);
    add(group, rod(0.13, 0.12), gold, x, -1.6, -0.1);
  }
  const beam = add(group, rod(0.11, 4.3), lacquer, 0, 1.68, -0.1);
  beam.rotation.z = Math.PI / 2;
  for (const x of [-2.16, 2.16]) add(group, new THREE.SphereGeometry(0.17, 20, 14), gold, x, 1.68, -0.1);

  const face = tex(1024, 1024, (c) => {
    const g = c.createRadialGradient(512, 512, 40, 512, 512, 512);
    g.addColorStop(0, "#ffd98a");
    g.addColorStop(0.3, "#c98a35");
    g.addColorStop(0.62, "#a8681f");
    g.addColorStop(1, "#6d3d12");
    c.fillStyle = g;
    c.fillRect(0, 0, 1024, 1024);
    c.strokeStyle = "rgba(60,26,4,.35)";
    c.lineWidth = 2;
    for (let r = 150; r < 505; r += 9) circle(c, 512, 512, r + Math.random() * 4);
    c.strokeStyle = "rgba(60,20,4,.8)";
    c.lineWidth = 9;
    for (const r of [190, 424]) circle(c, 512, 512, r);
    c.fillStyle = "#4a1408";
    ["天", "桑", "灵", "宫"].forEach((ch, i) => {
      const a = (i * Math.PI) / 2;
      c.font = '700 150px "Noto Serif SC","SimSun",serif';
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(ch, 512 + Math.sin(a) * 306, 512 - Math.cos(a) * 306);
    });
  });
  const hang = new THREE.Group();
  hang.position.set(0, 1.62, 0);
  group.add(hang);
  const faceMat = std("#fff", 0.34, 0.35, { map: face, emissive: novel.accent, emissiveIntensity: 0 });
  const disc = add(hang, rod(1.36, 0.14, 1.36, 64), [gold, faceMat, gold], 0, -1.62);
  disc.rotation.x = Math.PI / 2;
  disc.rotation.y = Math.PI / 2;
  add(hang, new THREE.TorusGeometry(1.36, 0.075, 12, 72), gold, 0, -1.62, 0.02);
  const boss = add(hang, new THREE.SphereGeometry(0.3, 28, 18), std("#e8b65a", 0.28, 0.5), 0, -1.62, 0.03);
  boss.scale.z = 0.5;
  for (const x of [-0.7, 0.7]) add(hang, rod(0.022, 0.5), std("#d8c9a8", 1), x, -0.24, 0);

  // Колотушка
  const mallet = new THREE.Group();
  mallet.position.set(2.2, -1.75, 1.5);
  group.add(mallet);
  add(mallet, rod(0.05, 1.7), std("#5b3218", 0.7), 0, 0.8);
  const head = add(mallet, rod(0.2, 0.46), std("#e6d3ae", 0.95), 0, 1.66);
  head.rotation.x = Math.PI / 2;
  add(mallet, new THREE.TorusGeometry(0.205, 0.022, 8, 28), lacquer, 0, 1.66, -0.12);

  const ringGeo = keep(new THREE.RingGeometry(0.94, 1, 72));
  const waves = [0, 1, 2].map(() => {
    const mat = lit({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    const mesh = add(group, ringGeo, mat, 0, 0, 0.3);
    mesh.visible = false;
    return { mesh, mat, age: 9 };
  });

  let hits = 0;
  let swing = 0;
  let speed = 0;
  let blow = 9;
  return {
    group,
    update(c, o, t, dt, light) {
      const now = Math.floor(c * 3 + 0.04);
      if (now > hits) {
        speed -= 2.6 + now * 0.9;
        blow = 0;
        waves[(now - 1) % 3].age = 0;
      }
      hits = now;
      blow += dt;
      // Маятник с трением
      speed += (-26 * swing - 1.5 * speed) * dt;
      swing += speed * dt;
      hang.rotation.x = swing * 0.32;
      hang.position.x = Math.sin(t * 60) * 0.02 * Math.exp(-blow * 4);
      const hit = Math.exp(-blow * 9);
      mallet.rotation.set(-0.5 * hit, 0.35, 0.28 + 0.75 * hit + Math.sin(t * 1.6) * 0.03);
      mallet.position.x = 2.2 + o * 3;
      faceMat.emissive.copy(light);
      faceMat.emissiveIntensity = Math.exp(-blow * 3) * 0.5 + c * 0.14 + o * 0.22;
      for (const w of waves) {
        w.age += dt;
        w.mesh.visible = w.age < 1.1;
        w.mesh.scale.setScalar(1.3 + w.age * 3.4);
        w.mat.color.copy(light);
        w.mat.opacity = Math.max(0, 0.8 - w.age * 0.75);
      }
      group.rotation.y = -0.16 + Math.sin(t * 0.5) * 0.07;
    },
  };
}

// ───────────── Шумиха!: бутылка эликсира ─────────────
function bottle(novel: NovelInfo, keep: Keep): Ritual {
  const { std, add, rod, tex } = workshop(keep);
  const group = new THREE.Group();
  const pts = [
    [0, -1.85], [0.66, -1.85], [0.74, -1.76], [0.75, -0.1], [0.72, 0.18], [0.56, 0.5], [0.33, 0.78], [0.24, 1.02], [0.225, 1.62],
    [0.29, 1.64], [0.29, 1.8], [0.21, 1.82], [0.2, 1.6],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const glass = std("#6d0d1c", 0.12, 0.25, { emissive: "#7d0f20", emissiveIntensity: 0.3 });
  add(group, new THREE.LatheGeometry(pts, 56), glass);
  // Блик на стекле: дешевле, чем отражения
  const shine = keep(new THREE.MeshBasicMaterial({ color: 0xffe6d8, transparent: true, opacity: 0.16, depthWrite: false }));
  add(group, new THREE.CylinderGeometry(0.762, 0.762, 1.6, 12, 1, true, -0.72, 0.16), shine, 0, -0.92);
  add(group, new THREE.CylinderGeometry(0.238, 0.25, 0.56, 8, 1, true, -0.8, 0.3), shine, 0, 1.3);

  const paper = tex(900, 560, (c) => {
    c.fillStyle = "#efdfb8";
    c.fillRect(0, 0, 900, 560);
    grain(c, 900, 560, 500, "rgba(110,70,20,.09)", "rgba(255,255,240,.12)", 14);
    c.strokeStyle = c.fillStyle = "#1a2340";
    c.lineWidth = 10;
    c.strokeRect(24, 24, 852, 512);
    c.lineWidth = 3;
    c.strokeRect(42, 42, 816, 476);
    // Лучи ар-деко
    c.save();
    c.beginPath();
    c.rect(44, 44, 812, 180);
    c.clip();
    c.fillStyle = "#c08a2e";
    for (let i = -8; i <= 8; i++) {
      c.beginPath();
      c.moveTo(450, 236);
      c.lineTo(450 + i * 76 - 15, 30);
      c.lineTo(450 + i * 76 + 15, 30);
      c.fill();
    }
    c.restore();
    c.fillStyle = "#1a2340";
    label(c, "1711", 450, 148, 128);
    label(c, "ЭЛИКСИР", 450, 320, 158, 780);
    label(c, "БЕССМЕРТИЯ", 450, 436, 70, 700);
    star(c, 110, 436, 26);
    star(c, 790, 436, 26);
  });
  add(group, new THREE.CylinderGeometry(0.768, 0.768, 1.14, 40, 1, true, -1.05, 2.1), std("#fff", 0.85, 0, { map: paper }), 0, -0.86);
  const foil = std("#c79a4b", 0.32, 0.6);
  add(group, new THREE.TorusGeometry(0.268, 0.035, 10, 36), foil, 0, 1.5).rotation.x = Math.PI / 2;

  const cork = new THREE.Group();
  group.add(cork);
  const corkTex = tex(256, 256, (c) => {
    c.fillStyle = "#c99a63";
    c.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 260; i++) {
      c.fillStyle = i % 3 ? "rgba(90,50,20,.35)" : "rgba(240,205,150,.4)";
      c.fillRect(Math.random() * 256, Math.random() * 256, 3 + Math.random() * 9, 2 + Math.random() * 4);
    }
  });
  const corkMat = std("#fff", 0.95, 0, { map: corkTex });
  add(cork, rod(0.2, 0.66, 0.18), corkMat, 0, 1.68);
  const cap = add(cork, new THREE.SphereGeometry(0.29, 28, 16, 0, Math.PI * 2, 0, Math.PI / 2), corkMat, 0, 1.93);
  cap.scale.y = 0.75;
  add(cork, rod(0.29, 0.09), corkMat, 0, 1.9);

  // Брызги
  const N = 70;
  const dropMat = std("#ffd9a0", 0.3, 0, { emissiveIntensity: 0.9 });
  const drops = keep(new THREE.InstancedMesh(keep(new THREE.SphereGeometry(0.055, 8, 6)), dropMat, N));
  drops.frustumCulled = false;
  drops.visible = false;
  group.add(drops);
  const seeds = Array.from({ length: N }, () => ({ a: Math.random() * 6.28, r: Math.random(), v: 4 + Math.random() * 4.5, at: Math.random() * 0.5 }));
  const dummy = new THREE.Object3D();
  const own = new THREE.Color("#7d0f20");
  let age = 0;
  return {
    group,
    update(c, o, t, dt, light) {
      age = o > 0 ? age + dt : 0;
      cork.position.y = c * 0.4 + (o > 0 ? age * 13 : 0);
      cork.position.x = age * 1.6;
      cork.rotation.y = c * 2.6;
      cork.rotation.z = -age * 9;
      cork.visible = age < 0.9;
      drops.visible = o > 0 && age < 2.4;
      if (drops.visible) {
        dropMat.emissive.copy(light);
        seeds.forEach((d, i) => {
          const life = Math.max(0, age - d.at);
          dummy.position.set(Math.cos(d.a) * d.r * life * 1.7, 1.8 + d.v * life - 5.2 * life * life, Math.sin(d.a) * d.r * life * 1.4);
          dummy.scale.setScalar(life > 0 ? 0.5 + d.r : 0);
          dummy.updateMatrix();
          drops.setMatrixAt(i, dummy.matrix);
        });
        drops.instanceMatrix.needsUpdate = true;
      }
      glass.emissive.copy(own).lerp(light, Math.min(1, o * 0.8));
      glass.emissiveIntensity = 0.3 + c * 0.55 + o * 0.7;
      const shake = c * c * (1 - o) * 0.025;
      group.position.x += Math.sin(t * 47) * shake;
      group.rotation.set(0.04, -0.14 + Math.sin(t * 0.6) * 0.12, 0.06 * Math.sin(t * 0.8) + Math.sin(t * 41) * shake);
    },
  };
}

/** Дверное полотно, которое вращается вокруг левого края. */
function hinged(parent: THREE.Object3D, width: number) {
  const hinge = new THREE.Group();
  hinge.position.x = -width / 2;
  parent.add(hinge);
  const leaf = new THREE.Group();
  leaf.position.x = width / 2;
  hinge.add(leaf);
  return { hinge, leaf };
}

// ───────────── Мой дом ужасов: дверь ─────────────
function horrorDoor(_: NovelInfo, keep: Keep): Ritual {
  const { std, lit, add, box, rod, tex } = workshop(keep);
  const group = new THREE.Group();
  const [w, h] = [1.86, 3.4];
  const wood = std("#2b1a18", 0.9);
  for (const x of [-1, 1]) add(group, box(0.26, h + 0.5, 0.4), wood, x * (w / 2 + 0.13), 0.06, 0);
  add(group, box(w + 0.8, 0.28, 0.46), wood, 0, h / 2 + 0.17, 0);
  add(group, box(w + 0.6, 0.12, 0.6), wood, 0, -h / 2 - 0.08, 0.06);

  const portal = lit();
  add(group, new THREE.PlaneGeometry(w, h), portal, 0, 0, -0.16);
  const eye = lit();
  const eyes = new THREE.Group();
  eyes.position.set(0.68, 0.5, -0.1);
  group.add(eyes);
  for (const x of [-0.11, 0.11]) add(eyes, new THREE.SphereGeometry(0.035, 12, 8), eye, x);

  const paint = tex(640, 1170, (c) => {
    c.fillStyle = "#5c1b1f";
    c.fillRect(0, 0, 640, 1170);
    for (let i = 0; i < 5; i++) {
      c.fillStyle = `rgba(0,0,0,${0.06 + (i % 2) * 0.1})`;
      c.fillRect(i * 128, 0, 128, 1170);
      c.fillStyle = "rgba(0,0,0,.65)";
      c.fillRect(i * 128 - 3, 0, 6, 1170);
    }
    grain(c, 640, 1170, 1400, "rgba(15,4,4,.3)", "rgba(205,130,110,.1)", 90);
    // Облупившаяся краска
    for (let i = 0; i < 60; i++) {
      c.fillStyle = i % 2 ? "rgba(155,125,100,.55)" : "rgba(38,20,18,.8)";
      c.beginPath();
      const [x, y, r] = [Math.random() * 640, Math.random() ** 0.6 * 1170, 6 + Math.random() * 26];
      for (let k = 0; k < 8; k++) c.lineTo(x + Math.cos(k * 0.785) * r * (0.4 + Math.random()), y + Math.sin(k * 0.785) * r * (0.6 + Math.random() * 1.4));
      c.fill();
    }
    // Табличка
    c.save();
    c.translate(320, 330);
    c.rotate(-0.055);
    c.fillStyle = "#d9c7a0";
    c.fillRect(-222, -86, 444, 172);
    c.strokeStyle = c.fillStyle = "#6d1015";
    c.lineWidth = 7;
    c.strokeRect(-206, -70, 412, 140);
    label(c, "НЕ ВХОДИТЬ", 0, 4, 82, 380);
    c.fillStyle = "#2a1b14";
    for (const x of [-206, 206]) circle(c, x, -70, 7, true);
    c.restore();
    // Следы ногтей
    c.strokeStyle = "rgba(12,3,3,.85)";
    c.lineCap = "round";
    for (let i = 0; i < 4; i++) {
      c.lineWidth = 5 - i * 0.6;
      c.beginPath();
      c.moveTo(150 + i * 32, 640 + i * 10);
      c.quadraticCurveTo(170 + i * 34, 760, 128 + i * 36, 890 - i * 18);
      c.stroke();
    }
  });
  const { hinge, leaf } = hinged(group, w);
  const side = std("#2a1012", 0.9);
  const front = std("#fff", 0.86, 0, { map: paint });
  add(leaf, box(w, h, 0.12), [side, side, side, side, front, side]);
  const brass = std("#c9a25a", 0.3, 0.6);
  add(leaf, box(0.15, 0.56, 0.03), brass, w / 2 - 0.2, -0.1, 0.075);
  add(leaf, new THREE.SphereGeometry(0.115, 24, 16), brass, w / 2 - 0.2, -0.02, 0.2);
  for (const y of [1.2, -1.2]) add(leaf, rod(0.045, 0.36), brass, -w / 2 + 0.02, y, 0.08);

  // Пальцы, которые придерживают дверь изнутри
  const skin = std("#a9a7a0", 0.8);
  const hand = new THREE.Group();
  leaf.add(hand);
  [0, 1, 2, 3].forEach((i) => {
    const f = add(hand, new THREE.CapsuleGeometry(0.043, 0.3 - Math.abs(i - 1.3) * 0.035, 4, 10), skin, w / 2 - 0.05, 0.86 - i * 0.12, 0.075);
    f.rotation.z = Math.PI / 2 + (i - 1.5) * 0.07;
  });
  return {
    group,
    update(c, o, t, _dt, light) {
      hinge.rotation.y = -(c * 0.8 + o * 1.2) - Math.sin(t * 31) * 0.006 * c * (1 - o);
      const grip = ramp(c, 0.25, 0.5) * (1 - ramp(o, 0, 0.25));
      hand.visible = grip > 0.01;
      hand.position.x = (1 - grip) * -0.3;
      hand.position.z = (1 - grip) * -0.16;
      const blink = Math.sin(t * 1.7) > 0.96 ? 0.1 : 1;
      eyes.visible = o < 0.2;
      eyes.scale.y = blink;
      eye.color.setRGB(1.7, 0.1, 0.08).multiplyScalar(ramp(c, 0.2, 0.6));
      portal.color.copy(light).multiplyScalar(o * o * 1.5);
      group.rotation.y = -0.12 + Math.sin(t * 0.4) * 0.05 - c * 0.3 + o * 0.3;
      group.rotation.z = Math.sin(t * 0.7) * 0.008;
    },
  };
}

// ───────────── Преподобный Гу: диск времени и Цикада ─────────────
function cicadaDial(novel: NovelInfo, keep: Keep): Ritual {
  const { std, lit, add, tex } = workshop(keep);
  const group = new THREE.Group();
  const bronze = std("#8b7a4e", 0.42, 0.55);
  const plate = (r0: number, r1: number, draw: (c: CanvasRenderingContext2D) => void) => {
    const map = tex(1024, 1024, (c) => {
      c.fillStyle = "#3d4a48";
      c.fillRect(0, 0, 1024, 1024);
      grain(c, 1024, 1024, 1600, "rgba(10,18,18,.3)", "rgba(130,180,160,.18)", 10);
      c.translate(512, 512);
      c.fillStyle = c.strokeStyle = "#e3cf95";
      draw(c);
    });
    // UV у кольца плоские, поэтому рисунок ложится по всему диаметру внешнего края.
    const g = new THREE.Group();
    add(g, new THREE.RingGeometry(r0, r1, 96), std("#fff", 0.55, 0.3, { map, side: THREE.DoubleSide }));
    for (const r of [r0, r1]) add(g, new THREE.TorusGeometry(r, 0.045, 10, 96), bronze);
    group.add(g);
    return g;
  };
  const outer = plate(1.2, 1.78, (c) => {
    [..."子丑寅卯辰巳午未申酉戌亥"].forEach((ch, i) => {
      c.save();
      c.rotate((i * Math.PI) / 6);
      c.font = '700 104px "Noto Serif SC","SimSun",serif';
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(ch, 0, -430);
      c.restore();
    });
  });
  const middle = plate(0.86, 1.14, (c) => {
    for (let i = 0; i < 60; i++) {
      c.save();
      c.rotate((i * Math.PI) / 30);
      if (i % 5) c.fillRect(-3, -486, 6, 50);
      else {
        c.beginPath();
        c.moveTo(-20, -490);
        c.lineTo(20, -490);
        c.lineTo(0, -405);
        c.fill();
      }
      c.restore();
    }
  });
  const core = lit({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const halo = tex(256, 256, (c) => {
    const g = c.createRadialGradient(128, 128, 0, 128, 128, 128);
    g.addColorStop(0, "#fff");
    g.addColorStop(1, "#000");
    c.fillStyle = g;
    c.fillRect(0, 0, 256, 256);
  });
  core.map = halo;
  const glow = add(group, new THREE.PlaneGeometry(2.3, 2.3), core, 0, 0, -0.08);

  // Цикада Весны и Осени
  const bug = new THREE.Group();
  bug.position.z = 0.16;
  group.add(bug);
  const shell = std("#2f6d63", 0.3, 0.4, { emissive: "#5ff0d0", emissiveIntensity: 0.35 });
  const body = add(bug, new THREE.SphereGeometry(0.2, 24, 18), shell, 0, -0.06);
  body.scale.set(0.85, 2, 0.8);
  add(bug, new THREE.SphereGeometry(0.2, 24, 16), shell, 0, 0.32).scale.set(1.15, 0.7, 0.9);
  const eyeMat = std("#ffcf6b", 0.2, 0, { emissive: "#ffb03a", emissiveIntensity: 0.9 });
  for (const x of [-0.2, 0.2]) add(bug, new THREE.SphereGeometry(0.066, 14, 10), eyeMat, x, 0.38, 0.06);
  const wingTex = tex(256, 512, (c) => {
    c.beginPath();
    c.moveTo(20, 20);
    c.bezierCurveTo(200, 10, 280, 260, 150, 500);
    c.bezierCurveTo(60, 420, 10, 200, 20, 20);
    c.closePath();
    c.fillStyle = "rgba(150,255,228,.42)";
    c.fill();
    c.strokeStyle = "rgba(225,255,246,.95)";
    c.lineWidth = 6;
    c.stroke();
    c.clip();
    c.lineWidth = 3;
    for (let i = 0; i < 6; i++) {
      c.beginPath();
      c.moveTo(22, 24);
      c.quadraticCurveTo(80 + i * 34, 130, 60 + i * 36, 500 - i * 40);
      c.stroke();
    }
  });
  const wingMat = keep(new THREE.MeshBasicMaterial({ map: wingTex, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
  const wingGeo = keep(new THREE.PlaneGeometry(0.62, 1.24));
  wingGeo.translate(0.28, -0.56, 0);
  const wings = [1, -1].map((s) => {
    const root = new THREE.Group();
    root.position.set(s * 0.08, 0.24, 0.16);
    root.scale.x = s;
    add(root, wingGeo, wingMat);
    bug.add(root);
    return { root, s };
  });
  const jade = new THREE.Color(novel.accent);
  return {
    group,
    update(c, o, t, _dt, light) {
      outer.rotation.z = c * Math.PI * 2 + o * 5;
      middle.rotation.z = -c * Math.PI * 4 - o * 7;
      outer.position.z = -o * 0.7;
      middle.position.z = o * 0.5;
      outer.scale.setScalar(1 + o * 0.35);
      const flap = Math.sin(t * (o > 0 ? 38 : 5 + c * 24)) * (0.05 + c * 0.14 + o * 0.35);
      for (const { root, s } of wings) {
        root.rotation.z = s * (0.12 + c * 0.35 + o * 0.7);
        root.rotation.y = s * flap;
      }
      bug.position.z = 0.16 + c * 0.2 + o * 1.7;
      bug.scale.setScalar(1 + c * 0.15 + o * 0.25);
      shell.emissiveIntensity = 0.35 + c * 0.5 - o * 0.45;
      core.color.copy(jade).lerp(light, 0.5).multiplyScalar(0.25 + c * 0.6 - o * 0.35);
      glow.scale.setScalar(1 + o * 1.3);
      group.rotation.set(-0.12 + Math.sin(t * 0.6) * 0.05, 0.22 * Math.sin(t * 0.45), 0);
    },
  };
}

// ───────────── Побег из отеля: ключ от номера ─────────────
function hotelKey(novel: NovelInfo, keep: Keep): Ritual {
  const { std, lit, add, box, rod, tex } = workshop(keep);
  const group = new THREE.Group();
  const [w, h] = [2.7, 3.5];
  const trim = std("#0f1430", 0.7);
  const brass = std(novel.accent, 0.3, 0.55);
  for (const x of [-1, 1]) add(group, box(0.2, h + 0.4, 0.36), trim, x * (w / 2 + 0.1), 0);
  add(group, box(w + 0.4, 0.2, 0.36), trim, 0, h / 2 + 0.1);
  const portal = lit();
  add(group, new THREE.PlaneGeometry(w, h), portal, 0, 0, -0.17);

  const panel = tex(832, 1080, (c) => {
    c.fillStyle = "#26356f";
    c.fillRect(0, 0, 832, 1080);
    grain(c, 832, 1080, 1500, "rgba(6,9,30,.22)", "rgba(150,170,240,.07)", 150);
    const bevel = (x: number, y: number, bw: number, bh: number) => {
      c.fillStyle = "rgba(6,9,30,.4)";
      c.fillRect(x, y, bw, bh);
      c.strokeStyle = "rgba(4,6,20,.85)";
      c.lineWidth = 12;
      c.strokeRect(x, y, bw, bh);
      c.strokeStyle = novel.accent;
      c.lineWidth = 3;
      c.strokeRect(x + 18, y + 18, bw - 36, bh - 36);
    };
    bevel(64, 64, 450, 420);
    bevel(64, 560, 450, 456);
    c.fillStyle = novel.accent;
    label(c, "404", 289, 262, 200);
    c.fillRect(150, 376, 278, 5);
    label(c, "ПИОНЕР", 289, 420, 46);
  });
  const { hinge, leaf } = hinged(group, w);
  const side = std("#141c40", 0.8);
  add(leaf, box(w, h, 0.14), [side, side, side, side, std("#fff", 0.6, 0, { map: panel }), side]);

  const lock = new THREE.Group();
  lock.position.set(0.78, -0.16, 0.08);
  leaf.add(lock);
  const plateTex = tex(300, 620, (c) => {
    c.fillStyle = "#c9a04c";
    c.fillRect(0, 0, 300, 620);
    grain(c, 300, 620, 300, "rgba(80,50,10,.16)", "rgba(255,240,190,.2)", 60);
    c.strokeStyle = "#5d4213";
    c.lineWidth = 7;
    c.strokeRect(16, 16, 268, 588);
    c.fillStyle = "#5d4213";
    for (const y of [48, 572]) circle(c, 150, y, 15, true);
    c.fillStyle = "#0a0c18";
    circle(c, 150, 292, 46, true);
    c.beginPath();
    c.moveTo(130, 310);
    c.lineTo(170, 310);
    c.lineTo(188, 420);
    c.lineTo(112, 420);
    c.fill();
  });
  add(lock, box(0.76, 1.56, 0.05), [brass, brass, brass, brass, std("#fff", 0.34, 0.35, { map: plateTex }), brass]);

  const key = new THREE.Group();
  key.position.set(0, 0.05, 0);
  lock.add(key);
  const metal = std("#f0cf7d", 0.24, 0.5);
  const shaft = add(key, rod(0.062, 1.0), metal, 0, 0, 0.42);
  shaft.rotation.x = Math.PI / 2;
  for (const z of [0.2, 0.72]) add(key, new THREE.TorusGeometry(0.085, 0.032, 10, 24), metal, 0, 0, z);
  // Головка ключа: трилистник, повёрнутый ребром к двери
  const bow = new THREE.Group();
  bow.position.z = 0.98;
  bow.rotation.y = Math.PI / 2;
  key.add(bow);
  for (const a of [0, 2.094, 4.189]) add(bow, new THREE.TorusGeometry(0.17, 0.055, 12, 30), metal, -0.16 + Math.cos(a + Math.PI) * 0.2, Math.sin(a) * 0.2, 0);
  // Брелок висит вертикально, как бы ни повернули ключ
  const tag = new THREE.Group();
  tag.position.set(0, -0.12, 1.08);
  lock.add(tag);
  const tagTex = tex(256, 420, (c) => {
    c.fillStyle = "#8c1f24";
    c.fillRect(0, 0, 256, 420);
    c.strokeStyle = c.fillStyle = "#f3dfae";
    c.lineWidth = 8;
    c.strokeRect(18, 18, 220, 384);
    circle(c, 128, 62, 16, true);
    label(c, "№", 128, 150, 72);
    label(c, "404", 128, 266, 118);
  });
  const red = std("#8c1f24", 0.5);
  add(tag, box(0.4, 0.66, 0.045), [red, red, red, red, std("#fff", 0.5, 0, { map: tagTex }), red], 0, -0.55);
  add(tag, rod(0.014, 0.3), metal, 0, -0.12);
  const leak = lit({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  add(lock, new THREE.CircleGeometry(0.16, 24), leak, 0, 0.03, 0.04);
  return {
    group,
    update(c, o, t, _dt, light) {
      key.rotation.z = -c * Math.PI * 0.5 + Math.sin(t * 28) * 0.02 * c * (1 - o);
      tag.rotation.z = Math.sin(t * 2.1) * 0.07 + Math.sin(t * 13) * 0.07 * c;
      hinge.rotation.y = ramp(o, 0.12, 1) * 1.25;
      leak.color.copy(light);
      leak.opacity = c * 0.9;
      portal.color.copy(light).multiplyScalar(ramp(o, 0.05, 1) * 1.5);
      group.rotation.set(0.06, -0.52 + Math.sin(t * 0.45) * 0.05 + o * 0.42, 0);
    },
  };
}

// ───────────── Аватар короля: карта аккаунта ─────────────
function accountCard(novel: NovelInfo, keep: Keep): Ritual {
  const { std, lit, add, box, tex } = workshop(keep);
  const group = new THREE.Group();
  const shell = std("#1b2742", 0.45, 0.2);
  const dark = std("#0c1322", 0.6);
  // Корпус собран вокруг щели, чтобы карта действительно уходила внутрь
  const base = new THREE.Group();
  base.position.y = -0.95;
  group.add(base);
  add(base, box(3.1, 1.5, 0.62), shell, 0, 0, 0.36);
  add(base, box(3.1, 1.5, 0.5), shell, 0, 0, -0.32);
  for (const x of [-1, 1]) add(base, box(0.5, 1.5, 0.2), shell, x * 1.3, 0, 0);
  add(base, box(3.3, 0.16, 1.5), dark, 0, -0.8, 0);
  const lip = lit();
  for (const z of [-0.075, 0.055]) add(base, box(2.1, 0.03, 0.03), lip, 0, 0.765, z);

  const screen = (text: string, sub: string, inverted: boolean) =>
    tex(1024, 300, (c) => {
      c.fillStyle = inverted ? novel.accent : "#070d18";
      c.fillRect(0, 0, 1024, 300);
      c.fillStyle = inverted ? "#0b1424" : novel.accent;
      label(c, text, 512, 126, 132, 940);
      label(c, sub, 512, 236, 54, 940);
      c.fillStyle = "rgba(0,0,0,.22)";
      for (let y = 0; y < 300; y += 6) c.fillRect(0, y, 1024, 2);
    });
  const ask = screen("ВСТАВЬТЕ КАРТУ", "СЕРВЕР 10", false);
  const welcome = screen("С ВОЗВРАЩЕНИЕМ", "ЛОРД ГРИМ, УР. 1", true);
  const screenMat = keep(new THREE.MeshBasicMaterial({ map: ask }));
  add(base, new THREE.PlaneGeometry(2.6, 0.76), screenMat, 0, 0.18, 0.675);
  const leds = Array.from({ length: 10 }, (_, i) => {
    const m = lit();
    add(base, box(0.21, 0.1, 0.03), m, -1.17 + i * 0.26, -0.46, 0.68);
    return m;
  });

  const face = tex(900, 1140, (c) => {
    c.fillStyle = "#f2f5ea";
    c.fillRect(0, 0, 900, 1140);
    c.fillStyle = "#0b1424";
    c.fillRect(34, 34, 832, 1072);
    c.fillStyle = novel.accent;
    c.beginPath();
    c.moveTo(34, 820);
    c.lineTo(866, 560);
    c.lineTo(866, 690);
    c.lineTo(34, 950);
    c.fill();
    // Зонт тысячи вероятностей
    c.save();
    c.translate(450, 470);
    c.rotate(-0.5);
    c.fillStyle = "#f2f5ea";
    c.beginPath();
    c.arc(0, 0, 250, Math.PI, 0);
    for (let i = 0; i < 5; i++) c.arc(200 - i * 100, 0, 50, 0, Math.PI, true);
    c.fill();
    c.strokeStyle = "#0b1424";
    c.lineWidth = 7;
    for (const x of [-150, -50, 50, 150]) {
      c.beginPath();
      c.moveTo(0, -250);
      c.quadraticCurveTo(x * 1.1, -170, x, 0);
      c.stroke();
    }
    c.strokeStyle = "#f2f5ea";
    c.lineWidth = 16;
    c.beginPath();
    c.moveTo(0, -20);
    c.lineTo(0, 250);
    c.arc(-38, 250, 38, 0, Math.PI);
    c.stroke();
    c.restore();
    c.fillStyle = "#f2f5ea";
    label(c, "СЛАВА", 450, 130, 150, 780);
    label(c, "КАРТА АККАУНТА", 450, 1040, 74, 780);
  });
  const rim = std("#dfe6d2", 0.4);
  const card = add(group, box(1.72, 2.18, 0.05), [rim, rim, rim, rim, std("#fff", 0.45, 0, { map: face }), std("#0b1424", 0.5)], 0, 0, -0.01);

  const ringGeo = keep(new THREE.TorusGeometry(1.5, 0.022, 8, 6));
  const rings = [0, 1, 2, 3].map((i) => {
    const mat = lit({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    const mesh = add(group, ringGeo, mat);
    mesh.rotation.x = Math.PI / 2;
    return { mesh, mat, i };
  });
  const ink = new THREE.Color(novel.accent);
  let age = 0;
  return {
    group,
    update(c, o, t, dt, light) {
      age = o > 0 ? age + dt : 0;
      card.position.y = mix(1.35 + Math.sin(t * 1.8) * 0.05 * (1 - c), -0.42, c) - o * 0.35;
      card.rotation.y = Math.sin(t * 1.1) * 0.12 * (1 - ramp(c, 0, 0.2));
      const map = c > 0.985 ? welcome : ask;
      if (screenMat.map !== map) screenMat.map = map;
      screenMat.color.setScalar(map === welcome ? 1 : 0.8 + 0.2 * Math.sin(t * 4));
      lip.color.copy(ink).multiplyScalar(0.5 + c * 0.8);
      leds.forEach((m, i) => m.color.copy(c * 10 > i + 0.5 ? ink : ink).multiplyScalar(c * 10 > i + 0.5 ? 1.15 : 0.12));
      for (const { mesh, mat, i } of rings) {
        const life = (age * 0.9 + i * 0.25) % 1;
        mesh.visible = age > 0;
        mesh.position.y = -0.2 + life * 3.6;
        mesh.scale.setScalar(0.7 + life * 1.1);
        mesh.rotation.z = age * 2 + i;
        mat.color.copy(light);
        mat.opacity = Math.sin(life * Math.PI) * 0.9 * o;
      }
      group.rotation.set(0.16, -0.24 + Math.sin(t * 0.5) * 0.1, 0);
    },
  };
}

// ───────────── Работа с призраками: лифт ─────────────
function elevator(novel: NovelInfo, keep: Keep): Ritual {
  const { std, lit, add, box, rod, tex } = workshop(keep);
  const group = new THREE.Group();
  const [w, h] = [1.7, 2.75];
  const y0 = -0.4;
  const wall = std("#26393a", 0.75);
  const steel = std("#b9cbc4", 0.32, 0.5);
  for (const x of [-1, 1]) {
    add(group, box(1.0, h + 1.2, 0.2), wall, x * (w / 2 + 0.5), y0 + 0.6, 0.12);
    add(group, box(0.08, h, 0.28), steel, x * (w / 2 + 0.02), y0, 0.12);
  }
  add(group, box(w, 1.2, 0.2), wall, 0, y0 + h / 2 + 0.6, 0.12);
  add(group, box(w + 0.12, 0.08, 0.28), steel, 0, y0 + h / 2 + 0.02, 0.12);
  add(group, box(w + 2, 0.1, 0.5), steel, 0, y0 - h / 2 - 0.05, 0.16);

  const portal = lit();
  add(group, new THREE.PlaneGeometry(w, h), portal, 0, y0, -0.2);
  const steelTex = tex(256, 832, (c) => {
    c.fillStyle = "#93a8a1";
    c.fillRect(0, 0, 256, 832);
    for (let x = 0; x < 256; x += 2) {
      c.fillStyle = `rgba(${Math.random() > 0.5 ? "255,255,255" : "20,40,40"},${Math.random() * 0.13})`;
      c.fillRect(x, 0, 2, 832);
    }
    c.strokeStyle = "rgba(25,50,48,.75)";
    c.lineWidth = 4;
    for (const [x, y, bw, bh] of [[26, 30, 204, 350], [26, 452, 204, 350]]) c.strokeRect(x, y, bw, bh);
    // Кто-то стучался изнутри
    c.fillStyle = "rgba(20,38,38,.3)";
    c.beginPath();
    c.ellipse(150, 560, 26, 32, 0.2, 0, Math.PI * 2);
    c.fill();
    for (let i = 0; i < 5; i++) {
      c.beginPath();
      c.ellipse(112 + i * 19, 506 + Math.abs(i - 2) * 9, 6.5, 24, (i - 2) * 0.16, 0, Math.PI * 2);
      c.fill();
    }
  });
  const leafMat = [steel, steel, steel, steel, std("#fff", 0.36, 0.3, { map: steelTex }), steel];
  const doors = [-1, 1].map((s) => ({ s, mesh: add(group, box(w / 2, h, 0.06), leafMat, (s * w) / 4, y0, -0.06) }));
  const seam = lit({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const slit = add(group, new THREE.PlaneGeometry(0.05, h), seam, 0, y0, -0.02);

  // Стрелка этажей
  const dial = tex(640, 340, (c) => {
    c.fillStyle = "#efe6cb";
    c.beginPath();
    c.arc(320, 320, 306, Math.PI, 0);
    c.fill();
    c.strokeStyle = c.fillStyle = "#1c2b2b";
    c.lineWidth = 9;
    c.beginPath();
    c.arc(320, 320, 296, Math.PI, 0);
    c.closePath();
    c.stroke();
    ["1", "2", "3", "4", "4", "4", "?"].forEach((n, i) => {
      const a = Math.PI + (i + 0.5) * (Math.PI / 7);
      c.fillStyle = i > 3 ? "#b3262c" : "#1c2b2b";
      label(c, n, 320 + Math.cos(a) * 228, 320 + Math.sin(a) * 228, 76);
    });
  });
  const dialY = y0 + h / 2 + 0.24;
  add(group, new THREE.PlaneGeometry(1.5, 0.8), std("#fff", 0.6, 0, { map: dial, transparent: true }), 0, dialY + 0.36, 0.23);
  const needle = new THREE.Group();
  needle.position.set(0, dialY + 0.02, 0.26);
  group.add(needle);
  add(needle, box(0.035, 0.52, 0.02), std("#b3262c", 0.4), 0, 0.26);
  add(needle, rod(0.06, 0.04), std("#1c2b2b", 0.4), 0, 0, 0.01).rotation.x = Math.PI / 2;

  // Кнопка вызова и вывеска
  add(group, box(0.34, 0.66, 0.05), steel, w / 2 + 0.52, y0 + 0.1, 0.24);
  const button = lit();
  add(group, rod(0.1, 0.05), button, w / 2 + 0.52, y0 + 0.1, 0.28).rotation.x = Math.PI / 2;
  const sign = tex(400, 700, (c) => {
    c.fillStyle = "#efe6cb";
    c.fillRect(0, 0, 400, 700);
    c.strokeStyle = c.fillStyle = "#1c2b2b";
    c.lineWidth = 8;
    c.strokeRect(18, 18, 364, 664);
    label(c, "DAY", 200, 116, 118, 330);
    label(c, "DREAM", 200, 226, 106, 330);
    label(c, "INC.", 200, 330, 92, 330);
    c.fillRect(60, 398, 280, 5);
    label(c, "ПОМНИТЕ:", 200, 456, 56, 330);
    label(c, "ВАС ЛЮБЯТ", 200, 526, 56, 330);
    label(c, "НА РАБОТЕ", 200, 596, 56, 330);
  });
  add(group, new THREE.PlaneGeometry(0.66, 1.15), std("#fff", 0.8, 0, { map: sign }), -w / 2 - 0.52, y0 + 0.35, 0.23);
  const ink = new THREE.Color(novel.accent);
  return {
    group,
    update(c, o, t, _dt, light) {
      const jump = c > 0 && c < 1 ? Math.sin(t * 22) * 0.03 : 0;
      needle.rotation.z = mix(1.35, -1.35, c) + jump;
      button.color.copy(ink).multiplyScalar(c > 0 ? 1.25 : 0.4 + 0.25 * Math.sin(t * 3.4));
      seam.color.copy(light);
      seam.opacity = c * 0.9;
      slit.scale.x = 1 + c * 1.6 + o * 3;
      slit.visible = o < 0.5;
      const gap = ramp(o, 0, 0.95) * 0.84;
      for (const { s, mesh } of doors) mesh.position.x = s * (w / 4 + gap);
      portal.color.copy(light).multiplyScalar(0.25 + o * 1.3);
      group.position.y += Math.sin(t * 34) * 0.012 * c * (1 - o);
      group.rotation.y = 0.17 + Math.sin(t * 0.4) * 0.05 - o * 0.12;
    },
  };
}

const MAKERS = [tarot, gong, bottle, horrorDoor, cicadaDial, hotelKey, accountCard, elevator];

export const createRitual = (novel: NovelInfo, keep: Keep): Ritual => MAKERS[novel.id % MAKERS.length](novel, keep);
