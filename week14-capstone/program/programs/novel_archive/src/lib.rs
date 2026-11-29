use anchor_lang::prelude::*;
use anchor_lang::system_program::{self, Transfer as SolTransfer};
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token::{self, Burn, Mint, MintTo, Token, TokenAccount};

declare_id!("HPNZSca7gw485NhgM7VsckLnKPsP4aYihxTwFXPQnP9D");

pub const NUM_NOVELS: u8 = 8;
pub const TOTAL_CARDS: u16 = 217;
pub const PITY_THRESHOLD: u8 = 4; // 5th pull guarantees SSR (cannot miss!)
pub const MISSES_PER_FREE_TICKET: u8 = 3; // Every 3 misses grants 1 free extraction ticket!
pub const DAILY_COOLDOWN_SECS: i64 = 86_400; // 24 hours
pub const ARENA_COOLDOWN_SECS: i64 = 60; // 60s cooldown between on-chain Arena rewards

/// (global_offset, total_cards_in_novel, r_count, sr_count)
/// ssr_count = total_cards_in_novel - r_count - sr_count
/// Matches week14-capstone/app/src/data/catalog.json 1-to-1.
pub const NOVEL_RANGES: [(u16, u8, u8, u8); 8] = [
    (0, 20, 12, 5),    // 0: Повелитель тайн (3 SSR)
    (20, 27, 16, 7),   // 1: Пассивки (4 SSR)
    (47, 27, 16, 7),   // 2: Шумиха! (4 SSR)
    (74, 35, 21, 9),   // 3: Мой дом ужасов (5 SSR)
    (109, 30, 18, 8),  // 4: Преподобный Гу (4 SSR)
    (139, 28, 16, 8),  // 5: Побег из отеля с привидениями · 1-3 этажи (4 SSR)
    (167, 25, 14, 7),  // 6: Аватар короля (4 SSR)
    (192, 25, 10, 10), // 7: Работа с призраками (5 SSR)
];

pub const SHARDS_MISS_PULL: u64 = 15; // Consolation shards on empty mirror shard
pub const SHARDS_NEW_PULL: u64 = 10;
pub const SHARDS_DUPLICATE_PULL: u64 = 30;
pub const SHARDS_VOTE_REWARD: u64 = 10;
pub const SHARDS_DAILY_BASE: u64 = 25;

pub const CRAFT_COST_R: u64 = 20;
pub const CRAFT_COST_SR: u64 = 35;
pub const CRAFT_COST_SSR: u64 = 50;

pub const MAX_TITLE_LEN: usize = 64;
pub const MAX_GENRE_LEN: usize = 32;
pub const MAX_PITCH_LEN: usize = 180;

pub const PROPOSAL_PENDING: u8 = 0;
pub const PROPOSAL_APPROVED: u8 = 1;
pub const PROPOSAL_REJECTED: u8 = 2;
pub const PROPOSAL_REFUNDED: u8 = 3;

#[program]
pub mod novel_archive {
    use super::*;

    /// Инициализирует ArchiveState PDA, SPL-токен SHARD (authority = ArchiveState) и запоминает bump казны.
    pub fn initialize_archive(
        ctx: Context<InitializeArchive>,
        pull_price: u64,
        proposal_deposit: u64,
    ) -> Result<()> {
        require!(pull_price > 0, ArchiveError::ZeroAmount);
        require!(proposal_deposit > 0, ArchiveError::ZeroAmount);

        let archive = &mut ctx.accounts.archive_state;
        archive.admin = ctx.accounts.admin.key();
        archive.shard_mint = ctx.accounts.shard_mint.key();
        archive.pull_price = pull_price;
        archive.proposal_deposit = proposal_deposit;
        archive.total_pulls = 0;
        archive.total_crafts = 0;
        archive.proposal_count = 0;
        archive.paused = false;
        archive.bump = ctx.bumps.archive_state;
        archive.treasury_bump = ctx.bumps.treasury;

        msg!(
            "Novel Archive initialized: pull={} lamports, deposit={} lamports",
            pull_price,
            proposal_deposit
        );
        Ok(())
    }

    /// Пауза / снятие с паузы (только админ).
    pub fn set_paused(ctx: Context<AdminOnly>, paused: bool) -> Result<()> {
        ctx.accounts.archive_state.paused = paused;
        msg!("Archive paused={}", paused);
        Ok(())
    }

    /// Ежедневный бонус (Daily Check-In): раз в 24 часа выдаёт +25 SHARD (+5 за стрик, до +50).
    /// При самом первом чекине также выдаёт 1 бесплатный Золотой Билет Извлечения!
    pub fn claim_daily(ctx: Context<ClaimDaily>) -> Result<()> {
        require!(!ctx.accounts.archive_state.paused, ArchiveError::ArchivePaused);
        let clock = Clock::get()?;
        let now = clock.unix_timestamp;

        let profile = &mut ctx.accounts.collector_profile;
        let is_first_claim = profile.last_daily_ts == 0;
        if profile.owner == Pubkey::default() {
            init_profile(profile, ctx.accounts.user.key(), ctx.bumps.collector_profile);
        }
        require!(
            profile.owner == ctx.accounts.user.key(),
            ArchiveError::Unauthorized
        );

        if !is_first_claim {
            require!(
                now >= profile.last_daily_ts + DAILY_COOLDOWN_SECS,
                ArchiveError::DailyAlreadyClaimed
            );
            // Reset streak if more than 48h passed
            if now <= profile.last_daily_ts + DAILY_COOLDOWN_SECS * 2 {
                profile.daily_streak = profile.daily_streak.saturating_add(1);
            } else {
                profile.daily_streak = 1;
            }
        } else {
            profile.daily_streak = 1;
            profile.free_tickets = profile.free_tickets.saturating_add(1);
        }
        profile.last_daily_ts = now;

        let streak_bonus = ((profile.daily_streak.saturating_sub(1) as u64).min(5)) * 5;
        let reward = SHARDS_DAILY_BASE + streak_bonus;

        let seeds: &[&[u8]] = &[b"archive", &[ctx.accounts.archive_state.bump]];
        token::mint_to(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                MintTo {
                    mint: ctx.accounts.shard_mint.to_account_info(),
                    to: ctx.accounts.user_shard_account.to_account_info(),
                    authority: ctx.accounts.archive_state.to_account_info(),
                },
                &[seeds],
            ),
            reward,
        )?;

        msg!(
            "Daily claimed: streak={} +{} SHARD, free_tickets={}",
            profile.daily_streak,
            reward,
            profile.free_tickets
        );
        Ok(())
    }

    /// Одиночное извлечение из Зеркала выбранной новеллы (0..7).
    /// - Если `use_ticket == true`: списывает 1 бесплатный билет (0 SOL!).
    /// - Иначе: переводит `pull_price` SOL в PDA-казну.
    /// - Шансы (при pity < 4): 20% промах (пустой осколок +15 SHARD + прогресс к билету),
    ///   52% R, 18% SR, 10% SSR. При pity >= 4 — 100% ГАРАНТ SSR!
    pub fn pull_character(
        ctx: Context<PullCharacter>,
        novel_id: u8,
        use_ticket: bool,
    ) -> Result<()> {
        require!(!ctx.accounts.archive_state.paused, ArchiveError::ArchivePaused);
        require!(novel_id < NUM_NOVELS, ArchiveError::InvalidNovelId);

        let pull_price = ctx.accounts.archive_state.pull_price;
        let profile = &mut ctx.accounts.collector_profile;
        if profile.owner == Pubkey::default() {
            init_profile(profile, ctx.accounts.user.key(), ctx.bumps.collector_profile);
        }
        require!(
            profile.owner == ctx.accounts.user.key(),
            ArchiveError::Unauthorized
        );

        if use_ticket {
            require!(profile.free_tickets > 0, ArchiveError::NoFreeTickets);
            profile.free_tickets -= 1;
        } else {
            system_program::transfer(
                CpiContext::new(
                    ctx.accounts.system_program.to_account_info(),
                    SolTransfer {
                        from: ctx.accounts.user.to_account_info(),
                        to: ctx.accounts.treasury.to_account_info(),
                    },
                ),
                pull_price,
            )?;
        }

        let clock = Clock::get()?;
        let archive_pulls = ctx.accounts.archive_state.total_pulls;
        let outcome = resolve_single_pull(
            profile,
            novel_id,
            clock.slot,
            clock.unix_timestamp,
            archive_pulls,
            ctx.accounts.user.key(),
            0,
        )?;

        profile.last_batch_count = 1;
        profile.last_batch_cards = [outcome.card_id, u16::MAX, u16::MAX, u16::MAX, u16::MAX];
        profile.last_batch_rarities = [outcome.rarity, 0, 0, 0, 0];
        profile.last_batch_dups = if outcome.is_duplicate { 1 } else { 0 };
        profile.last_batch_shards = outcome.shards_earned;

        let archive_bump = ctx.accounts.archive_state.bump;
        {
            let archive = &mut ctx.accounts.archive_state;
            archive.total_pulls = archive
                .total_pulls
                .checked_add(1)
                .ok_or(ArchiveError::MathOverflow)?;
        }

        let seeds: &[&[u8]] = &[b"archive", &[archive_bump]];
        token::mint_to(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                MintTo {
                    mint: ctx.accounts.shard_mint.to_account_info(),
                    to: ctx.accounts.user_shard_account.to_account_info(),
                    authority: ctx.accounts.archive_state.to_account_info(),
                },
                &[seeds],
            ),
            outcome.shards_earned,
        )?;

        emit!(PullEvent {
            user: ctx.accounts.user.key(),
            novel_id,
            card_id: outcome.card_id,
            rarity: outcome.rarity,
            is_duplicate: outcome.is_duplicate,
            shards_earned: outcome.shards_earned,
            pity_after: profile.pity_counter,
        });

        msg!(
            "Pull: novel={} card={} rarity={} dup={} shards={} pity={} tickets={}",
            novel_id,
            outcome.card_id,
            outcome.rarity,
            outcome.is_duplicate,
            outcome.shards_earned,
            profile.pity_counter,
            profile.free_tickets
        );
        Ok(())
    }

    /// Мульти-извлечение ×5 со скидкой 10% (4.5 × pull_price = 0.09 SOL) — гарантирует минимум 1 SSR!
    pub fn pull_five(ctx: Context<PullCharacter>, novel_id: u8) -> Result<()> {
        require!(!ctx.accounts.archive_state.paused, ArchiveError::ArchivePaused);
        require!(novel_id < NUM_NOVELS, ArchiveError::InvalidNovelId);

        let discounted_price = ctx
            .accounts
            .archive_state
            .pull_price
            .checked_mul(9)
            .and_then(|v| v.checked_div(2))
            .ok_or(ArchiveError::MathOverflow)?;

        system_program::transfer(
            CpiContext::new(
                ctx.accounts.system_program.to_account_info(),
                SolTransfer {
                    from: ctx.accounts.user.to_account_info(),
                    to: ctx.accounts.treasury.to_account_info(),
                },
            ),
            discounted_price,
        )?;

        let profile = &mut ctx.accounts.collector_profile;
        if profile.owner == Pubkey::default() {
            init_profile(profile, ctx.accounts.user.key(), ctx.bumps.collector_profile);
        }
        require!(
            profile.owner == ctx.accounts.user.key(),
            ArchiveError::Unauthorized
        );

        let clock = Clock::get()?;
        let base_pulls = ctx.accounts.archive_state.total_pulls;

        let mut cards = [u16::MAX; 5];
        let mut rarities = [0u8; 5];
        let mut dup_mask: u8 = 0;
        let mut total_shards: u64 = 0;

        for i in 0..5u8 {
            let outcome = resolve_single_pull(
                profile,
                novel_id,
                clock.slot,
                clock.unix_timestamp,
                base_pulls + (i as u64),
                ctx.accounts.user.key(),
                i,
            )?;
            cards[i as usize] = outcome.card_id;
            rarities[i as usize] = outcome.rarity;
            if outcome.is_duplicate {
                dup_mask |= 1u8 << i;
            }
            total_shards = total_shards
                .checked_add(outcome.shards_earned)
                .ok_or(ArchiveError::MathOverflow)?;
        }

        profile.last_batch_count = 5;
        profile.last_batch_cards = cards;
        profile.last_batch_rarities = rarities;
        profile.last_batch_dups = dup_mask;
        profile.last_batch_shards = total_shards;

        let archive_bump = ctx.accounts.archive_state.bump;
        {
            let archive = &mut ctx.accounts.archive_state;
            archive.total_pulls = archive
                .total_pulls
                .checked_add(5)
                .ok_or(ArchiveError::MathOverflow)?;
        }

        let seeds: &[&[u8]] = &[b"archive", &[archive_bump]];
        token::mint_to(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                MintTo {
                    mint: ctx.accounts.shard_mint.to_account_info(),
                    to: ctx.accounts.user_shard_account.to_account_info(),
                    authority: ctx.accounts.archive_state.to_account_info(),
                },
                &[seeds],
            ),
            total_shards,
        )?;

        msg!(
            "Pull x5: novel={} shards={} pity={} tickets={}",
            novel_id,
            total_shards,
            profile.pity_counter,
            profile.free_tickets
        );
        Ok(())
    }

    /// Крафт любого выбранного героя за сжигание SPL-токенов SHARD (Token Program CPI burn).
    pub fn craft_character(
        ctx: Context<CraftCharacter>,
        novel_id: u8,
        slot_index: u8,
    ) -> Result<()> {
        require!(!ctx.accounts.archive_state.paused, ArchiveError::ArchivePaused);
        require!(novel_id < NUM_NOVELS, ArchiveError::InvalidNovelId);

        let (offset, total_cnt, r_cnt, sr_cnt) = NOVEL_RANGES[novel_id as usize];
        require!(slot_index < total_cnt, ArchiveError::InvalidCardSlot);

        let card_id: u16 = offset
            .checked_add(slot_index as u16)
            .ok_or(ArchiveError::MathOverflow)?;
        require!(card_id < TOTAL_CARDS, ArchiveError::InvalidCardSlot);

        let profile = &mut ctx.accounts.collector_profile;
        if profile.owner == Pubkey::default() {
            init_profile(profile, ctx.accounts.user.key(), ctx.bumps.collector_profile);
        }
        require!(
            profile.owner == ctx.accounts.user.key(),
            ArchiveError::Unauthorized
        );

        let byte_idx = (card_id / 8) as usize;
        let bit_mask: u8 = 1u8 << ((card_id % 8) as u8);
        require!(
            (profile.unlocked_bitmap[byte_idx] & bit_mask) == 0,
            ArchiveError::CardAlreadyOwned
        );

        let (rarity, cost) = if slot_index < r_cnt {
            (1u8, CRAFT_COST_R)
        } else if slot_index < r_cnt + sr_cnt {
            (2u8, CRAFT_COST_SR)
        } else {
            (3u8, CRAFT_COST_SSR)
        };

        token::burn(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Burn {
                    mint: ctx.accounts.shard_mint.to_account_info(),
                    from: ctx.accounts.user_shard_account.to_account_info(),
                    authority: ctx.accounts.user.to_account_info(),
                },
            ),
            cost,
        )?;

        profile.unlocked_bitmap[byte_idx] |= bit_mask;
        profile.crafted_count = profile
            .crafted_count
            .checked_add(1)
            .ok_or(ArchiveError::MathOverflow)?;
        profile.last_card_id = card_id;
        profile.last_rarity = rarity;
        profile.last_was_duplicate = false;
        profile.last_shards_earned = 0;
        profile.last_batch_count = 1;
        profile.last_batch_cards = [card_id, u16::MAX, u16::MAX, u16::MAX, u16::MAX];
        profile.last_batch_rarities = [rarity, 0, 0, 0, 0];
        profile.last_batch_dups = 0;
        profile.last_batch_shards = 0;

        let archive = &mut ctx.accounts.archive_state;
        archive.total_crafts = archive
            .total_crafts
            .checked_add(1)
            .ok_or(ArchiveError::MathOverflow)?;

        emit!(CraftEvent {
            user: ctx.accounts.user.key(),
            novel_id,
            card_id,
            shards_burned: cost,
        });

        msg!("Craft: card={} burned={} SHARD", card_id, cost);
        Ok(())
    }

    /// Предложить свою новеллу в архив: создаёт NovelProposal PDA и кладёт возвратный депозит SOL в escrow PDA.
    pub fn propose_novel(
        ctx: Context<ProposeNovel>,
        title: String,
        genre: String,
        chapters: u32,
        pitch: String,
    ) -> Result<()> {
        require!(!ctx.accounts.archive_state.paused, ArchiveError::ArchivePaused);
        require!(
            !title.trim().is_empty() && title.len() <= MAX_TITLE_LEN,
            ArchiveError::InvalidProposalField
        );
        require!(
            !genre.trim().is_empty() && genre.len() <= MAX_GENRE_LEN,
            ArchiveError::InvalidProposalField
        );
        require!(
            !pitch.trim().is_empty() && pitch.len() <= MAX_PITCH_LEN,
            ArchiveError::InvalidProposalField
        );
        require!(chapters > 0, ArchiveError::ZeroAmount);

        let deposit = ctx.accounts.archive_state.proposal_deposit;
        let proposal_id = ctx.accounts.archive_state.proposal_count;

        system_program::transfer(
            CpiContext::new(
                ctx.accounts.system_program.to_account_info(),
                SolTransfer {
                    from: ctx.accounts.proposer.to_account_info(),
                    to: ctx.accounts.proposal_escrow.to_account_info(),
                },
            ),
            deposit,
        )?;

        let proposal = &mut ctx.accounts.proposal;
        proposal.id = proposal_id;
        proposal.proposer = ctx.accounts.proposer.key();
        proposal.title = title;
        proposal.genre = genre;
        proposal.chapters = chapters;
        proposal.pitch = pitch;
        proposal.deposit = deposit;
        proposal.votes = 1;
        proposal.status = PROPOSAL_PENDING;
        proposal.created_at = Clock::get()?.unix_timestamp;
        proposal.bump = ctx.bumps.proposal;
        proposal.escrow_bump = ctx.bumps.proposal_escrow;

        let archive = &mut ctx.accounts.archive_state;
        archive.proposal_count = archive
            .proposal_count
            .checked_add(1)
            .ok_or(ArchiveError::MathOverflow)?;

        msg!("Proposal #{} created: {}", proposal.id, proposal.title);
        Ok(())
    }

    /// Голосование за предложенную новеллу: создаёт VoteReceipt PDA (1 кошелёк = 1 голос) и начисляет SHARD.
    pub fn vote_proposal(ctx: Context<VoteProposal>, _proposal_id: u64) -> Result<()> {
        require!(!ctx.accounts.archive_state.paused, ArchiveError::ArchivePaused);
        require!(
            ctx.accounts.proposal.status == PROPOSAL_PENDING,
            ArchiveError::ProposalNotPending
        );

        let proposal = &mut ctx.accounts.proposal;
        proposal.votes = proposal
            .votes
            .checked_add(1)
            .ok_or(ArchiveError::MathOverflow)?;

        let receipt = &mut ctx.accounts.vote_receipt;
        receipt.proposal = proposal.key();
        receipt.voter = ctx.accounts.voter.key();
        receipt.voted_at = Clock::get()?.unix_timestamp;
        receipt.bump = ctx.bumps.vote_receipt;

        let profile = &mut ctx.accounts.collector_profile;
        if profile.owner == Pubkey::default() {
            init_profile(profile, ctx.accounts.voter.key(), ctx.bumps.collector_profile);
        }
        profile.votes_cast = profile
            .votes_cast
            .checked_add(1)
            .ok_or(ArchiveError::MathOverflow)?;

        let seeds: &[&[u8]] = &[b"archive", &[ctx.accounts.archive_state.bump]];
        token::mint_to(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                MintTo {
                    mint: ctx.accounts.shard_mint.to_account_info(),
                    to: ctx.accounts.voter_shard_account.to_account_info(),
                    authority: ctx.accounts.archive_state.to_account_info(),
                },
                &[seeds],
            ),
            SHARDS_VOTE_REWARD,
        )?;

        msg!(
            "Voted for proposal #{}: total votes={}",
            proposal.id,
            proposal.votes
        );
        Ok(())
    }

    /// Куратор (админ) одобряет или отклоняет предложенную новеллу.
    pub fn resolve_proposal(
        ctx: Context<ResolveProposal>,
        proposal_id: u64,
        approve: bool,
    ) -> Result<()> {
        let proposal = &mut ctx.accounts.proposal;
        require!(
            proposal.status == PROPOSAL_PENDING,
            ArchiveError::ProposalNotPending
        );

        if approve {
            proposal.status = PROPOSAL_APPROVED;
            let deposit = proposal.deposit;
            let id_bytes = proposal_id.to_le_bytes();
            let escrow_seeds: &[&[u8]] = &[
                b"proposal_escrow",
                id_bytes.as_ref(),
                &[proposal.escrow_bump],
            ];
            system_program::transfer(
                CpiContext::new_with_signer(
                    ctx.accounts.system_program.to_account_info(),
                    SolTransfer {
                        from: ctx.accounts.proposal_escrow.to_account_info(),
                        to: ctx.accounts.treasury.to_account_info(),
                    },
                    &[escrow_seeds],
                ),
                deposit,
            )?;
            msg!("Proposal #{} approved", proposal_id);
        } else {
            proposal.status = PROPOSAL_REJECTED;
            msg!("Proposal #{} rejected (eligible for refund)", proposal_id);
        }
        Ok(())
    }

    /// Возврат залога SOL автору, если его заявка на новеллу была отклонена (подпись escrow PDA).
    pub fn refund_proposal(ctx: Context<RefundProposal>, proposal_id: u64) -> Result<()> {
        let proposal = &mut ctx.accounts.proposal;
        require!(
            proposal.status == PROPOSAL_REJECTED,
            ArchiveError::ProposalNotRefundable
        );
        require!(
            proposal.proposer == ctx.accounts.proposer.key(),
            ArchiveError::Unauthorized
        );

        let deposit = proposal.deposit;
        proposal.status = PROPOSAL_REFUNDED;

        let id_bytes = proposal_id.to_le_bytes();
        let escrow_seeds: &[&[u8]] = &[
            b"proposal_escrow",
            id_bytes.as_ref(),
            &[proposal.escrow_bump],
        ];
        system_program::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.system_program.to_account_info(),
                SolTransfer {
                    from: ctx.accounts.proposal_escrow.to_account_info(),
                    to: ctx.accounts.proposer.to_account_info(),
                },
                &[escrow_seeds],
            ),
            deposit,
        )?;

        msg!("Proposal #{} refunded {} lamports", proposal_id, deposit);
        Ok(())
    }

    /// Вывод накопленных SOL из PDA-казны админом (подпись treasury PDA).
    pub fn withdraw_treasury(ctx: Context<WithdrawTreasury>, amount: u64) -> Result<()> {
        require!(amount > 0, ArchiveError::ZeroAmount);
        let balance = ctx.accounts.treasury.lamports();
        require!(balance >= amount, ArchiveError::InsufficientTreasury);
        let remaining = balance - amount;
        let min_rent = Rent::get()?.minimum_balance(0);
        require!(
            remaining == 0 || remaining >= min_rent,
            ArchiveError::InsufficientTreasury
        );

        let treasury_seeds: &[&[u8]] = &[b"treasury", &[ctx.accounts.archive_state.treasury_bump]];
        system_program::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.system_program.to_account_info(),
                SolTransfer {
                    from: ctx.accounts.treasury.to_account_info(),
                    to: ctx.accounts.admin.to_account_info(),
                },
                &[treasury_seeds],
            ),
            amount,
        )?;

        msg!("Treasury withdraw: {} lamports", amount);
        Ok(())
    }

    /// Награда за победу в «Арене Архива» (3x3 бой против босса):
    /// boss_tier 0 = +15 SHARD, 1 = +25 SHARD, 2 = +40 SHARD (кулдаун 60 сек, запись в ArenaRecord PDA).
    pub fn claim_arena_reward(ctx: Context<ClaimArenaReward>, boss_tier: u8) -> Result<()> {
        require!(!ctx.accounts.archive_state.paused, ArchiveError::ArchivePaused);
        require!(boss_tier <= 2, ArchiveError::InvalidBossTier);

        let now = Clock::get()?.unix_timestamp;
        let rec = &mut ctx.accounts.arena_record;
        if rec.owner == Pubkey::default() {
            rec.owner = ctx.accounts.user.key();
            rec.bump = ctx.bumps.arena_record;
        } else {
            require!(rec.owner == ctx.accounts.user.key(), ArchiveError::Unauthorized);
            require!(
                now >= rec.last_claim_ts + ARENA_COOLDOWN_SECS,
                ArchiveError::ArenaCooldownActive
            );
        }

        let reward: u64 = match boss_tier {
            0 => 15,
            1 => 25,
            _ => 40,
        };

        rec.wins = rec.wins.saturating_add(1);
        rec.total_shards_won = rec.total_shards_won.saturating_add(reward);
        rec.last_boss_tier = boss_tier;
        rec.last_claim_ts = now;

        let seeds: &[&[u8]] = &[b"archive", &[ctx.accounts.archive_state.bump]];
        token::mint_to(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                MintTo {
                    mint: ctx.accounts.shard_mint.to_account_info(),
                    to: ctx.accounts.user_shard_account.to_account_info(),
                    authority: ctx.accounts.archive_state.to_account_info(),
                },
                &[seeds],
            ),
            reward,
        )?;

        msg!(
            "Arena victory claimed: tier={} wins={} +{} SHARD",
            boss_tier,
            rec.wins,
            reward
        );
        Ok(())
    }
}

// ───────────────────────────── Helpers ─────────────────────────────

struct SinglePullOutcome {
    card_id: u16,
    rarity: u8, // 0 = Miss (Empty Shard), 1 = R, 2 = SR, 3 = SSR
    is_duplicate: bool,
    shards_earned: u64,
}

fn init_profile(profile: &mut Account<CollectorProfile>, owner: Pubkey, bump: u8) {
    profile.owner = owner;
    profile.last_card_id = u16::MAX;
    profile.last_batch_cards = [u16::MAX; 5];
    profile.bump = bump;
}

fn resolve_single_pull(
    profile: &mut Account<CollectorProfile>,
    novel_id: u8,
    slot: u64,
    timestamp: i64,
    archive_pulls: u64,
    user: Pubkey,
    nonce: u8,
) -> Result<SinglePullOutcome> {
    let (offset, total_cnt, r_cnt, sr_cnt) = NOVEL_RANGES[novel_id as usize];
    let ssr_cnt = total_cnt
        .checked_sub(r_cnt)
        .and_then(|v| v.checked_sub(sr_cnt))
        .ok_or(ArchiveError::MathOverflow)?;

    let h1 = mix_entropy(
        slot.wrapping_add((nonce as u64) * 37),
        timestamp,
        archive_pulls,
        profile.total_pulls,
        novel_id,
        user,
        0xA5A5_1337_DEAD_BEEF ^ ((nonce as u64) << 40),
    );
    let h2 = mix_entropy(
        slot.wrapping_add(17 + (nonce as u64) * 53),
        timestamp,
        archive_pulls.wrapping_add(31),
        profile.total_pulls.wrapping_add(7),
        novel_id,
        user,
        0xCAFE_BABE_9E37_79B9 ^ ((nonce as u64) << 24),
    );

    // On-chain rates (when pity < 4):
    // 0..19   (20%) -> Miss / Empty Mirror Shard (+15 SHARD, pity +1, 3 misses -> +1 Free Ticket!)
    // 20..71  (52%) -> R
    // 72..89  (18%) -> SR
    // 90..99  (10%) -> SSR
    // When pity >= 4 -> 100% Guaranteed SSR!
    let (rarity, maybe_slot): (u8, Option<u8>) = if profile.pity_counter >= PITY_THRESHOLD {
        let pick = (h2 % (ssr_cnt as u64)) as u8;
        (3, Some(r_cnt + sr_cnt + pick))
    } else {
        let roll = h1 % 100;
        if roll < 20 {
            (0, None)
        } else if roll < 72 {
            let pick = (h2 % (r_cnt as u64)) as u8;
            (1, Some(pick))
        } else if roll < 90 {
            let pick = (h2 % (sr_cnt as u64)) as u8;
            (2, Some(r_cnt + pick))
        } else {
            let pick = (h2 % (ssr_cnt as u64)) as u8;
            (3, Some(r_cnt + sr_cnt + pick))
        }
    };

    let (card_id, is_duplicate, shards_earned) = if let Some(slot_index) = maybe_slot {
        let cid: u16 = offset
            .checked_add(slot_index as u16)
            .ok_or(ArchiveError::MathOverflow)?;
        require!(cid < TOTAL_CARDS, ArchiveError::InvalidCardSlot);
        let byte_idx = (cid / 8) as usize;
        let bit_mask: u8 = 1u8 << ((cid % 8) as u8);
        let dup = (profile.unlocked_bitmap[byte_idx] & bit_mask) != 0;
        if dup {
            (cid, true, SHARDS_DUPLICATE_PULL)
        } else {
            profile.unlocked_bitmap[byte_idx] |= bit_mask;
            (cid, false, SHARDS_NEW_PULL)
        }
    } else {
        // Empty Mirror Shard (Miss!)
        profile.total_misses = profile.total_misses.saturating_add(1);
        profile.miss_streak = profile.miss_streak.saturating_add(1);
        if profile.miss_streak >= MISSES_PER_FREE_TICKET {
            profile.miss_streak = 0;
            profile.free_tickets = profile.free_tickets.saturating_add(1);
        }
        (u16::MAX, false, SHARDS_MISS_PULL)
    };

    if rarity == 3 {
        profile.pity_counter = 0;
    } else {
        profile.pity_counter = profile.pity_counter.saturating_add(1);
    }

    profile.total_pulls = profile
        .total_pulls
        .checked_add(1)
        .ok_or(ArchiveError::MathOverflow)?;
    profile.last_card_id = card_id;
    profile.last_rarity = rarity;
    profile.last_was_duplicate = is_duplicate;
    profile.last_shards_earned = shards_earned;

    Ok(SinglePullOutcome {
        card_id,
        rarity,
        is_duplicate,
        shards_earned,
    })
}

fn mix_entropy(
    slot: u64,
    timestamp: i64,
    archive_pulls: u64,
    user_pulls: u32,
    novel_id: u8,
    user: Pubkey,
    salt: u64,
) -> u64 {
    let kb = user.to_bytes();
    let k1 = u64::from_le_bytes([kb[0], kb[1], kb[2], kb[3], kb[4], kb[5], kb[6], kb[7]]);
    let k2 = u64::from_le_bytes([
        kb[24], kb[25], kb[26], kb[27], kb[28], kb[29], kb[30], kb[31],
    ]);
    let mut x = slot
        ^ (timestamp as u64).rotate_left(13)
        ^ archive_pulls.wrapping_mul(0x9E37_79B9_7F4A_7C15)
        ^ (user_pulls as u64).rotate_left(7)
        ^ ((novel_id as u64) << 3)
        ^ k1
        ^ k2.rotate_right(19)
        ^ salt;
    x = (x ^ (x >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    x = (x ^ (x >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    x ^ (x >> 31)
}

// ───────────────────────────── Accounts ─────────────────────────────

#[derive(Accounts)]
pub struct InitializeArchive<'info> {
    #[account(
        init,
        payer = admin,
        space = ArchiveState::LEN,
        seeds = [b"archive"],
        bump,
    )]
    pub archive_state: Account<'info, ArchiveState>,

    #[account(
        init,
        payer = admin,
        mint::decimals = 0,
        mint::authority = archive_state,
        seeds = [b"shard_mint"],
        bump,
    )]
    pub shard_mint: Account<'info, Mint>,

    /// CHECK: System-owned PDA holding SOL revenue from pulls & approved proposals.
    #[account(seeds = [b"treasury"], bump)]
    pub treasury: SystemAccount<'info>,

    #[account(mut)]
    pub admin: Signer<'info>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
    pub rent: Sysvar<'info, Rent>,
}

#[derive(Accounts)]
pub struct AdminOnly<'info> {
    #[account(
        mut,
        seeds = [b"archive"],
        bump = archive_state.bump,
        has_one = admin @ ArchiveError::Unauthorized,
    )]
    pub archive_state: Account<'info, ArchiveState>,
    pub admin: Signer<'info>,
}

#[derive(Accounts)]
pub struct ClaimDaily<'info> {
    #[account(
        seeds = [b"archive"],
        bump = archive_state.bump,
    )]
    pub archive_state: Account<'info, ArchiveState>,

    #[account(
        mut,
        address = archive_state.shard_mint,
    )]
    pub shard_mint: Account<'info, Mint>,

    #[account(
        init_if_needed,
        payer = user,
        space = CollectorProfile::LEN,
        seeds = [b"collector_v3", user.key().as_ref()],
        bump,
    )]
    pub collector_profile: Account<'info, CollectorProfile>,

    #[account(
        init_if_needed,
        payer = user,
        associated_token::mint = shard_mint,
        associated_token::authority = user,
    )]
    pub user_shard_account: Account<'info, TokenAccount>,

    #[account(mut)]
    pub user: Signer<'info>,

    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct PullCharacter<'info> {
    #[account(
        mut,
        seeds = [b"archive"],
        bump = archive_state.bump,
    )]
    pub archive_state: Account<'info, ArchiveState>,

    #[account(
        mut,
        seeds = [b"treasury"],
        bump = archive_state.treasury_bump,
    )]
    pub treasury: SystemAccount<'info>,

    #[account(
        mut,
        address = archive_state.shard_mint,
    )]
    pub shard_mint: Account<'info, Mint>,

    #[account(
        init_if_needed,
        payer = user,
        space = CollectorProfile::LEN,
        seeds = [b"collector_v3", user.key().as_ref()],
        bump,
    )]
    pub collector_profile: Account<'info, CollectorProfile>,

    #[account(
        init_if_needed,
        payer = user,
        associated_token::mint = shard_mint,
        associated_token::authority = user,
    )]
    pub user_shard_account: Account<'info, TokenAccount>,

    #[account(mut)]
    pub user: Signer<'info>,

    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct CraftCharacter<'info> {
    #[account(
        mut,
        seeds = [b"archive"],
        bump = archive_state.bump,
    )]
    pub archive_state: Account<'info, ArchiveState>,

    #[account(
        mut,
        address = archive_state.shard_mint,
    )]
    pub shard_mint: Account<'info, Mint>,

    #[account(
        init_if_needed,
        payer = user,
        space = CollectorProfile::LEN,
        seeds = [b"collector_v3", user.key().as_ref()],
        bump,
    )]
    pub collector_profile: Account<'info, CollectorProfile>,

    #[account(
        mut,
        associated_token::mint = shard_mint,
        associated_token::authority = user,
    )]
    pub user_shard_account: Account<'info, TokenAccount>,

    #[account(mut)]
    pub user: Signer<'info>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ProposeNovel<'info> {
    #[account(
        mut,
        seeds = [b"archive"],
        bump = archive_state.bump,
    )]
    pub archive_state: Account<'info, ArchiveState>,

    #[account(
        init,
        payer = proposer,
        space = NovelProposal::LEN,
        seeds = [b"proposal", archive_state.proposal_count.to_le_bytes().as_ref()],
        bump,
    )]
    pub proposal: Account<'info, NovelProposal>,

    #[account(
        mut,
        seeds = [b"proposal_escrow", archive_state.proposal_count.to_le_bytes().as_ref()],
        bump,
    )]
    pub proposal_escrow: SystemAccount<'info>,

    #[account(mut)]
    pub proposer: Signer<'info>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(proposal_id: u64)]
pub struct VoteProposal<'info> {
    #[account(
        seeds = [b"archive"],
        bump = archive_state.bump,
    )]
    pub archive_state: Account<'info, ArchiveState>,

    #[account(
        mut,
        address = archive_state.shard_mint,
    )]
    pub shard_mint: Account<'info, Mint>,

    #[account(
        mut,
        seeds = [b"proposal", proposal_id.to_le_bytes().as_ref()],
        bump = proposal.bump,
    )]
    pub proposal: Account<'info, NovelProposal>,

    #[account(
        init,
        payer = voter,
        space = VoteReceipt::LEN,
        seeds = [b"vote", proposal.key().as_ref(), voter.key().as_ref()],
        bump,
    )]
    pub vote_receipt: Account<'info, VoteReceipt>,

    #[account(
        init_if_needed,
        payer = voter,
        space = CollectorProfile::LEN,
        seeds = [b"collector_v3", voter.key().as_ref()],
        bump,
    )]
    pub collector_profile: Account<'info, CollectorProfile>,

    #[account(
        init_if_needed,
        payer = voter,
        associated_token::mint = shard_mint,
        associated_token::authority = voter,
    )]
    pub voter_shard_account: Account<'info, TokenAccount>,

    #[account(mut)]
    pub voter: Signer<'info>,

    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(proposal_id: u64)]
pub struct ResolveProposal<'info> {
    #[account(
        seeds = [b"archive"],
        bump = archive_state.bump,
        has_one = admin @ ArchiveError::Unauthorized,
    )]
    pub archive_state: Account<'info, ArchiveState>,

    #[account(
        mut,
        seeds = [b"proposal", proposal_id.to_le_bytes().as_ref()],
        bump = proposal.bump,
    )]
    pub proposal: Account<'info, NovelProposal>,

    #[account(
        mut,
        seeds = [b"proposal_escrow", proposal_id.to_le_bytes().as_ref()],
        bump = proposal.escrow_bump,
    )]
    pub proposal_escrow: SystemAccount<'info>,

    #[account(
        mut,
        seeds = [b"treasury"],
        bump = archive_state.treasury_bump,
    )]
    pub treasury: SystemAccount<'info>,

    pub admin: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(proposal_id: u64)]
pub struct RefundProposal<'info> {
    #[account(
        mut,
        seeds = [b"proposal", proposal_id.to_le_bytes().as_ref()],
        bump = proposal.bump,
    )]
    pub proposal: Account<'info, NovelProposal>,

    #[account(
        mut,
        seeds = [b"proposal_escrow", proposal_id.to_le_bytes().as_ref()],
        bump = proposal.escrow_bump,
    )]
    pub proposal_escrow: SystemAccount<'info>,

    #[account(mut)]
    pub proposer: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct WithdrawTreasury<'info> {
    #[account(
        seeds = [b"archive"],
        bump = archive_state.bump,
        has_one = admin @ ArchiveError::Unauthorized,
    )]
    pub archive_state: Account<'info, ArchiveState>,

    #[account(
        mut,
        seeds = [b"treasury"],
        bump = archive_state.treasury_bump,
    )]
    pub treasury: SystemAccount<'info>,

    #[account(mut)]
    pub admin: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ClaimArenaReward<'info> {
    #[account(
        seeds = [b"archive"],
        bump = archive_state.bump,
    )]
    pub archive_state: Account<'info, ArchiveState>,

    #[account(
        mut,
        address = archive_state.shard_mint,
    )]
    pub shard_mint: Account<'info, Mint>,

    #[account(
        init_if_needed,
        payer = user,
        space = ArenaRecord::LEN,
        seeds = [b"arena", user.key().as_ref()],
        bump,
    )]
    pub arena_record: Account<'info, ArenaRecord>,

    #[account(
        init_if_needed,
        payer = user,
        associated_token::mint = shard_mint,
        associated_token::authority = user,
    )]
    pub user_shard_account: Account<'info, TokenAccount>,

    #[account(mut)]
    pub user: Signer<'info>,

    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

// ───────────────────────────── State ─────────────────────────────

#[account]
#[derive(Default)]
pub struct ArchiveState {
    pub admin: Pubkey,
    pub shard_mint: Pubkey,
    pub pull_price: u64,
    pub proposal_deposit: u64,
    pub total_pulls: u64,
    pub total_crafts: u64,
    pub proposal_count: u64,
    pub paused: bool,
    pub bump: u8,
    pub treasury_bump: u8,
}

impl ArchiveState {
    pub const LEN: usize = 8 + 32 + 32 + 8 * 5 + 1 + 1 + 1;
}

#[account]
#[derive(Default)]
pub struct CollectorProfile {
    pub owner: Pubkey,
    pub unlocked_bitmap: [u8; 32], // 256-bit bitmap (supports up to 256 cards)
    pub total_pulls: u32,
    pub pity_counter: u8,
    pub last_card_id: u16,         // u16::MAX on miss / empty mirror shard
    pub last_rarity: u8,           // 0 = Miss, 1 = R, 2 = SR, 3 = SSR
    pub last_was_duplicate: bool,
    pub last_shards_earned: u64,
    pub crafted_count: u32,
    pub votes_cast: u32,
    // Perks & Limbus Mirror Mechanics
    pub free_tickets: u16,
    pub miss_streak: u8,           // 0..2; hitting 3 grants +1 free ticket & resets
    pub total_misses: u32,
    pub last_daily_ts: i64,
    pub daily_streak: u16,
    // Last x1 or x5 extraction batch result
    pub last_batch_count: u8,
    pub last_batch_cards: [u16; 5],
    pub last_batch_rarities: [u8; 5],
    pub last_batch_dups: u8,       // bit i = 1 if i-th pull in batch was duplicate
    pub last_batch_shards: u64,
    pub bump: u8,
}

impl CollectorProfile {
    pub const LEN: usize = 8
        + 32
        + 32
        + 4
        + 1
        + 2
        + 1
        + 1
        + 8
        + 4
        + 4
        + 2
        + 1
        + 4
        + 8
        + 2
        + 1
        + (2 * 5)
        + 5
        + 1
        + 8
        + 1;
}

#[account]
#[derive(Default)]
pub struct NovelProposal {
    pub id: u64,
    pub proposer: Pubkey,
    pub title: String,
    pub genre: String,
    pub chapters: u32,
    pub pitch: String,
    pub deposit: u64,
    pub votes: u32,
    pub status: u8,
    pub created_at: i64,
    pub bump: u8,
    pub escrow_bump: u8,
}

impl NovelProposal {
    pub const LEN: usize = 8
        + 8
        + 32
        + (4 + MAX_TITLE_LEN)
        + (4 + MAX_GENRE_LEN)
        + 4
        + (4 + MAX_PITCH_LEN)
        + 8
        + 4
        + 1
        + 8
        + 1
        + 1;
}

#[account]
#[derive(Default)]
pub struct VoteReceipt {
    pub proposal: Pubkey,
    pub voter: Pubkey,
    pub voted_at: i64,
    pub bump: u8,
}

impl VoteReceipt {
    pub const LEN: usize = 8 + 32 + 32 + 8 + 1;
}

#[account]
#[derive(Default)]
pub struct ArenaRecord {
    pub owner: Pubkey,
    pub wins: u32,
    pub total_shards_won: u64,
    pub last_boss_tier: u8,
    pub last_claim_ts: i64,
    pub bump: u8,
}

impl ArenaRecord {
    pub const LEN: usize = 8 + 32 + 4 + 8 + 1 + 8 + 1;
}

// ───────────────────────────── Events ─────────────────────────────

#[event]
pub struct PullEvent {
    pub user: Pubkey,
    pub novel_id: u8,
    pub card_id: u16,
    pub rarity: u8,
    pub is_duplicate: bool,
    pub shards_earned: u64,
    pub pity_after: u8,
}

#[event]
pub struct CraftEvent {
    pub user: Pubkey,
    pub novel_id: u8,
    pub card_id: u16,
    pub shards_burned: u64,
}

// ───────────────────────────── Errors ─────────────────────────────

#[error_code]
pub enum ArchiveError {
    #[msg("Amount must be greater than zero")]
    ZeroAmount,
    #[msg("Unauthorized")]
    Unauthorized,
    #[msg("Archive is paused")]
    ArchivePaused,
    #[msg("Invalid novel ID (must be 0..7)")]
    InvalidNovelId,
    #[msg("Invalid card slot for this novel")]
    InvalidCardSlot,
    #[msg("Character card is already unlocked")]
    CardAlreadyOwned,
    #[msg("Invalid proposal title, genre, or pitch")]
    InvalidProposalField,
    #[msg("Proposal is no longer pending")]
    ProposalNotPending,
    #[msg("Proposal is not eligible for refund")]
    ProposalNotRefundable,
    #[msg("Insufficient funds in archive treasury")]
    InsufficientTreasury,
    #[msg("No free extraction tickets available")]
    NoFreeTickets,
    #[msg("Daily bonus already claimed within the last 24 hours")]
    DailyAlreadyClaimed,
    #[msg("Invalid Arena boss tier (must be 0..2)")]
    InvalidBossTier,
    #[msg("Arena reward cooldown active (wait 60 seconds)")]
    ArenaCooldownActive,
    #[msg("Math overflow")]
    MathOverflow,
}
