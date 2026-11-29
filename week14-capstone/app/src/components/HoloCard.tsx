import React, { useRef, useState } from "react";
import { Lock, Sparkles, Flame } from "lucide-react";
import type { CharacterCard, NovelInfo } from "../data/types";

interface HoloCardProps {
  card: CharacterCard;
  novel: NovelInfo;
  unlocked: boolean;
  interactive?: boolean;
  large?: boolean;
  onOpenDossier?: (card: CharacterCard) => void;
  onCraft?: (card: CharacterCard) => void;
  canCraft?: boolean;
  busy?: boolean;
}

/**
 * 3D Holographic Trading Card inspired by pokemon-cards-css / @kongyo2/cards-css.
 * Tracks pointer position for smooth 3D perspective tilt + specular foil sheen.
 */
export const HoloCard: React.FC<HoloCardProps> = ({
  card,
  novel,
  unlocked,
  interactive = true,
  large = false,
  onOpenDossier,
  onCraft,
  canCraft = false,
  busy = false,
}) => {
  const cardRef = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<React.CSSProperties>({});
  const [hovered, setHovered] = useState(false);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!interactive || !cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    const rotateY = (x - 0.5) * 22;
    const rotateX = (0.5 - y) * 22;
    setStyle({
      transform: `perspective(900px) rotateX(${rotateX.toFixed(2)}deg) rotateY(${rotateY.toFixed(2)}deg) scale3d(1.03, 1.03, 1.03)`,
      ["--mx" as string]: `${(x * 100).toFixed(1)}%`,
      ["--my" as string]: `${(y * 100).toFixed(1)}%`,
      ["--bg-x" as string]: `${(50 + (x - 0.5) * 40).toFixed(1)}%`,
      ["--bg-y" as string]: `${(50 + (y - 0.5) * 40).toFixed(1)}%`,
    });
  };

  const handleMouseLeave = () => {
    setHovered(false);
    setStyle({
      transform: "perspective(900px) rotateX(0deg) rotateY(0deg) scale3d(1, 1, 1)",
    });
  };

  const rarityClass = `rarity-${card.rarity.toLowerCase()}`;

  return (
    <div
      ref={cardRef}
      className={`holo-card ${rarityClass} ${unlocked ? "is-unlocked" : "is-locked"} ${
        large ? "is-large" : ""
      } ${hovered ? "is-hovered" : ""}`}
      style={{
        ...style,
        ["--novel-accent" as string]: novel.accent,
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      onClick={() => {
        if (unlocked && onOpenDossier) onOpenDossier(card);
      }}
      role={unlocked && onOpenDossier ? "button" : undefined}
      tabIndex={unlocked && onOpenDossier ? 0 : undefined}
    >
      <div className="holo-card__inner">
        <div className="holo-card__art-wrap">
          <img
            src={card.image}
            alt={card.name}
            className="holo-card__img"
            loading="lazy"
          />
          <div className="holo-card__vignette" />
          <div className="holo-card__foil" />
          <div className="holo-card__glare" />

          <div className="holo-card__top">
            <span className={`rarity-pill ${rarityClass}`}>
              {card.rarity === "SSR" && <Sparkles size={12} />}
              {card.rarity}
            </span>
            <span className="holo-card__novel-tag">{novel.title}</span>
          </div>

          {!unlocked && (
            <div className="holo-card__lock-overlay">
              <div className="holo-card__lock-badge">
                <Lock size={18} />
                <span>Запечатано в архиве</span>
              </div>
            </div>
          )}
        </div>

        <div className="holo-card__body">
          <h4 className="holo-card__name">{card.name}</h4>
          <p className="holo-card__title">{card.title}</p>
          <div className="holo-card__footer">
            {unlocked ? (
              <span className="holo-card__open-hint">Открыть досье →</span>
            ) : onCraft ? (
              <button
                type="button"
                className="btn-craft-mini"
                disabled={!canCraft || busy}
                onClick={(e) => {
                  e.stopPropagation();
                  onCraft(card);
                }}
              >
                <Flame size={13} />
                <span>Скрафтить · {card.craftCost} SHARD</span>
              </button>
            ) : (
              <span className="holo-card__cost-hint">Крафт: {card.craftCost} SHARD</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
