import * as THREE from "three";
import type { NovelInfo } from "../data/types";

/** Объёмный том: переплёт на петле, корешок, блок страниц и титульный лист. */

export const W = 2;
export const H = 3;
export const D = 0.44;
const BOARD = 0.045;
export const DISPLAY = '"Sofia Sans Extra Condensed"';

export function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext("2d")!);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function wrapLines(c: CanvasRenderingContext2D, text: string, max: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (line && c.measureText(next).width > max) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  return line ? [...lines, line] : lines;
}

function spineTexture(novel: NovelInfo, index: number) {
  return canvasTexture(150, 1024, (c) => {
    c.fillStyle = novel.bg;
    c.fillRect(0, 0, 150, 1024);
    c.fillStyle = novel.accent;
    c.fillRect(0, 34, 150, 10);
    c.fillRect(0, 980, 150, 10);
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = `800 74px ${DISPLAY}`;
    c.fillText(String(index + 1), 75, 106);
    c.save();
    c.translate(75, 570);
    c.rotate(Math.PI / 2);
    const title = novel.title.toUpperCase();
    let size = 112;
    do {
      c.font = `800 ${size}px ${DISPLAY}`;
      size -= 4;
    } while (c.measureText(title).width > 770 && size > 30);
    c.fillText(title, 0, 6);
    c.restore();
  });
}

/** Рамка из двух линий с вырезанными уголками и ромбами. */
function ornateFrame(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, cut: number) {
  const path = (o: number) => {
    const [l, t, r, b, k] = [x + o, y + o, x + w - o, y + h - o, cut];
    c.beginPath();
    c.moveTo(l + k, t);
    c.lineTo(r - k, t);
    c.arc(r, t, k, Math.PI, Math.PI / 2, true);
    c.lineTo(r, b - k);
    c.arc(r, b, k, -Math.PI / 2, Math.PI, true);
    c.lineTo(l + k, b);
    c.arc(l, b, k, 0, -Math.PI / 2, true);
    c.lineTo(l, t + k);
    c.arc(l, t, k, Math.PI / 2, 0, true);
    c.closePath();
    c.stroke();
  };
  c.lineWidth = 4;
  path(0);
  c.lineWidth = 1.5;
  path(11);
  for (const [cx, cy] of [[x + 9, y + 9], [x + w - 9, y + 9], [x + 9, y + h - 9], [x + w - 9, y + h - 9]]) star(c, cx, cy, 15);
}

function star(c: CanvasRenderingContext2D, x: number, y: number, r: number) {
  c.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const k = i % 2 ? r * 0.3 : r;
    c.lineTo(x + Math.sin(a) * k, y - Math.cos(a) * k);
  }
  c.closePath();
  c.fill();
}

const LW = 768;
const LH = 1152;

/** Форзац: узор краской тома, рамка и экслибрис. */
function liningTexture(novel: NovelInfo, index: number) {
  return canvasTexture(LW, LH, (c) => {
    c.fillStyle = novel.bg;
    c.fillRect(0, 0, LW, LH);
    c.fillStyle = c.strokeStyle = novel.accent;
    c.globalAlpha = 0.16;
    c.fillRect(0, 0, LW, LH);
    // Чешуя из дуг со звёздами
    c.globalAlpha = 0.34;
    c.lineWidth = 2;
    const step = 64;
    for (let row = -1; row * (step / 2) < LH + step; row++) {
      for (let x = row % 2 ? -step / 2 : 0; x < LW + step; x += step) {
        const y = row * (step / 2);
        for (const r of [step / 2, step / 3]) {
          c.beginPath();
          c.arc(x, y, r, Math.PI, 0);
          c.stroke();
        }
        star(c, x, y - 7, 6);
      }
    }
    // Поля и рамка поверх узора
    c.globalAlpha = 1;
    c.fillStyle = novel.bg;
    c.fillRect(0, 0, LW, 34);
    c.fillRect(0, LH - 34, LW, 34);
    c.fillRect(0, 0, 34, LH);
    c.fillRect(LW - 34, 0, 34, LH);
    c.fillStyle = novel.accent;
    ornateFrame(c, 34, 34, LW - 68, LH - 68, 44);

    // Экслибрис
    const cx = LW / 2;
    const cy = 262;
    c.fillStyle = novel.bg;
    c.beginPath();
    c.arc(cx, cy, 158, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = novel.accent;
    for (const [r, w] of [[150, 5], [138, 1.5], [98, 2]]) {
      c.lineWidth = w;
      c.beginPath();
      c.arc(cx, cy, r, 0, Math.PI * 2);
      c.stroke();
    }
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = `700 27px ${DISPLAY}`;
    const ring = [..."АРХИВ НОВЕЛЛ ✦ ЭКСЛИБРИС ✦ "];
    ring.forEach((ch, i) => {
      c.save();
      c.translate(cx, cy);
      c.rotate((i / ring.length) * Math.PI * 2 - 1.35);
      c.fillText(ch, 0, -117);
      c.restore();
    });
    for (let i = 0; i < 24; i++) {
      c.save();
      c.translate(cx, cy);
      c.rotate((i * Math.PI) / 12);
      c.fillRect(-1, -92, 2, i % 2 ? 10 : 20);
      c.restore();
    }
    c.font = `800 118px ${DISPLAY}`;
    c.fillText(String(index + 1), cx, cy + 6);

    // Тень у корешка и по краям
    const fold = c.createLinearGradient(LW - 150, 0, LW, 0);
    fold.addColorStop(0, "rgba(0,0,0,0)");
    fold.addColorStop(1, "rgba(0,0,0,.6)");
    c.fillStyle = fold;
    c.fillRect(0, 0, LW, LH);
  });
}

/** Титульный лист. Середина отдана гравюре: перед ней поднимаются карты героев. */
function titlePageTexture(novel: NovelInfo, scene: HTMLImageElement | null) {
  return canvasTexture(LW, LH, (c) => {
    c.fillStyle = "#eadfc6";
    c.fillRect(0, 0, LW, LH);
    // Волокна и пятна старой бумаги
    for (let i = 0; i < 1500; i++) {
      c.fillStyle = `rgba(${i % 3 ? "120,84,40" : "255,250,235"},${0.03 + Math.random() * 0.06})`;
      c.fillRect(Math.random() * LW, Math.random() * LH, 2 + Math.random() * 16, 1 + Math.random());
    }
    const age = c.createRadialGradient(LW / 2, LH / 2, LH * 0.3, LW / 2, LH / 2, LH * 0.68);
    age.addColorStop(0, "rgba(150,100,45,0)");
    age.addColorStop(1, "rgba(128,78,30,.42)");
    c.fillStyle = age;
    c.fillRect(0, 0, LW, LH);

    c.fillStyle = c.strokeStyle = "#5a4024";
    ornateFrame(c, 40, 40, LW - 80, LH - 80, 38);

    c.fillStyle = "#1f150d";
    c.textAlign = "center";
    c.textBaseline = "alphabetic";
    let size = 104;
    let lines: string[];
    do {
      c.font = `800 ${size}px ${DISPLAY}`;
      lines = wrapLines(c, novel.title.toUpperCase(), LW - 190);
      size -= 6;
    } while (lines.length > 2 && size > 44);
    const lead = size * 0.92;
    let y = 176 + (lines.length === 1 ? lead * 0.45 : 0);
    for (const line of lines) {
      c.fillText(line, LW / 2, y);
      y += lead;
    }

    if (scene) {
      const [x, top, w, h] = [84, 318, LW - 168, 630];
      c.save();
      c.beginPath();
      c.rect(x, top, w, h);
      c.clip();
      c.filter = "grayscale(1) sepia(.45) contrast(1.12) brightness(1.12)";
      const k = Math.max(w / scene.width, h / scene.height) * 1.06;
      c.drawImage(scene, x + (w - scene.width * k) / 2, top + (h - scene.height * k) / 2, scene.width * k, scene.height * k);
      c.restore();
      c.strokeStyle = "#2a1c10";
      c.lineWidth = 3;
      c.strokeRect(x, top, w, h);
      c.lineWidth = 1;
      c.strokeRect(x - 8, top - 8, w + 16, h + 16);
    }

    c.fillStyle = "#2a1c10";
    c.font = '600 27px "Golos Text"';
    c.fillText(wrapLines(c, novel.genre, LW - 170)[0], LW / 2, 1014);
    c.font = `800 38px ${DISPLAY}`;
    const chapters = `${novel.chapters} ГЛАВ`;
    const half = c.measureText(chapters).width / 2 + 26;
    c.fillText(chapters, LW / 2, 1068);
    star(c, LW / 2 - half, 1056, 13);
    star(c, LW / 2 + half, 1056, 13);

    // Тень у корешка
    const fold = c.createLinearGradient(0, 0, 130, 0);
    fold.addColorStop(0, "rgba(40,22,8,.62)");
    fold.addColorStop(0.35, "rgba(60,34,12,.2)");
    fold.addColorStop(1, "rgba(60,34,12,0)");
    c.fillStyle = fold;
    c.fillRect(0, 0, LW, LH);
  });
}

function pageEdgeTexture() {
  return canvasTexture(64, 256, (c) => {
    c.fillStyle = "#d9b566";
    c.fillRect(0, 0, 64, 256);
    for (let x = 0; x < 64; x += 2) {
      c.fillStyle = `rgba(92,56,14,${0.08 + ((x * 37) % 17) / 90})`;
      c.fillRect(x, 0, 1, 256);
    }
  });
}

const loadImage = (src: string) =>
  new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });

/** Картинка декодируется вне основного потока, поэтому загрузка в видеокарту не рвёт кадр. */
export async function loadTexture(src: string, width: number) {
  const blob = await (await fetch(src)).blob();
  const bitmap = await createImageBitmap(blob, {
    imageOrientation: "flipY",
    resizeWidth: width,
    resizeQuality: "high",
  });
  const tex = new THREE.Texture(bitmap);
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  tex.addEventListener("dispose", () => bitmap.close());
  return tex;
}

/** Портрет в золотой рамке: любой исходник кадрируется под одну форму. Поля вокруг заняты тенью. */
export const FRAMED = { w: 460, h: 620, pad: 30 };
export async function framedCard(src: string) {
  const blob = await (await fetch(src)).blob();
  const img = await createImageBitmap(blob);
  const { w, h, pad } = FRAMED;
  const cw = w - pad * 2;
  const ch = h - pad * 2;
  const tex = canvasTexture(w, h, (c) => {
    c.save();
    c.shadowColor = "rgba(0,0,0,.75)";
    c.shadowBlur = 22;
    c.shadowOffsetY = 7;
    c.fillStyle = "#f2b632";
    c.beginPath();
    c.roundRect(pad, pad, cw, ch, 14);
    c.fill();
    c.restore();
    c.save();
    c.beginPath();
    c.roundRect(pad + 7, pad + 7, cw - 14, ch - 14, 9);
    c.clip();
    c.fillStyle = "#1a1518";
    c.fillRect(0, 0, w, h);
    const k = Math.max((cw - 14) / img.width, (ch - 14) / img.height);
    c.imageSmoothingQuality = "high";
    c.drawImage(img, (w - img.width * k) / 2, pad + 7, img.width * k, img.height * k);
    c.restore();
    c.strokeStyle = "rgba(20,14,8,.8)";
    c.lineWidth = 2;
    c.beginPath();
    c.roundRect(pad + 7, pad + 7, cw - 14, ch - 14, 9);
    c.stroke();
  });
  img.close();
  return tex;
}

/** Коробка, у которой соседние грани с одним материалом рисуются одним вызовом. */
function box(w: number, h: number, d: number, faces: number[]) {
  const geo = new THREE.BoxGeometry(w, h, d);
  geo.clearGroups();
  for (let i = 0; i < 6; ) {
    let j = i;
    while (j < 6 && faces[j] === faces[i]) j++;
    geo.addGroup(i * 6, (j - i) * 6, faces[i]);
    i = j;
  }
  return geo;
}

const LEAF_W = W - 0.12;
const LEAF_H = H - 0.14;

/** Лист, изогнутый у корешка. Ось изгиба совпадает с линией сшивки. */
function leafGeometry() {
  const geo = new THREE.PlaneGeometry(LEAF_W, LEAF_H, 20, 1);
  geo.translate(LEAF_W / 2, 0, 0);
  const p = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) / LEAF_W;
    p.setZ(i, 0.13 * Math.sin(Math.PI * Math.min(1, u * 1.08) ** 0.62) - 0.03 * u);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Ленточка-закладка с раздвоенным концом, свисает за нижний край. */
function ribbonGeometry() {
  const w = 0.06;
  const len = H + 0.1;
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(w, 0);
  shape.lineTo(w, -len);
  shape.lineTo(w / 2, -len + 0.07);
  shape.lineTo(0, -len);
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
}

type Keep = <T extends { dispose(): void }>(x: T) => T;

export interface BookKit {
  boardGeo: THREE.BoxGeometry;
  coverGeo: THREE.BoxGeometry;
  spineGeo: THREE.BoxGeometry;
  pagesGeo: THREE.BoxGeometry;
  leafGeo: THREE.PlaneGeometry;
  ribbonGeo: THREE.ShapeGeometry;
  edgeMat: THREE.MeshStandardMaterial;
  /** Белая заглушка: с ней шейдер не пересобирается, когда приходит настоящая картинка. */
  blank: THREE.Texture;
}

/** Общая геометрия для всех томов сцены. */
export function createBookKit(keep: Keep): BookKit {
  return {
    boardGeo: keep(new THREE.BoxGeometry(W, H, BOARD)),
    coverGeo: keep(box(W, H, BOARD, [0, 0, 0, 0, 1, 2])),
    spineGeo: keep(box(BOARD, H, D, [0, 1, 0, 0, 0, 0])),
    pagesGeo: keep(box(W - 0.1, H - 0.12, D - BOARD * 2, [0, 0, 0, 0, 1, 1])),
    leafGeo: keep(leafGeometry()),
    ribbonGeo: keep(ribbonGeometry()),
    blank: keep(
      canvasTexture(4, 4, (c) => {
        c.fillStyle = "#fff";
        c.fillRect(0, 0, 4, 4);
      })
    ),
    edgeMat: keep(new THREE.MeshStandardMaterial({ map: keep(pageEdgeTexture()), roughness: 1 })),
  };
}

export interface BookModel {
  group: THREE.Group;
  /** Угол раскрытия переплёта, 0 — закрыт. */
  setOpen: (angle: number) => void;
  /** Рисует титульный лист и форзац. Нужны только тому, который раскрывают. */
  prepare: () => void;
}

export function createBook(
  novel: NovelInfo,
  index: number,
  kit: BookKit,
  keep: Keep,
  isDisposed: () => boolean
): BookModel {
  const { boardGeo, coverGeo, spineGeo, pagesGeo, leafGeo, ribbonGeo, edgeMat, blank } = kit;
  const cloth = keep(new THREE.MeshStandardMaterial({ color: novel.bg, roughness: 0.8 }));
  const cover = keep(new THREE.MeshStandardMaterial({ map: blank, roughness: 0.55 }));
  const spine = keep(new THREE.MeshStandardMaterial({ map: blank, color: novel.bg, roughness: 0.6 }));
  const page = keep(new THREE.MeshStandardMaterial({ map: blank, color: 0xe9e1cf, roughness: 1, side: THREE.DoubleSide }));
  const lining = keep(new THREE.MeshStandardMaterial({ map: blank, color: novel.accent, roughness: 0.85 }));

  cover.color.set(novel.bg);
  void loadTexture(novel.cover, 640)
    .then((tex) => {
      if (isDisposed()) return tex.dispose();
      cover.map = keep(tex);
      cover.color.set(0xffffff);
    })
    .catch(() => undefined);

  const group = new THREE.Group();
  const back = new THREE.Mesh(boardGeo, cloth);
  back.position.z = -D / 2 + BOARD / 2;
  const spineMesh = new THREE.Mesh(spineGeo, [cloth, spine]);
  spineMesh.position.x = -W / 2 - BOARD / 2;
  const pages = new THREE.Mesh(pagesGeo, [edgeMat, page]);
  pages.position.x = -0.03;
  const hinge = new THREE.Group();
  hinge.position.set(-W / 2, 0, D / 2 - BOARD / 2);
  const front = new THREE.Mesh(coverGeo, [cloth, cover, lining]);
  front.position.x = W / 2;
  hinge.add(front);
  // Верхние листы приподнимаются веером, когда том открывают. В закрытом их нет.
  const paper = keep(new THREE.MeshStandardMaterial({ color: 0xe2d5b8, roughness: 1, side: THREE.DoubleSide }));
  const block = keep(new THREE.MeshStandardMaterial({ map: blank, color: 0xd8c9a8, roughness: 1 }));
  pages.material = [edgeMat, block];
  const leaves = new THREE.Group();
  leaves.position.set(-W / 2 + 0.03, 0, D / 2 - BOARD + 0.004);
  const sheets = [0, 1, 2, 3].map((i) => {
    const sheet = new THREE.Mesh(leafGeo, i === 3 ? page : paper);
    sheet.position.z = i * 0.006;
    leaves.add(sheet);
    return sheet;
  });
  const ribbon = new THREE.Mesh(
    ribbonGeo,
    keep(new THREE.MeshStandardMaterial({ color: novel.accent, roughness: 0.5, side: THREE.DoubleSide }))
  );
  ribbon.position.set(0.045, LEAF_H / 2, 0.15);
  leaves.add(ribbon);
  leaves.visible = false;
  const setOpen = (angle: number) => {
    hinge.rotation.y = -angle;
    const k = Math.min(1, Math.max(0, (angle - 0.25) / 1.6));
    leaves.visible = k > 0;
    leaves.scale.z = Math.max(0.001, k);
    sheets.forEach((sheet, i) => (sheet.rotation.y = -k * i * 0.028));
  };
  group.add(back, spineMesh, pages, leaves, hinge);
  group.traverse((o) => {
    o.castShadow = true;
    o.receiveShadow = true;
  });
  // Блок страниц целиком лежит внутри переплёта, его тень не видна.
  pages.castShadow = false;
  // Надписи рисуются после загрузки шрифтов, иначе canvas возьмёт запасной.
  void document.fonts
    .load(`800 40px ${DISPLAY}`, novel.title)
    .catch(() => null)
    .then(() => {
      if (isDisposed()) return;
      spine.map = keep(spineTexture(novel, index));
      spine.color.set(0xffffff);
    });
  let prepared = false;
  const prepare = () => {
    if (prepared) return;
    prepared = true;
    void Promise.all([
      loadImage(novel.scene),
      document.fonts.load(`800 40px ${DISPLAY}`, novel.title).catch(() => null),
      document.fonts.load('500 24px "Golos Text"', novel.blurb).catch(() => null),
    ]).then(([img]) => {
      if (isDisposed()) return;
      page.map = keep(titlePageTexture(novel, img));
      page.color.set(0xffffff);
      lining.map = keep(liningTexture(novel, index));
      lining.color.set(0xffffff);
    });
  };
  return { group, setOpen, prepare };
}
