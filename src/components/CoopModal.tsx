import { useEffect, useState } from 'react';
import { Compass, Flame, Plus, Sparkles, Users, Wifi, WifiOff, X } from 'lucide-react';
import type { CharacterProfile, RemotePlayerState, WorldBossSyncState } from '../types/game';
import { CLASS_DEFINITIONS } from '../game/combatMath';

interface CoopModalProps {
  character: CharacterProfile;
  guildTag: string;
  roomCode: string;
  wsConnected: boolean;
  remotePlayers: RemotePlayerState[];
  bossState: WorldBossSyncState | null;
  companionActive: boolean;
  onJoinRoom: (code: string) => void;
  onTeleportZone: (zone: 'sanctuary' | 'sakura' | 'ruins' | 'caldera') => void;
  onToggleCompanion: () => void;
  onClose: () => void;
}

interface RoomSummary {
  code: string;
  playerCount: number;
  bossAlive: boolean;
}

export function CoopModal({
  character,
  guildTag,
  roomCode,
  wsConnected,
  remotePlayers,
  bossState,
  companionActive,
  onJoinRoom,
  onTeleportZone,
  onToggleCompanion,
  onClose,
}: CoopModalProps) {
  const [joinInput, setJoinInput] = useState('');
  const [serverRooms, setServerRooms] = useState<RoomSummary[]>([]);

  useEffect(() => {
    let mounted = true;
    fetch('/api/rooms')
      .then((r) => r.json())
      .then((data) => {
        if (mounted && Array.isArray(data.rooms)) {
          setServerRooms(data.rooms);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [roomCode]);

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

  return (
    <div
      className="fixed inset-0 z-40 bg-[#050a14]/75 flex items-center justify-center p-4"
      role="dialog"
      aria-label="Mode Co-op Multiplayer dan Raid Boss"
    >
      <div className="w-full max-w-2xl max-h-[86vh] bg-[#0d1526] border border-[#d4af72]/40 rounded-xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-[#090f1d]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#16233b] border border-[#34d399]/40 flex items-center justify-center">
              <Users className="w-5 h-5 text-[#34d399]" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-white">
                Co-op Multiplayer & World Boss
              </h2>
              <div className="flex items-center gap-2 text-xs text-[#9fb2cc]">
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
            className="p-2 rounded-lg bg-[#16233b] hover:bg-[#223454] text-[#cbd5e1] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto anime-scroll p-6 space-y-5">
          {/* Party Room Code & Switching */}
          <div className="p-4 rounded-lg bg-[#111b30] border border-white/10 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-xs text-[#9fb2cc]">Kode Saluran Co-op Aktif</p>
                <p className="font-mono-num text-xl font-bold text-[#e8c584]">{roomCode}</p>
                <p className="text-[11px] text-[#94a3b8]">
                  Bagikan kode ini agar teman dapat bergabung ke dunia & Boss Raid yang sama secara real-time.
                </p>
              </div>
              <button
                type="button"
                onClick={handleCreateParty}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#d4af72] hover:bg-[#e5c489] text-[#0b1220] font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Buat Room Raid Baru
              </button>
            </div>

            <form onSubmit={handleJoinSubmit} className="flex gap-2 pt-2 border-t border-white/10">
              <input
                type="text"
                maxLength={12}
                value={joinInput}
                onChange={(e) => setJoinInput(e.target.value.toUpperCase())}
                placeholder="Masukkan kode room (mis. AETHERIA-1 atau RAID-XXXX)"
                className="flex-1 px-3.5 py-2 rounded-lg bg-[#090f1d] border border-white/15 focus:border-[#d4af72] focus:outline-none text-xs font-mono-num text-white uppercase"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-[#1a2b49] hover:bg-[#243b63] border border-white/15 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
              >
                Gabung Room
              </button>
            </form>

            {serverRooms.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                <span className="text-[#94a3b8]">Saluran Aktif:</span>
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
            )}
          </div>

          {/* Connected Players in Current Channel */}
          <div>
            <p className="text-xs font-semibold text-[#d4af72] mb-2">
              Petualang Online di {roomCode} ({remotePlayers.length + 1})
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {/* Self */}
              <div className="p-3 rounded-lg bg-[#15223b] border border-[#d4af72]/40 flex items-center justify-between">
                <div>
                  <div className="text-sm font-semibold text-white">
                    {guildTag ? `[${guildTag}] ` : ''}
                    {character.name} (Anda)
                  </div>
                  <div className="text-[11px] text-[#9fb2cc]">
                    {CLASS_DEFINITIONS[character.classId].name} · Lv.{' '}
                    <span className="font-mono-num">{character.level}</span>
                  </div>
                </div>
                <span className="text-[11px] text-[#34d399] font-medium">Aktif</span>
              </div>

              {remotePlayers.map((rp) => (
                <div
                  key={rp.id}
                  className="p-3 rounded-lg bg-[#111b30] border border-white/10 flex items-center justify-between"
                >
                  <div>
                    <div className="text-sm font-semibold text-white">
                      {rp.guildTag ? `[${rp.guildTag}] ` : ''}
                      {rp.name}
                    </div>
                    <div className="text-[11px] text-[#9fb2cc]">
                      {CLASS_DEFINITIONS[rp.classId]?.name || rp.classId} · Lv.{' '}
                      <span className="font-mono-num">{rp.level}</span>
                    </div>
                  </div>
                  <span className="font-mono-num text-[11px] text-[#7dd3fc]">
                    {rp.hp}/{rp.maxHp} HP
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Shared World Boss Raid & Fast Travel */}
          <div className="p-4 rounded-lg bg-[#17111a] border border-[#f97316]/35 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 font-display font-bold text-sm text-[#fde68a]">
                  <Flame className="w-4 h-4 text-[#f97316]" />
                  World Boss Co-op: Aether Wyrm Ignis
                </div>
                <p className="text-xs text-[#cbd5e1] mt-0.5">
                  {bossState
                    ? bossState.alive
                      ? `HP Tersisa: ${bossState.hp} / ${bossState.maxHp} · Fase ${bossState.phase}`
                      : `Sedang pulih · Muncul lagi dalam ${bossState.respawnIn} detik`
                    : 'Siap ditantang di Kawah Naga Ignis (Utara)'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onTeleportZone('caldera');
                  onClose();
                }}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#ea580c] hover:bg-[#f97316] text-white font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Compass className="w-4 h-4" />
                Teleport ke Kawah Boss
              </button>
            </div>

            {bossState && bossState.contributors.length > 0 && (
              <div className="pt-2 border-t border-white/10">
                <p className="text-[11px] text-[#fdba74] mb-1.5">Papan Damage Raid Saat Ini</p>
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
            )}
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
