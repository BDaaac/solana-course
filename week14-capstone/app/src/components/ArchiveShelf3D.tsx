import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import type { NovelInfo } from "../data/types";
import { isCalm } from "../motion";
import { H, createBook, createBookKit, FRAMED, framedCard, type BookModel } from "../three/book";

interface ArchiveShelf3DProps {
  novels: NovelInfo[];
  selectedId: number;
  /** Том раскрывается, пока транзакция извлечения в пути. */
  busy: boolean;
  /** Не рисовать, пока поверх идёт сцена извлечения. */
  paused: boolean;
  onSelect: (id: number) => void;
  /** Портреты лучших героев тома. */
  heroes: (id: number) => string[];
}

interface Book extends BookModel {
  open: number;
}

const ArchiveShelf3D: React.FC<ArchiveShelf3DProps> = ({
  novels,
  selectedId,
  busy,
  paused,
  onSelect,
  heroes,
}) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const live = useRef({ selectedId, busy, paused, onSelect, heroes });
  live.current = { selectedId, busy, paused, onSelect, heroes };

  useEffect(() => {
    const host = hostRef.current!;
    const n = novels.length;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      setFailed(true);
      return;
    }
    let ratio = Math.min(window.devicePixelRatio, 1.5);
    renderer.setPixelRatio(ratio);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.autoUpdate = false;
    renderer.debug.checkShaderErrors = import.meta.env.DEV;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.NoToneMapping;
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 60);
    const disposables: { dispose(): void }[] = [];
    const keep = <T extends { dispose(): void }>(x: T) => {
      disposables.push(x);
      return x;
    };

    scene.add(new THREE.HemisphereLight(0xfff4e2, 0x1a1420, 1.5));
    const key = new THREE.SpotLight(0xfff0d8, 190, 30, 0.62, 0.7, 2);
    key.position.set(-3.2, 6, 7.5);
    key.target.position.set(0, -0.2, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.03;
    scene.add(key, key.target);
    const rim = new THREE.PointLight(0xffffff, 60, 16, 2);
    rim.position.set(3.4, 2.6, -3.4);
    scene.add(rim);

    const plankMat = keep(new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.62 }));
    const plank = new THREE.Mesh(keep(new THREE.BoxGeometry(18, 0.2, 4.4)), plankMat);
    plank.position.set(0, -H / 2 - 0.1, -0.7);
    plank.receiveShadow = true;
    scene.add(plank);

    let disposed = false;
    const kit = createBookKit(keep);
    const books: Book[] = novels.map((novel, i) => {
      const book = createBook(novel, i, kit, keep, () => disposed);
      scene.add(book.group);
      return { ...book, open: 0 };
    });

    // Герои SSR, которые веером поднимаются из раскрытого тома.
    const fanGeo = keep(new THREE.PlaneGeometry(1.16, (1.16 * FRAMED.h) / FRAMED.w));
    const fan = [0, 1, 2].map((i) => {
      const mat = keep(new THREE.MeshBasicMaterial({ map: kit.blank, transparent: true, depthTest: false, depthWrite: false }));
      const mesh = new THREE.Mesh(fanGeo, mat);
      // Карты всегда поверх книги: раскрытая обложка иначе срезает левую.
      mesh.renderOrder = i === 1 ? 11 : 10;
      mesh.visible = false;
      scene.add(mesh);
      return mesh;
    });
    let fanNovel = -1;
    let fanOut = 0;
    const loadFan = (id: number) => {
      fanNovel = id;
      live.current.heroes(id).slice(0, 3).forEach((src, i) => {
        const mat = fan[i].material;
        if (mat.map !== kit.blank) mat.map?.dispose();
        mat.map = kit.blank;
        void framedCard(src)
          .then((tex) => {
            if (disposed || fanNovel !== id) return tex.dispose();
            mat.map = keep(tex);
          })
          .catch(() => undefined);
      });
    };

    // Пыль в луче лампы.
    const DUST = 140;
    const dustPos = new Float32Array(DUST * 3);
    for (let i = 0; i < DUST; i++) {
      dustPos[i * 3] = (Math.random() - 0.5) * 9;
      dustPos[i * 3 + 1] = (Math.random() - 0.5) * 5;
      dustPos[i * 3 + 2] = (Math.random() - 0.3) * 4;
    }
    const dustGeo = keep(new THREE.BufferGeometry());
    dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPos, 3));
    const dustMat = keep(
      new THREE.PointsMaterial({ size: 0.022, transparent: true, opacity: 0.55, depthWrite: false })
    );
    const dust = new THREE.Points(dustGeo, dustMat);
    scene.add(dust);

    const resize = () => {
      const w = host.clientWidth || 1;
      const h = host.clientHeight || 1;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.position.set(0, 0.55, camera.aspect < 0.95 ? 10.4 : 8.9);
      camera.lookAt(0, -0.08, 0);
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    resize();

    // pos — плавающий индекс на бесконечной ленте; том i стоит на i + k·n.
    const indexOf = (id: number) => novels.findIndex((v) => v.id === id);
    let pos = indexOf(live.current.selectedId);
    let lastSelected = live.current.selectedId;
    let target = pos;
    let opened = false;
    let hoverSelected = false;
    let hovering: PointerEvent | null = null;
    const pointer = { x: 0, y: 0 };
    let drag: { x: number; start: number; moved: boolean } | null = null;
    const accent = new THREE.Color(novels[pos].accent);
    const goal = new THREE.Color();
    const base = new THREE.Color();

    const wrap = (o: number) => ((((o + n / 2) % n) + n) % n) - n / 2;
    const ray = new THREE.Raycaster();
    const pick = (e: PointerEvent) => {
      const r = host.getBoundingClientRect();
      ray.setFromCamera(
        new THREE.Vector2(
          ((e.clientX - r.left) / r.width) * 2 - 1,
          -((e.clientY - r.top) / r.height) * 2 + 1
        ),
        camera
      );
      const hit = ray.intersectObjects(books.map((b) => b.group), true)[0];
      if (!hit) return -1;
      return books.findIndex((b) => {
        let o: THREE.Object3D | null = hit.object;
        while (o && o !== b.group) o = o.parent;
        return o === b.group;
      });
    };
    const settle = () => {
      target = Math.round(target);
      const id = novels[((target % n) + n) % n].id;
      if (id !== live.current.selectedId) live.current.onSelect(id);
    };
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      drag = { x: e.clientX, start: target, moved: false };
      host.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      const r = host.getBoundingClientRect();
      pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
      pointer.y = ((e.clientY - r.top) / r.height) * 2 - 1;
      if (drag) {
        const dx = e.clientX - drag.x;
        if (Math.abs(dx) > 6) {
          drag.moved = true;
          opened = false;
        }
        if (drag.moved) target = drag.start - dx / 150;
        return;
      }
      hovering = e;
    };
    // Луч пускаем не чаще раза за кадр: мышь шлёт события гораздо чаще.
    const checkHover = () => {
      if (!hovering) return;
      const hit = pick(hovering);
      hovering = null;
      hoverSelected = hit >= 0 && novels[hit].id === live.current.selectedId;
      const cursor = hit >= 0 ? "pointer" : "grab";
      if (host.style.cursor !== cursor) host.style.cursor = cursor;
    };
    const onUp = (e: PointerEvent) => {
      if (!drag) return;
      const moved = drag.moved;
      drag = null;
      if (moved) return settle();
      const hit = pick(e);
      if (hit < 0) return;
      if (novels[hit].id === live.current.selectedId) opened = !opened;
      else {
        target += wrap(hit - target);
        settle();
      }
    };
    const onCancel = () => {
      if (drag?.moved) settle();
      drag = null;
    };
    const onLeave = () => {
      pointer.x = pointer.y = 0;
      hovering = null;
      hoverSelected = false;
    };
    host.addEventListener("pointerdown", onDown);
    host.addEventListener("pointermove", onMove);
    host.addEventListener("pointerup", onUp);
    host.addEventListener("pointercancel", onCancel);
    host.addEventListener("pointerleave", onLeave);

    let visible = true;
    const io = new IntersectionObserver(([entry]) => (visible = entry.isIntersecting));
    io.observe(host);

    let raf = 0;
    let last = performance.now();
    let lastState = 0;
    let movedAt = last;
    let drawnAt = 0;
    let idleFrames = 0;
    let measured = 0;
    let slow = 0;
    let px = 0;
    let py = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const { selectedId: sel, busy: isBusy, paused: isPaused } = live.current;
      if (!visible || isPaused) {
        last = now;
        measured = slow = 0;
        return;
      }
      // Пока никто не трогает полку, медленному покачиванию хватает половины кадров.
      const active = drag !== null || hovering !== null || sel !== lastSelected || isBusy || now - movedAt < 400;
      if (!active && now - last < 30) return;
      const raw = now - last;
      const dt = Math.min(0.05, raw / 1000);
      last = now;
      if (active && raw < 250 && ratio > 0.8) {
        measured++;
        if (raw > 24) slow++;
        if (measured === 30) {
          if (slow > 12) {
            ratio = Math.max(0.8, ratio * 0.8);
            renderer.setPixelRatio(ratio);
          }
          measured = slow = 0;
        }
      }
      checkHover();
      const reduced = isCalm();
      dust.visible = !reduced;

      if (sel !== lastSelected) {
        lastSelected = sel;
        opened = false;
        if (!drag) target += wrap(indexOf(sel) - target);
      }
      // При reduced motion остаются только короткие переходы по действию пользователя:
      // ни покачивания, ни пыли, ни слежения за курсором.
      const ease = (k: number) => 1 - Math.exp(-k * (reduced ? 2 : 1) * dt);
      pos += (target - pos) * ease(5.5);
      if (!reduced) {
        px += (pointer.x - px) * ease(4);
        py += (pointer.y - py) * ease(4);
      }
      const t = reduced ? 0 : now / 1000;

      books.forEach((b, i) => {
        const o = wrap(i - pos);
        const a = Math.abs(o);
        const s = THREE.MathUtils.smoothstep(Math.min(a, 1), 0, 1);
        const sign = Math.sign(o);
        const front = 1 - s;
        const wantOpen = novels[i].id === sel && a < 0.4 && (opened || isBusy);
        const openGoal = wantOpen ? 2.42 : hoverSelected && novels[i].id === sel ? 0.22 : 0;
        b.open += (openGoal - b.open) * ease(4.5);
        b.setOpen(b.open);
        if (openGoal > 0) b.prepare();
        if (wantOpen && fanNovel !== novels[i].id) loadFan(novels[i].id);

        b.group.position.set(
          sign * (s * 1.72 + Math.max(0, a - 1) * 0.74) + front * b.open * 0.32,
          front * (0.14 + Math.sin(t * 0.9) * 0.035),
          front * 0.75 - s * 0.75
        );
        b.group.rotation.set(
          front * py * 0.1,
          front * (0.34 + px * 0.28 - b.open * 0.1) + s * 1.24,
          0
        );
        // На стыке ленты том уходит в темноту, а не перепрыгивает на глазах.
        const size = 1 - THREE.MathUtils.smoothstep(a, n / 2 - 0.7, n / 2);
        b.group.visible = size > 0.01;
        b.group.scale.setScalar(Math.max(0.001, size));
      });

      const wantFan = opened && !isBusy && fanNovel === sel ? 1 : 0;
      fanOut += (wantFan - fanOut) * ease(3.2);
      fan.forEach((m, i) => {
        m.visible = fanOut > 0.02 && m.material.map !== kit.blank;
        const k = i - 1;
        m.position.set(
          0.24 + k * 0.86 * fanOut,
          -0.55 + fanOut * (0.72 - Math.abs(k) * 0.12) + Math.sin(t * 1.1 + i) * 0.03,
          1.05 + fanOut * (1.05 - Math.abs(k) * 0.12)
        );
        m.rotation.set(0, px * 0.2, -k * 0.13 * fanOut);
        m.scale.setScalar(0.2 + 0.64 * fanOut);
        m.material.opacity = Math.min(1, fanOut * 1.6);
      });

      const novel = novels[((Math.round(pos) % n) + n) % n];
      accent.lerp(goal.set(novel.accent), ease(4));
      rim.color.copy(accent);
      dustMat.color.copy(accent);
      plankMat.color.lerp(base.set(novel.bg).lerp(goal, 0.05).multiplyScalar(0.6), ease(4));

      for (let i = 0; i < DUST && !reduced; i++) {
        dustPos[i * 3 + 1] += dt * (0.03 + (i % 5) * 0.012);
        dustPos[i * 3] += Math.sin(t * 0.3 + i) * dt * 0.03;
        if (dustPos[i * 3 + 1] > 2.6) dustPos[i * 3 + 1] = -1.4;
      }
      if (!reduced) dustGeo.attributes.position.needsUpdate = true;

      // В спокойном режиме неподвижную сцену достаточно обновлять изредка:
      // только чтобы показать догрузившиеся текстуры.
      const state = pos + px + py + fanOut * 3 + accent.r + accent.g + books.reduce((sum, b) => sum + b.open, 0) * 7;
      if (Math.abs(state - lastState) > 2e-4) movedAt = now;
      lastState = state;
      if (reduced && now - movedAt > 300 && now - drawnAt < 250) return;
      drawnAt = now;
      // Тень покачивающейся книги почти неподвижна: в покое обновляем её реже.
      if (active || ++idleFrames % 4 === 0) renderer.shadowMap.needsUpdate = true;
      renderer.render(scene, camera);
    };
    // Шейдеры собираются в фоне, первый кадр рисуем, когда они готовы.
    fan.forEach((m) => (m.visible = true));
    books[0].setOpen(1);
    void renderer.compileAsync(scene, camera).then(() => {
      if (disposed) return;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    });

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      host.removeEventListener("pointerdown", onDown);
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerup", onUp);
      host.removeEventListener("pointercancel", onCancel);
      host.removeEventListener("pointerleave", onLeave);
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      // Иначе Chrome держит память видеокарты до сборки мусора.
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, [novels]);

  const selected = novels.find((v) => v.id === selectedId) ?? novels[0];
  return (
    <div ref={hostRef} className="shelf" aria-hidden="true">
      {failed && <img className="shelf__fallback" src={selected.cover} alt="" />}
    </div>
  );
};

export default ArchiveShelf3D;
