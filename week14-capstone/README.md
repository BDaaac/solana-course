# Неделя 14. Capstone MVP (Вариант Б): «Архив Новелл · Web3»

Децентрализованная коллекционная картотека героев веб-новелл и аниме-вселенных с честной on-chain гачей, крафтом карточек за SPL-токены и DAO-голосованием за добавление новых новелл на **Solana Devnet**.

Проект создан на базе авторской библиотеки из **8 веб-новелл** (*Повелитель тайн* — 20, *Пассивки* — 27, *Шумиха!* — 27, *Мой дом ужасов* — 35, *Преподобный Гу* — 30, *Побег из отеля с привидениями* 1–3 этажи — 28, *Аватар короля* — 25, *Работа с призраками* — 25) — с реальными каноничными досье и **217 коллекционными карточками героев**.

---

## 1. Проблема, решение и зачем здесь блокчейн

- **Проблема:**
  1. Читатели длинных веб-новелл (1000–2300+ глав) теряются в десятках персонажей, а качественные фан-архивы держатся на энтузиазме: собирать поддержку на разбор новой новеллы «на карту» небезопасно — нет гарантий возврата.
  2. В обычных гача-сервисах шансы дропа и счётчик гаранта (pity) скрыты на сервере, а выбитые карточки привязаны к закрытой базе сайта и не принадлежат пользователю.
- **Решение на Solana (`novel_archive`):**
  1. **Зеркальная гача в стиле Limbus Company (`pull_character` / `pull_five`)**: пользователь выбирает любую из **8 новелл** и делает одиночный призыв (`0.02 SOL` или `0 SOL` по Билету Извлечения) либо пакет **`×5` со скидкой 10% (`0.09 SOL`)** с **проверяемым on-chain Pity** (каждая 5-я крутка — гарантированный **SSR**). Включён честный **20% шанс промаха** («Пустой осколок зеркала», `u16::MAX` → утешительные `+15 SHARD`, +1 к Pity, а каждые **3 промаха** дают бесплатный **Билет Извлечения**!).
  2. **Ежедневные плюшки и крафт (`claim_daily` / `craft_character`)**: раз в 24 часа можно забрать on-chain бонус дня (`+25 SHARD`, бонус серии и **+1 бесплатный Билет Извлечения** при первом входе). Накопив `SHARD`, пользователь **сжигает их (`token::burn` через CPI)** и гарантированно открывает любого закрытого героя (20 / 35 / 50 `SHARD`).
  3. **Предложить свою новеллу + On-Chain голосование (`propose_novel` / `vote_proposal` / `refund_proposal`)**: любой пользователь может предложить новую новеллу в Архив с возвратным залогом `0.05 SOL` в **PDA-эскроу**. Читатели голосуют on-chain (`VoteReceipt` PDA — **1 кошелёк = 1 голос**, +10 `SHARD` за голос). Если куратор отклонит заявку, автор сам возвращает `0.05 SOL` кнопкой **Refund** без посредников.
  4. **Арена Архива 3×3 (`claim_arena_reward`)**: мини-бой в стиле *Limbus Coin-Clash* (собираешь отряд из 3 выбитых героев с синергией вселенных и ультой E.G.O против 3 уровней боссов); за победу программа минтит реальные SPL-токены `SHARD` (`+15 / +25 / +40 SHARD`) с записью в `ArenaRecord` PDA и защитным кулдауном 60 сек.
  5. **Зал Славы и лидерборд**: on-chain таблица лучших коллекционеров, титулы за рубежи коллекции (Новичок → Архивариус → Мастер Зеркала → Владыка Архива) и прогресс-бары по каждой из 8 новелл.

---

## 2. Адреса в Solana Devnet (Solana Explorer)

> Ключей и seed-фраз в репозитории нет. Работаем только в **devnet**.

| Сущность | Адрес в Devnet |
|---|---|
| **Программа `novel_archive`** | [`HPNZSca7gw485NhgM7VsckLnKPsP4aYihxTwFXPQnP9D`](https://explorer.solana.com/address/HPNZSca7gw485NhgM7VsckLnKPsP4aYihxTwFXPQnP9D?cluster=devnet) |
| **PDA `ArchiveState`** (`["archive"]`) | [`Giep1qkQawQvY39gProHL8Nv5i5jdmkPcM5diWz7V1g4`](https://explorer.solana.com/address/Giep1qkQawQvY39gProHL8Nv5i5jdmkPcM5diWz7V1g4?cluster=devnet) |
| **PDA `ArchiveTreasury`** (`["treasury"]`) | [`CcedTakmmbUpYkhvqC8yJacBbNL2VG6uridSSjniPB4T`](https://explorer.solana.com/address/CcedTakmmbUpYkhvqC8yJacBbNL2VG6uridSSjniPB4T?cluster=devnet) |
| **PDA `ShardMint` (SPL-токен `SHARD`)** (`["shard_mint"]`) | [`7YaUGUfVceustqLtirKkJz5nXidc8Cbis1UbeYvVgFHS`](https://explorer.solana.com/address/7YaUGUfVceustqLtirKkJz5nXidc8Cbis1UbeYvVgFHS?cluster=devnet) |
| **Деплой / апгрейд программы (v4 · Арена 3×3)** | [`53uop3op…QaqYNgh2v8x`](https://explorer.solana.com/tx/53uop3opFLjF9gm3wBE2cgMHNyn3jRSY752uB59fpfn4HJyaPhDL5NF67Yj5pr5WTYc1KYJPbrrSPQaqYNgh2v8x?cluster=devnet) |

### Подтверждённые транзакции в Devnet

| Действие | Транзакция (Solana Explorer) | Что видно в Inner Instructions (CPI) |
|---|---|---|
| Инициализация архива | [`5E8TuYtt…yaebFkJ`](https://explorer.solana.com/tx/5E8TuYttw1qG2hTAMVv35RqywkB1wQsjsSXpbGxi2wrTe8KJr5JiMSLArPJMBSKy7JeKXNDmZVUYTzmY9yaebFkJ?cluster=devnet) | Создание `ArchiveState` и `ShardMint` (mint authority = PDA) |
| Бонус дня (`claim_daily`) | [`5zeUzRWH…gaii6dxP8`](https://explorer.solana.com/tx/5zeUzRWHuqMPUXpcRbV2AoHeQyYrGJN2bZPqKkeoiiCdqoSGBAsSMcp616u2YCWdupokUbaaMHzeNmwgaii6dxP8?cluster=devnet) | Создание `collector_v3` PDA + `mintTo` 25 `SHARD` + 1 бесплатный Билет Извлечения |
| Бесплатный призыв по билету (`pull_character`, `use_ticket=true`) | [`5pgEC5KF…RZk566wu`](https://explorer.solana.com/tx/5pgEC5KFcDRfHiVY6xBu1dqqy591Woijh5SqXHP8dJF7g9NVZHYNKRz982efBLbns6wjMXU3BMD7q1C7RZk566wu?cluster=devnet) | **0 SOL** списания (тратится 1 `free_ticket`), честный бросок и `mintTo` `SHARD` |
| Пакетный призыв `×5` со скидкой (`pull_five`) | [`5acvH1x6…kxvS8tNQ`](https://explorer.solana.com/tx/5acvH1x67e5pPASSSdY7EQQRQofjQBrjDCWXvFkVirNk7Q5d7HAivtyFng2ofcHxCiXaTSWycR5D7AypkxvS8tNQ?cluster=devnet) | `transfer` 0.09 SOL → `treasury` PDA + 5 бросков (SR, R, R, **SSR по Pity**, **Пустой осколок** `65535`) + `mintTo` 55 `SHARD` |
| Крафт карточки (`craft_character`) | [`2SjDPg4Z…E7DQAScx`](https://explorer.solana.com/tx/2SjDPg4ZpDUACSroh7Va33BvJfBnLSq1yrrJ4ZXDNwufxD1QikFyfAFmZ1YxhVm9jngosM3V4ooHxnSuE7DQAScx?cluster=devnet) | Token Program `burn` (20 `SHARD`, подпись пользователя) + разблокировка бита в `CollectorProfile` |
| Предложение новеллы (`propose_novel`) | [`2KjuMnZz…TyzpDTL`](https://explorer.solana.com/tx/2KjuMnZzLFW3agGxHbFjRp4fwYDVSfseBEnZNNoHQFKx5cj7ByPRRUBhQkLJwrRtLsQuGCwKtfp6gP7CPTyzpDTL?cluster=devnet) | Создание `NovelProposal` #0 («Аватар короля») + `transfer` 0.05 SOL в `proposal_escrow` PDA |
| Голосование (`vote_proposal`) | [`4zr2Mdhn…EgrHBJNmR`](https://explorer.solana.com/tx/4zr2MdhnoSNQHq89fbtbUw7k1SrrsENUEKQoGHobr2bbm1DE16n2vcxPJj2ef13uboVvfYAF81fAoLkEgrHBJNmR?cluster=devnet) | Создание `VoteReceipt` PDA (1 кошелёк = 1 голос) + `mintTo` 10 `SHARD` |
| Возврат залога (`refund_proposal`) | [`3FdeNrP9…EDs2Fq7S9`](https://explorer.solana.com/tx/3FdeNrP9FZNuUKRqcymCCvWk4UshYBqLJL32ZrhnLUEYDP5fbVUZo9QLqzd373PPVazrnKhto3SrwbJEDs2Fq7S9?cluster=devnet) | System Program `transfer` 0.05 SOL из `proposal_escrow` PDA автору (подпись PDA) |
| Победа в Арене 3×3 (`claim_arena_reward`) | [`3D5gUqmg…YsQiHrCXKm`](https://explorer.solana.com/tx/3D5gUqmgtLWT7DBBoQtpTRUH2XHv3JdYxEraRfu1jTLJA4EXLiKLPs6Q3zfLYDTG9LWKmqKTzxFYpdYsQiHrCXKm?cluster=devnet) | Создание `ArenaRecord` PDA + `mintTo` 25 `SHARD` (проверен кулдаун 60с `ArenaCooldownActive`) |

---

## 3. Схема аккаунтов и PDA

| Аккаунт | PDA seeds | Владелец | Что хранит |
|---|---|---|---|
| `ArchiveState` | `["archive"]` | программа `novel_archive` | `admin`, `shard_mint`, `pull_price`, `proposal_deposit`, счётчики `total_pulls`, `total_crafts`, `proposal_count`, `paused`, bumps |
| `ArchiveTreasury` | `["treasury"]` | System Program (PDA) | SOL с круток и одобренных заявок; вывод только программой с подписью seeds |
| `ShardMint` | `["shard_mint"]` | Token Program (`mint_authority = ArchiveState`) | SPL-токен `SHARD` (0 decimals) — Осколки Архива |
| `CollectorProfile` | `["collector_v3", user]` | программа `novel_archive` | `unlocked_bitmap: [u8; 32]` (256-битная карта для 217 карточек), `total_pulls`, `pity_counter` (0..4), `free_tickets`, `miss_streak`, `total_misses`, `last_daily_ts`, `daily_streak`, `last_batch_cards[5]`, `last_batch_rarities[5]`, `crafted_count`, `votes_cast` |
| `NovelProposal` | `["proposal", id_le_u64]` | программа `novel_archive` | `id`, `proposer`, `title`, `genre`, `chapters`, `pitch`, `deposit`, `votes`, `status` (Pending/Approved/Rejected/Refunded) |
| `ProposalEscrow` | `["proposal_escrow", id_le_u64]` | System Program (PDA) | Возвратный залог 0.05 SOL по конкретной заявке; при отказе возвращается автору через `refund_proposal` |
| `VoteReceipt` | `["vote", proposal, voter]` | программа `novel_archive` | Факт голосования конкретного кошелька за заявку (повторный `init` невозможен → 1 кошелёк = 1 голос) |
| `ArenaRecord` | `["arena", user]` | программа `novel_archive` | `wins`, `total_shards_won`, `last_boss_tier`, `last_claim_ts` (кулдаун 60с на клейм наград Арены 3×3) |

```text
Пользователь ──0.02 SOL (CPI System)──▶ ArchiveTreasury PDA
     │                                         ▲
     ├──◀── SPL SHARD (CPI mint_to, PDA) ◀── ArchiveState PDA ──▶ CollectorProfile PDA (маска + pity)
     │
     └──burn SHARD (CPI burn, user)──▶ разблокировка выбранного героя

Автор ──0.05 SOL──▶ ProposalEscrow PDA ──(отказ)──▶ Refund автору (подпись PDA)
                         └──(одобрение)──▶ ArchiveTreasury PDA
Читатели ──vote──▶ VoteReceipt PDA (1 кошелёк = 1 голос) + 10 SHARD
```

---

## 4. Инструкции программы ([lib.rs](program/programs/novel_archive/src/lib.rs))

| Инструкция | Кто вызывает | Что делает |
|---|---|---|
| `initialize_archive(pull_price, proposal_deposit)` | admin | Один раз создаёт `ArchiveState`, `ShardMint` и фиксирует казну |
| `set_paused(paused)` | admin | Ставит архив на паузу / снимает с паузы |
| `claim_daily()` | пользователь | Раз в 24 часа минтит `+25 SHARD` (+5 за серию) и даёт `+1 бесплатный Билет Извлечения` при первом входе |
| `pull_character(novel_id, use_ticket)` | пользователь | Списывает `0.02 SOL` (или `0 SOL` по билету), применяет 20% шанс промаха (Пустой осколок → `+15 SHARD`, 3 промаха → `+1 билет`) и Pity (5/5 = SSR) по новелле `0..7` |
| `pull_five(novel_id)` | пользователь | Пакетное извлечение `×5` за `0.09 SOL` (скидка 10%) в одной транзакции с гарантированным SSR по Pity и записью всей пятёрки в `last_batch_*` |
| `craft_character(novel_id, slot_index)` | пользователь | Сжигает 20/35/50 `SHARD` и гарантированно открывает выбранного героя |
| `propose_novel(title, genre, chapters, pitch)` | пользователь | Создаёт on-chain заявку и блокирует 0.05 SOL в `ProposalEscrow` PDA |
| `vote_proposal(proposal_id)` | пользователь | Создаёт `VoteReceipt` PDA (+1 голос, повтор запрещён) и начисляет +10 `SHARD` |
| `resolve_proposal(proposal_id, approve)` | admin | Одобряет (переводит депозит в казну) или отклоняет (разрешает Refund) |
| `refund_proposal(proposal_id)` | автор заявки | Возвращает 0.05 SOL из `ProposalEscrow` PDA автору (повторный возврат запрещён) |
| `withdraw_treasury(amount)` | admin | Выводит SOL из `ArchiveTreasury` PDA с подписью seeds |
| `claim_arena_reward(boss_tier)` | пользователь | Записывает победу в `ArenaRecord` PDA (кулдаун 60с) и минтит `+15 / +25 / +40 SHARD` за босса уровня `0..2` |

---

## 5. Веб-интерфейс и анимация гачи (`app/`)

- **Стек:** Vite + React 18 + TypeScript + **Three.js (WebGL2)** + **GSAP** + `@coral-xyz/anchor` + `@solana/wallet-adapter` (Phantom / Solflare, `devnet`).
- **3D-анимация крутки (`LimbusWebGLStage.tsx` + `GachaRevealModal.tsx` — Limbus Company Extraction):**
  - **Интерактивный рычаг Мефистофеля:** перед разломом тянешь рычаг вниз мышкой — в реальном времени натягиваются 6 3D-цепей (72 звена), разгоняются 3D-шестерни часов Данте XII и трескается монолит Зеркала.
  - **60fps 3D WebGL сцена + GSAP:** пролёт по Зеркальному коридору, **фирменный Limbus Fake-Out** (`[00]` → `⚠ E.G.O OVERLOAD [SSR]`), взрыв Зеркала на 52 3D-осколка + ударная волна, соборный звук с реверберацией (`ConvolverNode`), **каноничная цитата героя с печатным эффектом** (`quotes.ts`), экран «Пустого осколка» при промахе и интерактивные 3D-плиты для **`×5`** → **3D голографическая карточка (`HoloCard.tsx`)**.
- **5 вкладок:**
  1. **Новеллы и Гача** — 8 новелл (включая 1–3 этажи «Отеля», «Аватар короля» и «Работу с призраками»), шкала on-chain Pity, кнопки **«Извлечь ×1 · 0.02 SOL»**, **«Извлечь ×5 · 0.09 SOL»**, **«За билет · 0 SOL»**, **«Бонус дня»** и **«Превью Limbus»**.
  2. **Картотека и Крафт** — все 217 карточек с фильтрами по новелле/редкости/поиском по имени, открытие полных канонических досье и крафт закрытых героев за `SHARD`.
  3. **Арена 3×3** — бой отрядом из 3 выбитых героев (+15% бонус владельца + синергии вселенных) на Монетах Limbus с ультой E.G.O и реальным on-chain клеймом `+15 / +25 / +40 SHARD`.
  4. **Предложить новеллу** — форма on-chain заявки с UTF-8 счётчиком, список заявок с голосованием, кнопкой Refund и панелью куратора (видна только админу).
  5. **Зал Славы** — бонус дня, трекер бесплатных билетов за 3 промаха, титулы коллекционера, прогресс-бары по каждой из 8 новелл и живой on-chain лидерборд Devnet.

---

## 6. Как запустить локально

### Веб-интерфейс
```bash
cd week14-capstone/app
npm install
npm run dev
# Откройте http://localhost:5173 и переключите Phantom/Solflare в режим Devnet
```
Для тестовых SOL используйте [Solana Devnet Faucet](https://faucet.solana.com/).

### Интеграционные тесты на Devnet
Скрипт проверяет все инструкции и негативные сценарии (`CardAlreadyOwned`, `InvalidNovelId`, повторное голосование, чужой админ, `resolve` + `refund`, двойной refund) и сохраняет отчёт в `state.json`:
```bash
node week14-capstone/scripts/init-and-test.mjs
```

### Пересборка и деплой программы (WSL / Linux)
```bash
cd week14-capstone/program
cargo build-sbf --manifest-path programs/novel_archive/Cargo.toml
anchor idl build -p novel_archive -o ../idl/novel_archive.json
solana program deploy target/deploy/novel_archive.so --url devnet
```

---

## 7. Чек-лист готовности (Неделя 14)

- [x] Своя программа задеплоена в `devnet`, Program ID и все PDA указаны в README.
- [x] Несколько инструкций (12), 8 типов PDA, работа с SOL и SPL-токенами (`SHARD`) через CPI.
- [x] Через веб-интерфейс работают все основные действия (подключение кошелька, 3D-гача с рычагом и цитатами, просмотр досье, крафт за `SHARD`, Арена 3×3 с on-chain наградой, предложение новеллы, голосование, Refund, Зал Славы и панель админа) со ссылками на Solana Explorer.
- [x] Пройдены позитивные и негативные интеграционные тесты на `devnet` (результаты в [`state.json`](state.json)).
- [x] В репозитории нет файлов ключей и seed-фраз.
- [x] Веб-интерфейс собран (`tsc --noEmit && vite build`) без ошибок.

---

## 8. Сценарий выступления на Demo Day (Неделя 15 · 5–7 минут)

1. **Проблема (~1 мин):** В веб-новеллах по 1500–2300 глав читатели теряются в героях. Фанатские энциклопедии не имеют прозрачной монетизации и сбора на новые тома, а в обычных гачах шансы и владение карточками скрыты на сервере.
2. **Решение и зачем Solana (~1 мин):** «Архив Новелл Web3» — коллекционная картотека из **8 вселенных (217 карточек)** на Solana. Почему блокчейн: 1) залоги на новые новеллы хранятся в **PDA-эскроу** (невозможно украсть, авто-Refund); 2) **Pity-счётчик**, 20% промах, бесплатные билеты и открытые карточки хранятся в PDA-профиле пользователя; 3) **Осколки `SHARD`** — реальный SPL-токен в кошельке Phantom, а голосование и победы Арены защищены отдельными PDA (`VoteReceipt`, `ArenaRecord`).
3. **Live Demo (~3 мин):**
   - Подключить Phantom (`devnet`) → забрать **«Бонус дня»** (`+25 SHARD + билет`) или выбрать новеллу (*Повелитель тайн*, *Преподобный Гу*, *Аватар короля* и др.).
   - Нажать **«Извлечь ×1»** (или **«Извлечь ×5 · 0.09 SOL»**) → потянуть **3D-рычаг Мефистофеля** вниз → показать разлом Зеркала, Limbus Fake-Out, каноничную цитату и **3D-голографическую карточку** → открыть **полное досье героя**.
   - Перейти в **«Арена 3×3»** → собрать отряд из 3 героев, победить босса на Монетах Limbus и забрать `+15/+25/+40 SHARD` on-chain!
   - Перейти в **«Картотека и Крафт»** → скрафтить закрытую карточку за `SHARD` (`burn`), затем показать вкладку **«Предложить новеллу»** (DAO + Refund) и **«Зал Славы»**.
4. **Как устроено (~1 мин):** Показать схему 8 PDA из README и открыть транзакцию `pull_five`, `craft_character` или `claim_arena_reward` в Solana Explorer (`Inner Instructions`: System `transfer` + Token `mintTo` / `burn`).
5. **Что дальше (~30 сек):** Подключение Switchboard/Orao VRF для криптографической случайности в mainnet, выпуск SSR-карточек как Metaplex Core NFT и автоматический разбор новых глав ИИ-пайплайном после победы новеллы в голосовании.

> **Важное примечание по случайности (для вопросов жюри):** В devnet-версии бросок вычисляется детерминированно из `Clock::slot`, `unix_timestamp` и счётчиков аккаунта — этого достаточно для демонстрации механики Pity, но в mainnet для защиты от предсказуемости валидатором подключается оракул случайности (**Switchboard VRF / Orao VRF**).
