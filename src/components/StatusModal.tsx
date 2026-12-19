import { Compass, Ghost, Home, Play, RotateCcw, SlidersHorizontal, Swords, Trophy } from 'lucide-react';
import {
  DEFAULT_CHARACTER,
  type CharacterProfile,
  type GraphicsQuality,
  type RunOutcomeSnapshot,
} from '../types/game';
import {
  computeCharacterStats,
  computeEchoRelicBonuses,
  ECHO_DEFINITIONS,
  WAYPOINT_DEFINITIONS,
} from '../game/combatMath';

interface StatusModalProps {
  mode: 'paused' | 'gameover';
  outcome: RunOutcomeSnapshot | null;
  character?: CharacterProfile;
  guildLevel?: number;
  level: number;
  enemiesDefeated: number;
  gold: number;
  graphicsQuality: GraphicsQuality;
  onChangeGraphicsQuality: (q: GraphicsQuality) => void;
  onResume: () => void;
  onRespawn: () => void;
  onReturnTitle: () => void;
}

const QUALITY_OPTIONS: { id: GraphicsQuality; label: string; hint: string }[] = [
  { id: 'low', label: 'Hemat', hint: 'FPS Maks' },
  { id: 'medium', label: 'Seimbang', hint: 'Rekomendasi' },
  { id: 'high', label: 'Tinggi', hint: 'Bayangan Halus' },
];

export function StatusModal({
  mode,
  outcome,
  character = DEFAULT_CHARACTER,
  guildLevel = 0,
  level,
  enemiesDefeated,
  gold,
  graphicsQuality,
  onChangeGraphicsQuality,
  onResume,
  onRespawn,
  onReturnTitle,
}: StatusModalProps) {
  const isVictory = mode === 'gameover' && Boolean(outcome?.victory);
  const equippedEchoId = character.equippedEchoId ?? 'wolf';
  const equippedEchoLvl = character.echoRelics?.[equippedEchoId] ?? 1;
  const echoBonus = computeEchoRelicBonuses(equippedEchoId, equippedEchoLvl);
  const echoDef = ECHO_DEFINITIONS[echoBonus.echoId];
  const effectiveLevel = outcome ? outcome.levelReached : level;
  const stats = computeCharacterStats(
    character.classId,
    effectiveLevel,
    guildLevel,
    character.weaponLevel || 1,
    character.armorLevel || 1,
    echoBonus,
  );
  const unlockedWaypointsCount = new Set(['wp_sanctuary', ...(character.unlockedWaypoints ?? [])]).size;
  const bestAbyssRank = character.bestAbyssRank ?? '-';

  return (
    <div
      className="fixed inset-0 z-50 bg-[#050a14]/78 flex items-center justify-center p-4"
      role="dialog"
      aria-label={mode === 'paused' ? 'Permainan Dijeda' : outcome?.title || 'Hasil Pertarungan'}
    >
      <div className="w-full max-w-md bg-[#0d1526] border border-[#d4af72]/45 rounded-xl p-6 shadow-2xl text-center">
        {isVictory && (
          <div className="w-12 h-12 mx-auto mb-3 rounded-full bg-[#2a2013] border border-[#d4af72]/60 flex items-center justify-center">
            <Trophy className="w-6 h-6 text-[#fbbf24]" />
          </div>
        )}

        <h2 className="font-display text-2xl font-bold text-white">
          {mode === 'paused' ? 'Permainan Dijeda' : outcome?.title || 'Petualang Tumbang'}
        </h2>
        <p className="mt-1.5 text-xs text-[#9fb2cc]">
          {mode === 'paused'
            ? 'Dunia Aetheria menunggumu kembali.'
            : isVictory
              ? 'Hadiah EXP, Emas, dan kontribusi Guild telah ditambahkan ke karaktermu.'
              : 'Pulihkan diri di Alun-Alun Aetheria dan tantang kembali monster.'}
        </p>

        {/* 3 Tabular Stat Tiles */}
        <div className="mt-5 grid grid-cols-3 gap-2.5">
          <div className="p-3 rounded-lg bg-[#090f1d] border border-white/10">
            <div className="text-[10px] text-[#94a3b8]">LEVEL</div>
            <div className="font-mono-num text-lg font-bold text-[#e8c584]">
              {effectiveLevel}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-[#090f1d] border border-white/10">
            <div className="text-[10px] text-[#94a3b8]">MONSTER</div>
            <div className="font-mono-num text-lg font-bold text-white">
              {outcome ? outcome.enemiesDefeated : enemiesDefeated}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-[#090f1d] border border-white/10">
            <div className="text-[10px] text-[#94a3b8]">
              {mode === 'gameover' ? 'BOSS DMG' : 'EMAS'}
            </div>
            <div className="font-mono-num text-lg font-bold text-[#38bdf8]">
              {mode === 'gameover' ? outcome?.bossDamageDealt ?? 0 : `${gold}G`}
            </div>
          </div>
        </div>

        {/* Combat Power (including Echo Relic Mastery) & Exploration Summary Badges */}
        <div className="mt-3 p-3 rounded-lg bg-[#090f1d] border border-white/10 space-y-2.5 text-left">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#94a3b8] inline-flex items-center gap-1.5 font-medium">
              <Swords className="w-3.5 h-3.5 text-[#fbbf24]" />
              Atribut Tempur (Echo Mastery)
            </span>
            <span className="font-mono-num font-bold text-white">
              ATK {stats.atk} · CRIT {Math.round(stats.critChance * 100)}%
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-white/8 text-center">
            <div className="px-2 py-1.5 rounded bg-[#0e182e] border border-[#38bdf8]/25">
              <div className="text-[9px] text-[#94a3b8] inline-flex items-center justify-center gap-1">
                <Compass className="w-2.5 h-2.5 text-[#38bdf8]" />
                WAYPOINT
              </div>
              <div className="font-mono-num text-xs font-bold text-[#7dd3fc]">
                {unlockedWaypointsCount} / {WAYPOINT_DEFINITIONS.length}
              </div>
            </div>
            <div className="px-2 py-1.5 rounded bg-[#0e182e] border border-[#c084fc]/25">
              <div className="text-[9px] text-[#94a3b8] inline-flex items-center justify-center gap-1">
                <Ghost className="w-2.5 h-2.5 text-[#c084fc]" />
                ECHO RELIC
              </div>
              <div className="font-mono-num text-xs font-bold text-[#e9d5ff] truncate">
                {echoDef.shortName} Lv.{echoBonus.level}
              </div>
            </div>
            <div className="px-2 py-1.5 rounded bg-[#0e182e] border border-[#fde047]/25">
              <div className="text-[9px] text-[#94a3b8] inline-flex items-center justify-center gap-1">
                <Trophy className="w-2.5 h-2.5 text-[#fde047]" />
                ABYSS RANK
              </div>
              <div className="font-display text-xs font-black text-[#fde047]">
                {bestAbyssRank}
              </div>
            </div>
          </div>
        </div>

        {/* Live Graphics Quality Switcher in Pause Menu */}
        {mode === 'paused' && (
          <div className="mt-4 p-3 rounded-lg bg-[#090f1d] border border-white/10 text-left">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#cbd5e1] mb-2">
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#38bdf8]" />
              Kualitas Grafis 3D
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {QUALITY_OPTIONS.map((opt) => {
                const active = graphicsQuality === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeGraphicsQuality(opt.id)}
                    className={`py-1.5 px-2 rounded-md border text-center transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#192c4e] border-[#d4af72] text-white'
                        : 'bg-[#0e172b] border-white/10 text-[#94a3b8] hover:text-white'
                    }`}
                  >
                    <div className="text-xs font-semibold">{opt.label}</div>
                    <div className="text-[10px] text-[#94a3b8]">{opt.hint}</div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="mt-5 flex flex-col gap-2.5">
          {mode === 'paused' ? (
            <button
              type="button"
              onClick={onResume}
              className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-lg bg-[#d4af72] hover:bg-[#e5c489] text-[#0b1220] font-display font-bold text-sm cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              Lanjutkan Petualangan
            </button>
          ) : (
            <button
              type="button"
              data-start="true"
              onClick={onRespawn}
              className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-lg bg-[#d4af72] hover:bg-[#e5c489] text-[#0b1220] font-display font-bold text-sm cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              {isVictory ? 'Lanjut Jelajahi Dunia' : 'Bangkit di Alun-Alun'}
            </button>
          )}

          {mode === 'paused' && (
            <button
              type="button"
              onClick={onRespawn}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-lg bg-[#16233b] hover:bg-[#223454] border border-white/12 text-xs font-semibold text-white cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Kembali ke Alun-Alun
            </button>
          )}

          <button
            type="button"
            onClick={onReturnTitle}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-lg bg-transparent hover:bg-white/5 border border-white/12 text-xs font-semibold text-[#cbd5e1] cursor-pointer"
          >
            <Home className="w-3.5 h-3.5" />
            Kembali ke Layar Judul
          </button>
        </div>
      </div>
    </div>
  );
}
