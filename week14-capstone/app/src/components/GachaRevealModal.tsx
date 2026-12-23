import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { X, Volume2, VolumeX } from "lucide-react";
import type { CharacterCard, ExtractionTier, NovelInfo } from "../data/types";
import { explorerTx } from "../config";
import { cardArt } from "../art";
import { getHeroRevealQuote } from "../data/quotes";
import { playArrival, playFlip, playOpening, playRitualDone, playRitualStep, playStar, setSfxEnabled, startCharge } from "../audio/sfx";
import { TIER_COLOR, TIER_RANK, TIER_STARS, openingPlan } from "../three/tiers";
import { RITUALS } from "../three/ritualInfo";
import { HoloCard } from "./HoloCard";
import { SummonStage } from "./SummonStage";

export interface ExtractionItem {
  /** null — том не откликнулся. */
  card: CharacterCard | null;
  rarity: ExtractionTier;
  isDuplicate: boolean;
}

export interface PullResultPayload {
  items: ExtractionItem[];
  novel: NovelInfo;
  totalShardsEarned: number;
  pityAfter: number;
  missStreakAfter: number;
  freeTicketsAfter: number;
  signature?: string;
  /** Проба без кошелька: ничего не сохраняется. */
  isPreview?: boolean;
  /** Карта получена крафтом, а не извлечением. */
  isCraft?: boolean;
}

interface GachaRevealModalProps {
  result: PullResultPayload;
  onClose: () => void;
  onOpenDossier: (card: CharacterCard) => void;
  onPullAgain: () => void;
  againLabel: string;
  soundEnabled: boolean;
  onToggleSound: () => void;
}

type Phase = "seal" | "opening" | "cards" | "done";

/** Кому неудобно тянуть, может просто держать: это дольше, но тоже работает. */
const HOLD_MS = 2000;
const LIFT_MS = 1300;

const Star = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 0c1.2 7.2 4.8 10.8 12 12-7.2 1.2-10.8 4.8-12 12-1.2-7.2-4.8-10.8-12-12C7.2 10.8 10.8 7.2 12 0Z" />
  </svg>
);

const tierStyle = (tier: ExtractionTier) => ({ ["--tier" as string]: TIER_COLOR[tier] });

/** Явление героя на весь экран: силуэт, вспышка, звёзды, имя. */
const HeroSplash: React.FC<{
  item: ExtractionItem & { card: CharacterCard };
  novel: NovelInfo;
  note: string | null;
  children: React.ReactNode;
  onAdvance?: () => void;
}> = ({ item, novel, note, children, onAdvance }) => {
  const { card, rarity } = item;
  const art = cardArt(card.cardId);
  const stars = TIER_STARS[rarity];

  useEffect(() => {
    playArrival(rarity);
    const timers = Array.from({ length: stars }, (_, i) => window.setTimeout(() => playStar(i), 900 + i * 110));
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [rarity, stars]);

  return (
    <section
      className={`splash tier-${rarity.toLowerCase()}`}
      style={tierStyle(rarity)}
      onClick={onAdvance}
      aria-label={`${card.name}, ${rarity}`}
    >
      <div className="splash__bg" aria-hidden="true">
        <div className="splash__echo" style={{ backgroundImage: `url(${art})` }} />
        <div className="splash__rays" />
        <div className="splash__word">{rarity}</div>
        <div className="splash__slash" />
      </div>
      <div className="splash__figure">
        <HoloCard card={card} novel={novel} unlocked large bare />
        <img className="splash__shadow" src={art} alt="" />
      </div>
      <div className="splash__text">
        <div className="splash__stars">
          {Array.from({ length: stars }, (_, i) => (
            <span key={i} style={{ animationDelay: `${0.9 + i * 0.11}s` }}>
              <Star />
            </span>
          ))}
        </div>
        <h2>
          <span>{card.name}</span>
        </h2>
        <p className="splash__title">{card.title}</p>
        {note && <p className={`splash__note ${item.isDuplicate ? "is-dup" : ""}`}>{note}</p>}
        <blockquote>{getHeroRevealQuote(card, novel)}</blockquote>
        {children}
      </div>
    </section>
  );
};

const Session: React.FC<GachaRevealModalProps & { onReplay: () => void }> = ({
  result,
  onClose,
  onOpenDossier,
  onPullAgain,
  againLabel,
  onReplay,
  soundEnabled,
  onToggleSound,
}) => {
  const { items, novel } = result;
  const single = items.length === 1;
  const [phase, setPhase] = useState<Phase>("seal");
  const [flipped, setFlipped] = useState<boolean[]>(() => items.map(() => false));
  const [queue, setQueue] = useState<number[]>([]);
  const chargeRef = useRef(0);
  const sealRef = useRef<HTMLButtonElement>(null);
  const timersRef = useRef<number[]>([]);
  const ritual = RITUALS[novel.id % RITUALS.length];
  /** Жест: down — палец прижат, goal — куда он довёл предмет, auto — завершить самому (клавиатура). */
  const grip = useRef({ down: false, auto: false, goal: 0, held: 0, x: 0, y: 0, angle: 0, from: 0 });

  const tiers = useMemo(() => items.map((i) => i.rarity), [items]);
  const best = tiers.reduce<ExtractionTier>((a, b) => (TIER_RANK[b] > TIER_RANK[a] ? b : a), "MISS");

  useEffect(() => setSfxEnabled(soundEnabled), [soundEnabled]);
  useEffect(() => {
    sealRef.current?.focus({ preventScroll: true });
    items.forEach((i) => {
      if (i.card) new Image().src = cardArt(i.card.cardId);
    });
    document.documentElement.classList.add("is-locked");
    const timers = timersRef.current;
    return () => {
      document.documentElement.classList.remove("is-locked");
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, [items]);

  const open = useCallback(() => {
    chargeRef.current = 1;
    const plan = openingPlan(best);
    playRitualDone(novel.id);
    playOpening(plan.steps.map((s) => s.at), plan.burst, best);
    setPhase("opening");
  }, [best, novel.id]);

  const burst = useCallback(() => setPhase(single ? "done" : "cards"), [single]);

  // Предмет догоняет палец, а если отпустить раньше времени, возвращается на место.
  useEffect(() => {
    if (phase !== "seal") return;
    const { gesture, steps } = ritual;
    let hum: ReturnType<typeof startCharge> | null = null;
    let raf = 0;
    let last = performance.now();
    let sounded = 0;
    const tick = (now: number) => {
      const dt = Math.min(50, now - last);
      last = now;
      const g = grip.current;
      const v = chargeRef.current;
      let next = v;
      if (g.auto) next = v + dt / 800;
      else if (gesture.kind === "tap") {
        if (g.down) g.held += dt;
        if (g.held > 700) {
          g.held = 0;
          g.goal += 1 / gesture.count;
        }
        next = Math.min(g.goal, v + dt / 260);
      } else if (g.down) {
        g.held += dt;
        const byHold = g.from + g.held / (gesture.kind === "hold" ? LIFT_MS : HOLD_MS);
        next = v + (Math.max(g.goal, byHold) - v) * (1 - Math.exp(-dt / 45));
      } else next = v - dt / 500;
      next = Math.max(0, Math.min(1, next));
      if (next !== v) {
        chargeRef.current = next;
        sealRef.current?.style.setProperty("--charge", String(next));
      }
      if (next > 0 && !hum) hum = startCharge();
      hum?.set(next * 0.7);
      const step = Math.floor(next * steps + 0.03);
      if (step > sounded) playRitualStep(novel.id, step / steps);
      sounded = step;
      if (next >= 0.985) return open();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      hum?.stop();
    };
  }, [phase, open, ritual, novel.id]);

  const angleAt = (e: React.PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.atan2(e.clientY - r.top - r.height * 0.46, e.clientX - r.left - r.width / 2);
  };
  const grab = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const g = grip.current;
    if (ritual.gesture.kind === "tap") g.goal = Math.min(1, g.goal + 1 / ritual.gesture.count);
    else g.goal = chargeRef.current;
    Object.assign(g, { down: true, held: 0, from: chargeRef.current, x: e.clientX, y: e.clientY, angle: angleAt(e) });
  };
  const pull = (e: React.PointerEvent<HTMLButtonElement>) => {
    const g = grip.current;
    if (!g.down) return;
    const { gesture } = ritual;
    if (gesture.kind === "drag") {
      const reach = Math.min(230, e.currentTarget.clientHeight * 0.28);
      g.goal = g.from + ((e.clientX - g.x) * gesture.x + (e.clientY - g.y) * gesture.y) / reach;
    } else if (gesture.kind === "turn") {
      const a = angleAt(e);
      const step = Math.atan2(Math.sin(a - g.angle), Math.cos(a - g.angle));
      g.angle = a;
      g.goal = Math.max(0, g.goal + step / (gesture.turns * Math.PI * 2));
    }
  };
  const letGo = () => void (grip.current.down = false);

  const isShow = (i: number) => TIER_RANK[items[i].rarity] >= 2 && items[i].card !== null;

  const flip = (idx: number) => {
    if (flipped[idx]) {
      const card = items[idx].card;
      if (card) setQueue([idx]);
      return;
    }
    playFlip(items[idx].rarity);
    setFlipped((f) => f.map((v, i) => v || i === idx));
    if (isShow(idx)) timersRef.current.push(window.setTimeout(() => setQueue([idx]), 620));
  };

  const flipAll = () => {
    const rest = items.map((_, i) => i).filter((i) => !flipped[i]);
    rest.forEach((i, k) =>
      timersRef.current.push(
        window.setTimeout(() => {
          playFlip(items[i].rarity);
          setFlipped((f) => f.map((v, j) => v || j === i));
        }, k * 130)
      )
    );
    const shows = rest.filter(isShow);
    if (shows.length) timersRef.current.push(window.setTimeout(() => setQueue(shows), rest.length * 130 + 520));
  };

  const skip = () => {
    if (single) setPhase("done");
    else {
      setPhase("cards");
      setFlipped(items.map(() => true));
    }
  };

  const nextSplash = useCallback(() => setQueue((q) => q.slice(1)), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (queue.length) nextSplash();
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [queue.length, nextSplash, onClose]);

  const allFlipped = flipped.every(Boolean);
  const noteFor = (i: ExtractionItem) =>
    result.isPreview
      ? "Проба: карта не сохраняется"
      : result.isCraft
      ? "Скрафчена за SHARD"
      : i.isDuplicate
      ? "Дубликат, +30 SHARD"
      : "Новый герой, +10 SHARD";

  const again = (
    <button type="button" className="btn-summon" onClick={onPullAgain}>
      {againLabel}
    </button>
  );
  const links = (
    <div className="summon__links">
      <button type="button" onClick={onReplay}>
        Пересмотреть
      </button>
      {result.signature && (
        <a href={explorerTx(result.signature)} target="_blank" rel="noreferrer">
          Транзакция в Explorer
        </a>
      )}
      <button type="button" onClick={onClose}>
        Вернуться к полке
      </button>
    </div>
  );

  const showing = queue.length ? items[queue[0]] : single && phase === "done" ? items[0] : null;

  return (
    <div className="summon" role="dialog" aria-modal="true" aria-label={`Извлечение: ${novel.title}`} style={tierStyle(best)}>
      <SummonStage
        novel={novel}
        tiers={tiers}
        phase={phase === "seal" || phase === "opening" ? phase : "ambient"}
        chargeRef={chargeRef}
        paused={Boolean(showing?.card)}
        onBurst={burst}
      />

      {phase === "seal" && (
        <button
          ref={sealRef}
          type="button"
          className={`seal is-${ritual.gesture.kind}`}
          onPointerDown={grab}
          onPointerMove={pull}
          onPointerUp={letGo}
          onPointerCancel={letGo}
          onContextMenu={(e) => e.preventDefault()}
          // detail === 0 — клавиатура или скринридер: жест им не нужен.
          onClick={(e) => e.detail === 0 && (grip.current.auto = true)}
        >
          <strong>{ritual.title}</strong>
          <span>{ritual.hint}</span>
          <i aria-hidden="true" />
        </button>
      )}

      {phase === "cards" && (
        <div className="deal" aria-hidden={queue.length > 0}>
          <div className="deal__row">
            {items.map((item, i) => (
              <button
                key={i}
                type="button"
                className={`deal__card tier-${item.rarity.toLowerCase()} ${flipped[i] ? "is-flipped" : ""}`}
                style={{ ...tierStyle(item.rarity), animationDelay: `${i * 0.08}s` }}
                onClick={() => flip(i)}
                aria-label={
                  !flipped[i] ? `Открыть карту ${i + 1}` : item.card ? `${item.card.name}, ${item.rarity}` : "Пустая страница"
                }
              >
                <span className="deal__inner">
                  <span className="deal__back" style={{ backgroundImage: `url(${novel.cover})` }}>
                    <i>
                      <Star />
                    </i>
                  </span>
                  <span className="deal__front">
                    {item.card ? (
                      <>
                        <img src={cardArt(item.card.cardId, true)} alt="" />
                        <span className="deal__caption">
                          <span className="deal__stars">
                            {Array.from({ length: TIER_STARS[item.rarity] }, (_, k) => (
                              <Star key={k} />
                            ))}
                          </span>
                          <strong>{item.card.name}</strong>
                        </span>
                        {!item.isDuplicate && !result.isPreview && <em>Новый</em>}
                      </>
                    ) : (
                      <span className="deal__miss">
                        <strong>Пустая страница</strong>
                        +15 SHARD
                      </span>
                    )}
                  </span>
                </span>
              </button>
            ))}
          </div>
          <div className="deal__foot">
            {!allFlipped ? (
              <button type="button" className="btn-summon-five" onClick={flipAll}>
                Открыть все
              </button>
            ) : (
              <>
                <p>
                  {result.isPreview
                    ? "Это была проба: карты не сохраняются."
                    : `Получено ${result.totalShardsEarned} SHARD. Гарант SSR: ${result.pityAfter} из 5.`}
                </p>
                {again}
                {links}
              </>
            )}
          </div>
        </div>
      )}

      {phase === "done" && single && !items[0].card && (
        <div className="void">
          <h2>Том промолчал</h2>
          <p>
            Вместо героя вы получили {result.totalShardsEarned} SHARD.{" "}
            {result.missStreakAfter === 0 && result.freeTicketsAfter > 0
              ? "Третий промах подряд принёс бесплатный билет."
              : `До бесплатного билета: ${result.missStreakAfter} из 3 промахов.`}{" "}
            Гарант SSR: {result.pityAfter} из 5.
          </p>
          {again}
          {links}
        </div>
      )}

      {showing?.card && (
        <HeroSplash
          key={queue[0] ?? "single"}
          item={{ ...showing, card: showing.card }}
          novel={novel}
          note={noteFor(showing)}
          onAdvance={queue.length ? nextSplash : undefined}
        >
          {queue.length ? (
            <button type="button" className="btn-summon" autoFocus>
              {queue.length > 1 ? "Следующий герой" : "Дальше"}
            </button>
          ) : (
            <>
              <div className="summon-actions">
                {again}
                <button
                  type="button"
                  className="btn-summon-five"
                  onClick={() => {
                    onClose();
                    onOpenDossier(showing.card!);
                  }}
                >
                  Открыть досье
                </button>
              </div>
              {links}
            </>
          )}
        </HeroSplash>
      )}

      <div className="summon__top">
        {(phase === "seal" || phase === "opening") && (
          <button type="button" className="summon__skip" onClick={skip}>
            Пропустить
          </button>
        )}
        <button type="button" onClick={onToggleSound} aria-label={soundEnabled ? "Выключить звуки" : "Включить звуки"}>
          {soundEnabled ? <Volume2 size={20} /> : <VolumeX size={20} />}
        </button>
        <button type="button" onClick={onClose} aria-label="Закрыть">
          <X size={22} />
        </button>
      </div>
    </div>
  );
};

/** Каждое извлечение и каждый повтор начинаются с чистого состояния. */
const GachaRevealModal: React.FC<GachaRevealModalProps> = (props) => {
  const [replay, setReplay] = useState(0);
  const seen = useRef({ result: props.result, id: 0 });
  if (seen.current.result !== props.result) seen.current = { result: props.result, id: seen.current.id + 1 };
  return <Session key={`${seen.current.id}-${replay}`} {...props} onReplay={() => setReplay((n) => n + 1)} />;
};

export default GachaRevealModal;
