import React, { useEffect, useRef, useState } from "react";
import { AmbientEngine, THEMES } from "../audio/ambient";

interface MusicControlProps {
  themeId: number;
  /** Приглушить, пока звучит сцена извлечения. */
  ducked: boolean;
}

const STORE = "archive-music";

function readPrefs(): { on: boolean; volume: number } {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) ?? "null");
    if (raw && typeof raw.on === "boolean" && raw.volume >= 0 && raw.volume <= 1) return raw;
  } catch {
    /* приватный режим или повреждённая запись */
  }
  return { on: true, volume: 0.5 };
}

export const MusicControl: React.FC<MusicControlProps> = ({ themeId, ducked }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<AmbientEngine | null>(null);
  const [prefs, setPrefs] = useState(readPrefs);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const engine = new AmbientEngine();
    engineRef.current = engine;
    const warm = window.setTimeout(() => prefs.on && engine.prepare(), 1800);
    const onVisibility = () => engine.setHidden(document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearTimeout(warm);
      engine.destroy();
    };
  }, []);

  useEffect(() => engineRef.current?.setTheme(themeId), [themeId]);
  useEffect(() => engineRef.current?.setDucked(ducked), [ducked]);
  useEffect(() => {
    engineRef.current?.setVolume(prefs.volume);
    try {
      localStorage.setItem(STORE, JSON.stringify(prefs));
    } catch {
      /* настройки просто не сохранятся */
    }
  }, [prefs]);

  // Браузер разрешает звук только после действия пользователя: ждём первый клик или клавишу.
  useEffect(() => {
    if (!prefs.on || playing) return;
    const start = (e: Event) => {
      if (rootRef.current?.contains(e.target as Node)) return;
      setPlaying(true);
      void engineRef.current?.play();
    };
    window.addEventListener("click", start, true);
    window.addEventListener("keydown", start, true);
    return () => {
      window.removeEventListener("click", start, true);
      window.removeEventListener("keydown", start, true);
    };
  }, [prefs.on, playing]);

  const toggle = () => {
    const next = !playing;
    setPlaying(next);
    setPrefs((p) => ({ ...p, on: next }));
    if (next) void engineRef.current?.play();
    else engineRef.current?.pause();
  };

  const theme = THEMES[themeId % THEMES.length];

  return (
    <div ref={rootRef} className={`music ${playing ? "is-playing" : ""}`}>
      <button
        type="button"
        className="music__toggle"
        onClick={toggle}
        aria-pressed={playing}
        aria-label={playing ? "Выключить музыку" : "Включить музыку"}
        title={theme.name}
      >
        <span className="music__bars" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </span>
        <span className="music__name">{playing ? theme.name : "Музыка"}</span>
      </button>
      <input
        type="range"
        className="music__volume"
        min={0}
        max={1}
        step={0.05}
        value={prefs.volume}
        onChange={(e) => setPrefs((p) => ({ ...p, volume: Number(e.target.value) }))}
        aria-label="Громкость музыки"
      />
    </div>
  );
};
