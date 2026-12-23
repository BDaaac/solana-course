import { useSyncExternalStore } from "react";

/**
 * Полные или спокойные эффекты. По умолчанию следуем настройке системы,
 * но посетитель может выбрать сам, и выбор запоминается.
 */
type Motion = "full" | "calm";
const STORE = "archive-motion";
const media = window.matchMedia("(prefers-reduced-motion: reduce)");
const listeners = new Set<() => void>();

function stored(): Motion | null {
  try {
    const v = localStorage.getItem(STORE);
    return v === "full" || v === "calm" ? v : null;
  } catch {
    return null;
  }
}

let current: Motion = stored() ?? (media.matches ? "calm" : "full");

function apply(next: Motion) {
  current = next;
  document.documentElement.dataset.motion = next;
  listeners.forEach((l) => l());
}
apply(current);
media.addEventListener("change", () => {
  if (!stored()) apply(media.matches ? "calm" : "full");
});

export const isCalm = () => current === "calm";

export function setMotion(next: Motion) {
  try {
    localStorage.setItem(STORE, next);
  } catch {
    /* выбор действует до перезагрузки */
  }
  apply(next);
}

export const useMotion = (): Motion =>
  useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current
  );
