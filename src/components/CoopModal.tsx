import { useCallback, useEffect, useState } from 'react';
import {
  Compass,
  Copy,
  Flame,
  Link2,
  MapPin,
  Navigation,
  Plus,
  Radio,
  Share2,
  Sparkles,
  Swords,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  CharacterProfile,
  CoopRallyPing,
  RegionalBossSyncEntry,
  RemotePlayerState,
  SyncedBossId,
  WorldBossSyncState,
} from '../types/game';
import { CLASS_DEFINITIONS } from '../game/combatMath';
import { ClassCrestIcon } from './GameIcons';

export interface CoopModalProps {
  character: CharacterProfile;
  guildTag: string;
  roomCode: string;
  wsConnected: boolean;
  pingMs: number;
  remotePlayers: RemotePlayerState[];
  bossState: WorldBossSyncState | null;
  activeRallyPing: CoopRallyPing | null;
  companionActive: boolean;
  onJoinRoom: (code: string) => void;
  onTeleportZone: (zone: 'sanctuary' | 'sakura' | 'ruins' | 'caldera') => void;
  onSendRallyPing: (kind: 'rally' | 'boss' | 'help') => void;
  onTeleportToAlly: (ally: RemotePlayerState) => void;
  onTeleportToRally: (ping: CoopRallyPing) => void;
  onCopyNotice: (msg: string) => void;
  onToggleCompanion: () => void;
  onClose: () => void;
}

interface RoomSummary {
  code: string;
  playerCount: number;
  bossAlive: boolean;
}

const BOSS_META: Record<
  SyncedBossId,
  {
    defaultName: string;
    biomeLabel: string;
    accentColor: string;
    defaultMaxHp: number;
  }
> = {
  boss: {
    defaultName: 'Aether Wyrm Ignis',
    biomeLabel: 'Kaldera Naga (Utara)',
    accentColor: '#f97316',
    defaultMaxHp: 4800,
  },
  frostfang: {
    defaultName: 'Frostfang Alpha',
    biomeLabel: 'Hutan Sakura (Timur)',
    accentColor: '#38bdf8',
    defaultMaxHp: 1250,
  },
  tidewarden: {
    defaultName: 'Tide Warden',
    biomeLabel: 'Danau Cahaya (Tenggara)',
    accentColor: '#22d3ee',
    defaultMaxHp: 1420,
  },
  colossus: {
    defaultName: 'Aether Colossus',
    biomeLabel: 'Ngarai Reruntuhan (Barat)',
    accentColor: '#c084fc',
    defaultMaxHp: 1850,
  },
};

const ALL_BOSS_IDS: SyncedBossId[] = ['boss', 'frostfang', 'tidewarden', 'colossus'];

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function CoopModal({
  character,
  guildTag,
  roomCode,
  wsConnected,
  pingMs,
  remotePlayers,
  bossState,
  activeRallyPing,
  companionActive,
  onJoinRoom,
  onTeleportZone,
  onSendRallyPing,
  onTeleportToAlly,
  onTeleportToRally,
  onCopyNotice,
  onToggleCompanion,
  onClose,
}: CoopModalProps) {
  const [joinInput, setJoinInput] = useState('');
  const [serverRooms, setServerRooms] = useState<RoomSummary[]>([]);

  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  useEffect(() => {
    let mounted = true;
    const fetchRooms = () => {
      fetch('/api/rooms')
        .then((r) => r.json())
        .then((data) => {
          if (mounted && Array.isArray(data.rooms)) {
            setServerRooms(data.rooms);
          }
        })
        .catch(() => {});
    };
    fetchRooms();
    const intervalId = window.setInterval(fetchRooms, 4000);
    return () => {
      mounted = false;
      window.clearInterval(intervalId);
    };
  }, [roomCode]);

  const buildInviteUrl = useCallback(() => {
    if (typeof window === 'undefined') return `?room=${encodeURIComponent(roomCode)}`;
    return `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(roomCode)}`;
  }, [roomCode]);

  const handleCopyCode = async () => {
    const ok = await copyTextSafe(roomCode);
    onCopyNotice(
      ok ? `Kode saluran ${roomCode} disalin!` : `Kode saluran Co-op: ${roomCode}`,
    );
  };

  const handleCopyInviteLink = async () => {
    const url = buildInviteUrl();
    const ok = await copyTextSafe(url);
    onCopyNotice(
      ok
        ? 'Link Invite Co-op disalin! Kirim ke teman (HP / PC).'
        : `Salin link: ${url}`,
    );
  };

  const handleNativeShare = async () => {
    const url = buildInviteUrl();
    try {
      await navigator.share({
        title: `Aetheria Chronicles Co-op · ${roomCode}`,
        text: `Gabung ke dunia Aetheria & Raid Boss bersamaku di saluran ${roomCode}!`,
        url,
      });
      onCopyNotice('Undangan Co-op dibagikan!');
    } catch (err) {
      if ((err as { name?: string } | null)?.name !== 'AbortError') {
        await handleCopyInviteLink();
      }
    }
  };

  const handleCreateParty = () => {
    const code = `RAID-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    onJoinRoom(code);
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinInput.trim().toUpperCase();
    if (!cleaned) return;
    onJoinRoom(cleaned);
    setJoinInput('');
  };

  // Build resolved 4-boss status list combining bossState.regionalBosses & primary bossState
  const regionalMap = new Map<SyncedBossId, RegionalBossSyncEntry>();
  if (bossState?.regionalBosses) {
    for (const entry of bossState.regionalBosses) {
      regionalMap.set(entry.id, entry);
    }
  }
  const syncedBossCards: RegionalBossSyncEntry[] = ALL_BOSS_IDS.map((id) => {
    const fromRegional = regionalMap.get(id);
    if (fromRegional) return fromRegional;
    if (id === 'boss' && bossState) {
      return {
        id: 'boss',
        name: bossState.name || BOSS_META.boss.defaultName,
        hp: bossState.hp,
        maxHp: bossState.maxHp,
        phase: bossState.phase,
        alive: bossState.alive,
        respawnIn: bossState.respawnIn,
        x: bossState.x,
        z: bossState.z,
      };
    }
    const meta = BOSS_META[id];
    return {
      id,
      name: meta.defaultName,
      hp: meta.defaultMaxHp,
      maxHp: meta.defaultMaxHp,
      phase: 1,
      alive: true,
      respawnIn: 0,
      x: 0,
      z: 0,
    };
  });

  const displayPing = Math.max(1, Math.round(pingMs || 0));
  const pingColorClass =
    !wsConnected
      ? 'text-[#fb7185] border-[#fb7185]/40 bg-[#2c0d18]'
      : displayPing < 80
        ? 'text-[#34d399] border-[#34d399]/40 bg-[#0b2620]'
        : displayPing < 160
          ? 'text-[#fbbf24] border-[#fbbf24]/40 bg-[#2b2009]'
          : 'text-[#fb7185] border-[#fb7185]/40 bg-[#2c0d18]';

  return (
    <div
      className="fixed inset-0 z-40 bg-[#050a14]/75 flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-label="Mode Co-op Multiplayer dan Raid Boss"
    >
      <div className="w-full max-w-3xl max-h-[90%] bg-[#0d1526] border border-[#d4af72]/45 rounded-xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 sm:px-6 sm:py-4 border-b border-white/10 bg-[#090f1d] shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-[#16233b] border border-[#34d399]/40 flex items-center justify-center shrink-0">
              <Users className="w-4 h-4 sm:w-5 sm:h-5 text-[#34d399]" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-display text-base sm:text-lg font-bold text-white truncate">
                  Co-op 2.0 Hub &amp; Raid Boss
                </h2>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono-num font-bold border ${pingColorClass}`}
                >
                  {wsConnected ? `${displayPing} ms` : 'OFFLINE'}
                </span>
              </div>
              <div className="flex items-center gap-2 text-[11px] sm:text-xs text-[#9fb2cc] flex-wrap">
                {wsConnected ? (
                  <span className="inline-flex items-center gap-1 text-[#34d399]">
                    <Wifi className="w-3.5 h-3.5" /> Server Real-Time Terhubung
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[#fb7185]">
                    <WifiOff className="w-3.5 h-3.5" /> Menyambungkan ulang...
                  </span>
                )}
                <span aria-hidden="true">·</span>
                <span className="font-mono-num text-[#e8c584]">Saluran: {roomCode}</span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup Menu Co-op"
            className="p-2 rounded-lg bg-[#16233b] hover:bg-[#223454] text-[#cbd5e1] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto anime-scroll p-4 sm:p-6 space-y-4">
          {/* Active Teammate Rally / SOS Callout Banner */}
          {activeRallyPing ? (
            <div className="p-3 rounded-lg bg-gradient-to-r from-[#1e293b] via-[#172554] to-[#1e1b4b] border border-[#38bdf8] shadow-[0_0_18px_rgba(56,189,248,0.3)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 text-xs text-white min-w-0">
                <Radio className="w-4 h-4 text-[#fde047] animate-pulse shrink-0" />
                <span className="font-semibold truncate">
                  {activeRallyPing.kind === 'boss'
                    ? '🐉 Serbu Boss'
                    : activeRallyPing.kind === 'help'
                      ? '🆘 Butuh Bantuan'
                      : '📍 Sinyal Kumpul'}{' '}
                  — Panggilan dari <strong className="text-[#fde047]">{activeRallyPing.senderName}</strong> di{' '}
                  <strong className="text-[#7dd3fc]">{activeRallyPing.zoneName}</strong>!
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  onTeleportToRally(activeRallyPing);
                  onClose();
                }}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#38bdf8] hover:bg-[#7dd3fc] text-[#08101f] font-display font-extrabold text-xs whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Navigation className="w-3.5 h-3.5" />
                Teleport Sekarang
              </button>
            </div>
          ) : null}

          {/* 1-Click Cross-Device Invite Friends & Room Switching */}
          <div className="p-3.5 sm:p-4 rounded-lg bg-[#111b30] border border-white/10 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-xs text-[#9fb2cc]">Undang Teman Lintas Perangkat (HP &amp; PC)</p>
                <div className="flex items-center gap-2.5 mt-0.5">
                  <p className="font-mono-num text-xl font-bold text-[#e8c584]">{roomCode}</p>
                  <span className="text-[11px] px-2 py-0.5 rounded bg-[#182744] border border-[#d4af72]/30 text-[#fde68a]">
                    {remotePlayers.length + 1} Pemain
                  </span>
                </div>
                <p className="text-[11px] text-[#94a3b8] mt-0.5">
                  Kirim 1 link invite agar teman di HP atau PC langsung masuk ke room &amp; Boss Raid yang sama!
                </p>
              </div>
              <button
                type="button"
                onClick={handleCreateParty}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#d4af72] hover:bg-[#e5c489] text-[#0b1220] font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Buat Room Raid Baru
              </button>
            </div>

            {/* 1-Click Copy Code / Copy Invite Link / Native Mobile Share */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopyCode}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#162440] hover:bg-[#203359] border border-white/15 text-xs font-semibold text-[#f1f5f9] cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5 text-[#e8c584]" />
                Salin Kode
              </button>
              <button
                type="button"
                onClick={handleCopyInviteLink}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#132c47] hover:bg-[#1b3d61] border border-[#38bdf8]/45 text-xs font-semibold text-[#bae6fd] cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5 text-[#38bdf8]" />
                Salin Link Invite
              </button>
              {canNativeShare ? (
                <button
                  type="button"
                  onClick={handleNativeShare}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0f2f28] hover:bg-[#16453b] border border-[#34d399]/50 text-xs font-semibold text-[#a7f3d0] cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5 text-[#34d399]" />
                  Bagikan
                </button>
              ) : null}
            </div>

            <form onSubmit={handleJoinSubmit} className="flex gap-2 pt-2 border-t border-white/10">
              <input
                type="text"
                maxLength={12}
                value={joinInput}
                onChange={(e) => setJoinInput(e.target.value.toUpperCase())}
                placeholder="Masukkan kode room (mis. AETHERIA-1 atau RAID-XXXX)"
                className="flex-1 px-3 py-2 rounded-lg bg-[#090f1d] border border-white/15 focus:border-[#d4af72] focus:outline-none text-xs font-mono-num text-white uppercase"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-[#1a2b49] hover:bg-[#243b63] border border-white/15 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
              >
                Gabung Room
              </button>
            </form>

            {serverRooms.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs">
                <span className="text-[#94a3b8]">Saluran Aktif (Live):</span>
                {serverRooms.map((r) => (
                  <button
                    key={r.code}
                    type="button"
                    onClick={() => onJoinRoom(r.code)}
                    className={`px-2.5 py-1 rounded-md font-mono-num border cursor-pointer ${
                      r.code === roomCode
                        ? 'bg-[#1b2b4a] border-[#d4af72] text-[#e8c584]'
                        : 'bg-[#090f1d] border-white/10 text-[#cbd5e1] hover:border-white/30'
                    }`}
                  >
                    {r.code} ({r.playerCount})
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          {/* Co-op Tactical Rally / Raid SOS Beacon Controls */}
          <div className="p-3.5 rounded-lg bg-[#10192d] border border-[#38bdf8]/30 space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
              <p className="text-xs font-semibold text-[#7dd3fc] flex items-center gap-1.5">
                <Radio className="w-3.5 h-3.5 text-[#38bdf8]" />
                Suar Taktis Tim (Co-op Rally &amp; SOS Beacon)
              </p>
              <span className="text-[11px] text-[#94a3b8]">
                Tandai koordinat Anda agar rekan tim dapat teleport instan
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => onSendRallyPing('rally')}
                className="py-2 px-3 rounded-lg bg-[#142742] hover:bg-[#1c365c] border border-[#38bdf8]/45 text-xs font-semibold text-[#e0f2fe] transition-colors cursor-pointer"
              >
                📍 Kumpul di Sini
              </button>
              <button
                type="button"
                onClick={() => onSendRallyPing('boss')}
                className="py-2 px-3 rounded-lg bg-[#331a0c] hover:bg-[#4a2611] border border-[#f97316]/55 text-xs font-semibold text-[#fed7aa] transition-colors cursor-pointer"
              >
                🐉 Serbu Boss!
              </button>
              <button
                type="button"
                onClick={() => onSendRallyPing('help')}
                className="py-2 px-3 rounded-lg bg-[#361020] hover:bg-[#4d172e] border border-[#fb7185]/55 text-xs font-semibold text-[#fecdd3] transition-colors cursor-pointer"
              >
                🆘 Butuh Bantuan!
              </button>
            </div>
          </div>

          {/* Connected Co-op Team Roster + Party Resonance Buff */}
          <div className="space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
              <p className="text-xs font-semibold text-[#d4af72]">
                Skuad Petualang di {roomCode} ({remotePlayers.length + 1})
              </p>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#1a2918] border border-[#4ade80]/40 text-[11px] font-semibold text-[#86efac]">
                <Swords className="w-3 h-3 text-[#4ade80]" />
                Resonansi Party: +12% ATK per rekan tim di sekitar, maks +24% ATK!
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {/* Self Card */}
              <div className="p-3 rounded-lg bg-[#15223b] border border-[#d4af72]/45 flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-[#0d1629] border border-[#d4af72]/50 flex items-center justify-center shrink-0">
                  <ClassCrestIcon classId={character.classId} className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-white truncate">
                      {guildTag ? `[${guildTag}] ` : ''}
                      {character.name} (Anda)
                    </span>
                    <span className="text-[11px] text-[#34d399] font-semibold shrink-0">Aktif</span>
                  </div>
                  <div className="text-[11px] text-[#9fb2cc]">
                    {CLASS_DEFINITIONS[character.classId].name} · Lv.{' '}
                    <span className="font-mono-num text-[#e8c584]">{character.level}</span>
                  </div>
                </div>
              </div>

              {/* Teammates with Class Crest, Biome, Live HP Bar & 1-Tap "Susul Teman" */}
              {remotePlayers.map((rp) => {
                const hpPct = Math.max(0, Math.min(100, (rp.hp / Math.max(1, rp.maxHp)) * 100));
                const allyClass = CLASS_DEFINITIONS[rp.classId]?.name || rp.classId;
                return (
                  <div
                    key={rp.id}
                    className="p-3 rounded-lg bg-[#111b30] border border-white/12 flex flex-col gap-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-lg bg-[#0b1324] border border-white/15 flex items-center justify-center shrink-0">
                          <ClassCrestIcon classId={rp.classId} className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-white truncate">
                            {rp.guildTag ? `[${rp.guildTag}] ` : ''}
                            {rp.name}
                          </div>
                          <div className="text-[11px] text-[#9fb2cc] flex items-center gap-1 flex-wrap">
                            <span>{allyClass}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-num text-[#e8c584]">Lv.{rp.level}</span>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-0.5 text-[#7dd3fc] truncate">
                              <MapPin className="w-3 h-3 shrink-0" />
                              {rp.zoneName || 'Aetheria'}
                            </span>
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          onTeleportToAlly(rp);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#163457] hover:bg-[#1e4675] border border-[#38bdf8]/55 text-[11px] font-display font-bold text-[#bae6fd] whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Navigation className="w-3 h-3 text-[#38bdf8]" />
                        Susul Teman
                      </button>
                    </div>

                    <div>
                      <div className="flex justify-between text-[10px] mb-0.5">
                        <span className="text-[#94a3b8]">HP Rekan</span>
                        <span className="font-mono-num text-[#cbd5e1]">
                          {rp.hp} / {rp.maxHp}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[#070c17] overflow-hidden border border-white/10">
                        <div
                          className="h-full bg-[#22c55e] transition-[width] duration-150"
                          style={{ width: `${hpPct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* All 4 Synced Co-op Bosses Status Grid */}
          <div className="p-3.5 sm:p-4 rounded-lg bg-[#17111a] border border-[#f97316]/35 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div>
                <div className="flex items-center gap-2 font-display font-bold text-sm text-[#fde68a]">
                  <Flame className="w-4 h-4 text-[#f97316]" />
                  Status 4 Boss Raid Co-op Tersinkronisasi ({roomCode})
                </div>
                <p className="text-[11px] text-[#cbd5e1] mt-0.5">
                  HP keempat Boss Regional &amp; World Boss tersinkronisasi real-time untuk seluruh anggota room!
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onTeleportZone('caldera');
                  onClose();
                }}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#ea580c] hover:bg-[#f97316] text-white font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Compass className="w-4 h-4" />
                Teleport ke Kawah Ignis
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {syncedBossCards.map((b) => {
                const meta = BOSS_META[b.id];
                const pct = b.alive ? Math.max(0, Math.min(100, (b.hp / Math.max(1, b.maxHp)) * 100)) : 0;
                return (
                  <div
                    key={b.id}
                    className="p-2.5 rounded-lg bg-[#0d0a12]/90 border border-white/10 space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-display font-bold text-white truncate">{b.name}</p>
                        <p className="text-[10px] text-[#94a3b8] truncate">
                          {meta.biomeLabel} · Fase {b.phase}
                        </p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-mono-num font-bold shrink-0 ${
                          b.alive
                            ? 'bg-[#142e24] text-[#34d399] border border-[#34d399]/40'
                            : 'bg-[#2e141b] text-[#fda4af] border border-[#fb7185]/40'
                        }`}
                      >
                        {b.alive ? 'Hidup' : `Respawn ${b.respawnIn}s`}
                      </span>
                    </div>
                    <div className="h-2 rounded-sm bg-[#060409] overflow-hidden border border-white/10">
                      <div
                        className="h-full transition-[width] duration-150"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: meta.accentColor,
                        }}
                      />
                    </div>
                    <div className="flex justify-between text-[10px] font-mono-num text-[#cbd5e1]">
                      <span>{b.alive ? 'HP Room' : 'Menunggu Respawn'}</span>
                      <span>
                        {b.alive ? `${b.hp} / ${b.maxHp}` : `0 / ${b.maxHp}`}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {bossState && bossState.contributors.length > 0 ? (
              <div className="pt-2 border-t border-white/10">
                <p className="text-[11px] text-[#fdba74] mb-1.5">Papan Kontribusi Damage Raid</p>
                <div className="space-y-1">
                  {bossState.contributors.map((c, idx) => (
                    <div key={c.id} className="flex justify-between text-xs">
                      <span className="text-[#f1f5f9]">
                        {idx + 1}. {c.name}
                      </span>
                      <span className="font-mono-num text-[#fbbf24]">{c.damage} DMG</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          {/* Quick Open-World Waypoints + AI Guardian Spirit Familiar Toggle */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3.5 rounded-lg bg-[#111b30] border border-white/10">
              <p className="text-xs font-semibold text-[#d4af72] mb-2">Teleportasi Zona Open-World</p>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: 'sanctuary', label: 'Alun-Alun' },
                  { id: 'sakura', label: 'Hutan Sakura' },
                  { id: 'ruins', label: 'Reruntuhan' },
                  { id: 'caldera', label: 'Kawah Naga' },
                ].map((z) => (
                  <button
                    key={z.id}
                    type="button"
                    onClick={() => {
                      onTeleportZone(z.id as 'sanctuary' | 'sakura' | 'ruins' | 'caldera');
                      onClose();
                    }}
                    className="py-1.5 px-2.5 rounded-md bg-[#1a2844] hover:bg-[#24375c] text-xs text-white transition-colors cursor-pointer"
                  >
                    {z.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-3.5 rounded-lg bg-[#111b30] border border-white/10 flex flex-col justify-between">
              <div>
                <p className="text-xs font-semibold text-[#d4af72] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#38bdf8]" />
                  Roh Penjaga (Pendamping AI)
                </p>
                <p className="text-[11px] text-[#9fb2cc] mt-1">
                  Panggil roh kristal pendamping otomatis untuk membantu serangan jarak jauh saat berburu solo.
                </p>
              </div>
              <button
                type="button"
                onClick={onToggleCompanion}
                className={`mt-3 w-full py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  companionActive
                    ? 'bg-[#34d399] text-[#0b1220]'
                    : 'bg-[#1a2844] hover:bg-[#24375c] text-white border border-white/15'
                }`}
              >
                {companionActive ? 'Roh Penjaga Aktif (Nonaktifkan)' : 'Panggil Roh Penjaga'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
