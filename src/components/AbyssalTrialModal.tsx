import { memo } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Clock,
  Compass,
  Flame,
  Ghost,
  Lock,
  MapPin,
  Sparkles,
  Swords,
  Trophy,
  X,
  Zap,
} from 'lucide-react';
import type { AbyssRank, CharacterProfile, EchoId, HudSnapshot } from '../types/game';
import {
  computeEchoRelicBonuses,
  ECHO_DEFINITIONS,
  getZoneAt,
  WAYPOINT_DEFINITIONS,
} from '../game/combatMath';

export interface AbyssalTrialModalProps {
  mode: 'waypoints' | 'abyss';
  character: CharacterProfile;
  hud: HudSnapshot;
  onSwitchMode: (mode: 'waypoints' | 'abyss') => void;
  onTeleportWaypoint: (waypointId: string) => void;
  onSelectEcho: (echoId: EchoId) => void;
  onStartAbyssTrial: () => void;
  onAbandonAbyssTrial: () => void;
  onClose: () => void;
}

const ECHO_ORDER: EchoId[] = ['wolf', 'sentinel', 'golem', 'boss'];

const ECHO_DROP_SOURCES: Record<EchoId, string> = {
  wolf: 'Bawaan Awal & Drop Serigala Kristal / Frostfang Alpha',
  sentinel: 'Drop Penjaga Arkan & Tide Warden (Danau Cahaya)',
  golem: 'Drop Golem Reruntuhan & Aether Colossus (Mesa Kristal)',
  boss: 'Drop World Boss Aether Wyrm Ignis & Abyssal Overlord',
};

const ABYSS_WAVES = [
  {
    wave: 1,
    title: 'Gelombang 1: Garda Elit Terkorupsi',
    subtitle: 'Kawanan Elit Berafiks Elemen',
    accent: '#38bdf8',
    desc: 'Hadapi serbuan monster elit dengan afiks Frost-Aura, Berserker, Aether-Shielded, dan Blink-Stalker. Manfaatkan pergantian Resonator untuk memicu ledakan Reaksi Elemen!',
  },
  {
    wave: 2,
    title: 'Gelombang 2: Kembar Champion Regional',
    subtitle: 'Duo Mini-Boss Penjaga Biome',
    accent: '#c084fc',
    desc: 'Dua Champion Regional turun bersamaan ke arena. Fokuskan Parry cincin emas dan Forte Circuit untuk memecahkan bar Vibrasi putih mereka!',
  },
  {
    wave: 3,
    title: 'Gelombang 3: Abyssal Overlord & Aether Cataclysm',
    subtitle: 'Puncak Ujian Menara Abyss',
    accent: '#f43f5e',
    desc: 'Taklukkan sang Abyssal Overlord! Saat Aether Cataclysm aktif, segera hancurkan seluruh Obelisk Kristal sebelum hitung mundur meledak!',
  },
] as const;

const ABYSS_GRADES: { rank: AbyssRank; rule: string; reward: string; color: string; bg: string }[] = [
  {
    rank: 'SSS',
    rule: 'SSS <= 85d',
    reward: '+620G · +850XP',
    color: '#fde047',
    bg: 'bg-[#2c2107]/90 border-[#fde047]/65',
  },
  {
    rank: 'S',
    rule: 'S <= 120d',
    reward: '+460G · +640XP',
    color: '#fbbf24',
    bg: 'bg-[#241b09]/85 border-[#f59e0b]/50',
  },
  {
    rank: 'A',
    rule: 'A <= 155d',
    reward: '+340G · +480XP',
    color: '#c084fc',
    bg: 'bg-[#1f1235]/85 border-[#a855f7]/50',
  },
  {
    rank: 'B',
    rule: 'B <= 185d',
    reward: '+240G · +340XP',
    color: '#38bdf8',
    bg: 'bg-[#0d2238]/85 border-[#38bdf8]/45',
  },
];

function getRankStyle(rank?: AbyssRank | null): { text: string; border: string; bg: string } {
  switch (rank) {
    case 'SSS':
      return {
        text: 'text-[#fde047]',
        border: 'border-[#fde047]',
        bg: 'bg-gradient-to-br from-[#3a2807] via-[#1d1836] to-[#0d293d]',
      };
    case 'S':
      return {
        text: 'text-[#fbbf24]',
        border: 'border-[#f59e0b]/80',
        bg: 'bg-[#2b1f0a]',
      };
    case 'A':
      return {
        text: 'text-[#d8b4fe]',
        border: 'border-[#a855f7]/75',
        bg: 'bg-[#221238]',
      };
    case 'B':
      return {
        text: 'text-[#7dd3fc]',
        border: 'border-[#38bdf8]/70',
        bg: 'bg-[#0f243a]',
      };
    case 'C':
      return {
        text: 'text-[#cbd5e1]',
        border: 'border-white/30',
        bg: 'bg-[#131c2e]',
      };
    default:
      return {
        text: 'text-[#64748b]',
        border: 'border-white/15',
        bg: 'bg-[#09101f]',
      };
  }
}

export const AbyssalTrialModal = memo(function AbyssalTrialModal({
  mode,
  character,
  hud,
  onSwitchMode,
  onTeleportWaypoint,
  onSelectEcho,
  onStartAbyssTrial,
  onAbandonAbyssTrial,
  onClose,
}: AbyssalTrialModalProps) {
  const unlockedList = character.unlockedWaypoints ?? hud.unlockedWaypoints ?? ['wp_sanctuary'];
  const unlockedSet = new Set<string>(['wp_sanctuary', ...unlockedList, ...(hud.unlockedWaypoints ?? [])]);
  const unlockedCount = WAYPOINT_DEFINITIONS.filter((wp) => wp.defaultUnlocked || unlockedSet.has(wp.id)).length;

  const equippedEchoId: EchoId = character.equippedEchoId ?? hud.equippedEchoId ?? 'wolf';
  const echoRelics = character.echoRelics ?? { wolf: 1 };

  const trialActive = Boolean(hud.abyssTrial?.active);
  const teleportBlocked = hud.bossArenaLocked || trialActive;

  const bestRank = character.bestAbyssRank ?? null;
  const bestRankStyle = getRankStyle(bestRank);
  const totalClears = character.abyssClears ?? 0;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#040812]/78 backdrop-blur-[2px] p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'waypoints' ? 'Peta Dunia Aetheria & Echo Relic' : 'Abyssal Spire Trial'}
    >
      <div className="w-full max-w-4xl max-h-[90vh] bg-[#0a1222] border border-[#d4af72]/45 rounded-2xl shadow-[0_0_50px_rgba(0,0,0,0.75)] overflow-hidden flex flex-col">
        {/* Header with Wuthering-Waves-inspired dual-mode tab bar */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-white/10 bg-gradient-to-r from-[#0d172c] via-[#101c36] to-[#17112b] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                mode === 'waypoints'
                  ? 'bg-[#0e243d] border-[#38bdf8]/60 text-[#38bdf8]'
                  : 'bg-[#231138] border-[#c084fc]/65 text-[#d8b4fe]'
              }`}
            >
              {mode === 'waypoints' ? <Compass className="w-5 h-5" /> : <Flame className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <h2 className="font-display font-bold text-base sm:text-lg text-white truncate">
                {mode === 'waypoints'
                  ? 'Peta Dunia Aetheria & Echo Relic'
                  : 'Abyssal Spire Trial · Ujian Menara Abyss'}
              </h2>
              <p className="text-[11px] sm:text-xs text-[#9fb2cc] truncate">
                {mode === 'waypoints'
                  ? 'Fast-Travel antar 6 Kristal Waypoint Biome & pasang Echo Summon [Q]'
                  : 'Tantangan 3 Gelombang Berwaktu & Boss Rush berhadiah Emas, EXP & Peringkat SSS'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 ml-auto">
            <div className="inline-flex rounded-xl bg-[#070c18] p-1 border border-white/10">
              <button
                type="button"
                onClick={() => onSwitchMode('waypoints')}
                className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-display font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  mode === 'waypoints'
                    ? 'bg-[#162c4e] text-[#7dd3fc] border border-[#38bdf8]/50 shadow-sm'
                    : 'text-[#94a3b8] hover:text-white'
                }`}
              >
                <Compass className="w-3.5 h-3.5" />
                <span>Peta &amp; Echo</span>
              </button>
              <button
                type="button"
                onClick={() => onSwitchMode('abyss')}
                className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-display font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  mode === 'abyss'
                    ? 'bg-[#2a1442] text-[#e9d5ff] border border-[#c084fc]/55 shadow-sm'
                    : 'text-[#94a3b8] hover:text-white'
                }`}
              >
                <Swords className="w-3.5 h-3.5" />
                <span>Abyssal Trial</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup Jendela"
              className="w-9 h-9 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-[#cbd5e1] flex items-center justify-center cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        {mode === 'waypoints' ? (
          <div className="p-4 sm:p-6 overflow-y-auto anime-scroll space-y-6">
            {/* Teleport Lock Warning Banner */}
            {teleportBlocked ? (
              <div className="p-3 rounded-xl bg-[#3b0d19]/90 border border-[#f43f5e]/65 flex items-center gap-2.5 text-xs text-[#fecdd3]">
                <AlertTriangle className="w-4 h-4 text-[#fb7185] shrink-0" />
                <span>
                  {trialActive
                    ? 'Fast-Travel Waypoint dikunci selama Ujian Abyssal sedang berlangsung! Selesaikan atau keluar dari ujian terlebih dahulu.'
                    : 'Fast-Travel Waypoint dikunci saat berada dalam pertarungan Arena Boss!'}
                </span>
              </div>
            ) : null}

            {/* SECTION 1: 6 Biome Crystal Waypoints Grid */}
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-[#38bdf8]" />
                  <h3 className="font-display font-bold text-sm sm:text-base text-[#e8c584]">
                    Jaringan Kristal Waypoint Biome (Radius Dunia 260m)
                  </h3>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <span className="px-2.5 py-1 rounded-md bg-[#0f2238] border border-[#38bdf8]/35 font-mono-num text-[#7dd3fc]">
                    Terbuka: {unlockedCount} / {WAYPOINT_DEFINITIONS.length}
                  </span>
                  <span className="hidden sm:inline-block px-2.5 py-1 rounded-md bg-[#09101f] border border-white/10 font-mono-num text-[#9fb2cc]">
                    Posisi: ({Math.round(hud.playerX)}, {Math.round(hud.playerZ)})
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {WAYPOINT_DEFINITIONS.map((wp) => {
                  const isUnlocked = Boolean(wp.defaultUnlocked) || unlockedSet.has(wp.id);
                  const zoneInfo = getZoneAt(wp.x, wp.z);
                  const dist = Math.round(Math.hypot(wp.x - hud.playerX, wp.z - hud.playerZ));
                  const canTeleport = isUnlocked && !teleportBlocked;

                  return (
                    <div
                      key={wp.id}
                      className={`rounded-xl p-3.5 border flex flex-col justify-between gap-3 transition-all ${
                        isUnlocked
                          ? 'bg-[#0f1b31] border-white/15 hover:border-[#38bdf8]/55'
                          : 'bg-[#09101e]/85 border-white/8 opacity-80'
                      }`}
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-3 h-3 rotate-45 rounded-[2px] shrink-0 border border-white/40"
                              style={{
                                backgroundColor: isUnlocked ? wp.accentColor : '#475569',
                                boxShadow: isUnlocked ? `0 0 10px ${wp.accentColor}` : 'none',
                              }}
                            />
                            <span className="font-display font-bold text-sm text-white truncate">
                              {wp.name}
                            </span>
                          </div>

                          {isUnlocked ? (
                            <span className="px-2 py-0.5 rounded-full bg-[#082f38] border border-[#22d3ee]/60 text-[10px] font-display font-extrabold text-[#67e8f9] tracking-wide shrink-0 shadow-[0_0_10px_rgba(34,211,238,0.25)]">
                              TERBUKA
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-[#1a2234] border border-white/15 text-[10px] font-display font-bold text-[#94a3b8] inline-flex items-center gap-1 shrink-0">
                              <Lock className="w-2.5 h-2.5" />
                              TERKUNCI
                            </span>
                          )}
                        </div>

                        <div className="flex items-center justify-between text-[11px] text-[#9fb2cc]">
                          <span
                            className="font-semibold truncate"
                            style={{ color: isUnlocked ? wp.accentColor : '#94a3b8' }}
                          >
                            {zoneInfo.danger}
                          </span>
                          <span className="font-mono-num text-[#cbd5e1] shrink-0">
                            ({wp.x}, {wp.z}) · {dist}m
                          </span>
                        </div>
                      </div>

                      {isUnlocked ? (
                        <button
                          type="button"
                          disabled={!canTeleport}
                          onClick={() => {
                            if (!canTeleport) return;
                            onTeleportWaypoint(wp.id);
                          }}
                          className={`w-full py-2 px-3 rounded-lg font-display font-bold text-xs inline-flex items-center justify-center gap-1.5 transition-colors ${
                            canTeleport
                              ? 'bg-[#173558] hover:bg-[#214a78] border border-[#38bdf8]/60 text-[#e0f2fe] cursor-pointer'
                              : 'bg-white/5 border border-white/10 text-[#64748b] cursor-not-allowed'
                          }`}
                        >
                          <Compass className="w-3.5 h-3.5 text-[#38bdf8]" />
                          {teleportBlocked ? 'Teleport Dikunci' : 'Teleportasi Instan'}
                        </button>
                      ) : (
                        <div className="py-1.5 px-2.5 rounded-lg bg-[#070c17] border border-white/8 text-[11px] text-[#94a3b8] text-center">
                          TERKUNCI — Kunjungi kristal di dunia untuk membuka
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            {/* SECTION 2: Echo Relic Collection & Loadout Switcher */}
            <section className="space-y-3 pt-2 border-t border-white/10">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Ghost className="w-4 h-4 text-[#c084fc]" />
                  <h3 className="font-display font-bold text-sm sm:text-base text-[#e8c584]">
                    Koleksi Echo Relic &amp; Loadout Pemanggilan [Q]
                  </h3>
                </div>
                <span className="text-xs text-[#9fb2cc]">
                  Kalahkan monster &amp; Boss untuk menaikkan Mastery hingga <strong className="text-[#fde047]">Lv.5 ★★★★★</strong>
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {ECHO_ORDER.map((echoId) => {
                  const def = ECHO_DEFINITIONS[echoId];
                  const rawUnlockedLevel = echoRelics[echoId] ?? (echoId === 'wolf' ? 1 : 0);
                  const isUnlocked = rawUnlockedLevel > 0;
                  const effectiveLevel = isUnlocked ? Math.max(1, Math.min(5, rawUnlockedLevel)) : 1;
                  const bonuses = computeEchoRelicBonuses(echoId, effectiveLevel);
                  const isEquipped = equippedEchoId === echoId && isUnlocked;
                  const stars = '★'.repeat(bonuses.level) + '☆'.repeat(Math.max(0, 5 - bonuses.level));

                  return (
                    <div
                      key={echoId}
                      className={`rounded-xl p-4 border flex flex-col justify-between gap-3 transition-all ${
                        isEquipped
                          ? 'bg-gradient-to-br from-[#142744] to-[#1a1636] border-[#fde047]/75 shadow-[0_0_18px_rgba(253,224,71,0.16)]'
                          : isUnlocked
                            ? 'bg-[#101c33] border-white/15 hover:border-[#c084fc]/50'
                            : 'bg-[#090f1d]/85 border-white/8 opacity-80'
                      }`}
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div
                              className="w-9 h-9 rounded-lg border flex items-center justify-center shrink-0"
                              style={{
                                backgroundColor: `${def.color}1f`,
                                borderColor: `${def.color}66`,
                              }}
                            >
                              <Ghost className="w-4 h-4" style={{ color: def.color }} />
                            </div>
                            <div className="min-w-0">
                              <div className="font-display font-bold text-sm text-white truncate">
                                {def.name}
                              </div>
                              <div className="text-[11px] text-[#9fb2cc] truncate">
                                {ECHO_DROP_SOURCES[echoId]}
                              </div>
                            </div>
                          </div>

                          {isUnlocked ? (
                            <span className="px-2 py-0.5 rounded-md bg-[#261d08] border border-[#fde047]/55 text-[11px] font-mono-num font-bold text-[#fde047] shrink-0">
                              Lv.{bonuses.level} {stars}
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-md bg-[#182032] border border-white/15 text-[10px] font-display font-bold text-[#94a3b8] inline-flex items-center gap-1 shrink-0">
                              <Lock className="w-2.5 h-2.5" />
                              TERKUNCI
                            </span>
                          )}
                        </div>

                        {/* Passive & Active Stats Box */}
                        <div className="grid grid-cols-2 gap-2 p-2.5 rounded-lg bg-[#08101e] border border-white/8 text-xs">
                          <div>
                            <div className="text-[10px] text-[#94a3b8]">Bonus Pasif Relic</div>
                            <div className="font-mono-num font-bold text-[#34d399]">
                              +{bonuses.passiveAtkPct}% ATK · +{Math.round(bonuses.passiveCritBonus * 100)}% Crit
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-[#94a3b8]">Skill Summon [Q]</div>
                            <div className="font-mono-num font-bold text-[#7dd3fc]">
                              {bonuses.damageMultiplier}x ATK · {bonuses.staggerDamage} Vibrasi
                            </div>
                          </div>
                          <div className="col-span-2 flex items-center justify-between text-[11px] text-[#9fb2cc] pt-1 border-t border-white/6">
                            <span>Radius Ledakan: {bonuses.radius}m</span>
                            <span className="font-mono-num">Cooldown: {bonuses.cooldown}d</span>
                          </div>
                        </div>
                      </div>

                      {isEquipped ? (
                        <div className="w-full py-2 px-3 rounded-lg bg-[#2a220b] border border-[#fde047]/70 text-[#fef08a] font-display font-bold text-xs inline-flex items-center justify-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#fde047]" />
                          Echo Terpasang [Q]
                        </div>
                      ) : isUnlocked ? (
                        <button
                          type="button"
                          onClick={() => onSelectEcho(echoId)}
                          className="w-full py-2 px-3 rounded-lg bg-[#d4af72] hover:bg-[#e5c489] text-[#0b1220] font-display font-bold text-xs inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          Pasang Echo
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled
                          className="w-full py-2 px-3 rounded-lg bg-white/5 border border-white/10 text-[#64748b] font-display font-bold text-xs cursor-not-allowed"
                        >
                          Belum Terbuka (Drop Monster/Boss)
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        ) : (
          /* MODE === 'abyss' — Abyssal Spire Trial */
          <div className="p-4 sm:p-6 overflow-y-auto anime-scroll space-y-5">
            {/* Top Summary Banner: Best Rank & Clears */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div
                className={`p-4 rounded-xl border ${bestRankStyle.bg} ${bestRankStyle.border} flex items-center gap-3.5`}
              >
                <div className="w-12 h-12 rounded-xl bg-black/35 border border-white/15 flex items-center justify-center shrink-0">
                  <Trophy className={`w-6 h-6 ${bestRankStyle.text}`} />
                </div>
                <div>
                  <div className="text-[11px] font-semibold text-[#cbd5e1]">PERINGKAT TERBAIK</div>
                  <div className={`font-display font-black text-2xl leading-tight ${bestRankStyle.text}`}>
                    {bestRank ? `RANK ${bestRank}` : 'BELUM ADA'}
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-[#101c33] border border-white/12 flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-xl bg-[#191233] border border-[#a855f7]/45 flex items-center justify-center shrink-0">
                  <Award className="w-6 h-6 text-[#c084fc]" />
                </div>
                <div>
                  <div className="text-[11px] font-semibold text-[#94a3b8]">TOTAL PENAKLUKAN</div>
                  <div className="font-mono-num font-extrabold text-2xl text-white">
                    {totalClears} <span className="text-xs font-normal text-[#9fb2cc]">Clear</span>
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-[#101c33] border border-white/12 flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-xl bg-[#0e2338] border border-[#38bdf8]/45 flex items-center justify-center shrink-0">
                  <Clock className="w-6 h-6 text-[#38bdf8]" />
                </div>
                <div>
                  <div className="text-[11px] font-semibold text-[#94a3b8]">BATAS WAKTU UJIAN</div>
                  <div className="font-mono-num font-extrabold text-xl text-[#7dd3fc]">
                    180 Detik <span className="text-xs font-normal text-[#9fb2cc]">· 3 Wave</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Active Trial Live Status Card */}
            {trialActive && hud.abyssTrial ? (
              <div className="p-4 rounded-xl bg-gradient-to-r from-[#2c103d] via-[#3b0f28] to-[#1e1236] border border-[#e879f9]/65 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-xs font-display font-extrabold text-[#f5d0fe] tracking-wide flex items-center gap-1.5">
                    <Zap className="w-4 h-4 text-[#fde047]" />
                    UJIAN ABYSSAL SEDANG BERLANGSUNG
                  </div>
                  <div className="text-xs text-[#e9d5ff] font-mono-num">
                    Gelombang {hud.abyssTrial.wave}/{hud.abyssTrial.totalWaves} · Sisa Waktu{' '}
                    {Math.ceil(hud.abyssTrial.remainingSeconds)}d · Musuh Tersisa:{' '}
                    {hud.abyssTrial.enemiesRemaining}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onAbandonAbyssTrial}
                  className="px-4 py-2 rounded-lg bg-[#e11d48] hover:bg-[#f43f5e] text-white font-display font-bold text-xs cursor-pointer"
                >
                  Keluar dari Ujian
                </button>
              </div>
            ) : null}

            {/* 3 Waves Overview */}
            <div className="space-y-2.5">
              <h3 className="font-display font-bold text-sm text-[#e8c584] flex items-center gap-1.5">
                <Swords className="w-4 h-4 text-[#c084fc]" />
                Struktur 3 Gelombang Abyssal Spire
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {ABYSS_WAVES.map((w) => (
                  <div
                    key={w.wave}
                    className="p-3.5 rounded-xl bg-[#0f1a30] border border-white/12 flex flex-col justify-between gap-2"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span
                          className="px-2 py-0.5 rounded text-[10px] font-mono-num font-bold border"
                          style={{
                            color: w.accent,
                            borderColor: `${w.accent}55`,
                            backgroundColor: `${w.accent}18`,
                          }}
                        >
                          WAVE {w.wave}/3
                        </span>
                        <span className="text-[10px] text-[#94a3b8] font-medium">{w.subtitle}</span>
                      </div>
                      <div className="font-display font-bold text-xs sm:text-sm text-white">
                        {w.title}
                      </div>
                      <p className="mt-1.5 text-[11px] text-[#9fb2cc] leading-relaxed">{w.desc}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Clear-Time Grading Thresholds */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display font-bold text-sm text-[#e8c584] flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-[#fde047]" />
                  Target Waktu &amp; Hadiah Peringkat
                </h3>
                <span className="text-[11px] text-[#94a3b8]">
                  Semakin cepat selesai tanpa tumbang, semakin tinggi peringkat &amp; hadiah!
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {ABYSS_GRADES.map((g) => (
                  <div key={g.rank} className={`p-3 rounded-xl border ${g.bg} text-center space-y-1`}>
                    <div className="font-display font-black text-xl" style={{ color: g.color }}>
                      {g.rank}
                    </div>
                    <div className="font-mono-num text-xs font-bold text-white">{g.rule}</div>
                    <div className="font-mono-num text-[11px] text-[#e8c584]">{g.reward}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Primary CTA */}
            <div className="pt-2 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-3">
              {hud.bossArenaLocked && !trialActive ? (
                <div className="text-xs text-[#fda4af] flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-[#f43f5e] shrink-0" />
                  <span>Tidak dapat memulai Ujian saat sedang terkunci di dalam Arena Boss dunia terbuka.</span>
                </div>
              ) : (
                <div className="text-xs text-[#9fb2cc]">
                  Portal Rift terletak di sebelah Barat Laut Alun-Alun Sanctuary <span className="font-mono-num text-[#c084fc]">(-14, -10)</span>.
                </div>
              )}

              {trialActive ? (
                <button
                  type="button"
                  onClick={onAbandonAbyssTrial}
                  className="w-full sm:w-auto px-6 py-3 rounded-xl bg-[#be123c] hover:bg-[#e11d48] border border-[#fda4af]/40 text-white font-display font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                  Keluar dari Ujian
                </button>
              ) : (
                <button
                  type="button"
                  disabled={hud.bossArenaLocked}
                  onClick={onStartAbyssTrial}
                  className={`w-full sm:w-auto px-6 py-3 rounded-xl font-display font-bold text-sm inline-flex items-center justify-center gap-2 transition-all shrink-0 ${
                    hud.bossArenaLocked
                      ? 'bg-white/5 border border-white/10 text-[#64748b] cursor-not-allowed'
                      : 'bg-gradient-to-r from-[#7e22ce] via-[#9333ea] to-[#c026d3] hover:brightness-110 border border-[#f0abfc]/55 text-white shadow-[0_0_22px_rgba(168,85,247,0.45)] cursor-pointer'
                  }`}
                >
                  <Flame className="w-4 h-4 text-[#fde047]" />
                  Mulai Ujian Abyssal
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
});
