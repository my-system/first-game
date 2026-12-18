import { memo, useState } from 'react';
import {
  Crosshair,
  Flame,
  Ghost,
  Hammer,
  MessageSquare,
  Moon,
  Pause,
  RefreshCw,
  Send,
  Shield,
  Sparkles,
  Sun,
  Sunrise,
  Swords,
  Users,
  Volume2,
  VolumeX,
  Wind,
  Zap,
} from 'lucide-react';
import type {
  CharacterProfile,
  ChatMessage,
  EnemyBarProjection,
  FloatingDamage,
  GuildInfo,
  HudSnapshot,
} from '../types/game';
import type { RemoteLabelProjection } from '../game/AetheriaEngine';
import { CLASS_DEFINITIONS, xpRequiredForLevel } from '../game/combatMath';
import { ClassCrestIcon } from './GameIcons';

interface GameHudProps {
  character: CharacterProfile;
  guild: GuildInfo | null;
  hud: HudSnapshot;
  floatingDamages: FloatingDamage[];
  enemyBars: EnemyBarProjection[];
  remoteLabels: RemoteLabelProjection[];
  roomCode: string;
  wsConnected: boolean;
  onlineCount: number;
  chatMessages: ChatMessage[];
  chatOpen: boolean;
  muted: boolean;
  onToggleChat: () => void;
  onSendChat: (text: string) => void;
  onOpenCustomize: () => void;
  onOpenGuild: () => void;
  onOpenCoop: () => void;
  onOpenForge: () => void;
  onCycleTimeOfDay: () => void;
  onToggleMute: () => void;
  onPause: () => void;
  onTriggerAttack: () => void;
  onTriggerHeavyAttack: () => void;
  onTriggerOverdrive: () => void;
  onTriggerInteract: () => void;
  onTriggerCycleLock: () => void;
  onTriggerSkill: (slot: 1 | 2 | 3) => void;
  onTriggerPotion: () => void;
  onTriggerDash: () => void;
  onTriggerEcho: () => void;
  onSwapResonator: (slot: 0 | 1 | 2) => void;
  onSwapNextResonator: () => void;
}

export const GameHud = memo(function GameHud({
  character,
  guild,
  hud,
  floatingDamages,
  enemyBars,
  remoteLabels,
  roomCode,
  wsConnected,
  onlineCount,
  chatMessages,
  chatOpen,
  muted,
  onToggleChat,
  onSendChat,
  onOpenCustomize,
  onOpenGuild,
  onOpenCoop,
  onOpenForge,
  onCycleTimeOfDay,
  onToggleMute,
  onPause,
  onTriggerAttack,
  onTriggerHeavyAttack,
  onTriggerOverdrive,
  onTriggerInteract,
  onTriggerCycleLock,
  onTriggerSkill,
  onTriggerPotion,
  onTriggerDash,
  onTriggerEcho,
  onSwapResonator,
  onSwapNextResonator,
}: GameHudProps) {
  const [chatInput, setChatInput] = useState('');
  const activeSlot = hud.partySlots[hud.activeSlotIndex];
  const activeClassId = hud.activeClassId || character.classId;
  const activeName = activeSlot?.name || character.name;
  const cls = CLASS_DEFINITIONS[activeClassId];
  const xpReq = xpRequiredForLevel(character.level);
  const xpPct = Math.min(100, Math.round((character.xp / xpReq) * 100));
  const hpPct = Math.max(0, Math.min(100, (hud.hp / Math.max(1, hud.maxHp)) * 100));
  const trailingHpPct = Math.max(0, Math.min(100, (hud.trailingHp / Math.max(1, hud.maxHp)) * 100));
  const mpPct = Math.max(0, Math.min(100, (hud.mp / Math.max(1, hud.maxMp)) * 100));
  const stamPct = Math.max(0, Math.min(100, (hud.stamina / Math.max(1, hud.maxStamina)) * 100));
  const fortePct = Math.max(0, Math.min(100, hud.forteGauge));
  const concertoPct = Math.max(0, Math.min(100, hud.concertoGauge));
  const forteReady = fortePct >= 100;
  const introReady = concertoPct >= 100;
  const lowHp = hpPct < 28 && hud.hp > 0;

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatInput.trim();
    if (!trimmed) return;
    onSendChat(trimmed);
    setChatInput('');
  };

  return (
    <div className="fixed inset-0 z-20 pointer-events-none select-none overflow-hidden">
      {/* Subtle critical low-HP peripheral vignette */}
      {lowHp && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            boxShadow: 'inset 0 0 95px rgba(220, 38, 38, 0.55)',
          }}
        />
      )}

      {/* Subtle Witch-Time Slow-Motion Perfect Dodge peripheral cyan aura */}
      {hud.slowMoActive && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            boxShadow: 'inset 0 0 95px rgba(56, 189, 248, 0.45)',
          }}
        />
      )}

      {/* Projected 3D Remote Co-op Player Nameplates */}
      {remoteLabels.map((lbl) => (
        <div
          key={lbl.id}
          className="absolute -translate-x-1/2 -translate-y-full pointer-events-none text-center whitespace-nowrap"
          style={{ left: lbl.screenX, top: lbl.screenY }}
        >
          <span className="text-xs font-semibold text-white hud-text-stroke">
            {lbl.guildTag ? `[${lbl.guildTag}] ` : ''}
            {lbl.name} · Lv.{lbl.level}
          </span>
        </div>
      ))}

      {/* Projected 3D Enemy HP Bars, Vibration Strength & Golden Parry Indicators */}
      {enemyBars.map((eb) => {
        const pct = Math.max(0, Math.min(100, (eb.hp / Math.max(1, eb.maxHp)) * 100));
        const vibPct = Math.max(0, Math.min(100, (eb.stagger / Math.max(1, eb.maxStagger)) * 100));
        return (
          <div
            key={eb.id}
            className="absolute -translate-x-1/2 -translate-y-full pointer-events-none flex flex-col items-center"
            style={{ left: eb.screenX, top: eb.screenY }}
          >
            <div className="flex items-center gap-1 mb-0.5 whitespace-nowrap">
              {eb.isLocked && <Crosshair className="w-3 h-3 text-[#f43f5e]" />}
              <span
                className={`text-[10px] font-semibold hud-text-stroke ${
                  eb.isLocked ? 'text-[#fda4af]' : 'text-white/95'
                }`}
              >
                {eb.name}
              </span>
              {eb.isParryable && !eb.isStaggered && (
                <span className="text-[9px] font-display font-black text-[#fde047] hud-text-stroke">
                  PARRY!
                </span>
              )}
              {eb.isStaggered && (
                <span className="text-[9px] font-display font-extrabold text-[#fde047] hud-text-stroke">
                  BREAK!
                </span>
              )}
            </div>
            <div
              className={`w-16 h-1.5 rounded-sm overflow-hidden bg-[#090d16]/90 border ${
                eb.isParryable ? 'border-[#fde047]' : eb.isLocked ? 'border-[#f43f5e]' : 'border-white/25'
              }`}
            >
              <div
                className={`h-full transition-[width] duration-100 ${
                  eb.isStaggered ? 'bg-[#facc15]' : 'bg-[#f43f5e]'
                }`}
                style={{ width: `${pct}%` }}
              />
            </div>
            {/* White Vibration Strength Bar */}
            <div className="w-16 h-[3px] mt-[2px] rounded-xs overflow-hidden bg-[#090d16]/85">
              <div
                className={`h-full transition-[width] duration-100 ${
                  eb.isStaggered ? 'bg-[#fde047]' : 'bg-white/90'
                }`}
                style={{ width: `${eb.isStaggered ? 0 : vibPct}%` }}
              />
            </div>
          </div>
        );
      })}

      {/* Projected 3D Floating Combat Damage Numbers & Action Callouts */}
      {floatingDamages.map((fd) => (
        <div
          key={fd.id}
          className={`absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none font-display font-extrabold hud-text-stroke whitespace-nowrap text-center ${
            fd.label && fd.amount === 0
              ? 'text-[#38bdf8] text-sm sm:text-base tracking-wide'
              : fd.isHeal
                ? 'text-[#34d399] text-lg'
                : fd.isPlayerHit
                  ? 'text-[#fb7185] text-lg'
                  : fd.isCrit
                    ? 'text-[#fde047] text-2xl'
                    : 'text-white text-lg'
          }`}
          style={{
            left: fd.screenX,
            top: fd.screenY,
            opacity: Math.max(0, 1 - fd.age),
          }}
        >
          {fd.label && fd.amount === 0 ? (
            fd.label
          ) : (
            <>
              {fd.label ? <span className="block text-[10px] text-[#fde047] leading-none mb-0.5">{fd.label}</span> : null}
              {fd.isHeal ? `+${fd.amount}` : fd.isPlayerHit ? `-${fd.amount}` : fd.amount}
              {fd.isCrit ? '!' : ''}
            </>
          )}
        </div>
      ))}

      {/* RIGHT-MID ANIME HIT COMBO, OVERDRIVE & COUNTER CALLOUT */}
      {(hud.hitComboCount >= 2 || hud.counterReady || hud.overdriveTimer > 0) && (
        <div className="absolute right-4 sm:right-6 top-1/2 -translate-y-1/2 sm:top-auto sm:translate-y-0 sm:bottom-28 flex flex-col items-end gap-1.5 pointer-events-none">
          {hud.overdriveTimer > 0 && (
            <div className="px-2.5 py-1 rounded bg-[#332205]/95 border border-[#fde047] text-[11px] font-display font-extrabold text-[#fef08a] tracking-wide shadow-lg">
              AETHER OVERDRIVE · {hud.overdriveTimer.toFixed(1)}s
            </div>
          )}
          {hud.hitComboCount >= 2 && (
            <div className="text-right">
              <div className="flex items-baseline justify-end gap-1.5">
                <span className="font-display font-extrabold text-3xl sm:text-4xl text-white hud-text-stroke leading-none">
                  {hud.hitComboCount}
                </span>
                <span className="font-display font-bold text-xs sm:text-sm text-[#e8c584] hud-text-stroke">
                  HIT
                </span>
                {hud.comboRank && (
                  <span
                    className={`font-display font-black text-2xl sm:text-3xl hud-text-stroke leading-none ${
                      hud.comboRank === 'S'
                        ? 'text-[#fde047]'
                        : hud.comboRank === 'A'
                          ? 'text-[#fb7185]'
                          : hud.comboRank === 'B'
                            ? 'text-[#38bdf8]'
                            : 'text-[#e2e8f0]'
                    }`}
                  >
                    {hud.comboRank}
                  </span>
                )}
              </div>
              <div className="h-1 w-24 ml-auto bg-[#0b1324]/80 rounded-full overflow-hidden mt-1">
                <div className="h-full bg-[#f59e0b]" style={{ width: `${Math.min(100, (hud.hitComboCount / 14) * 100)}%` }} />
              </div>
            </div>
          )}
          {hud.counterReady && (
            <div className="px-2.5 py-1 rounded bg-[#0c2340]/95 border border-[#38bdf8] text-[11px] font-display font-extrabold text-[#7dd3fc] tracking-wide shadow-lg">
              COUNTER SIAP! [J / K]
            </div>
          )}
        </div>
      )}

      {/* TOP-LEFT CLUSTER: Anime Hero Vitality Plaque (compact on mobile so zero overlap with top-right buttons) */}
      <div className="absolute top-3 left-3 sm:top-5 sm:left-5 w-[172px] sm:w-[290px] bg-[#0b1324]/92 border border-[#d4af72]/35 rounded-lg p-2 sm:p-3 shadow-lg">
        <div className="flex items-center gap-2 sm:gap-2.5">
          <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-md bg-[#132038] border border-[#d4af72]/50 flex items-center justify-center shrink-0">
            <ClassCrestIcon classId={activeClassId} className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-1.5">
              <span className="font-display font-bold text-xs sm:text-sm text-white truncate">
                {guild && hud.activeSlotIndex === 0 ? `[${guild.tag}] ` : ''}
                {activeName}
              </span>
              <span className="font-mono-num text-[10px] sm:text-xs font-bold text-[#e8c584] shrink-0">
                Lv.{character.level}
              </span>
            </div>
            <div className="flex items-center gap-1 text-[10px] sm:text-[11px] text-[#9fb2cc]">
              <span className="truncate">{cls.name}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num text-[#fbbf24]">{character.gold}G</span>
            </div>
          </div>
        </div>

        {/* HP Bar with delayed trailing ghost bar */}
        <div className="mt-2 sm:mt-2.5 space-y-1 sm:space-y-1.5">
          <div>
            <div className="flex justify-between text-[9px] sm:text-[10px] font-semibold mb-0.5">
              <span className="text-[#94a3b8]">HP</span>
              <span className="font-mono-num text-white">
                {hud.hp}/{hud.maxHp}
              </span>
            </div>
            <div className="relative h-2 sm:h-2.5 bg-[#070c17] rounded-sm overflow-hidden border border-white/10">
              <div
                className="absolute inset-y-0 left-0 bg-[#f59e0b]/75 transition-[width] duration-150"
                style={{ width: `${trailingHpPct}%` }}
              />
              <div
                className="absolute inset-y-0 left-0 bg-[#22c55e]"
                style={{ width: `${hpPct}%` }}
              />
            </div>
          </div>

          {/* MP & Stamina compact bars */}
          <div className="grid grid-cols-2 gap-1.5 sm:gap-2">
            <div>
              <div className="flex justify-between text-[9px] sm:text-[10px] mb-0.5">
                <span className="text-[#94a3b8]">MP</span>
                <span className="font-mono-num text-[#7dd3fc]">{hud.mp}</span>
              </div>
              <div className="h-1.5 bg-[#070c17] rounded-sm overflow-hidden">
                <div className="h-full bg-[#38bdf8]" style={{ width: `${mpPct}%` }} />
              </div>
            </div>
            <div>
              <div className="flex justify-between text-[9px] sm:text-[10px] mb-0.5">
                <span className="text-[#94a3b8]">STM</span>
                <span className="font-mono-num text-[#fde047]">{hud.stamina}</span>
              </div>
              <div className="h-1.5 bg-[#070c17] rounded-sm overflow-hidden">
                <div className="h-full bg-[#eab308]" style={{ width: `${stamPct}%` }} />
              </div>
            </div>
          </div>

          {/* Thin EXP bar (desktop) */}
          <div className="hidden sm:flex items-center gap-2 pt-0.5">
            <span className="text-[10px] text-[#94a3b8]">EXP</span>
            <div className="flex-1 h-1 bg-[#070c17] rounded-full overflow-hidden">
              <div className="h-full bg-[#d4af72]" style={{ width: `${xpPct}%` }} />
            </div>
            <span className="font-mono-num text-[10px] text-[#d4af72]">{xpPct}%</span>
          </div>
        </div>
      </div>

      {/* TOP-CENTER CONTEXTUAL: Active Quest & Boss / Target HP (drops below top bar on narrow mobile) */}
      <div className="absolute top-[126px] sm:top-4 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 max-w-[92vw] sm:max-w-[460px]">
        {hud.bossNear ? (
          <div className="w-[300px] sm:w-[400px] bg-[#160d14]/94 border border-[#f97316]/55 rounded-lg px-4 py-2.5 shadow-lg">
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="font-display font-bold text-[#fde68a] flex items-center gap-1.5">
                <Flame className="w-3.5 h-3.5 text-[#f97316]" />
                Aether Wyrm Ignis · Fase {hud.bossPhase}
              </span>
              <span className="font-mono-num text-[#fdba74]">
                {hud.bossAlive ? `${hud.bossHp} / ${hud.bossMaxHp}` : `Respawn ${hud.bossRespawnIn}d`}
              </span>
            </div>
            <div className="h-2.5 bg-[#09060a] rounded-sm overflow-hidden border border-[#f97316]/30">
              <div
                className="h-full bg-[#dc2626] transition-[width] duration-150"
                style={{ width: `${hud.bossAlive ? (hud.bossHp / Math.max(1, hud.bossMaxHp)) * 100 : 0}%` }}
              />
            </div>
            {/* Boss White Vibration Strength Bar */}
            <div className="mt-1 h-1 bg-[#09060a] rounded-xs overflow-hidden">
              <div
                className="h-full bg-white/90 transition-[width] duration-150"
                style={{ width: `${hud.bossAlive ? (hud.bossStagger / Math.max(1, hud.bossMaxStagger)) * 100 : 0}%` }}
              />
            </div>
          </div>
        ) : hud.targetName ? (
          <div
            className={`w-[220px] sm:w-[260px] bg-[#0b1324]/92 border rounded-lg px-3 py-1.5 sm:px-3.5 sm:py-2 ${
              hud.targetParryable ? 'border-[#fde047]' : 'border-white/15'
            }`}
          >
            <div className="flex items-center justify-between text-xs mb-1 gap-2">
              <span className="font-semibold text-white flex items-center gap-1 truncate">
                {hud.lockedTargetName === hud.targetName && <Crosshair className="w-3.5 h-3.5 text-[#f43f5e] shrink-0" />}
                <span className="truncate">{hud.targetName}</span>
                {hud.targetParryable && (
                  <span className="text-[10px] font-display font-black text-[#fde047] shrink-0">PARRY!</span>
                )}
              </span>
              <span className="font-mono-num text-[#fb7185] shrink-0">
                {hud.targetHp}/{hud.targetMaxHp}
              </span>
            </div>
            <div className="h-1.5 bg-[#070c17] rounded-sm overflow-hidden">
              <div
                className="h-full bg-[#f43f5e]"
                style={{ width: `${(hud.targetHp / Math.max(1, hud.targetMaxHp)) * 100}%` }}
              />
            </div>
            {/* Target White Vibration Strength Bar */}
            {hud.targetMaxStagger > 0 && (
              <div className="mt-1 h-[3px] bg-[#070c17] rounded-xs overflow-hidden">
                <div
                  className="h-full bg-white/90 transition-[width] duration-100"
                  style={{ width: `${Math.max(0, Math.min(100, (hud.targetStagger / Math.max(1, hud.targetMaxStagger)) * 100))}%` }}
                />
              </div>
            )}
          </div>
        ) : null}

        <div className="hidden sm:flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-[#0b1324]/86 border border-[#d4af72]/25 text-xs text-[#f1ece1] shadow-md">
          <span className="font-semibold text-[#e8c584] whitespace-nowrap">{hud.zoneName}</span>
          <span aria-hidden="true" className="text-white/40">
            ·
          </span>
          <span className="truncate">
            {hud.activeQuestTitle} ({hud.activeQuestProgress}/{hud.activeQuestTarget})
          </span>
        </div>
      </div>

      {/* TOP-RIGHT CLUSTER: Minimap & Utility Icon Buttons */}
      <div className="absolute top-3 right-3 sm:top-5 sm:right-5 flex flex-col items-end gap-2.5">
        {/* Compact Utility Controls (tight 34px icons on mobile, roomy on desktop) */}
        <div className="pointer-events-auto flex items-center gap-1 sm:gap-1.5">
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenCustomize();
            }}
            aria-label="Kustomisasi Karakter [C]"
            title="Kustomisasi Karakter [C]"
            className="h-8 w-8 sm:h-9 sm:w-auto sm:px-2.5 rounded-lg bg-[#0b1324]/92 hover:bg-[#172542] border border-[#d4af72]/35 text-xs font-semibold text-[#f5f3ef] inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-[#38bdf8]" />
            <span className="hidden md:inline">Karakter</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenGuild();
            }}
            aria-label="Guild Hall [G]"
            title="Guild Hall [G]"
            className="h-8 w-8 sm:h-9 sm:w-auto sm:px-2.5 rounded-lg bg-[#0b1324]/92 hover:bg-[#172542] border border-[#d4af72]/35 text-xs font-semibold text-[#f5f3ef] inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Shield className="w-4 h-4 text-[#e8c584]" />
            <span className="hidden md:inline">Guild</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenCoop();
            }}
            aria-label="Mode Co-op Multiplayer [M]"
            title="Mode Co-op Multiplayer [M]"
            className="h-8 px-2 sm:h-9 sm:px-2.5 rounded-lg bg-[#0b1324]/92 hover:bg-[#172542] border border-[#d4af72]/35 text-xs font-semibold text-[#f5f3ef] inline-flex items-center justify-center gap-1 sm:gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Users className="w-4 h-4 text-[#34d399]" />
            <span className="hidden md:inline">Co-op</span>
            <span className="font-mono-num text-[11px] text-[#7dd3fc]">{onlineCount}</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenForge();
            }}
            aria-label="Bengkel Tempa & Misi [U]"
            title="Bengkel Tempa & Misi [U]"
            className="h-8 w-8 sm:h-9 sm:w-auto sm:px-2.5 rounded-lg bg-[#0b1324]/92 hover:bg-[#172542] border border-[#f59e0b]/45 text-xs font-semibold text-[#fde68a] inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Hammer className="w-4 h-4 text-[#fbbf24]" />
            <span className="hidden lg:inline">Tempa</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onCycleTimeOfDay();
            }}
            aria-label="Ganti Waktu Langit (Pagi/Senja/Malam)"
            title={
              hud.timeOfDay === 'day'
                ? 'Langit: Pagi Cerah (klik untuk Senja)'
                : hud.timeOfDay === 'sunset'
                  ? 'Langit: Senja Sakura (klik untuk Malam)'
                  : 'Langit: Malam Bintang (klik untuk Pagi)'
            }
            className="hidden sm:flex w-9 h-9 rounded-lg bg-[#0b1324]/92 hover:bg-[#172542] border border-white/15 text-[#fde68a] items-center justify-center transition-colors cursor-pointer"
          >
            {hud.timeOfDay === 'day' ? (
              <Sun className="w-4 h-4 text-[#fbbf24]" />
            ) : hud.timeOfDay === 'sunset' ? (
              <Sunrise className="w-4 h-4 text-[#fb923c]" />
            ) : (
              <Moon className="w-4 h-4 text-[#93c5fd]" />
            )}
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            aria-label={muted ? 'Aktifkan Suara' : 'Matikan Suara'}
            title={muted ? 'Aktifkan Suara' : 'Matikan Suara'}
            className="hidden sm:flex w-9 h-9 rounded-lg bg-[#0b1324]/92 hover:bg-[#172542] border border-white/15 text-[#cbd5e1] items-center justify-center transition-colors cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            aria-label="Jeda Permainan [Esc]"
            title="Jeda Permainan [Esc]"
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-[#0b1324]/92 hover:bg-[#172542] border border-white/15 text-[#cbd5e1] flex items-center justify-center transition-colors cursor-pointer"
          >
            <Pause className="w-4 h-4" />
          </button>
        </div>

        {/* Live World Minimap (hidden on extra-small mobile to stay under 15% sticky budget) */}
        <div className="hidden sm:flex flex-col items-end gap-1.5">
          <div
            className="relative w-32 h-32 rounded-full bg-[#0b1526]/92 border-2 border-[#d4af72]/50 overflow-hidden shadow-lg"
            aria-label="Peta Mini Aetheria"
          >
            {/* Cardinal compass markings */}
            <span className="absolute top-1 left-1/2 -translate-x-1/2 text-[9px] font-bold text-[#e8c584]">
              U
            </span>
            <span className="absolute bottom-1 left-1/2 -translate-x-1/2 text-[9px] text-white/40">
              S
            </span>
            {/* Minimap world blips */}
            {hud.minimapBlips.map((b, idx) => {
              const rx = ((b.x - hud.playerX) / 90) * 58 + 64;
              const ry = ((b.z - hud.playerZ) / 90) * 58 + 64;
              if (rx < 6 || rx > 122 || ry < 6 || ry > 122) return null;
              const color =
                b.kind === 'boss'
                  ? '#ef4444'
                  : b.kind === 'ally'
                    ? '#34d399'
                    : b.kind === 'landmark'
                      ? '#38bdf8'
                      : b.kind === 'chest'
                        ? '#fde047'
                        : b.kind === 'npc'
                          ? '#fb923c'
                          : '#f87171';
              const size = b.kind === 'boss' ? 8 : b.kind === 'landmark' || b.kind === 'npc' ? 7 : 5;
              return (
                <div
                  key={idx}
                  className="absolute rounded-full -translate-x-1/2 -translate-y-1/2"
                  style={{ left: rx, top: ry, width: size, height: size, backgroundColor: color }}
                />
              );
            })}
            {/* Player center marker */}
            <div
              className="absolute left-1/2 top-1/2 w-2.5 h-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white border border-[#0b1220]"
            />
          </div>
          <div className="px-2.5 py-0.5 rounded-md bg-[#0b1324]/86 border border-white/10 text-[10px] text-[#e2e8f0] font-mono-num">
            {roomCode} · {wsConnected ? 'Co-op Aktif' : 'Offline'}
          </div>
        </div>

        {/* 3-Resonator Quick-Swap Squad Roster + Concerto Intro Energy (Desktop/Tablet) */}
        {hud.partySlots.length > 0 && (
          <div className="hidden sm:flex flex-col items-end gap-1.5 pointer-events-auto mt-0.5">
            <div className="flex items-center justify-between w-[166px] px-2 py-0.5 rounded bg-[#0b1324]/88 border border-white/10 text-[10px]">
              <span className={introReady ? 'font-display font-extrabold text-[#fde047]' : 'text-[#9fb2cc] font-semibold'}>
                {introReady ? 'INTRO SIAP! [Z]' : 'Concerto [Z]'}
              </span>
              <span className="font-mono-num text-[#7dd3fc]">{concertoPct}%</span>
            </div>
            <div className="w-[166px] h-1 bg-[#070c17] rounded-full overflow-hidden">
              <div
                className={`h-full transition-[width] duration-150 ${introReady ? 'bg-[#fde047]' : 'bg-[#38bdf8]'}`}
                style={{ width: `${concertoPct}%` }}
              />
            </div>
            <div className="flex flex-col gap-1 w-[166px]">
              {hud.partySlots.map((slot) => {
                const slotHpPct = Math.max(0, Math.min(100, (slot.hp / Math.max(1, slot.maxHp)) * 100));
                return (
                  <button
                    key={slot.index}
                    type="button"
                    tabIndex={-1}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onSwapResonator(slot.index);
                    }}
                    aria-label={`Tukar ke Resonator ${slot.name} (${CLASS_DEFINITIONS[slot.classId].name})`}
                    className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg border text-left transition-all cursor-pointer ${
                      slot.isActive
                        ? 'bg-[#162744]/95 border-[#e8c584] shadow-[0_0_12px_rgba(232,197,132,0.28)]'
                        : introReady
                          ? 'bg-[#1c1a0e]/92 hover:bg-[#2a2614] border-[#fde047]/70'
                          : 'bg-[#0b1324]/86 hover:bg-[#132038] border-white/12'
                    }`}
                  >
                    <div
                      className="w-6 h-6 rounded flex items-center justify-center shrink-0 border border-white/15"
                      style={{ backgroundColor: `${slot.accentColor}22` }}
                    >
                      <ClassCrestIcon classId={slot.classId} className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-semibold text-white truncate">{slot.name}</span>
                        <span className="font-mono-num text-[9px] text-[#e8c584]">
                          {slot.isActive ? 'AKTIF' : slot.swapCooldown > 0 ? `${slot.swapCooldown.toFixed(1)}s` : `F${slot.index + 1}`}
                        </span>
                      </div>
                      <div className="h-1 mt-1 bg-[#070c17] rounded-full overflow-hidden">
                        <div
                          className="h-full"
                          style={{
                            width: `${slotHpPct}%`,
                            backgroundColor: slot.isActive ? '#22c55e' : slot.accentColor,
                          }}
                        />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* BOTTOM-LEFT: Collapsible World/Party Chat Drawer */}
      <div className="absolute bottom-4 left-4 hidden sm:flex flex-col items-start gap-2 pointer-events-auto">
        {chatOpen && (
          <div className="w-[310px] bg-[#0b1324]/92 border border-[#d4af72]/30 rounded-lg overflow-hidden shadow-xl">
            <div className="px-3 py-2 border-b border-white/10 flex items-center justify-between text-xs">
              <span className="font-semibold text-[#e8c584]">Obrolan Dunia · {roomCode}</span>
              <button
                type="button"
                onClick={onToggleChat}
                className="text-[#94a3b8] hover:text-white cursor-pointer"
              >
                Tutup
              </button>
            </div>
            <div className="h-36 overflow-y-auto anime-scroll p-2.5 space-y-1.5 text-xs">
              {chatMessages.length === 0 ? (
                <p className="text-[#94a3b8]">Belum ada pesan. Sapa petualang lain di saluran ini.</p>
              ) : (
                chatMessages.map((m) => (
                  <div key={m.id} className="leading-snug">
                    {m.channel === 'system' ? (
                      <span className="text-[#fbbf24] font-medium">{m.text}</span>
                    ) : (
                      <>
                        <span className="font-semibold text-[#7dd3fc]">
                          {m.guildTag ? `[${m.guildTag}] ` : ''}
                          {m.senderName}:{' '}
                        </span>
                        <span className="text-[#e2e8f0]">{m.text}</span>
                      </>
                    )}
                  </div>
                ))
              )}
            </div>
            <form onSubmit={handleChatSubmit} className="flex border-t border-white/10 bg-[#080e1b]">
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                maxLength={180}
                placeholder="Ketik pesan..."
                className="flex-1 bg-transparent px-3 py-2 text-xs text-white focus:outline-none"
              />
              <button
                type="submit"
                aria-label="Kirim pesan obrolan"
                className="px-3 text-[#d4af72] hover:text-white cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        )}
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleChat();
          }}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0b1324]/90 hover:bg-[#16233b] border border-white/15 text-xs font-medium text-[#dbe7f5] cursor-pointer"
        >
          <MessageSquare className="w-3.5 h-3.5 text-[#38bdf8]" />
          {chatOpen ? 'Sembunyikan Chat' : 'Obrolan [T]'}
        </button>
      </div>

      {/* CONTEXTUAL INTERACT PROMPT ([E] Treasure Chest / Master Elara) & Gliding Hint */}
      {(hud.nearbyInteractLabel || hud.isGliding) && (
        <div className="absolute bottom-24 sm:bottom-28 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5">
          {hud.nearbyInteractLabel && (
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onTriggerInteract();
              }}
              className="pointer-events-auto px-4 py-2 rounded-lg bg-[#0d182d]/95 hover:bg-[#17284a] border border-[#fde047]/70 text-xs sm:text-sm font-display font-bold text-[#fef08a] shadow-xl cursor-pointer whitespace-nowrap"
            >
              {hud.nearbyInteractLabel}
            </button>
          )}
          {hud.isGliding && (
            <span className="text-[11px] font-display font-bold text-[#7dd3fc] hud-text-stroke">
              Sayap Aether Aktif · Lepas Spasi untuk Turun
            </span>
          )}
        </div>
      )}

      {/* BOTTOM-CENTER: Forte Circuit Energy Bar + Real-Time Resonator Action Skill Bar */}
      <div className="absolute bottom-3 sm:bottom-4 left-1/2 -translate-x-1/2 max-w-[98vw] flex flex-col items-center gap-1.5">
        {/* Forte Circuit Gauge Bar */}
        <div className="w-[230px] sm:w-[330px] flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#0b1324]/88 border border-white/12">
          <span
            className={`text-[9px] sm:text-[10px] font-display font-extrabold tracking-wide whitespace-nowrap ${
              forteReady ? 'text-[#fde047]' : 'text-[#7dd3fc]'
            }`}
          >
            {forteReady ? 'FORTE SIAP! [K]' : 'FORTE CIRCUIT'}
          </span>
          <div className="relative flex-1 h-1.5 bg-[#070c17] rounded-full overflow-hidden">
            <div
              className={`h-full transition-[width] duration-150 ${
                forteReady ? 'bg-[#fde047]' : 'bg-[#38bdf8]'
              }`}
              style={{ width: `${fortePct}%` }}
            />
          </div>
          <span className="font-mono-num text-[9px] sm:text-[10px] text-[#e2e8f0] shrink-0">{fortePct}%</span>
        </div>

        {/* Action Skill Dock */}
        <div className="pointer-events-auto flex items-end gap-[3px] sm:gap-2 px-1.5 py-1.5 sm:px-3 sm:py-2 rounded-xl bg-[#0b1324]/92 border border-[#d4af72]/35 shadow-2xl">
          {/* Basic Combo Attack [Klik/J] */}
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onTriggerAttack();
            }}
            aria-label="Serangan Kombo & Parry [Klik/J]"
            title="Serangan Kombo 3-Hit / Parry Cincin Emas [Klik Kiri / J]"
            className={`relative w-9 h-11 sm:w-14 sm:h-14 rounded-lg border flex flex-col items-center justify-center transition-colors cursor-pointer shrink-0 ${
              hud.counterReady
                ? 'bg-[#17365c] border-[#38bdf8] shadow-[0_0_12px_rgba(56,189,248,0.45)]'
                : 'bg-[#162440] hover:bg-[#21355c] border-[#d4af72]/55'
            }`}
          >
            <Swords className="w-4 h-4 sm:w-5 sm:h-5 text-[#f8fafc]" />
            <span className="text-[9px] font-mono-num text-[#e8c584] mt-0.5">
              {hud.comboStep > 0 ? `x${hud.comboStep}` : 'J'}
            </span>
          </button>

          {/* Heavy Guard-Breaker / Forte Circuit Burst [Klik Kanan/K] */}
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onTriggerHeavyAttack();
            }}
            aria-label={forteReady ? 'Ledakan Forte Circuit [K]' : 'Serangan Heavy Pemecah Vibrasi [K]'}
            title={
              forteReady
                ? 'FORTE CIRCUIT BURST! [K] — Ledakan 3.1x ATK pemecah Vibrasi!'
                : 'Serangan Heavy Pemecah Vibrasi [Klik Kanan / K]'
            }
            className={`relative w-9 h-11 sm:w-14 sm:h-14 rounded-lg border flex flex-col items-center justify-center transition-colors cursor-pointer shrink-0 ${
              forteReady
                ? 'bg-[#3e2b07] hover:bg-[#523909] border-[#fde047] shadow-[0_0_14px_rgba(253,224,71,0.5)]'
                : hud.heavyCooldown > 0
                  ? 'bg-[#090f1d] border-white/10 opacity-65'
                  : 'bg-[#2b1a14] hover:bg-[#3f251b] border-[#f59e0b]/60'
            }`}
          >
            <Zap className={`w-4 h-4 sm:w-5 sm:h-5 ${forteReady ? 'text-[#fde047]' : 'text-[#fbbf24]'}`} />
            <span className="text-[8px] sm:text-[9px] font-mono-num text-[#fde68a] mt-0.5">
              {forteReady ? 'FORTE' : hud.heavyCooldown > 0 ? `${hud.heavyCooldown.toFixed(1)}s` : 'K'}
            </span>
          </button>

          {/* 3 Active Resonator Class Skills + 4th Skill Icon */}
          {cls.skills.map((skill, idx) => {
            const cd = hud.cooldowns[idx];
            const notEnoughMp = hud.mp < skill.mpCost;
            const disabled = cd > 0 || notEnoughMp;
            const iconMap = [
              '/ui_icons/skill_1_crescent_slash.png',
              '/ui_icons/skill_2_wind_vortex.png',
              '/ui_icons/skill_3_aether_shield.png',
              '/ui_icons/skill_4_meteor_blade.png',
            ];
            return (
              <button
                key={skill.id}
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onTriggerSkill(skill.slot);
                }}
                aria-label={`${skill.name} [${skill.keyLabel}] - ${skill.roleClue}`}
                title={`${skill.name} · ${skill.roleClue} (${skill.mpCost} MP)`}
                className={`relative w-10 h-11 sm:w-16 sm:h-14 rounded-lg border flex flex-col items-center justify-center px-0.5 sm:px-1 transition-colors cursor-pointer shrink-0 overflow-hidden ${
                  disabled
                    ? 'bg-[#090f1d] border-white/10 opacity-65'
                    : 'bg-[#0c162b] hover:bg-[#162747] border-[#e8c584]/50 shadow-[0_0_12px_rgba(56,189,248,0.2)]'
                }`}
              >
                <img
                  src={iconMap[idx] ?? iconMap[3]}
                  alt=""
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                  className="w-5 h-5 sm:w-7 sm:h-7 object-contain pointer-events-none"
                />
                <span
                  className="text-[8px] sm:text-[10px] font-semibold leading-tight text-center truncate w-full"
                  style={{ color: skill.vfxColor }}
                >
                  {skill.name.split(' ')[0]}
                </span>
                <span className="text-[8px] sm:text-[9px] font-mono-num text-[#94a3b8]">
                  {cd > 0 ? `${cd.toFixed(1)}s` : `${skill.mpCost}MP`}
                </span>
                <span className="hidden sm:inline absolute top-0.5 left-1 text-[9px] font-mono-num text-[#e8c584]">
                  {skill.keyLabel}
                </span>
              </button>
            );
          })}

          {/* Holographic 3D Echo Summon [Q] */}
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onTriggerEcho();
            }}
            aria-label={`Panggil Echo ${hud.equippedEchoName} [Q]`}
            title={`Panggil Echo Hologram: ${hud.equippedEchoName} [Q]`}
            className={`relative w-9 h-11 sm:w-14 sm:h-14 rounded-lg border flex flex-col items-center justify-center transition-colors cursor-pointer shrink-0 ${
              hud.echoCooldown > 0
                ? 'bg-[#090f1d] border-white/10 opacity-65'
                : 'bg-[#0f263b] hover:bg-[#163856] border-[#38bdf8]/65'
            }`}
          >
            <Ghost className="w-4 h-4 sm:w-5 sm:h-5 text-[#7dd3fc]" />
            <span className="text-[8px] sm:text-[9px] font-mono-num text-[#bae6fd] mt-0.5 truncate max-w-[90%]">
              {hud.echoCooldown > 0 ? `${hud.echoCooldown.toFixed(0)}s` : 'Q'}
            </span>
          </button>

          {/* Aether Overdrive Awakening [R] */}
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onTriggerOverdrive();
            }}
            aria-label={`Aether Overdrive [R] ${hud.aetherGauge}%`}
            title="Aether Overdrive [R] — Penuh di 100%: +35% ATK & Kecepatan selama 10 detik!"
            className={`relative overflow-hidden w-9 h-11 sm:w-14 sm:h-14 rounded-lg border flex flex-col items-center justify-center transition-colors cursor-pointer shrink-0 ${
              hud.overdriveTimer > 0
                ? 'bg-[#422a06] border-[#fde047] shadow-[0_0_16px_rgba(253,224,71,0.55)]'
                : hud.aetherGauge >= 100
                  ? 'bg-[#382307] hover:bg-[#4f330a] border-[#fde047] shadow-[0_0_14px_rgba(251,191,36,0.45)]'
                  : 'bg-[#0c1426] border-white/15 opacity-80'
            }`}
          >
            <div
              className="absolute inset-x-0 bottom-0 bg-[#f59e0b]/25 pointer-events-none"
              style={{ height: `${hud.overdriveTimer > 0 ? 100 : hud.aetherGauge}%` }}
            />
            <Flame className={`relative z-10 w-4 h-4 sm:w-5 sm:h-5 ${hud.aetherGauge >= 100 || hud.overdriveTimer > 0 ? 'text-[#fde047]' : 'text-[#94a3b8]'}`} />
            <span className="relative z-10 text-[8px] sm:text-[9px] font-mono-num text-[#fef08a] mt-0.5">
              {hud.overdriveTimer > 0 ? `${hud.overdriveTimer.toFixed(0)}s` : hud.aetherGauge >= 100 ? 'R!' : `${hud.aetherGauge}%`}
            </span>
          </button>

          {/* Mobile Quick-Swap Resonator Button [Z] (visible on small screens where right party strip is hidden) */}
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onSwapNextResonator();
            }}
            aria-label="Tukar Resonator & Intro Skill [Z]"
            title="Tukar Resonator [Z]"
            className={`flex sm:hidden relative w-9 h-11 rounded-lg border flex-col items-center justify-center cursor-pointer shrink-0 ${
              introReady
                ? 'bg-[#3b2c0a] border-[#fde047] text-[#fef08a]'
                : 'bg-[#162440] border-[#7dd3fc]/45 text-[#7dd3fc]'
            }`}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span className="font-mono-num text-[8px] mt-0.5">{introReady ? 'INTRO' : 'Z'}</span>
          </button>

          {/* Health Potion [4] */}
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onTriggerPotion();
            }}
            aria-label={`Ramuan HP [4] tersisa ${hud.potions}`}
            title="Ramuan HP [4]"
            className="relative w-8 h-11 sm:w-12 sm:h-14 rounded-lg bg-[#122620] hover:bg-[#1a382f] border border-[#34d399]/40 flex flex-col items-center justify-center cursor-pointer shrink-0"
          >
            <span className="text-[10px] sm:text-xs font-bold text-[#34d399]">HP+</span>
            <span className="font-mono-num text-[9px] sm:text-[10px] text-white">x{hud.potions}</span>
            <span className="hidden sm:inline absolute top-0.5 left-1 text-[9px] font-mono-num text-[#a7f3d0]">4</span>
          </button>

          {/* Evade Dash [Shift] */}
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onTriggerDash();
            }}
            aria-label="Dash Menghindar [Shift]"
            title="Dash Menghindar (Slow-Mo Hindaran Sempurna) [Shift]"
            className="hidden sm:flex relative w-12 h-14 rounded-lg bg-[#162033] hover:bg-[#23324d] border border-white/20 flex-col items-center justify-center cursor-pointer shrink-0"
          >
            <Wind className="w-4 h-4 text-[#7dd3fc]" />
            <span className="font-mono-num text-[9px] text-[#cbd5e1] mt-0.5">
              {hud.dashCooldown > 0 ? `${hud.dashCooldown.toFixed(1)}s` : 'Shift'}
            </span>
          </button>

          {/* Target Lock-On [Tab] (desktop & tablet) */}
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onTriggerCycleLock();
            }}
            aria-label="Kunci Target Musuh [Tab]"
            title="Kunci / Ganti Target [Tab / F]"
            className={`hidden sm:flex relative w-12 h-14 rounded-lg border flex-col items-center justify-center cursor-pointer shrink-0 transition-colors ${
              hud.lockedTargetName
                ? 'bg-[#2a121d] border-[#f43f5e]/70 text-[#fda4af]'
                : 'bg-[#162033] hover:bg-[#23324d] border-white/20 text-[#cbd5e1]'
            }`}
          >
            <Crosshair className="w-4 h-4" />
            <span className="font-mono-num text-[9px] mt-0.5">Tab</span>
          </button>
        </div>
      </div>
    </div>
  );
});
