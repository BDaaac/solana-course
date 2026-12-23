import React, { useRef } from "react";
import type { CharacterCard, NovelInfo } from "../data/types";
import { cardArt } from "../art";

interface HoloCardProps {
  card: CharacterCard;
  novel: NovelInfo;
  unlocked: boolean;
  large?: boolean;
  /** Только изображение, без подписи. */
  bare?: boolean;
  onOpenDossier?: (card: CharacterCard) => void;
  onCraft?: (card: CharacterCard) => void;
  canCraft?: boolean;
  busy?: boolean;
}

/** Карта с голографическим блеском. Наклон пишется прямо в стиль, минуя рендер React. */
const HoloCardBase: React.FC<HoloCardProps> = ({
  card,
  novel,
  unlocked,
  large = false,
  bare = false,
  onOpenDossier,
  onCraft,
  canCraft = false,
  busy = false,
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const raf = useRef(0);
  const canOpen = unlocked && onOpenDossier !== undefined;

  const tilt = (e: React.PointerEvent) => {
    if (e.pointerType === "touch") return;
    const { clientX, clientY } = e;
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => {
      const el = ref.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const x = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
      const y = Math.min(1, Math.max(0, (clientY - r.top) / r.height));
      el.classList.add("is-hovered");
      el.style.transform = `perspective(900px) rotateX(${(0.5 - y) * 20}deg) rotateY(${(x - 0.5) * 20}deg) scale(1.03)`;
      el.style.setProperty("--mx", `${x * 100}%`);
      el.style.setProperty("--my", `${y * 100}%`);
      el.style.setProperty("--bg-x", `${30 + x * 40}%`);
      el.style.setProperty("--bg-y", `${30 + y * 40}%`);
    });
  };
  const rest = () => {
    cancelAnimationFrame(raf.current);
    ref.current?.classList.remove("is-hovered");
    if (ref.current) ref.current.style.transform = "";
  };

  return (
    <div
      ref={ref}
      className={`holo-card rarity-${card.rarity.toLowerCase()} ${unlocked ? "is-unlocked" : "is-locked"} ${large ? "is-large" : ""}`}
      style={{ ["--novel-accent" as string]: novel.accent }}
      onPointerMove={tilt}
      onPointerLeave={rest}
      onClick={canOpen ? () => onOpenDossier(card) : undefined}
      onKeyDown={(e) => {
        if (!canOpen || e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
        e.preventDefault();
        onOpenDossier(card);
      }}
      role={canOpen ? "button" : undefined}
      tabIndex={canOpen ? 0 : undefined}
    >
      <div className="holo-card__inner">
        <div className="holo-card__art-wrap">
          <img
            src={cardArt(card.cardId, !large)}
            alt={card.name}
            className="holo-card__img"
            loading={large ? "eager" : "lazy"}
            decoding="async"
          />
          {!bare && <div className="holo-card__ink" />}
          <div className="holo-card__foil" />
          <div className="holo-card__glare" />
        </div>
        {!bare && (
          <>
            <span className={`rarity-pill rarity-${card.rarity.toLowerCase()}`}>{card.rarity}</span>
            <div className="holo-card__body">
              <h4 className="holo-card__name">{card.name}</h4>
              <p className="holo-card__title">{card.title}</p>
              {canOpen && <span className="holo-card__open-hint">Открыть досье</span>}
              {!unlocked && onCraft && (
                <button
                  type="button"
                  className="btn-craft-mini"
                  disabled={!canCraft || busy}
                  onClick={(e) => {
                    e.stopPropagation();
                    onCraft(card);
                  }}
                >
                  Скрафтить за {card.craftCost} SHARD
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export const HoloCard = React.memo(HoloCardBase);
