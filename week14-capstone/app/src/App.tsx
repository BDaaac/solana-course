import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAnchorWallet, useConnection } from "@solana/wallet-adapter-react";
import { BaseWalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { LAMPORTS_PER_SOL } from "@solana/web3.js";
import {
  ExternalLink,
  Coins,
  ThumbsUp,
  RotateCcw,
  CheckCircle2,
  XCircle,
  PauseCircle,
  PlayCircle,
  Wallet,
  Flame,
  Info,
  Ticket,
  Gift,
} from "lucide-react";
import catalogRaw from "./data/catalog.json";
import type { CatalogData, CharacterCard, NovelInfo } from "./data/types";
import {
  ARCHIVE_SITE_URL,
  ARCHIVE_STATE_PDA,
  PROGRAM_ID,
  SHARD_MINT_PDA,
  TREASURY_PDA,
  explorerAddr,
  explorerTx,
  getNovelArchiveUrl,
} from "./config";
import {
  type ArchiveStateView,
  type ArenaRecordView,
  type CollectorProfileView,
  type LeaderboardEntry,
  type NovelProposalView,
  MISS_CARD_ID,
  claimArenaRewardTx,
  claimDailyTx,
  countUnlockedCards,
  craftCharacterTx,
  fetchArchiveState,
  fetchArenaRecord,
  fetchLeaderboard,
  fetchProposals,
  fetchUserBalancesAndProfile,
  isCardUnlocked,
  proposeNovelTx,
  pullCharacterTx,
  pullFiveTx,
  refundProposalTx,
  resolveProposalTx,
  setPausedTx,
  voteProposalTx,
  withdrawTreasuryTx,
} from "./archiveClient";
import { HoloCard } from "./components/HoloCard";
import { DossierModal } from "./components/DossierModal";
import { MusicControl } from "./components/MusicControl";
import { PullHistory } from "./components/PullHistory";
import type { ExtractionItem, PullResultPayload } from "./components/GachaRevealModal";
import { cardArt } from "./art";
import { setMotion, useMotion } from "./motion";
import { recordPull } from "./pullHistory";

// Тяжёлое 3D и арена грузятся отдельно, чтобы страница открывалась сразу.
const loadReveal = () => import("./components/GachaRevealModal");
const GachaRevealModal = lazy(loadReveal);
const ArchiveShelf3D = lazy(() => import("./components/ArchiveShelf3D"));
const ArchiveArena = lazy(() => import("./components/ArchiveArena"));

const CATALOG = catalogRaw as CatalogData;

const WALLET_LABELS = {
  "change-wallet": "Сменить кошелёк",
  connecting: "Подключаем…",
  "copy-address": "Скопировать адрес",
  copied: "Скопировано",
  disconnect: "Отключить",
  "has-wallet": "Подключить",
  "no-wallet": "Подключить кошелёк",
} as const;

type TabId = "gacha" | "collection" | "arena" | "proposals" | "hall";

interface TxBanner {
  kind: "success" | "error" | "info";
  text: string;
  sig?: string;
}

const PROPOSAL_STATUS_META: Record<number, { label: string; cls: string }> = {
  0: { label: "На голосовании", cls: "pending" },
  1: { label: "Одобрено в Архив", cls: "approved" },
  2: { label: "Отклонено · Доступен Refund", cls: "rejected" },
  3: { label: "Залог возвращён", cls: "refunded" },
};

const MILESTONES = [
  { target: 1, title: "Первый отклик", desc: "Открыть первую карточку в Зеркале" },
  { target: 5, title: "Архивариус", desc: "Собрать 5 карточек героев" },
  { target: 15, title: "Хранитель Свитков", desc: "Собрать 15 карточек из разных новелл" },
  { target: 35, title: "Старший Менеджер", desc: "Собрать 35 карточек героев" },
  { target: 75, title: "Повелитель Зеркала", desc: "Собрать 75+ карточек Архива" },
];

function shortKey(key: string): string {
  return `${key.slice(0, 4)}…${key.slice(-4)}`;
}

function utf8Bytes(str: string): number {
  return new TextEncoder().encode(str.trim()).length;
}

function rarityNumToLabel(n: number): "MISS" | "R" | "SR" | "SSR" {
  if (n === 3) return "SSR";
  if (n === 2) return "SR";
  if (n === 1) return "R";
  return "MISS";
}

function parseSolanaError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes("User rejected")) return "Транзакция отменена в кошельке.";
  if (msg.includes("CardAlreadyOwned")) return "Эта карточка уже открыта в вашей коллекции.";
  if (msg.includes("ArchivePaused")) return "Архив временно на паузе.";
  if (msg.includes("NoFreeTickets")) return "У вас нет бесплатных билетов извлечения.";
  if (msg.includes("DailyAlreadyClaimed"))
    return "Ежедневный бонус уже получен сегодня. Возвращайтесь через 24 часа!";
  if (msg.includes("ArenaCooldownActive"))
    return "Награду Арены можно забирать раз в 60 секунд. Подождите немного!";
  if (msg.includes("ProposalNotPending")) return "Голосование по этой заявке уже завершено.";
  if (msg.includes("ProposalNotRefundable"))
    return "Возврат доступен только для отклонённой заявки.";
  if (msg.includes("Unauthorized")) return "Недостаточно прав для этого действия.";
  if (msg.includes("already in use"))
    return "Вы уже голосовали за эту новеллу (1 кошелёк = 1 голос).";
  if (msg.includes("insufficient lamports") || msg.includes("Insufficient"))
    return "Недостаточно тестовых SOL на кошельке. Пополните через Solana Devnet Faucet.";
  if (msg.includes("insufficient funds")) return "Недостаточно токенов SHARD для крафта.";
  return msg.length > 180 ? `${msg.slice(0, 180)}…` : msg;
}

export const App: React.FC = () => {
  const { connection } = useConnection();
  const wallet = useAnchorWallet();

  const [tab, setTab] = useState<TabId>("gacha");
  const [selectedNovelId, setSelectedNovelId] = useState<number>(0);
  const [bannerRarityFilter, setBannerRarityFilter] = useState<"ALL" | "SSR" | "SR" | "R">("ALL");
  const [collectionNovelFilter, setCollectionNovelFilter] = useState<number | "all">("all");
  const [collectionOwnedFilter, setCollectionOwnedFilter] = useState<"all" | "unlocked" | "locked">(
    "all"
  );
  const [collectionRarityFilter, setCollectionRarityFilter] = useState<"ALL" | "SSR" | "SR" | "R">(
    "ALL"
  );
  const [collectionSearch, setCollectionSearch] = useState<string>("");

  const [archive, setArchive] = useState<ArchiveStateView | null>(null);
  const [solBalance, setSolBalance] = useState<number>(0);
  const [shardBalance, setShardBalance] = useState<number>(0);
  const [profile, setProfile] = useState<CollectorProfileView | null>(null);
  const [arenaRecord, setArenaRecord] = useState<ArenaRecordView | null>(null);
  const [proposals, setProposals] = useState<NovelProposalView[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);

  const [loading, setLoading] = useState<boolean>(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [banner, setBanner] = useState<TxBanner | null>(null);
  const [pullResult, setPullResult] = useState<PullResultPayload | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const motion = useMotion();
  const [dossierCard, setDossierCard] = useState<CharacterCard | null>(null);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);

  const [propTitle, setPropTitle] = useState("");
  const [propGenre, setPropGenre] = useState("");
  const [propChapters, setPropChapters] = useState("100");
  const [propPitch, setPropPitch] = useState("");

  const novelById = useMemo(() => {
    const m = new Map<number, NovelInfo>();
    CATALOG.novels.forEach((n) => m.set(n.id, n));
    return m;
  }, []);

  const cardById = useMemo(() => {
    const m = new Map<number, CharacterCard>();
    CATALOG.cards.forEach((c) => m.set(c.cardId, c));
    return m;
  }, []);

  const selectedNovel = novelById.get(selectedNovelId) ?? CATALOG.novels[0];
  const selectedNovelCards = useMemo(() => {
    const order = { SSR: 0, SR: 1, R: 2 } as const;
    return CATALOG.cards
      .filter((c) => c.novelId === selectedNovel.id)
      .sort((a, b) => order[a.rarity] - order[b.rarity] || a.name.localeCompare(b.name, "ru"));
  }, [selectedNovel.id]);

  const displayedBannerCards = useMemo(() => {
    if (bannerRarityFilter === "ALL") return selectedNovelCards;
    return selectedNovelCards.filter((c) => c.rarity === bannerRarityFilter);
  }, [selectedNovelCards, bannerRarityFilter]);

  const unlockedBitmap = useMemo(
    () => profile?.unlockedBitmap ?? new Array<number>(32).fill(0),
    [profile]
  );
  const unlockedCount = countUnlockedCards(unlockedBitmap, CATALOG.cards.length);
  const pityCounter = profile?.pityCounter ?? 0;
  const freeTickets = profile?.freeTickets ?? 0;
  const missStreak = profile?.missStreak ?? 0;
  const dailyStreak = profile?.dailyStreak ?? 0;
  const canClaimDaily = useMemo(() => {
    if (!wallet) return false;
    if (!profile || profile.lastDailyTs === 0) return true;
    return Date.now() / 1000 >= profile.lastDailyTs + 86_400;
  }, [wallet, profile]);

  const isAdmin = Boolean(wallet && archive && wallet.publicKey.toBase58() === archive.admin);

  const refreshAll = useCallback(async () => {
    try {
      const [st, lb] = await Promise.all([
        fetchArchiveState(connection),
        fetchLeaderboard(connection, CATALOG.cards.length),
      ]);
      setArchive(st);
      setLeaderboard(lb);
      if (st) {
        const list = await fetchProposals(connection, st.proposalCount, wallet?.publicKey ?? null);
        setProposals(list);
      }
      if (wallet?.publicKey) {
        const [u, aRec] = await Promise.all([
          fetchUserBalancesAndProfile(connection, wallet.publicKey),
          fetchArenaRecord(connection, wallet.publicKey),
        ]);
        setSolBalance(u.sol);
        setShardBalance(u.shards);
        setProfile(u.profile);
        setArenaRecord(aRec);
      } else {
        setSolBalance(0);
        setShardBalance(0);
        setProfile(null);
        setArenaRecord(null);
      }
    } catch (e) {
      console.error("Failed to refresh on-chain state:", e);
    } finally {
      setLoading(false);
    }
  }, [connection, wallet]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  // ───────────────────────────── Handlers ─────────────────────────────

  const buildPayloadFromProfile = (
    nextProfile: CollectorProfileView,
    signature: string
  ): PullResultPayload => {
    const items: ExtractionItem[] = nextProfile.lastBatch.map((b) => {
      if (b.cardId === MISS_CARD_ID || b.rarity === 0) {
        return { card: null, rarity: "MISS", isDuplicate: false };
      }
      const found = cardById.get(b.cardId) ?? null;
      return {
        card: found,
        rarity: found ? found.rarity : rarityNumToLabel(b.rarity),
        isDuplicate: b.isDuplicate,
      };
    });
    const firstCard = items.find((x) => x.card)?.card;
    const novel = firstCard ? novelById.get(firstCard.novelId) ?? selectedNovel : selectedNovel;
    return {
      items,
      novel,
      totalShardsEarned: nextProfile.lastBatchShards,
      pityAfter: nextProfile.pityCounter,
      missStreakAfter: nextProfile.missStreak,
      freeTicketsAfter: nextProfile.freeTickets,
      signature,
    };
  };

  const remember = (p: PullResultPayload) => {
    if (!wallet || !p.signature) return;
    recordPull({
      at: Date.now(),
      owner: wallet.publicKey.toBase58(),
      novelId: p.novel.id,
      signature: p.signature,
      items: p.items.map((i) => ({
        cardId: i.card?.cardId ?? null,
        rarity: i.rarity,
        isDuplicate: i.isDuplicate,
      })),
    });
  };

  const handleDaily = async () => {
    if (!wallet) {
      setBanner({ kind: "info", text: "Подключите Phantom / Solflare (Devnet), чтобы забрать бонус." });
      return;
    }
    setBusyAction("daily");
    setBanner(null);
    try {
      const isFirst = !profile || profile.lastDailyTs === 0;
      const { signature, profile: nextP } = await claimDailyTx(connection, wallet);
      setBanner({
        kind: "success",
        text: isFirst
          ? `Ежедневный бонус получен! +25 SHARD + 1 Бесплатный Билет Извлечения (серия: ${nextP.dailyStreak} дн.)`
          : `Ежедневный бонус получен! Серия: ${nextP.dailyStreak} дн.`,
        sig: signature,
      });
      await refreshAll();
    } catch (err) {
      setBanner({ kind: "error", text: parseSolanaError(err) });
    } finally {
      setBusyAction(null);
    }
  };

  const handlePull = async (useTicket = false) => {
    if (!wallet) {
      setBanner({ kind: "info", text: "Сначала подключите кошелёк Phantom или Solflare (режим devnet)." });
      return;
    }
    setBusyAction(useTicket ? "pull-ticket" : "pull");
    setBanner(null);
    try {
      const { signature, profile: nextProfile } = await pullCharacterTx(
        connection,
        wallet,
        selectedNovel.id,
        useTicket
      );
      const payload = buildPayloadFromProfile(nextProfile, signature);
      setPullResult(payload);
      remember(payload);

      const first = payload.items[0];
      setBanner({
        kind: "success",
        text:
          first?.card === null
            ? `Зеркало пусто (промах) · компенсация +${payload.totalShardsEarned} SHARD · до билета ${nextProfile.missStreak}/3`
            : `Извлечение: ${first.card.name} (${first.card.rarity}) · +${payload.totalShardsEarned} SHARD`,
        sig: signature,
      });
      await refreshAll();
    } catch (err) {
      setBanner({ kind: "error", text: parseSolanaError(err) });
    } finally {
      setBusyAction(null);
    }
  };

  const handlePullFive = async () => {
    if (!wallet) {
      setBanner({ kind: "info", text: "Сначала подключите кошелёк Phantom или Solflare (режим devnet)." });
      return;
    }
    setBusyAction("pull-five");
    setBanner(null);
    try {
      const { signature, profile: nextProfile } = await pullFiveTx(
        connection,
        wallet,
        selectedNovel.id
      );
      const payload = buildPayloadFromProfile(nextProfile, signature);
      setPullResult(payload);
      remember(payload);
      const ssrCount = payload.items.filter((i) => i.rarity === "SSR").length;
      const missCount = payload.items.filter((i) => i.rarity === "MISS").length;
      setBanner({
        kind: "success",
        text: `Извлечение ×5 завершено! SSR: ${ssrCount}, промахов: ${missCount}, начислено +${payload.totalShardsEarned} SHARD.`,
        sig: signature,
      });
      await refreshAll();
    } catch (err) {
      setBanner({ kind: "error", text: parseSolanaError(err) });
    } finally {
      setBusyAction(null);
    }
  };

  /** Проба без кошелька: шансы те же, что в программе, но ничего не сохраняется. */
  const handlePreview = (count: 1 | 5) => {
    const pick = (rarity: "R" | "SR" | "SSR"): ExtractionItem => {
      const pool = selectedNovelCards.filter((c) => c.rarity === rarity);
      return { card: pool[Math.floor(Math.random() * pool.length)], rarity, isDuplicate: false };
    };
    const roll = (): ExtractionItem => {
      const r = Math.random() * 100;
      if (r < 20) return { card: null, rarity: "MISS", isDuplicate: false };
      return pick(r < 72 ? "R" : r < 90 ? "SR" : "SSR");
    };
    const items = count === 1 ? [pick("SSR")] : Array.from({ length: 5 }, roll);
    if (!items.some((i) => i.rarity === "SSR")) items[4] = pick("SSR");
    setPullResult({
      items,
      novel: selectedNovel,
      totalShardsEarned: 0,
      pityAfter: pityCounter,
      missStreakAfter: missStreak,
      freeTicketsAfter: freeTickets,
      isPreview: true,
    });
  };

  const handleCraft = async (card: CharacterCard) => {
    if (!wallet) {
      setBanner({ kind: "info", text: "Подключите кошелёк Phantom / Solflare (devnet) для крафта." });
      return;
    }
    setBusyAction(`craft-${card.cardId}`);
    setBanner(null);
    try {
      const sig = await craftCharacterTx(connection, wallet, card.novelId, card.slot);
      const novel = novelById.get(card.novelId) ?? selectedNovel;
      setPullResult({
        items: [{ card, rarity: card.rarity, isDuplicate: false }],
        novel,
        totalShardsEarned: 0,
        pityAfter: pityCounter,
        missStreakAfter: missStreak,
        freeTicketsAfter: freeTickets,
        signature: sig,
        isCraft: true,
      });
      setBanner({
        kind: "success",
        text: `Карточка «${card.name}» скрафчена! Сожжено ${card.craftCost} SHARD.`,
        sig,
      });
      await refreshAll();
    } catch (err) {
      setBanner({ kind: "error", text: parseSolanaError(err) });
    } finally {
      setBusyAction(null);
    }
  };

  const handlePropose = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wallet || !archive) {
      setBanner({ kind: "info", text: "Подключите кошелёк Phantom / Solflare (devnet)." });
      return;
    }
    if (utf8Bytes(propTitle) > 64 || utf8Bytes(propGenre) > 32 || utf8Bytes(propPitch) > 180) {
      setBanner({
        kind: "error",
        text: "Превышен лимит UTF-8 байт (Название ≤ 64, Жанр ≤ 32, Описание ≤ 180 байт; кириллица = 2 байта).",
      });
      return;
    }
    const chaptersNum = Math.max(1, parseInt(propChapters, 10) || 1);
    setBusyAction("propose");
    setBanner(null);
    try {
      const sig = await proposeNovelTx(
        connection,
        wallet,
        archive.proposalCount,
        propTitle,
        propGenre,
        chaptersNum,
        propPitch
      );
      setPropTitle("");
      setPropGenre("");
      setPropChapters("100");
      setPropPitch("");
      setBanner({
        kind: "success",
        text: `Новелла предложена в блокчейн! Залог ${archive.proposalDepositSol} SOL помещён в PDA-эскроу.`,
        sig,
      });
      await refreshAll();
    } catch (err) {
      setBanner({ kind: "error", text: parseSolanaError(err) });
    } finally {
      setBusyAction(null);
    }
  };

  const handleVote = async (proposalId: number) => {
    if (!wallet) {
      setBanner({ kind: "info", text: "Подключите кошелёк для голосования." });
      return;
    }
    setBusyAction(`vote-${proposalId}`);
    setBanner(null);
    try {
      const sig = await voteProposalTx(connection, wallet, proposalId);
      setBanner({
        kind: "success",
        text: `Голос за заявку #${proposalId} записан в PDA! Начислено +10 SHARD.`,
        sig,
      });
      await refreshAll();
    } catch (err) {
      setBanner({ kind: "error", text: parseSolanaError(err) });
    } finally {
      setBusyAction(null);
    }
  };

  const handleResolve = async (proposalId: number, approve: boolean) => {
    if (!wallet) return;
    setBusyAction(`resolve-${proposalId}`);
    setBanner(null);
    try {
      const sig = await resolveProposalTx(connection, wallet, proposalId, approve);
      setBanner({
        kind: "success",
        text: approve
          ? `Заявка #${proposalId} одобрена в план Архива!`
          : `Заявка #${proposalId} отклонена — автор может вернуть залог (Refund).`,
        sig,
      });
      await refreshAll();
    } catch (err) {
      setBanner({ kind: "error", text: parseSolanaError(err) });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRefund = async (proposalId: number) => {
    if (!wallet) return;
    setBusyAction(`refund-${proposalId}`);
    setBanner(null);
    try {
      const sig = await refundProposalTx(connection, wallet, proposalId);
      setBanner({
        kind: "success",
        text: `Залог SOL по заявке #${proposalId} возвращён на ваш кошелёк из PDA-эскроу.`,
        sig,
      });
      await refreshAll();
    } catch (err) {
      setBanner({ kind: "error", text: parseSolanaError(err) });
    } finally {
      setBusyAction(null);
    }
  };

  const handleClaimArenaReward = async (bossTier: number): Promise<string | null> => {
    if (!wallet) {
      setBanner({ kind: "info", text: "Подключите Phantom (Devnet), чтобы получить SHARD за Арену." });
      return null;
    }
    setBusyAction("arena-claim");
    setBanner(null);
    try {
      const { signature, record } = await claimArenaRewardTx(connection, wallet, bossTier);
      if (record) setArenaRecord(record);
      const reward = bossTier === 2 ? 40 : bossTier === 1 ? 25 : 15;
      setBanner({
        kind: "success",
        text: `Победа в Арене подтверждена on-chain! Начислено +${reward} SHARD.`,
        sig: signature,
      });
      await refreshAll();
      return signature;
    } catch (err) {
      setBanner({ kind: "error", text: parseSolanaError(err) });
      return null;
    } finally {
      setBusyAction(null);
    }
  };

  const handleTogglePause = async () => {
    if (!wallet || !archive) return;
    setBusyAction("pause");
    try {
      const sig = await setPausedTx(connection, wallet, !archive.paused);
      setBanner({
        kind: "success",
        text: archive.paused ? "Архив снят с паузы." : "Архив поставлен на паузу.",
        sig,
      });
      await refreshAll();
    } catch (err) {
      setBanner({ kind: "error", text: parseSolanaError(err) });
    } finally {
      setBusyAction(null);
    }
  };

  const handleWithdrawTreasury = async () => {
    if (!wallet || !archive || archive.treasurySol <= 0) return;
    setBusyAction("withdraw");
    try {
      const lamports = Math.floor(archive.treasurySol * LAMPORTS_PER_SOL);
      const sig = await withdrawTreasuryTx(connection, wallet, lamports);
      setBanner({
        kind: "success",
        text: `Выведено ${archive.treasurySol.toFixed(3)} SOL из PDA-казны админу.`,
        sig,
      });
      await refreshAll();
    } catch (err) {
      setBanner({ kind: "error", text: parseSolanaError(err) });
    } finally {
      setBusyAction(null);
    }
  };

  const filteredCards = useMemo(() => {
    const order = { SSR: 0, SR: 1, R: 2 } as const;
    const q = collectionSearch.trim().toLowerCase();
    return CATALOG.cards
      .filter((card) => {
        if (collectionNovelFilter !== "all" && card.novelId !== collectionNovelFilter) return false;
        if (collectionRarityFilter !== "ALL" && card.rarity !== collectionRarityFilter)
          return false;
        const owned = isCardUnlocked(unlockedBitmap, card.cardId);
        if (collectionOwnedFilter === "unlocked" && !owned) return false;
        if (collectionOwnedFilter === "locked" && owned) return false;
        if (
          q &&
          !card.name.toLowerCase().includes(q) &&
          !card.title.toLowerCase().includes(q) &&
          !card.affiliation.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const aOwned = isCardUnlocked(unlockedBitmap, a.cardId) ? 0 : 1;
        const bOwned = isCardUnlocked(unlockedBitmap, b.cardId) ? 0 : 1;
        if (aOwned !== bOwned) return aOwned - bOwned;
        return order[a.rarity] - order[b.rarity] || a.name.localeCompare(b.name, "ru");
      });
  }, [
    collectionNovelFilter,
    collectionOwnedFilter,
    collectionRarityFilter,
    collectionSearch,
    unlockedBitmap,
  ]);

  // Стабильная ссылка: иначе каждая карта сетки перерисовывалась бы вместе со страницей.
  const craftRef = useRef(handleCraft);
  craftRef.current = handleCraft;
  const craft = useCallback((c: CharacterCard) => void craftRef.current(c), []);

  // Сцену извлечения подгружаем заранее, когда браузер свободен.
  useEffect(() => {
    const id = window.setTimeout(() => void loadReveal(), 2500);
    return () => window.clearTimeout(id);
  }, []);

  const shelfHeroes = useCallback(
    (id: number) =>
      CATALOG.cards
        .filter((c) => c.novelId === id && c.rarity === "SSR")
        .map((c) => cardArt(c.cardId, true)),
    []
  );

  const pullAgain = () => {
    const r = pullResult;
    setPullResult(null);
    if (!r || r.isCraft) return;
    if (r.isPreview) handlePreview(r.items.length === 5 ? 5 : 1);
    else if (r.items.length === 5) void handlePullFive();
    else void handlePull(false);
  };

  const selectNovel = useCallback((id: number) => {
    setSelectedNovelId(id);
    setBannerRarityFilter("ALL");
  }, []);

  const pullPriceSol = archive?.pullPriceSol ?? 0.02;
  const pullFivePriceSol = archive?.pullFivePriceSol ?? 0.09;

  // Весь сайт печатается краской выбранной новеллы.
  useEffect(() => {
    const root = document.documentElement.style;
    root.setProperty("--ink", selectedNovel.accent);
    root.setProperty("--stock", selectedNovel.bg);
  }, [selectedNovel]);

  return (
    <div className="app-shell">
      {/* ─── Header ─── */}
      <header className="topbar">
        <div className="brand-title">Архив новелл</div>

        <nav className="main-tabs">
          <button
            type="button"
            className={`tab-btn ${tab === "gacha" ? "active" : ""}`}
            onClick={() => setTab("gacha")}
          >
            <span>Гача</span>
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === "collection" ? "active" : ""}`}
            onClick={() => setTab("collection")}
          >
            <span>
              Картотека <small>{unlockedCount}/{CATALOG.cards.length}</small>
            </span>
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === "arena" ? "active" : ""}`}
            onClick={() => setTab("arena")}
          >
            <span>Арена</span>
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === "proposals" ? "active" : ""}`}
            onClick={() => setTab("proposals")}
          >
            <span>
              Заявки <small>{proposals.length}</small>
            </span>
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === "hall" ? "active" : ""}`}
            onClick={() => setTab("hall")}
          >
            <span>Зал славы</span>
          </button>
        </nav>

        <div className="topbar-right">
          {wallet && (
            <div className="hud-pills">
              <button
                type="button"
                className={`hud-daily-btn ${canClaimDaily ? "is-ready" : ""}`}
                disabled={!canClaimDaily || busyAction !== null}
                onClick={handleDaily}
                title={
                  canClaimDaily
                    ? "Забрать ежедневный бонус (+25 SHARD + билет за 1-й вход)"
                    : `Уже получено сегодня · серия ${dailyStreak} дн.`
                }
              >
                <Gift size={13} />
                <span>{canClaimDaily ? "Бонус дня" : `Серия ${dailyStreak}д`}</span>
              </button>
              <span className="hud-pill ticket" title="Бесплатные билеты извлечения (0 SOL)">
                <Ticket size={13} />
                {freeTickets}
              </span>
              <span className="hud-pill shard" title="SPL-токены Осколки Архива (SHARD)">
                <Flame size={13} />
                {shardBalance}
              </span>
              <span className="hud-pill sol" title="Баланс devnet SOL">
                <Wallet size={13} />
                {solBalance.toFixed(2)} SOL
              </span>
            </div>
          )}
          <MusicControl themeId={selectedNovel.id} ducked={pullResult !== null} />
          <BaseWalletMultiButton labels={WALLET_LABELS} />
        </div>
      </header>

      {/* ─── Transaction / Status Toast Banner ─── */}
      {banner && (
        <div className={`tx-banner ${banner.kind}`}>
          <div className="tx-banner__text">
            {banner.kind === "success" && <CheckCircle2 size={16} />}
            {banner.kind === "error" && <XCircle size={16} />}
            {banner.kind === "info" && <Info size={16} />}
            <span>{banner.text}</span>
          </div>
          <div className="tx-banner__right">
            {banner.sig && (
              <a href={explorerTx(banner.sig)} target="_blank" rel="noreferrer" className="tx-link">
                Solana Explorer <ExternalLink size={13} />
              </a>
            )}
            <button type="button" className="tx-dismiss" onClick={() => setBanner(null)}>
              ✕
            </button>
          </div>
        </div>
      )}

      {/* ───────────────────────────── TAB 1: GACHA ───────────────────────────── */}
      {tab === "gacha" && (
        <main>
          <section className="hero">
            <div
              key={selectedNovel.id}
              className="hero__scene"
              style={{ backgroundImage: `url(${selectedNovel.scene})` }}
            />
            <Suspense fallback={<div className="shelf" />}>
            <ArchiveShelf3D
              novels={CATALOG.novels}
              selectedId={selectedNovel.id}
              busy={busyAction?.startsWith("pull") ?? false}
              paused={pullResult !== null}
              onSelect={selectNovel}
              heroes={shelfHeroes}
            />
            </Suspense>

            <div className="hero__text">
              <div key={selectedNovel.id} className="hero__intro">
                <p className="hero__genre">
                  {selectedNovel.genre}, {selectedNovel.chapters} глав
                </p>
                <h1 className={selectedNovel.title.length > 20 ? "is-long" : undefined}>
                  {selectedNovel.title}
                </h1>
                <p className="hero__blurb">{selectedNovel.blurb}</p>
              </div>

              <div className="summon-actions">
                <button
                  type="button"
                  className="btn-summon"
                  disabled={busyAction !== null || Boolean(archive?.paused)}
                  onClick={() => handlePull(false)}
                >
                  <span>{busyAction === "pull" ? "Раскрываем том…" : "Извлечь героя"}</span>
                  <small>{pullPriceSol} SOL</small>
                </button>
                <button
                  type="button"
                  className="btn-summon-five"
                  disabled={busyAction !== null || Boolean(archive?.paused)}
                  onClick={handlePullFive}
                  title="Пять извлечений одной транзакцией: скидка 10% и гарантированный SSR"
                >
                  <span>{busyAction === "pull-five" ? "Раскрываем том…" : "Пять, один точно SSR"}</span>
                  <small>{pullFivePriceSol} SOL</small>
                </button>
                {freeTickets > 0 && (
                  <button
                    type="button"
                    className="btn-ticket"
                    disabled={busyAction !== null || Boolean(archive?.paused)}
                    onClick={() => handlePull(true)}
                  >
                    <span>{busyAction === "pull-ticket" ? "Раскрываем том…" : "По билету"}</span>
                    <small>осталось {freeTickets}</small>
                  </button>
                )}
              </div>

              <div className="hero__links">
                <button type="button" onClick={() => handlePreview(5)}>
                  Попробовать пять бесплатно
                </button>
                <button type="button" onClick={() => handlePreview(1)}>
                  Показать SSR
                </button>
                <button type="button" onClick={() => setHistoryOpen(true)}>
                  История
                </button>
                <a
                  href={getNovelArchiveUrl(selectedNovel.id)}
                  target="_blank"
                  rel="noreferrer"
                >
                  Страница тома в архиве
                </a>
              </div>

              <div className="odds">
                <div className="odds__pity">
                  <span>
                    {pityCounter >= 4
                      ? "Следующее извлечение точно SSR"
                      : `Гарант SSR: ${pityCounter} из 5`}
                  </span>
                  <div className="pity-segments" aria-hidden="true">
                    {[0, 1, 2, 3, 4].map((i) => (
                      <i key={i} className={i < pityCounter ? "filled" : ""} />
                    ))}
                  </div>
                </div>
                <p>
                  SSR 10%, SR 18%, R 52%. В остальных 20% вместо героя +15 SHARD, а три промаха
                  подряд дают билет ({missStreak} из 3).
                </p>
              </div>

              {motion === "calm" && (
                <button type="button" className="motion-hint" onClick={() => setMotion("full")}>
                  Анимации приглушены настройкой системы. Включить все эффекты
                </button>
              )}

              {!wallet && (
                <p className="wallet-hint">
                  Нужен Phantom или Solflare в режиме devnet. За первый вход: 25 SHARD и билет.
                </p>
              )}
            </div>
          </section>

          <nav className="volumes" aria-label="Выбор новеллы">
            {CATALOG.novels.map((novel) => {
              const novelCards = CATALOG.cards.filter((c) => c.novelId === novel.id);
              const novelUnlocked = novelCards.filter((c) =>
                isCardUnlocked(unlockedBitmap, c.cardId)
              ).length;
              return (
                <button
                  key={novel.id}
                  type="button"
                  aria-current={novel.id === selectedNovel.id}
                  onClick={() => selectNovel(novel.id)}
                >
                  <span>{novel.title}</span>
                  <small>
                    {novelUnlocked}/{novelCards.length}
                  </small>
                </button>
              );
            })}
          </nav>

          {/* All characters in this novel */}
          <section className="page-container">
            <div className="section-head section-head-row">
              <div>
                <h2>Герои тома</h2>
                <p>Извлечённый герой открывает досье. Любого можно скрафтить за SHARD.</p>
              </div>
              <div className="filter-group">
                {(["ALL", "SSR", "SR", "R"] as const).map((r) => {
                  const cnt =
                    r === "ALL"
                      ? selectedNovelCards.length
                      : selectedNovelCards.filter((c) => c.rarity === r).length;
                  return (
                    <button
                      key={r}
                      type="button"
                      className={`chip-btn small ${bannerRarityFilter === r ? "active" : ""}`}
                      onClick={() => setBannerRarityFilter(r)}
                    >
                      {r === "ALL" ? `Все (${cnt})` : `${r} (${cnt})`}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="cards-grid">
              {displayedBannerCards.map((card) => {
                const owned = isCardUnlocked(unlockedBitmap, card.cardId);
                return (
                  <HoloCard
                    key={card.cardId}
                    card={card}
                    novel={selectedNovel}
                    unlocked={owned}
                    onOpenDossier={setDossierCard}
                    onCraft={craft}
                    canCraft={Boolean(wallet) && shardBalance >= card.craftCost && !archive?.paused}
                    busy={busyAction !== null}
                  />
                );
              })}
            </div>
          </section>
        </main>
      )}

      {/* ───────────────────────────── TAB 2: COLLECTION & CRAFT ───────────────────────────── */}
      {tab === "collection" && (
        <main className="page-container">
          <h1 className="page-title">Картотека</h1>
          <div className="collection-toolbar">
            <div className="filter-group">
              <button
                type="button"
                className={`chip-btn ${collectionNovelFilter === "all" ? "active" : ""}`}
                onClick={() => setCollectionNovelFilter("all")}
              >
                Все новеллы ({CATALOG.cards.length})
              </button>
              {CATALOG.novels.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  className={`chip-btn ${collectionNovelFilter === n.id ? "active" : ""}`}
                  onClick={() => setCollectionNovelFilter(n.id)}
                >
                  {n.title}
                </button>
              ))}
            </div>

            <div className="filter-group filter-row-spread">
              <div className="filter-group">
                {(
                  [
                    ["all", "Все"],
                    ["unlocked", `Открытые (${unlockedCount})`],
                    ["locked", `Закрытые (${CATALOG.cards.length - unlockedCount})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={`chip-btn small ${collectionOwnedFilter === key ? "active" : ""}`}
                    onClick={() => setCollectionOwnedFilter(key)}
                  >
                    {label}
                  </button>
                ))}
                <span className="filter-sep" />
                {(["ALL", "SSR", "SR", "R"] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    className={`chip-btn small ${collectionRarityFilter === r ? "active" : ""}`}
                    onClick={() => setCollectionRarityFilter(r)}
                  >
                    {r === "ALL" ? "Любая редкость" : r}
                  </button>
                ))}
              </div>
              <input
                type="search"
                className="search-input"
                placeholder="Поиск героя по имени или клану…"
                value={collectionSearch}
                onChange={(e) => setCollectionSearch(e.target.value)}
              />
            </div>
          </div>

          <div className="craft-info-bar">
            <strong>{shardBalance} SHARD</strong>
            <span>
              Сожгите{" "}
              <a href={explorerAddr(SHARD_MINT_PDA.toBase58())} target="_blank" rel="noreferrer">
                осколки
              </a>
              , чтобы открыть любую карточку без гачи. Показано: {filteredCards.length}.
            </span>
          </div>

          <div className="cards-grid">
            {filteredCards.map((card) => {
              const novel = novelById.get(card.novelId) ?? CATALOG.novels[0];
              const owned = isCardUnlocked(unlockedBitmap, card.cardId);
              return (
                <HoloCard
                  key={card.cardId}
                  card={card}
                  novel={novel}
                  unlocked={owned}
                  onOpenDossier={setDossierCard}
                  onCraft={craft}
                  canCraft={Boolean(wallet) && shardBalance >= card.craftCost && !archive?.paused}
                  busy={busyAction !== null}
                />
              );
            })}
          </div>
        </main>
      )}

      {/* ───────────────────────────── TAB: ARCHIVE ARENA 3x3 ───────────────────────────── */}
      {tab === "arena" && (
        <Suspense fallback={<main className="page-container">Открываем арену…</main>}>
        <ArchiveArena
          cards={CATALOG.cards}
          novels={CATALOG.novels}
          unlockedBitmap={unlockedBitmap}
          walletConnected={Boolean(wallet)}
          arenaRecord={arenaRecord}
          busy={busyAction !== null}
          onClaimReward={handleClaimArenaReward}
        />
        </Suspense>
      )}

      {/* ───────────────────────────── TAB 3: PROPOSE NOVEL & DAO ───────────────────────────── */}
      {tab === "proposals" && (
        <main className="page-container proposals-layout">
          <section className="propose-card">
            <div className="propose-card__head">
              <div>
                <h3>Предложить свою новеллу в Архив</h3>
                <p>
                  Заявка записывается в <code>NovelProposal</code> PDA с возвратным залогом{" "}
                  <strong>{archive?.proposalDepositSol ?? 0.05} SOL</strong> в PDA-эскроу. Если
                  заявку отклонят, вы сможете вернуть SOL кнопкой <b>Refund</b>.
                </p>
              </div>
            </div>

            <form className="propose-form" onSubmit={handlePropose}>
              <label>
                <span>Название новеллы * ({utf8Bytes(propTitle)}/64 байт)</span>
                <input
                  type="text"
                  maxLength={64}
                  required
                  placeholder="Например: Всеведущий Читатель"
                  value={propTitle}
                  onChange={(e) => setPropTitle(e.target.value)}
                />
              </label>

              <div className="form-row-2">
                <label>
                  <span>Жанр * ({utf8Bytes(propGenre)}/32 байт)</span>
                  <input
                    type="text"
                    maxLength={32}
                    required
                    placeholder="Фэнтези"
                    value={propGenre}
                    onChange={(e) => setPropGenre(e.target.value)}
                  />
                </label>
                <label>
                  <span>Количество глав *</span>
                  <input
                    type="number"
                    min={1}
                    max={20000}
                    required
                    value={propChapters}
                    onChange={(e) => setPropChapters(e.target.value)}
                  />
                </label>
              </div>

              <label>
                <span>Почему эту новеллу стоит разобрать? * ({utf8Bytes(propPitch)}/180 байт)</span>
                <textarea
                  rows={3}
                  maxLength={180}
                  required
                  placeholder="Коротко о мире и героях (до ~90 символов кириллицей)…"
                  value={propPitch}
                  onChange={(e) => setPropPitch(e.target.value)}
                />
              </label>

              <button
                type="submit"
                className="btn-gold full"
                disabled={!wallet || busyAction !== null || Boolean(archive?.paused)}
              >
                <Coins size={16} />
                <span>
                  {busyAction === "propose"
                    ? "Отправка в Solana…"
                    : `Отправить заявку · залог ${archive?.proposalDepositSol ?? 0.05} SOL`}
                </span>
              </button>
            </form>

            {isAdmin && archive && (
              <div className="admin-panel">
                <h4>Панель куратора (Admin)</h4>
                <div className="admin-panel__meta">
                  <span>
                    Казна PDA:{" "}
                    <a href={explorerAddr(TREASURY_PDA.toBase58())} target="_blank" rel="noreferrer">
                      {archive.treasurySol.toFixed(4)} SOL
                    </a>
                  </span>
                  <span>
                    ArchiveState:{" "}
                    <a
                      href={explorerAddr(ARCHIVE_STATE_PDA.toBase58())}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {shortKey(ARCHIVE_STATE_PDA.toBase58())}
                    </a>
                  </span>
                </div>
                <div className="admin-panel__btns">
                  <button
                    type="button"
                    className="btn-ghost"
                    disabled={busyAction !== null}
                    onClick={handleTogglePause}
                  >
                    {archive.paused ? <PlayCircle size={15} /> : <PauseCircle size={15} />}
                    <span>{archive.paused ? "Снять паузу" : "Поставить на паузу"}</span>
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    disabled={busyAction !== null || archive.treasurySol <= 0}
                    onClick={handleWithdrawTreasury}
                  >
                    <Coins size={15} />
                    <span>Вывести казну ({archive.treasurySol.toFixed(3)} SOL)</span>
                  </button>
                </div>
              </div>
            )}
          </section>

          <section className="proposals-feed">
            <div className="section-head">
              <div>
                <h3>Заявки читателей</h3>
                <p>1 кошелёк = 1 голос (PDA VoteReceipt). За каждый голос начисляется +10 SHARD.</p>
              </div>
            </div>

            {proposals.length === 0 ? (
              <div className="empty-box">
                Пока нет заявок. Предложите первую новеллу слева — она сразу появится в блокчейне!
              </div>
            ) : (
              <div className="proposal-list">
                {proposals.map((p) => {
                  const meta = PROPOSAL_STATUS_META[p.status] ?? PROPOSAL_STATUS_META[0];
                  const isMine = wallet && wallet.publicKey.toBase58() === p.proposer;
                  return (
                    <article key={p.id} className="proposal-item">
                      <div className="proposal-item__top">
                        <span className={`prop-status ${meta.cls}`}>{meta.label}</span>
                        <span className="prop-id">
                          Заявка #{p.id} ·{" "}
                          <a href={explorerAddr(p.pubkey)} target="_blank" rel="noreferrer">
                            PDA {shortKey(p.pubkey)}
                          </a>
                        </span>
                      </div>

                      <h4 className="proposal-item__title">{p.title}</h4>
                      <div className="proposal-item__tags">
                        <span>{p.genre}</span>
                        <span>·</span>
                        <span>{p.chapters} глав</span>
                        <span>·</span>
                        <span>Залог: {p.depositSol} SOL</span>
                        <span>·</span>
                        <span>Автор: {shortKey(p.proposer)}</span>
                      </div>
                      <p className="proposal-item__pitch">{p.pitch}</p>

                      <div className="proposal-item__actions">
                        <div className="vote-counter">
                          <ThumbsUp size={15} />
                          <strong>{p.votes}</strong>
                          <span>голосов</span>
                        </div>

                        <div className="proposal-btns">
                          {p.status === 0 && (
                            <button
                              type="button"
                              className="btn-primary small"
                              disabled={!wallet || p.hasVoted || busyAction !== null}
                              onClick={() => handleVote(p.id)}
                            >
                              <ThumbsUp size={14} />
                              <span>
                                {p.hasVoted ? "Вы проголосовали" : "Голосовать (+10 SHARD)"}
                              </span>
                            </button>
                          )}

                          {p.status === 2 && isMine && (
                            <button
                              type="button"
                              className="btn-gold small"
                              disabled={busyAction !== null}
                              onClick={() => handleRefund(p.id)}
                            >
                              <RotateCcw size={14} />
                              <span>Вернуть {p.depositSol} SOL (Refund)</span>
                            </button>
                          )}

                          {p.status === 0 && isAdmin && (
                            <>
                              <button
                                type="button"
                                className="btn-approve small"
                                disabled={busyAction !== null}
                                onClick={() => handleResolve(p.id, true)}
                              >
                                Одобрить
                              </button>
                              <button
                                type="button"
                                className="btn-reject small"
                                disabled={busyAction !== null}
                                onClick={() => handleResolve(p.id, false)}
                              >
                                Отклонить
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </main>
      )}

      {/* ───────────────────────────── TAB 4: HALL OF FAME & PERKS ───────────────────────────── */}
      {tab === "hall" && (
        <main className="page-container hall-layout">
          <section className="hall-panel">
            <div className="section-head">
              <h3>
                Бонусы
              </h3>
              <p>Билеты, серия и звания записаны в вашем профиле в блокчейне.</p>
            </div>

            <div className="perks-cards-grid">
              <div className="perk-box">
                <h4>Ежедневный чекин</h4>
                <p>
                  Раз в 24 часа забирайте <strong>+25 SHARD</strong> (+5 за каждый день серии). За
                  первый вход выдаётся <strong>1 Бесплатный Билет</strong>!
                </p>
                <button
                  type="button"
                  className="btn-gold full"
                  disabled={!canClaimDaily || busyAction !== null}
                  onClick={handleDaily}
                >
                  {!wallet
                    ? "Сначала подключите кошелёк"
                    : canClaimDaily
                    ? "Забрать бонус дня"
                    : `Серия ${dailyStreak} дн., следующий через 24 ч`}
                </button>
              </div>

              <div className="perk-box">
                <h4>Защита от неудач (Билеты)</h4>
                <p>
                  Каждые <strong>3 пустых осколка</strong> (промаха) автоматически дарят{" "}
                  <strong>1 Бесплатный Билет Извлечения (0 SOL)</strong>.
                </p>
                <div className="perk-stat-line">
                  <span>Прогресс: {missStreak} / 3 промахов</span>
                  <strong>Билетов: {freeTickets}</strong>
                </div>
              </div>

              <div className="perk-box">
                <h4>Звания коллекционера</h4>
                <div className="milestones-list">
                  {MILESTONES.map((m) => {
                    const done = unlockedCount >= m.target;
                    return (
                      <div key={m.target} className={`milestone-row ${done ? "done" : ""}`}>
                        <span>
                          {done ? "✓" : "○"} <strong>{m.title}</strong> ({m.target}+ карт)
                        </span>
                        <small>{m.desc}</small>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Per-novel progress bars */}
            <div className="section-head is-second">
              <h3>Собрано по томам</h3>
            </div>
            <div className="novel-progress-grid">
              {CATALOG.novels.map((n) => {
                const nCards = CATALOG.cards.filter((c) => c.novelId === n.id);
                const own = nCards.filter((c) => isCardUnlocked(unlockedBitmap, c.cardId)).length;
                const pct = Math.round((own / Math.max(1, nCards.length)) * 100);
                return (
                  <div key={n.id} className="np-row">
                    <div className="np-row__head">
                      <span>{n.title}</span>
                      <strong>
                        {own} / {nCards.length} ({pct}%)
                      </strong>
                    </div>
                    <div className="np-bar">
                      <div
                        className="np-bar__fill"
                        style={{ width: `${pct}%`, background: n.accent }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="hall-panel">
            <div className="section-head">
              <h3>
                Рейтинг коллекционеров
              </h3>
              <p>Кошельки Solana Devnet по числу открытых героев.</p>
            </div>

            {leaderboard.length === 0 ? (
              <div className="empty-box">Пока никто не открыл карточки в новой версии Зеркала.</div>
            ) : (
              <div className="lb-table">
                {leaderboard.map((row, idx) => {
                  const isMe = wallet && wallet.publicKey.toBase58() === row.owner;
                  return (
                    <div key={row.owner} className={`lb-row ${isMe ? "is-me" : ""}`}>
                      <span className="lb-rank">#{idx + 1}</span>
                      <a
                        className="lb-addr"
                        href={explorerAddr(row.owner)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {shortKey(row.owner)} {isMe ? "(Вы)" : ""}
                      </a>
                      <span className="lb-stat">
                        <strong>{row.unlockedCount}</strong>/{CATALOG.cards.length} карт
                      </span>
                      <span className="lb-stat">{row.totalPulls} извл.</span>
                      <span className="lb-stat">серия {row.dailyStreak} дн.</span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </main>
      )}

      <footer className="colophon">
        <p>
          <strong>{loading ? "…" : archive?.totalPulls ?? 0}</strong> извлечений
        </p>
        <p>
          <strong>{loading ? "…" : archive?.totalCrafts ?? 0}</strong> скрафчено за SHARD
        </p>
        <p>
          <strong>{loading ? "…" : (archive?.treasurySol ?? 0).toFixed(3)}</strong> SOL в казне
        </p>
        <nav aria-label="Ссылки">
          <button type="button" onClick={() => setMotion(motion === "calm" ? "full" : "calm")}>
            Эффекты: {motion === "calm" ? "спокойные" : "полные"}
          </button>
          <a href={ARCHIVE_SITE_URL} target="_blank" rel="noreferrer">
            Сайт архива
          </a>
          <a href={explorerAddr(PROGRAM_ID.toBase58())} target="_blank" rel="noreferrer">
            Программа {shortKey(PROGRAM_ID.toBase58())}
          </a>
          <a href="https://faucet.solana.com/" target="_blank" rel="noreferrer">
            Тестовые SOL
          </a>
        </nav>
      </footer>

      {/* ─── Modals ─── */}
      {pullResult && (
        <Suspense fallback={<div className="summon" />}>
          <GachaRevealModal
            result={pullResult}
            onClose={() => setPullResult(null)}
            onOpenDossier={setDossierCard}
            onPullAgain={pullAgain}
            againLabel={
              pullResult.isCraft
                ? "Готово"
                : pullResult.isPreview
                ? "Ещё проба"
                : pullResult.items.length === 5
                ? `Ещё пять за ${pullFivePriceSol} SOL`
                : `Ещё раз за ${pullPriceSol} SOL`
            }
            soundEnabled={soundEnabled}
            onToggleSound={() => setSoundEnabled((v) => !v)}
          />
        </Suspense>
      )}

      {historyOpen && (
        <PullHistory
          owner={wallet?.publicKey.toBase58() ?? null}
          cardById={cardById}
          novelById={novelById}
          onClose={() => setHistoryOpen(false)}
        />
      )}

      <DossierModal
        card={dossierCard}
        novel={dossierCard ? novelById.get(dossierCard.novelId) ?? null : null}
        onClose={() => setDossierCard(null)}
      />
    </div>
  );
};
