import React, { useMemo, useState } from "react";
import {
  Swords,
  Shield,
  Zap,
  Sparkles,
  Trophy,
  Flame,
  RotateCcw,
  Crown,
  CheckCircle2,
  Coins,
  ExternalLink,
} from "lucide-react";
import type { CharacterCard, NovelInfo } from "../data/types";
import { isCardUnlocked, type ArenaRecordView } from "../archiveClient";
import { explorerTx } from "../config";
import { getHeroRevealQuote } from "../data/quotes";

interface ArchiveArenaProps {
  cards: CharacterCard[];
  novels: NovelInfo[];
  unlockedBitmap: number[];
  walletConnected: boolean;
  arenaRecord: ArenaRecordView | null;
  busy: boolean;
  onClaimReward: (bossTier: number) => Promise<string | null>;
}

interface FighterUnit {
  card: CharacterCard;
  novelTitle: string;
  novelAccent: string;
  maxHp: number;
  hp: number;
  atk: number;
  spd: number;
  critChance: number;
  isOwned: boolean;
  lastCoin?: "HEADS" | "TAILS";
  lastDmg?: number;
  hitFlash?: boolean;
}

interface BossPreset {
  tier: number;
  title: string;
  subtitle: string;
  rewardShards: number;
  badge: string;
  cardIds: number[];
  hpMult: number;
  atkMult: number;
}

const BOSS_PRESETS: BossPreset[] = [
  {
    tier: 0,
    title: "I · Призраки Отеля",
    subtitle: "Коридорная аномалия 1–2 этажа",
    rewardShards: 15,
    badge: "ОБЫЧНЫЙ",
    cardIds: [140, 155, 101], // 1st floor guest + Cha Jincheol 2F + Pen Spirit
    hpMult: 0.85,
    atkMult: 0.82,
  },
  {
    tier: 1,
    title: "II · Клуб Затмения",
    subtitle: "Союз безумцев из трёх вселенных",
    rewardShards: 25,
    badge: "ЭЛИТНЫЙ",
    cardIds: [18, 72, 135], // Ince Zangwill + Ladd Russo + Bai Ning Bing
    hpMult: 1.0,
    atkMult: 0.98,
  },
  {
    tier: 2,
    title: "III · Кошмар Архива",
    subtitle: "Три абсолютных титана Зеркала",
    rewardShards: 40,
    badge: "ЛЕГЕНДАРНЫЙ",
    cardIds: [136, 108, 190], // Fang Yuan + Zhang Ya + Ye Xiu
    hpMult: 1.12,
    atkMult: 1.08,
  },
];

function computeBaseStats(card: CharacterCard, ownedBonus: boolean) {
  const hash = (card.cardId * 2654435761) >>> 0;
  const spreadHp = (hash % 17) - 6;
  const spreadAtk = ((hash >>> 5) % 9) - 3;
  const base =
    card.rarity === "SSR"
      ? { hp: 205, atk: 58, spd: 18, crit: 0.28 }
      : card.rarity === "SR"
      ? { hp: 155, atk: 44, spd: 14, crit: 0.2 }
      : { hp: 120, atk: 33, spd: 11, crit: 0.14 };

  const mult = ownedBonus ? 1.15 : 1.0;
  return {
    maxHp: Math.round((base.hp + spreadHp) * mult),
    atk: Math.round((base.atk + spreadAtk) * mult),
    spd: base.spd,
    critChance: base.crit,
  };
}

function detectSynergy(squad: CharacterCard[]): {
  name: string;
  desc: string;
  atkMult: number;
  hpMult: number;
  critBonus: number;
} {
  if (squad.length < 3) {
    return { name: "Отряд не собран", desc: "Выберите 3 героев", atkMult: 1, hpMult: 1, critBonus: 0 };
  }
  const counts = new Map<number, number>();
  for (const c of squad) counts.set(c.novelId, (counts.get(c.novelId) ?? 0) + 1);
  const maxSame = Math.max(...counts.values());
  if (maxSame === 3) {
    return {
      name: "Абсолютный Канон (3 из 1 новеллы)",
      desc: "+25% АТК · +20% HP всему отряду",
      atkMult: 1.25,
      hpMult: 1.2,
      critBonus: 0.05,
    };
  }
  if (maxSame === 2) {
    return {
      name: "Резонанс Тома (2 из 1 новеллы)",
      desc: "+15% АТК · +10% HP",
      atkMult: 1.15,
      hpMult: 1.1,
      critBonus: 0.05,
    };
  }
  return {
    name: "Перекрёсток Миров (3 разных вселенных)",
    desc: "+10% АТК · +20% шанс орла на Монете Limbus",
    atkMult: 1.1,
    hpMult: 1.05,
    critBonus: 0.2,
  };
}

function playClashSfx(kind: "coin" | "hit" | "ego" | "win" | "lose") {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    if (kind === "coin") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(1320, now);
      osc.frequency.exponentialRampToValueAtTime(1760, now + 0.09);
      gain.gain.setValueAtTime(0.05, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    } else if (kind === "hit") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(210, now);
      osc.frequency.exponentialRampToValueAtTime(68, now + 0.14);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    } else if (kind === "ego") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.35);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);
    } else if (kind === "win") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.setValueAtTime(659.25, now + 0.1);
      osc.frequency.setValueAtTime(783.99, now + 0.2);
      gain.gain.setValueAtTime(0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.65);
    } else {
      osc.type = "sine";
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(146, now + 0.45);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);
    }

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.7);
    window.setTimeout(() => {
      try {
        ctx.close();
      } catch {
        // ignore
      }
    }, 800);
  } catch {
    // optional
  }
}

export const ArchiveArena: React.FC<ArchiveArenaProps> = ({
  cards,
  novels,
  unlockedBitmap,
  walletConnected,
  arenaRecord,
  busy,
  onClaimReward,
}) => {
  const novelMap = useMemo(() => new Map(novels.map((n) => [n.id, n])), [novels]);
  const cardMap = useMemo(() => new Map(cards.map((c) => [c.cardId, c])), [cards]);

  const ownedCards = useMemo(
    () =>
      cards
        .filter((c) => isCardUnlocked(unlockedBitmap, c.cardId))
        .sort((a, b) => {
          const r = { SSR: 3, SR: 2, R: 1 };
          return r[b.rarity] - r[a.rarity];
        }),
    [cards, unlockedBitmap]
  );

  // If user has fewer than 3 owned cards yet, let them pick from a curated Trial Pool (owned cards get +15% power!)
  const [useTrialPool, setUseTrialPool] = useState(ownedCards.length < 3);
  const selectableCards = useMemo(() => {
    if (!useTrialPool && ownedCards.length >= 3) return ownedCards;
    // Owned cards first, then iconic SR/SSR trial heroes across all 8 novels
    const ownedSet = new Set(ownedCards.map((c) => c.cardId));
    const trials = cards.filter((c) => !ownedSet.has(c.cardId) && c.rarity !== "R").slice(0, 24);
    return [...ownedCards, ...trials];
  }, [useTrialPool, ownedCards, cards]);

  const [selectedIds, setSelectedIds] = useState<number[]>(() => {
    const initPool =
      ownedCards.length >= 3
        ? ownedCards.slice(0, 3)
        : [cardMap.get(19), cardMap.get(136), cardMap.get(190)].filter(Boolean) as CharacterCard[];
    return initPool.map((c) => c.cardId);
  });

  const [bossTier, setBossTier] = useState<number>(0);
  const [battlePhase, setBattlePhase] = useState<"setup" | "fighting" | "victory" | "defeat">("setup");
  const [roundNum, setRoundNum] = useState(0);
  const [egoCharge, setEgoCharge] = useState(0);
  const [egoQuote, setEgoQuote] = useState<string | null>(null);
  const [playerUnits, setPlayerUnits] = useState<FighterUnit[]>([]);
  const [bossUnits, setBossUnits] = useState<FighterUnit[]>([]);
  const [logs, setLogs] = useState<string[]>([]);
  const [claimedSig, setClaimedSig] = useState<string | null>(null);
  const [claiming, setClaiming] = useState(false);

  const selectedSquad = useMemo(
    () => selectedIds.map((id) => cardMap.get(id)).filter((c): c is CharacterCard => Boolean(c)),
    [selectedIds, cardMap]
  );
  const synergy = useMemo(() => detectSynergy(selectedSquad), [selectedSquad]);
  const activeBoss = BOSS_PRESETS[bossTier];

  const toggleSelectHero = (cardId: number) => {
    if (battlePhase === "fighting") return;
    setSelectedIds((prev) => {
      if (prev.includes(cardId)) return prev.filter((id) => id !== cardId);
      if (prev.length >= 3) return [...prev.slice(1), cardId];
      return [...prev, cardId];
    });
  };

  const buildUnit = (card: CharacterCard, isPlayer: boolean, hpMult: number, atkMult: number, critBonus: number): FighterUnit => {
    const owned = isPlayer && isCardUnlocked(unlockedBitmap, card.cardId);
    const base = computeBaseStats(card, owned);
    const nov = novelMap.get(card.novelId);
    const maxHp = Math.round(base.maxHp * hpMult);
    return {
      card,
      novelTitle: nov?.title ?? "Архив",
      novelAccent: nov?.accent ?? "#e5b961",
      maxHp,
      hp: maxHp,
      atk: Math.round(base.atk * atkMult),
      spd: base.spd,
      critChance: Math.min(0.85, base.critChance + critBonus),
      isOwned: owned,
    };
  };

  const startBattle = () => {
    if (selectedSquad.length !== 3) return;
    const pUnits = selectedSquad.map((c) =>
      buildUnit(c, true, synergy.hpMult, synergy.atkMult, synergy.critBonus)
    );
    const bUnits = activeBoss.cardIds
      .map((id) => cardMap.get(id) ?? cards[id % cards.length])
      .map((c) => buildUnit(c, false, activeBoss.hpMult, activeBoss.atkMult, 0));

    setPlayerUnits(pUnits);
    setBossUnits(bUnits);
    setRoundNum(1);
    setEgoCharge(35);
    setEgoQuote(null);
    setClaimedSig(null);
    setLogs([
      `⚔ Бой начался против «${activeBoss.title}»!`,
      `✨ Активна синергия: ${synergy.name} (${synergy.desc}).`,
    ]);
    setBattlePhase("fighting");
    playClashSfx("coin");
  };

  const runClashRound = (useEgo = false) => {
    if (battlePhase !== "fighting") return;

    const pNext = playerUnits.map((u) => ({ ...u, hitFlash: false, lastDmg: 0 }));
    const bNext = bossUnits.map((u) => ({ ...u, hitFlash: false, lastDmg: 0 }));
    const roundLogs: string[] = [];

    if (useEgo && egoCharge >= 100) {
      const lead = pNext.find((u) => u.hp > 0) ?? pNext[0];
      const quote = getHeroRevealQuote(lead.card, novelMap.get(lead.card.novelId));
      setEgoQuote(`${lead.card.name}: ${quote}`);
      setEgoCharge(0);
      playClashSfx("ego");
      roundLogs.push(`🔥 E.G.O РАЗЛОМ! ${lead.card.name} обрушивает волну Зеркала на всех врагов!`);
      for (const enemy of bNext) {
        if (enemy.hp <= 0) continue;
        const dmg = Math.round(lead.atk * 1.45);
        enemy.hp = Math.max(0, enemy.hp - dmg);
        enemy.lastDmg = dmg;
        enemy.hitFlash = true;
      }
    } else {
      playClashSfx("coin");
      let gainedCharge = 0;

      // 3-lane Limbus Coin-Flip Clashes!
      for (let lane = 0; lane < 3; lane++) {
        const ally = pNext[lane];
        const enemy =
          bNext[lane] && bNext[lane].hp > 0
            ? bNext[lane]
            : bNext.find((e) => e.hp > 0);
        if (!ally || ally.hp <= 0 || !enemy) continue;

        const allyHeads = Math.random() < 0.45 + ally.critChance;
        const enemyHeads = Math.random() < 0.48;
        ally.lastCoin = allyHeads ? "HEADS" : "TAILS";
        enemy.lastCoin = enemyHeads ? "HEADS" : "TAILS";

        const allyPower = Math.round(ally.atk * (allyHeads ? 1.38 : 0.85));
        const enemyPower = Math.round(enemy.atk * (enemyHeads ? 1.28 : 0.8));

        if (allyPower >= enemyPower) {
          const dmg = Math.max(18, Math.round(allyPower * (allyHeads ? 1.15 : 0.9)));
          enemy.hp = Math.max(0, enemy.hp - dmg);
          enemy.lastDmg = dmg;
          enemy.hitFlash = true;
          gainedCharge += allyHeads ? 26 : 16;
          roundLogs.push(
            `🪙 [${ally.card.name}] ${allyHeads ? "ОРЁЛ!" : "Решка"} (${allyPower} vs ${enemyPower}) → победил в столкновении! -${dmg} HP у ${enemy.card.name}.`
          );
        } else {
          const dmg = Math.max(14, Math.round(enemyPower * 0.82));
          ally.hp = Math.max(0, ally.hp - dmg);
          ally.lastDmg = dmg;
          ally.hitFlash = true;
          gainedCharge += 18;
          roundLogs.push(
            `💥 [${enemy.card.name}] пробил защиту (${enemyPower} vs ${allyPower}) → -${dmg} HP у ${ally.card.name}.`
          );
        }
      }

      setEgoCharge((prev) => Math.min(100, prev + gainedCharge));
      playClashSfx("hit");
    }

    setPlayerUnits(pNext);
    setBossUnits(bNext);
    setRoundNum((r) => r + 1);
    setLogs((prev) => [...roundLogs, ...prev].slice(0, 14));

    const allBossDead = bNext.every((e) => e.hp <= 0);
    const allAllyDead = pNext.every((a) => a.hp <= 0);
    if (allBossDead) {
      setBattlePhase("victory");
      playClashSfx("win");
    } else if (allAllyDead) {
      setBattlePhase("defeat");
      playClashSfx("lose");
    }
  };

  const handleClaim = async () => {
    setClaiming(true);
    try {
      const sig = await onClaimReward(bossTier);
      if (sig) setClaimedSig(sig);
    } finally {
      setClaiming(false);
    }
  };

  const nowSec = Math.floor(Date.now() / 1000);
  const cooldownLeft = arenaRecord ? Math.max(0, arenaRecord.lastClaimTs + 60 - nowSec) : 0;

  return (
    <main className="page-container arena-page">
      {/* Header Strip */}
      <section className="arena-header-card">
        <div>
          <div className="banner-kicker">
            <span>LIMBUS COIN-CLASH 3×3</span>
            <span>·</span>
            <span>СИНЕРГИЯ ВСЕЛЕННЫХ</span>
            <span>·</span>
            <span>ON-CHAIN НАГРАДА SHARD</span>
          </div>
          <h2 className="arena-title">Арена Архива · Столкновение Вселенных</h2>
          <p className="arena-sub">
            Соберите отряд из 3 героев, победите босса в дуэлях на Монетах Зеркала и заберите
            реальные SPL-токены <strong>SHARD</strong> в блокчейне Solana Devnet.
          </p>
        </div>

        <div className="arena-record-pills">
          <div className="arena-stat-pill">
            <Trophy size={16} />
            <div>
              <span>Побед on-chain</span>
              <strong>{arenaRecord?.wins ?? 0}</strong>
            </div>
          </div>
          <div className="arena-stat-pill">
            <Flame size={16} />
            <div>
              <span>Добыто в Арене</span>
              <strong>{arenaRecord?.totalShardsWon ?? 0} SHARD</strong>
            </div>
          </div>
        </div>
      </section>

      {/* Boss Difficulty Selector */}
      <section className="arena-boss-strip">
        {BOSS_PRESETS.map((bp) => (
          <button
            key={bp.tier}
            type="button"
            className={`arena-boss-btn ${bossTier === bp.tier ? "active" : ""}`}
            disabled={battlePhase === "fighting"}
            onClick={() => {
              setBossTier(bp.tier);
              if (battlePhase !== "setup") setBattlePhase("setup");
            }}
          >
            <div className="arena-boss-btn__top">
              <span className={`boss-tier-badge t-${bp.tier}`}>{bp.badge}</span>
              <span className="boss-reward-tag">
                <Flame size={13} /> +{bp.rewardShards} SHARD
              </span>
            </div>
            <strong>{bp.title}</strong>
            <small>{bp.subtitle}</small>
          </button>
        ))}
      </section>

      {/* Active Battle Arena OR Squad Setup */}
      {battlePhase === "setup" ? (
        <section className="arena-setup-grid">
          <div className="arena-panel">
            <div className="arena-panel__head">
              <h3>Ваш отряд ({selectedSquad.length} / 3)</h3>
              <label className="trial-toggle">
                <input
                  type="checkbox"
                  checked={useTrialPool}
                  onChange={(e) => setUseTrialPool(e.target.checked)}
                />
                <span>Пробные герои (если открыто &lt; 3)</span>
              </label>
            </div>

            {/* 3 Selected Slots */}
            <div className="squad-slots-row">
              {[0, 1, 2].map((idx) => {
                const c = selectedSquad[idx];
                if (!c) {
                  return (
                    <div key={idx} className="squad-slot empty">
                      <span>Слот #{idx + 1}</span>
                      <small>Выберите героя ниже</small>
                    </div>
                  );
                }
                const owned = isCardUnlocked(unlockedBitmap, c.cardId);
                const st = computeBaseStats(c, owned);
                return (
                  <div
                    key={c.cardId}
                    className={`squad-slot filled rarity-${c.rarity.toLowerCase()}`}
                    onClick={() => toggleSelectHero(c.cardId)}
                    title="Нажмите, чтобы убрать из отряда"
                  >
                    <img src={c.image} alt={c.name} />
                    <div className="squad-slot__info">
                      <span className={`rarity-pill rarity-${c.rarity.toLowerCase()}`}>{c.rarity}</span>
                      <strong>{c.name}</strong>
                      <small>
                        HP {st.maxHp} · АТК {st.atk} {owned ? "· +15% свой" : "· пробный"}
                      </small>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="synergy-banner">
              <Sparkles size={16} />
              <div>
                <strong>{synergy.name}</strong>
                <span>{synergy.desc}</span>
              </div>
            </div>

            <button
              type="button"
              className="btn-summon-five full"
              disabled={selectedSquad.length !== 3}
              onClick={startBattle}
              style={{ width: "100%", justifyContent: "center", marginTop: 14 }}
            >
              <Swords size={18} />
              <span>Начать столкновение против «{activeBoss.title}»</span>
            </button>
          </div>

          {/* Hero Picker */}
          <div className="arena-panel">
            <div className="arena-panel__head">
              <h3>Выбор бойцов ({selectableCards.length})</h3>
              <span className="muted-tiny">Открытые герои получают +15% к HP и АТК!</span>
            </div>
            <div className="arena-picker-grid">
              {selectableCards.map((c) => {
                const picked = selectedIds.includes(c.cardId);
                const owned = isCardUnlocked(unlockedBitmap, c.cardId);
                return (
                  <button
                    key={c.cardId}
                    type="button"
                    className={`arena-pick-tile ${picked ? "is-picked" : ""} rarity-${c.rarity.toLowerCase()}`}
                    onClick={() => toggleSelectHero(c.cardId)}
                  >
                    <img src={c.image} alt={c.name} />
                    <div className="arena-pick-tile__meta">
                      <span className={`mini-r r-${c.rarity.toLowerCase()}`}>{c.rarity}</span>
                      <strong>{c.name}</strong>
                      <small>{owned ? "★ Ваш герой" : "Пробный"}</small>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      ) : (
        <section className="arena-battlefield">
          {/* E.G.O Quote Banner when Ultimate fires */}
          {egoQuote && (
            <div className="arena-ego-banner">
              <Sparkles size={16} />
              <span>{egoQuote}</span>
            </div>
          )}

          <div className="arena-vs-layout">
            {/* Player Squad */}
            <div className="arena-side">
              <div className="arena-side__title">
                <Shield size={15} /> Ваш отряд · Раунд {roundNum}
              </div>
              <div className="arena-units-col">
                {playerUnits.map((u) => {
                  const pct = Math.round((u.hp / u.maxHp) * 100);
                  return (
                    <div
                      key={u.card.cardId}
                      className={`arena-unit-card ${u.hp <= 0 ? "is-ko" : ""} ${
                        u.hitFlash ? "is-hit" : ""
                      }`}
                    >
                      <img src={u.card.image} alt={u.card.name} />
                      <div className="arena-unit-body">
                        <div className="arena-unit-top">
                          <strong>{u.card.name}</strong>
                          <span className={`rarity-pill rarity-${u.card.rarity.toLowerCase()}`}>
                            {u.card.rarity}
                          </span>
                        </div>
                        <div className="hp-track">
                          <div className="hp-fill ally" style={{ width: `${pct}%` }} />
                        </div>
                        <div className="arena-unit-meta">
                          <span>
                            HP {u.hp}/{u.maxHp} · АТК {u.atk}
                          </span>
                          {u.lastCoin && (
                            <span className={`coin-pill ${u.lastCoin.toLowerCase()}`}>
                              <Coins size={11} /> {u.lastCoin === "HEADS" ? "ОРЁЛ" : "РЕШКА"}
                            </span>
                          )}
                          {u.lastDmg ? <span className="dmg-pop">-{u.lastDmg}</span> : null}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Center Action Controls */}
            <div className="arena-center-col">
              <div className="arena-vs-emblem">VS</div>

              <div className="ego-meter">
                <div className="ego-meter__head">
                  <span>Заряд E.G.O</span>
                  <strong>{egoCharge}%</strong>
                </div>
                <div className="ego-meter__bar">
                  <div className="ego-meter__fill" style={{ width: `${egoCharge}%` }} />
                </div>
              </div>

              {battlePhase === "fighting" && (
                <div className="arena-cmd-btns">
                  <button
                    type="button"
                    className="btn-summon"
                    onClick={() => runClashRound(false)}
                  >
                    <Swords size={17} />
                    <span>Столкновение (Clash)</span>
                  </button>
                  <button
                    type="button"
                    className="btn-summon-five"
                    disabled={egoCharge < 100}
                    onClick={() => runClashRound(true)}
                  >
                    <Zap size={17} />
                    <span>E.G.O Разлом ({egoCharge}%)</span>
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => setBattlePhase("setup")}
                  >
                    <RotateCcw size={14} />
                    <span>Сменить отряд</span>
                  </button>
                </div>
              )}

              {battlePhase === "victory" && (
                <div className="arena-result-box win">
                  <Crown size={32} />
                  <h4>ПОБЕДА В АРЕНЕ!</h4>
                  <p>
                    Вы сокрушили «{activeBoss.title}» за {roundNum - 1} раундов!
                  </p>
                  {claimedSig ? (
                    <a
                      className="btn-gold full"
                      href={explorerTx(claimedSig)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <CheckCircle2 size={15} />
                      <span>+{activeBoss.rewardShards} SHARD получено · Explorer</span>
                      <ExternalLink size={13} />
                    </a>
                  ) : (
                    <button
                      type="button"
                      className="btn-gold full"
                      disabled={!walletConnected || claiming || busy || cooldownLeft > 0}
                      onClick={handleClaim}
                    >
                      <Flame size={16} />
                      <span>
                        {!walletConnected
                          ? "Подключите Phantom для награды"
                          : claiming
                          ? "Минт SHARD в Solana…"
                          : cooldownLeft > 0
                          ? `Кулдаун ${cooldownLeft}с…`
                          : `Забрать +${activeBoss.rewardShards} SHARD on-chain`}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => setBattlePhase("setup")}
                    style={{ marginTop: 8, width: "100%" }}
                  >
                    <RotateCcw size={14} />
                    <span>Новый бой</span>
                  </button>
                </div>
              )}

              {battlePhase === "defeat" && (
                <div className="arena-result-box lose">
                  <h4>ПОРАЖЕНИЕ</h4>
                  <p>Попробуйте взять героев более высокой редкости или собрать синергию тома!</p>
                  <button type="button" className="btn-gold full" onClick={startBattle}>
                    <RotateCcw size={15} />
                    <span>Реванш</span>
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => setBattlePhase("setup")}
                    style={{ marginTop: 8, width: "100%" }}
                  >
                    <span>Сменить отряд</span>
                  </button>
                </div>
              )}
            </div>

            {/* Boss Squad */}
            <div className="arena-side">
              <div className="arena-side__title boss">
                <Swords size={15} /> {activeBoss.title}
              </div>
              <div className="arena-units-col">
                {bossUnits.map((u) => {
                  const pct = Math.round((u.hp / u.maxHp) * 100);
                  return (
                    <div
                      key={u.card.cardId}
                      className={`arena-unit-card boss ${u.hp <= 0 ? "is-ko" : ""} ${
                        u.hitFlash ? "is-hit" : ""
                      }`}
                    >
                      <img src={u.card.image} alt={u.card.name} />
                      <div className="arena-unit-body">
                        <div className="arena-unit-top">
                          <strong>{u.card.name}</strong>
                          <span className={`rarity-pill rarity-${u.card.rarity.toLowerCase()}`}>
                            {u.card.rarity}
                          </span>
                        </div>
                        <div className="hp-track">
                          <div className="hp-fill enemy" style={{ width: `${pct}%` }} />
                        </div>
                        <div className="arena-unit-meta">
                          <span>
                            HP {u.hp}/{u.maxHp} · АТК {u.atk}
                          </span>
                          {u.lastCoin && (
                            <span className={`coin-pill ${u.lastCoin.toLowerCase()}`}>
                              <Coins size={11} /> {u.lastCoin === "HEADS" ? "ОРЁЛ" : "РЕШКА"}
                            </span>
                          )}
                          {u.lastDmg ? <span className="dmg-pop">-{u.lastDmg}</span> : null}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Combat Log */}
          <div className="arena-log-box">
            {logs.map((line, i) => (
              <div key={i} className="arena-log-line">
                {line}
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
};
