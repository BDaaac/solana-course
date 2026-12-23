import React, { useEffect } from "react";
import { X, Sparkles, BookOpen, Shield, ExternalLink } from "lucide-react";
import type { CharacterCard, NovelInfo } from "../data/types";
import { getNovelArchiveUrl } from "../config";
import { cardArt } from "../art";

interface DossierModalProps {
  card: CharacterCard | null;
  novel: NovelInfo | null;
  onClose: () => void;
}

export const DossierModal: React.FC<DossierModalProps> = ({ card, novel, onClose }) => {
  useEffect(() => {
    if (!card) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [card, onClose]);

  if (!card || !novel) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={card.name}
        className={`dossier-modal rarity-${card.rarity.toLowerCase()}`}
        style={{ ["--novel-accent" as string]: novel.accent }}
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" className="modal-close" onClick={onClose} aria-label="Закрыть">
          <X size={20} />
        </button>

        <div className="dossier-grid">
          <div className="dossier-portrait-col">
            <div className="dossier-portrait-frame">
              <img src={cardArt(card.cardId)} alt={card.name} />
              <div className="dossier-portrait-badge">
                <span className={`rarity-pill rarity-${card.rarity.toLowerCase()}`}>
                  {card.rarity === "SSR" && <Sparkles size={12} />}
                  {card.rarity}
                </span>
                <span>№{String(card.cardId + 1).padStart(2, "0")}</span>
              </div>
            </div>
            <div className="dossier-novel-stamp">
              <BookOpen size={14} />
              <div>
                <strong>{novel.title}</strong>
                <span>{novel.subtitle}</span>
              </div>
            </div>
            <a
              href={getNovelArchiveUrl(novel.id)}
              target="_blank"
              rel="noreferrer"
              className="btn-gold full"
              style={{ marginTop: 10, textDecoration: "none" }}
            >
              <BookOpen size={15} />
              <span>Перейти в Архив новеллы</span>
              <ExternalLink size={14} />
            </a>
          </div>

          <div className="dossier-content-col">
            <h2 className="dossier-name">{card.name}</h2>
            <p className="dossier-subtitle">{card.title}</p>

            <div className="dossier-section">
              <h5>Краткая справка</h5>
              <p className="dossier-summary">{card.summary}</p>
            </div>

            {card.facts.length > 0 && (
              <div className="dossier-section">
                <h5>Канонические сведения</h5>
                <div className="dossier-facts">
                  {card.facts.map((f, idx) => (
                    <div key={idx} className="dossier-fact-row">
                      <span className="dossier-fact-label">{f.label}</span>
                      <span className="dossier-fact-val">{f.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {card.abilities.length > 0 && (
              <div className="dossier-section">
                <h5>
                  <Shield size={13} style={{ display: "inline", marginRight: 6 }} />
                  Способности и приметы
                </h5>
                <div className="dossier-chips">
                  {card.abilities.map((ab, idx) => (
                    <span key={idx} className="dossier-chip">
                      {ab}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
