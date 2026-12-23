import React, { useEffect, useRef } from "react";
import { X } from "lucide-react";
import type { CharacterCard, ExtractionTier, NovelInfo } from "../data/types";
import { explorerTx } from "../config";
import { cardArt } from "../art";
import { readPulls } from "../pullHistory";
import { TIER_COLOR } from "../three/tiers";

interface PullHistoryProps {
  owner: string | null;
  cardById: Map<number, CharacterCard>;
  novelById: Map<number, NovelInfo>;
  onClose: () => void;
}

const TIERS: ExtractionTier[] = ["SSR", "SR", "R", "MISS"];

export const PullHistory: React.FC<PullHistoryProps> = ({ owner, cardById, novelById, onClose }) => {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);

  const pulls = owner ? readPulls(owner) : [];
  const items = pulls.flatMap((p) => p.items.map((i) => ({ ...i, pull: p })));

  return (
    <dialog ref={ref} className="history" onClose={onClose} onClick={(e) => e.target === ref.current && ref.current?.close()}>
      <div className="history__body">
        <button type="button" className="modal-close" onClick={() => ref.current?.close()} aria-label="Закрыть">
          <X size={20} />
        </button>
        <h2>История извлечений</h2>
        {items.length === 0 ? (
          <p>
            {owner
              ? "Здесь появятся ваши следующие извлечения. Запись ведётся в этом браузере."
              : "Подключите кошелёк, и здесь появятся ваши извлечения."}
          </p>
        ) : (
          <>
            <dl className="history__stats">
              {TIERS.map((t) => {
                const n = items.filter((i) => i.rarity === t).length;
                return (
                  <div key={t} style={{ flexGrow: Math.max(n, 0.35), background: TIER_COLOR[t] }}>
                    <dt>{t === "MISS" ? "Пусто" : t}</dt>
                    <dd>{n}</dd>
                  </div>
                );
              })}
            </dl>
            <ul>
              {items.map((i, k) => {
                const card = i.cardId === null ? null : cardById.get(i.cardId);
                return (
                  <li key={k}>
                    {card ? <img src={cardArt(card.cardId, true)} alt="" loading="lazy" /> : <span className="history__blank" />}
                    <div>
                      <strong>{card?.name ?? "Пустая страница"}</strong>
                      <small>{novelById.get(card?.novelId ?? i.pull.novelId)?.title}</small>
                    </div>
                    <b style={{ color: TIER_COLOR[i.rarity] }}>{i.rarity === "MISS" ? "" : i.rarity}</b>
                    <a href={explorerTx(i.pull.signature)} target="_blank" rel="noreferrer">
                      {new Date(i.pull.at).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                    </a>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </dialog>
  );
};
