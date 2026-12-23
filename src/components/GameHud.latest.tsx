import { memo, useState } from 'react';
import {
  Compass,
  Cpu,
  Crosshair,
  Flame,
  Ghost,
  Hammer,
  Maximize2,
  MessageSquare,
  Minimize2,
  Moon,
  Navigation,
  Pause,
  Radio,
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
  CoopRallyPing,
  EliteAffixId,
  EnemyBarProjection,
  FloatingDamage,
  GuildInfo,
  HudSnapshot,
  RemotePlayerState,
} from '../types/game';
import type { RemoteLabelProjection } from '../game/AetheriaEngine';
import {
  CLASS_DEFINITIONS,
  CLASS_ELEMENTS,
  ELEMENT_COLORS,
  ELEMENT_LABELS,
  ELITE_AFFIX_DEFINITIONS,
  xpRequiredForLevel,
} from '../game/combatMath';
import { ClassCrestIcon } from './GameIcons';

const ELITE_AFFIX_ICONS: Record<EliteAffixId, string> = {
  stormhaste: '⚡',
  voidshield: '🛡',
  glacial: '❄',
  emberbrand: '🔥',
};

const COMBO_PIPS = [1, 2, 3, 4, 5] as const;

export interface GameHudProps {
  character: CharacterProfile;
  guild: GuildInfo | null;
  hud: HudSnapshot;
  floatingDamages: FloatingDamage[];
  enemyBars: EnemyBarProjection[];
  remoteLabels: RemoteLabelProjection[];
  roomCode: string;
  wsConnected: boolean;
  onlineCount: number;
  isMobileUi: boolean;
  isFullscreen: boolean;
  pingMs: number;
  remotePlayers: RemotePlayerState[];
  activeRallyPing: CoopRallyPing | null;
  chatMessages: ChatMessage[];
  chatOpen: boolean;
  muted: boolean;
  vrmDebugOpen: boolean;
  onToggleVrmDebug: () => void;
  onToggleFullscreen: () => void;
  onSendQuickRally: () => void;
  onAcceptRallyPing: (ping: CoopRallyPing) => void;
  onToggleChat: () => void;
  onSendChat: (text: string) => void;
  onOpenCustomize: () => void;
  onOpenGuild: () => void;
  onOpenCoop: () => void;
  onOpenForge: () => void;
  onOpenWaypoints: () => void;
  onOpenAbyss: () => void;
  onCycleTimeOfDay: () => void;
  onCycleDifficulty: () => void;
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
  isMobileUi,
  isFullscreen,
  pingMs,
  remotePlayers,
  activeRallyPing,
  chatMessages,
  chatOpen,
  muted,
  vrmDebugOpen,
  onToggleVrmDebug,
  onToggleFullscreen,
  onSendQuickRally,
  onAcceptRallyPing,
  onToggleChat,
  onSendChat,
  onOpenCustomize,
  onOpenGuild,
  onOpenCoop,
  onOpenForge,
  onOpenWaypoints,
  onOpenAbyss,
  onCycleTimeOfDay,
  onCycleDifficulty,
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
  const activeElement = hud.activeElement ?? CLASS_ELEMENTS[activeClassId];
  const activeElementColor = ELEMENT_COLORS[activeElement];
  const activeElementLabel = ELEMENT_LABELS[activeElement];
  const equippedEchoLevel = hud.equippedEchoLevel ?? character.echoRelics?.[hud.equippedEchoId] ?? 1;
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
  const displayFps = Math.max(1, Math.round(hud.fps ?? 60));
  const displayPing = Math.max(1, Math.round(pingMs || 0));
  const coopBonusPct = hud.coopAtkBonusPct ?? 0;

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
      {lowHp ? (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            boxShadow: 'inset 0 0 95px rgba(220, 38, 38, 0.55)',
          }}
        />
      ) : null}

      {/* WuWa-Style Extreme Evasion Time-Slow Peripheral Aura & Kinetic Indicator */}
      {hud.slowMoActive ? (
        <>
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              boxShadow:
                'inset 0 0 120px rgba(56, 189, 248, 0.52), inset 0 0 210px rgba(99, 102, 241, 0.34)',
            }}
          />
          <div className="absolute top-14 left-1/2 -translate-x-1/2 pointer-events-none flex flex-col items-center gap-1">
            <div className="px-3 py-0.5 rounded bg-[#071124]/90 border border-[#38bdf8]/80 shadow-[0_0_20px_rgba(56,189,248,0.55)]">
              <span className="text-[10px] sm:text-xs font-display font-black tracking-[0.22em] text-[#bae6fd] uppercase">
                EXTREME EVASION · TIME SLOW
              </span>
            </div>
            <div className="w-36 h-1 rounded-full bg-[#091529]/85 overflow-hidden border border-[#38bdf8]/45">
              <div
                className="h-full bg-gradient-to-r from-[#38bdf8] via-[#818cf8] to-[#e0f2fe]"
                style={{ width: `${Math.round((hud.slowMoProgress ?? 1) * 100)}%` }}
              />
            </div>
          </div>
        </>
      ) : null}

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
        const affixDef = eb.eliteAffix ? ELITE_AFFIX_DEFINITIONS[eb.eliteAffix] : null;
        const affixColor = affixDef?.color ?? '#c084fc';
        const affixIcon = eb.eliteAffix
          ? ELITE_AFFIX_ICONS[eb.eliteAffix]
          : eb.eliteLabel?.includes('Blink')
            ? '⚡'
            : eb.eliteLabel?.includes('Shield')
              ? '🛡'
              : eb.eliteLabel?.includes('Frost')
                ? '❄'
                : '🔥';
        const hasLeadingEmoji = eb.eliteLabel ? /^[^\w\s]/.test(eb.eliteLabel.trim()) : false;
        const primerColor = eb.primedElement ? ELEMENT_COLORS[eb.primedElement] : null;
        const primerTag = eb.primedElement ? ELEMENT_LABELS[eb.primedElement].toUpperCase() : null;

        return (
          <div
            key={eb.id}
            className="absolute -translate-x-1/2 -translate-y-full pointer-events-none flex flex-col items-center"
            style={{ left: eb.screenX, top: eb.screenY }}
          >
            {eb.eliteLabel ? (
              <span
                className="mb-0.5 px-1.5 py-[1px] rounded-full text-[9px] font-display font-extrabold tracking-wide bg-[#080e1c]/92 border whitespace-nowrap shadow-sm"
                style={{
                  color: affixColor,
                  borderColor: `${affixColor}88`,
                  boxShadow: `0 0 8px ${affixColor}40`,
                }}
              >
                {hasLeadingEmoji ? eb.eliteLabel : `${affixIcon} ${eb.eliteLabel}`}
              </span>
            ) : null}
            <div className="flex items-center gap-1 mb-0.5 whitespace-nowrap">
              {eb.isLocked ? <Crosshair className="w-3 h-3 text-[#f43f5e]" /> : null}
              <span
                className={`text-[10px] font-semibold hud-text-stroke ${
                  eb.isLocked ? 'text-[#fda4af]' : 'text-white/95'
                }`}
              >
                {eb.name}
              </span>
              {primerTag && primerColor ? (
                <span
                  className="px-1 py-[0.5px] rounded text-[8px] font-display font-black tracking-wider bg-[#070c18]/92 border"
                  style={{
                    color: primerColor,
                    borderColor: `${primerColor}90`,
                    boxShadow: `0 0 8px ${primerColor}55`,
                  }}
                >
                  {primerTag}
                </span>
              ) : null}
              {eb.isParryable && !eb.isStaggered ? (
                <span className="text-[9px] font-display font-black text-[#fde047] hud-text-stroke">
                  PARRY!
                </span>
              ) : null}
              {eb.isStaggered ? (
                <span className="text-[9px] font-display font-extrabold text-[#fde047] hud-text-stroke">
                  BREAK!
                </span>
              ) : null}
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
              {fd.label ? (
                <span className="block text-[10px] text-[#fde047] leading-none mb-0.5">{fd.label}</span>
              ) : null}
              {fd.isHeal ? `+${fd.amount}` : fd.isPlayerHit ? `-${fd.amount}` : fd.amount}
              {fd.isCrit ? '!' : ''}
            </>
          )}
        </div>
      ))}

      {/* RIGHT-MID ANIME HIT COMBO, ELEMENTAL REACTION, OVERDRIVE & COUNTER CALLOUT */}
      {hud.hitComboCount >= 2 || hud.counterReady || hud.overdriveTimer > 0 || Boolean(hud.lastReactionLabel) ? (
        <div
          className={`absolute flex flex-col items-end gap-1 pointer-events-none ${
            isMobileUi
              ? 'right-36 bottom-16 scale-90 origin-bottom-right'
              : 'right-4 sm:right-6 top-1/2 -translate-y-1/2 sm:top-auto sm:translate-y-0 sm:bottom-28'
          }`}
        >
          {hud.lastReactionLabel ? (
            <div className="px-2 py-0.5 sm:px-2.5 sm:py-1 rounded bg-[#1e1038]/95 border border-[#c084fc] text-[10px] sm:text-[11px] font-display font-extrabold text-[#f5d0fe] tracking-wide shadow-[0_0_12px_rgba(192,132,252,0.45)]">
              {hud.lastReactionLabel}
            </div>
          ) : null}
          {hud.overdriveTimer > 0 ? (
            <div className="px-2 py-0.5 sm:px-2.5 sm:py-1 rounded bg-[#332205]/95 border border-[#fde047] text-[10px] sm:text-[11px] font-display font-extrabold text-[#fef08a] tracking-wide shadow-lg">
              AETHER OVERDRIVE · {hud.overdriveTimer.toFixed(1)}s
            </div>
          ) : null}
          {hud.hitComboCount >= 2 ? (
            <div className="text-right">
              <div className="flex items-baseline justify-end gap-1.5">
                <span className="font-display font-extrabold text-2xl sm:text-4xl text-white hud-text-stroke leading-none">
                  {hud.hitComboCount}
                </span>
                <span className="font-display font-bold text-xs sm:text-sm text-[#e8c584] hud-text-stroke">
                  HIT
                </span>
                {hud.comboRank ? (
                  <span
                    className={`font-display font-black text-xl sm:text-3xl hud-text-stroke leading-none ${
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
                ) : null}
              </div>
              <div className="h-1 w-20 sm:w-24 ml-auto bg-[#0b1324]/80 rounded-full overflow-hidden mt-1">
                <div
                  className="h-full bg-[#f59e0b]"
                  style={{ width: `${Math.min(100, (hud.hitComboCount / 14) * 100)}%` }}
                />
              </div>
            </div>
          ) : null}
          {hud.counterReady ? (
            <div className="px-2 py-0.5 sm:px-2.5 sm:py-1 rounded bg-[#0c2340]/95 border border-[#38bdf8] text-[10px] sm:text-[11px] font-display font-extrabold text-[#7dd3fc] tracking-wide shadow-lg">
              COUNTER SIAP! [J / K]
            </div>
          ) : null}
        </div>
      ) : null}

      {/* TOP-LEFT CLUSTER: Anime Hero Vitality Plaque + Co-op Party Ally Mini-Frames */}
      <div
        className={`absolute flex flex-col gap-1.5 ${
          isMobileUi ? 'top-2 left-2.5 w-[186px]' : 'top-3 left-3 sm:top-5 sm:left-5 w-[186px] sm:w-[310px]'
        }`}
      >
        <div
          className={`bg-[#0b1324]/92 border border-[#d4af72]/35 rounded-lg shadow-lg ${
            isMobileUi ? 'p-1.5' : 'p-2 sm:p-3'
          }`}
        >
          <div className="flex items-center gap-2">
            <div
              className={`rounded-md bg-[#132038] border border-[#d4af72]/50 flex items-center justify-center shrink-0 ${
                isMobileUi ? 'w-7 h-7' : 'w-8 h-8 sm:w-10 sm:h-10'
              }`}
            >
              <ClassCrestIcon
                classId={activeClassId}
                className={isMobileUi ? 'w-4 h-4' : 'w-5 h-5 sm:w-6 sm:h-6'}
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-1">
                <span
                  className={`font-display font-bold text-white truncate ${
                    isMobileUi ? 'text-[11px]' : 'text-xs sm:text-sm'
                  }`}
                >
                  {guild && hud.activeSlotIndex === 0 ? `[${guild.tag}] ` : ''}
                  {activeName}
                </span>
                <span className="font-mono-num text-[10px] sm:text-xs font-bold text-[#e8c584] shrink-0">
                  Lv.{character.level}
                </span>
              </div>
              <div className="flex items-center gap-1 text-[9px] sm:text-[11px] text-[#9fb2cc] min-w-0">
                <span className="truncate font-medium text-[#cbd5e1]">{cls.name}</span>
                <span
                  className="inline-flex items-center px-1 py-[0.5px] rounded text-[8px] sm:text-[9px] font-display font-extrabold border whitespace-nowrap shrink-0"
                  style={{
                    color: activeElementColor,
                    borderColor: `${activeElementColor}66`,
                    backgroundColor: `${activeElementColor}1c`,
                  }}
                >
                  {activeElementLabel}
                </span>
                {!isMobileUi ? (
                  <span
                    className="hidden sm:inline-flex items-center px-1.5 py-[1px] rounded text-[9px] font-semibold border whitespace-nowrap shrink-0"
                    style={{
                      color: cls.accentColor,
                      borderColor: `${cls.accentColor}50`,
                      backgroundColor: `${cls.accentColor}16`,
                    }}
                  >
                    {cls.weaponName}
                  </span>
                ) : null}
                <span aria-hidden="true" className="shrink-0">
                  ·
                </span>
                <span className="font-mono-num text-[#fbbf24] shrink-0">{character.gold}G</span>
              </div>
            </div>
          </div>

          {/* HP Bar with delayed trailing ghost bar */}
          <div className={`${isMobileUi ? 'mt-1.5 space-y-1' : 'mt-2 sm:mt-2.5 space-y-1 sm:space-y-1.5'}`}>
            <div>
              <div className="flex justify-between text-[9px] sm:text-[10px] font-semibold mb-0.5">
                <span className="text-[#94a3b8]">HP</span>
                <span className="font-mono-num text-white">
                  {hud.hp}/{hud.maxHp}
                </span>
              </div>
              <div
                className={`relative bg-[#070c17] rounded-sm overflow-hidden border border-white/10 ${
                  isMobileUi ? 'h-1.5' : 'h-2 sm:h-2.5'
                }`}
              >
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
            <div className="grid grid-cols-2 gap-1.5">
              <div>
                <div className="flex justify-between text-[8px] sm:text-[10px] mb-0.5">
                  <span className="text-[#94a3b8]">MP</span>
                  <span className="font-mono-num text-[#7dd3fc]">{hud.mp}</span>
                </div>
                <div className="h-1 sm:h-1.5 bg-[#070c17] rounded-sm overflow-hidden">
                  <div className="h-full bg-[#38bdf8]" style={{ width: `${mpPct}%` }} />
                </div>
              </div>
              <div>
                <div className="flex justify-between text-[8px] sm:text-[10px] mb-0.5">
                  <span className="text-[#94a3b8]">STM</span>
                  <span
                    className={`font-mono-num ${hud.staminaExhausted ? 'text-[#f87171]' : 'text-[#fde047]'}`}
                  >
                    {hud.staminaExhausted ? 'LELAH' : hud.stamina}
                  </span>
                </div>
                <div className="h-1 sm:h-1.5 bg-[#070c17] rounded-sm overflow-hidden">
                  <div
                    className={`h-full transition-colors ${
                      hud.staminaExhausted ? 'bg-[#ef4444]' : 'bg-[#eab308]'
                    }`}
                    style={{ width: `${stamPct}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Active Buffs & Elemental / Hardcore Combat Debuff Badges */}
            {hud.aegisShieldActive || hud.debuffs.length > 0 ? (
              <div className="flex flex-wrap gap-1 pt-0.5">
                {hud.aegisShieldActive ? (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[8px] sm:text-[9px] font-display font-extrabold tracking-wide border border-[#fde047] bg-gradient-to-r from-[#422a06]/95 to-[#5c3c09]/95 text-[#fef08a] shadow-[0_0_10px_rgba(253,224,71,0.45)] whitespace-nowrap">
                    <Shield className="w-2.5 h-2.5 text-[#fde047] shrink-0" />
                    PERISAI AEGIS
                  </span>
                ) : null}
                {hud.debuffs.map((db) => (
                  <span
                    key={db.id}
                    className="px-1.5 py-0.5 rounded text-[8px] sm:text-[9px] font-display font-bold border bg-[#070c17]/95 whitespace-nowrap"
                    style={{ color: db.color, borderColor: db.color }}
                  >
                    {db.label} {db.remaining.toFixed(1)}s
                  </span>
                ))}
              </div>
            ) : null}

            {/* Thin EXP bar (desktop only) */}
            {!isMobileUi ? (
              <div className="hidden sm:flex items-center gap-2 pt-0.5">
                <span className="text-[10px] text-[#94a3b8]">EXP</span>
                <div className="flex-1 h-1 bg-[#070c17] rounded-full overflow-hidden">
                  <div className="h-full bg-[#d4af72]" style={{ width: `${xpPct}%` }} />
                </div>
                <span className="font-mono-num text-[10px] text-[#d4af72]">{xpPct}%</span>
              </div>
            ) : null}
          </div>
        </div>

        {/* CO-OP PARTY ALLY MINI-FRAMES & PARTY RESONANCE BUFF */}
        {remotePlayers.length > 0 ? (
          <div className="pointer-events-auto bg-[#0a1324]/90 border border-[#34d399]/35 rounded-lg p-1.5 space-y-1 shadow-md">
            <div className="flex items-center justify-between gap-1">
              <div className="flex items-center gap-1 min-w-0">
                <Users className="w-3 h-3 text-[#34d399] shrink-0" />
                <span className="text-[9px] font-display font-bold text-[#a7f3d0] truncate">
                  {coopBonusPct > 0 ? `Party Buff +${coopBonusPct}% ATK` : `Party Co-op (${remotePlayers.length})`}
                </span>
              </div>
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onSendQuickRally();
                }}
                title="Kirim sinyal panggilan lokasi ke tim Co-op"
                style={{ touchAction: 'manipulation' }}
                className="px-1.5 py-0.5 rounded bg-[#142d4c] hover:bg-[#1c3f6b] border border-[#38bdf8]/55 text-[8px] sm:text-[9px] font-display font-bold text-[#bae6fd] whitespace-nowrap shrink-0 cursor-pointer"
              >
                📍 Panggil Tim
              </button>
            </div>

            <div className="space-y-1">
              {remotePlayers.slice(0, 3).map((rp) => {
                const dist = Math.round(Math.hypot(rp.x - hud.playerX, rp.z - hud.playerZ));
                const allyHpPct = Math.max(0, Math.min(100, (rp.hp / Math.max(1, rp.maxHp)) * 100));
                return (
                  <div key={rp.id} className="flex items-center gap-1.5">
                    <ClassCrestIcon classId={rp.classId} className="w-3.5 h-3.5 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between text-[9px] leading-none mb-0.5">
                        <span className="font-semibold text-white truncate">{rp.name}</span>
                        <span
                          className={`font-mono-num shrink-0 ${
                            dist <= 28 ? 'text-[#4ade80]' : 'text-[#94a3b8]'
                          }`}
                        >
                          {dist}m
                        </span>
                      </div>
                      <div className="h-1 bg-[#070c17] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#34d399] transition-[width] duration-150"
                          style={{ width: `${allyHpPct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>

      {/* TOP-CENTER CONTEXTUAL: Co-op Rally Banner, Abyssal Trial Tracker, Boss / Target HP & Active Zone/Quest */}
      <div
        className={`absolute left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5 ${
          isMobileUi
            ? 'top-11 max-w-[48vw]'
            : `${
                hud.debuffs.length > 0 || hud.aegisShieldActive ? 'top-[148px]' : 'top-[126px]'
              } sm:top-[62px] 2xl:top-4 max-w-[92vw] sm:max-w-[480px]`
        }`}
      >
        {/* LIVE TEAMMATE CO-OP RALLY TOAST BANNER */}
        {activeRallyPing ? (
          <div className="pointer-events-auto flex items-center gap-2 px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#0e223d]/95 via-[#172c54]/95 to-[#0f1f3a]/95 border border-[#38bdf8] shadow-[0_0_16px_rgba(56,189,248,0.38)] text-[10px] sm:text-xs text-white max-w-full">
            <Radio className="w-3.5 h-3.5 text-[#fde047] animate-pulse shrink-0" />
            <span className="truncate font-semibold">
              {activeRallyPing.senderName} memanggil tim di {activeRallyPing.zoneName}!
            </span>
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onAcceptRallyPing(activeRallyPing);
              }}
              style={{ touchAction: 'manipulation' }}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#38bdf8] hover:bg-[#7dd3fc] text-[#07111f] text-[10px] font-display font-extrabold shrink-0 cursor-pointer"
            >
              <Navigation className="w-2.5 h-2.5" />
              Teleport
            </button>
          </div>
        ) : null}

        {hud.abyssTrial?.active ? (
          <div className="pointer-events-auto flex items-center gap-2 px-3 py-1 rounded-lg bg-gradient-to-r from-[#240d3a]/95 via-[#350d29]/95 to-[#1b1034]/95 border border-[#d946ef]/70 shadow-[0_0_18px_rgba(217,70,239,0.32)] text-[10px] sm:text-xs text-white whitespace-nowrap">
            <span className="font-display font-extrabold text-[#f5d0fe] tracking-wide">
              ABYSSAL · W{hud.abyssTrial.wave}/{hud.abyssTrial.totalWaves} · ⏱{' '}
              {Math.ceil(hud.abyssTrial.remainingSeconds)}s · Musuh: {hud.abyssTrial.enemiesRemaining}
            </span>
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onOpenAbyss();
              }}
              className="px-2 py-0.5 rounded bg-[#be123c] hover:bg-[#e11d48] border border-[#fda4af]/50 text-[10px] font-display font-bold text-white cursor-pointer"
            >
              Keluar
            </button>
          </div>
        ) : null}

        {hud.bossNear ? (
          <div
            className={`${
              isMobileUi ? 'w-[248px] px-2.5 py-1.5' : 'w-[300px] sm:w-[420px] px-4 py-2.5'
            } bg-[#160d14]/94 rounded-lg shadow-lg border ${
              hud.bossUnparryableWarning ? 'border-[#ef4444]' : 'border-[#f97316]/55'
            }`}
          >
            <div className="flex items-center justify-between text-[11px] sm:text-xs mb-1 gap-2">
              <div className="min-w-0">
                <span className="font-display font-bold text-[#fde68a] flex items-center gap-1 truncate">
                  <Flame className="w-3.5 h-3.5 text-[#f97316] shrink-0" />
                  <span className="truncate">
                    {hud.bossName} · F{hud.bossPhase}
                  </span>
                  {hud.bossShieldActive ? (
                    <span className="px-1 py-0.5 rounded bg-[#4c1d95] border border-[#c084fc]/70 text-[8px] font-bold text-[#e9d5ff] shrink-0">
                      PERISAI
                    </span>
                  ) : null}
                  {hud.bossArenaLocked && !isMobileUi ? (
                    <span className="px-1.5 py-0.5 rounded bg-[#450a0a] border border-[#f87171]/70 text-[9px] font-bold text-[#fecaca] shrink-0">
                      TERKUNCI
                    </span>
                  ) : null}
                </span>
                {!isMobileUi ? (
                  <span className="block text-[10px] text-[#fdba74]/75 truncate">{hud.bossTitle}</span>
                ) : null}
              </div>
              <span className="font-mono-num text-[10px] sm:text-xs text-[#fdba74] shrink-0">
                {hud.bossAlive ? `${hud.bossHp}/${hud.bossMaxHp}` : `Respawn ${hud.bossRespawnIn}d`}
              </span>
            </div>
            <div className="h-2 bg-[#09060a] rounded-sm overflow-hidden border border-[#f97316]/30">
              <div
                className="h-full bg-[#dc2626] transition-[width] duration-150"
                style={{ width: `${hud.bossAlive ? (hud.bossHp / Math.max(1, hud.bossMaxHp)) * 100 : 0}%` }}
              />
            </div>
            <div className="mt-1 h-1 bg-[#09060a] rounded-xs overflow-hidden">
              <div
                className="h-full bg-white/90 transition-[width] duration-150"
                style={{
                  width: `${hud.bossAlive ? (hud.bossStagger / Math.max(1, hud.bossMaxStagger)) * 100 : 0}%`,
                }}
              />
            </div>
            {(hud.bossObelisksRemaining ?? 0) > 0 ? (
              <div className="mt-1 text-center text-[9px] sm:text-[11px] font-display font-black text-[#f5d0fe] bg-gradient-to-r from-[#4a0424]/95 via-[#581c87]/95 to-[#4a0424]/95 border border-[#f43f5e] rounded px-2 py-0.5 animate-pulse">
                ⚠ CATACLYSM · {hud.bossObelisksRemaining} OBELISK ({(hud.bossCataclysmTimer ?? 0).toFixed(1)}s)
              </div>
            ) : null}
            {hud.bossDelayedWarning ? (
              <div className="mt-1 text-center text-[9px] sm:text-[10px] font-display font-black text-[#fef08a] bg-[#422006]/95 border border-[#fde047] rounded px-2 py-0.5 animate-pulse">
                SERANGAN TERTUNDA · SIAP HINDAR!
              </div>
            ) : hud.bossUnparryableWarning ? (
              <div className="mt-1 text-center text-[9px] sm:text-[10px] font-display font-black text-[#fca5a5] bg-[#450a0a]/90 border border-[#ef4444]/80 rounded px-2 py-0.5 animate-pulse">
                SERANGAN MERAH · DASH / LOMPAT!
              </div>
            ) : null}
          </div>
        ) : hud.targetName ? (
          <div
            className={`${
              isMobileUi ? 'w-[205px] px-2.5 py-1' : 'w-[220px] sm:w-[260px] px-3 py-1.5 sm:px-3.5 sm:py-2'
            } bg-[#0b1324]/92 border rounded-lg ${
              hud.targetParryable ? 'border-[#fde047]' : 'border-white/15'
            }`}
          >
            <div className="flex items-center justify-between text-[11px] sm:text-xs mb-1 gap-2">
              <span className="font-semibold text-white flex items-center gap-1 truncate">
                {hud.lockedTargetName === hud.targetName ? (
                  <Crosshair className="w-3 h-3 text-[#f43f5e] shrink-0" />
                ) : null}
                <span className="truncate">{hud.targetName}</span>
                {hud.targetParryable ? (
                  <span className="text-[9px] font-display font-black text-[#fde047] shrink-0">PARRY!</span>
                ) : null}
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
            {hud.targetMaxStagger > 0 ? (
              <div className="mt-1 h-[3px] bg-[#070c17] rounded-xs overflow-hidden">
                <div
                  className="h-full bg-white/90 transition-[width] duration-100"
                  style={{
                    width: `${Math.max(
                      0,
                      Math.min(100, (hud.targetStagger / Math.max(1, hud.targetMaxStagger)) * 100),
                    )}%`,
                  }}
                />
              </div>
            ) : null}
          </div>
        ) : null}

        {!isMobileUi ? (
          <div
            className={`hidden sm:flex flex-col items-center px-3.5 py-1.5 rounded-lg bg-[#0b1324]/86 border text-xs text-[#f1ece1] shadow-md transition-colors ${
              hud.inSafeZone ? 'border-[#34d399]/55 shadow-[0_0_14px_rgba(16,185,129,0.2)]' : 'border-[#d4af72]/25'
            }`}
          >
            <div className="flex items-center gap-2">
              {hud.inSafeZone ? (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#064e3b]/90 border border-[#34d399]/55 text-[10px] font-display font-bold text-[#6ee7b7] tracking-wide whitespace-nowrap">
                  <Shield className="w-3 h-3 text-[#34d399]" />
                  ZONA AMAN
                </span>
              ) : null}
              <span className="font-semibold text-[#e8c584] whitespace-nowrap">{hud.zoneName}</span>
              <span aria-hidden="true" className="text-white/40">
                ·
              </span>
              <span className="truncate">
                {hud.activeQuestTitle} ({hud.activeQuestProgress}/{hud.activeQuestTarget})
              </span>
            </div>
            {hud.zoneDanger ? (
              <span
                className={`text-[10px] font-semibold tracking-wide mt-0.5 ${
                  hud.inSafeZone ? 'text-[#6ee7b7]' : 'text-[#7dd3fc]'
                }`}
              >
                {hud.zoneDanger}
              </span>
            ) : null}
          </div>
        ) : hud.inSafeZone ? (
          <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#064e3b]/92 border border-[#34d399]/55 text-[10px] font-display font-bold text-[#6ee7b7] tracking-wide shadow">
            <Shield className="w-3 h-3 text-[#34d399]" />
            ZONA AMAN
          </div>
        ) : null}
      </div>

      {/* TOP-RIGHT CLUSTER: Telemetry Pill, Fullscreen Toggle, Utility Toolbar, Minimap & 3-Resonator Squad */}
      <div
        className={`absolute flex flex-col items-end ${
          isMobileUi ? 'top-2 right-2.5 gap-1.5' : 'top-3 right-3 sm:top-5 sm:right-5 gap-2.5'
        }`}
      >
        {/* Utility Action Bar */}
        <div
          style={{ touchAction: 'manipulation' }}
          className="pointer-events-auto flex items-center gap-1 sm:gap-1.5 flex-wrap justify-end"
        >
          {/* Live Performance & Network Telemetry Pill */}
          <div
            title={`Performa & Latensi Co-op (${roomCode})`}
            className={`rounded-lg bg-[#091222]/92 border border-white/15 font-mono-num text-[#cbd5e1] inline-flex items-center gap-1 whitespace-nowrap shrink-0 ${
              isMobileUi ? 'h-7 px-1.5 text-[9px]' : 'h-8 sm:h-9 px-2 text-[10px] sm:text-[11px]'
            }`}
          >
            <span className={displayFps >= 45 ? 'text-[#34d399]' : 'text-[#fbbf24]'}>
              {displayFps} FPS
            </span>
            <span aria-hidden="true" className="text-white/35">
              ·
            </span>
            <span className={wsConnected ? 'text-[#7dd3fc]' : 'text-[#fb7185]'}>
              {wsConnected ? `${displayPing} ms` : 'OFF'}
            </span>
          </div>

          {/* 1-Tap Fullscreen Landscape Toggle Button */}
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleFullscreen();
            }}
            aria-label={isFullscreen ? 'Keluar Layar Penuh' : 'Layar Penuh Landscape'}
            title={isFullscreen ? 'Keluar Layar Penuh' : 'Layar Penuh Landscape'}
            className={`${
              isMobileUi ? 'h-7 w-7' : 'h-8 w-8 sm:h-9 sm:w-9'
            } rounded-lg bg-[#0b1324]/92 hover:bg-[#172542] border border-[#38bdf8]/45 text-[#7dd3fc] inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer`}
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenCustomize();
            }}
            aria-label="Kustomisasi Karakter [C]"
            title="Kustomisasi Karakter [C]"
            className={`${
              isMobileUi ? 'h-7 w-7' : 'h-8 w-8 sm:h-9 sm:w-auto sm:px-2.5'
            } rounded-lg bg-[#0b1324]/92 hover:bg-[#172542] border border-[#d4af72]/35 text-xs font-semibold text-[#f5f3ef] inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer`}
          >
            <Sparkles className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#38bdf8]" />
            {!isMobileUi ? <span className="hidden md:inline">Karakter</span> : null}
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
            className={`${
              isMobileUi ? 'h-7 w-7' : 'h-8 w-8 sm:h-9 sm:w-auto sm:px-2.5'
            } rounded-lg bg-[#0b1324]/92 hover:bg-[#172542] border border-[#d4af72]/35 text-xs font-semibold text-[#f5f3ef] inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer`}
          >
            <Shield className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#e8c584]" />
            {!isMobileUi ? <span className="hidden md:inline">Guild</span> : null}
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
            className={`${
              isMobileUi ? 'h-7 px-1.5' : 'h-8 px-2 sm:h-9 sm:px-2.5'
            } rounded-lg bg-[#0b1324]/92 hover:bg-[#172542] border border-[#d4af72]/35 text-xs font-semibold text-[#f5f3ef] inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer`}
          >
            <Users className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#34d399]" />
            {!isMobileUi ? <span className="hidden md:inline">Co-op</span> : null}
            <span className="font-mono-num text-[10px] sm:text-[11px] text-[#7dd3fc]">{onlineCount}</span>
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
            className={`${
              isMobileUi ? 'h-7 w-7' : 'h-8 w-8 sm:h-9 sm:w-auto sm:px-2.5'
            } rounded-lg bg-[#0b1324]/92 hover:bg-[#172542] border border-[#f59e0b]/45 text-xs font-semibold text-[#fde68a] inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer`}
          >
            <Hammer className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#fbbf24]" />
            {!isMobileUi ? <span className="hidden lg:inline">Tempa</span> : null}
          </button>

          {/* Compact Map & Waypoints button on Mobile Landscape / small screens */}
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenWaypoints();
            }}
            aria-label="Peta Dunia & Echo Relic [V]"
            title="Peta Dunia, Waypoint & Echo Relic [V]"
            className={`${
              isMobileUi ? 'inline-flex h-7 w-7' : 'sm:hidden inline-flex h-8 w-8'
            } rounded-lg bg-[#0b1324]/92 hover:bg-[#172542] border border-[#38bdf8]/50 text-[#7dd3fc] items-center justify-center transition-colors shrink-0 cursor-pointer`}
          >
            <Compass className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenAbyss();
            }}
            aria-label="Abyssal Spire Trial"
            title="Abyssal Spire Trial (3-Wave Timed Challenge)"
            className={`${
              isMobileUi ? 'h-7 w-7' : 'h-8 w-8 sm:h-9 sm:w-auto sm:px-2.5'
            } rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              hud.abyssTrial?.active
                ? 'bg-[#3b0f36]/95 hover:bg-[#52144b] border-[#e879f9] text-[#f5d0fe] shadow-[0_0_12px_rgba(232,121,249,0.35)]'
                : 'bg-[#190e2e]/92 hover:bg-[#29174a] border-[#c084fc]/55 text-[#e9d5ff]'
            }`}
          >
            <Flame className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#d946ef]" />
            {!isMobileUi ? <span className="hidden xl:inline">Abyssal Trial</span> : null}
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onCycleDifficulty();
            }}
            aria-label={`Ubah Tingkat Kesulitan (Saat ini: ${hud.difficulty})`}
            title="Klik untuk ganti kesulitan: Normal -> Hard -> Abyss -> Nightmare 10×"
            className={`${
              isMobileUi ? 'h-7 px-1.5 text-[10px]' : 'h-8 px-2 sm:h-9 sm:px-2.5 text-[11px]'
            } rounded-lg border font-display font-bold inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              hud.difficulty === 'nightmare'
                ? 'bg-[#450615]/95 hover:bg-[#5e0b20] border-[#fbbf24]/80 text-[#fde047] shadow-[0_0_12px_rgba(244,63,94,0.45)]'
                : hud.difficulty === 'abyss'
                  ? 'bg-[#3b0a18]/92 hover:bg-[#521024] border-[#f43f5e]/60 text-[#fda4af]'
                  : hud.difficulty === 'hard'
                    ? 'bg-[#331a08]/92 hover:bg-[#4a260c] border-[#f97316]/55 text-[#fdba74]'
                    : 'bg-[#0b1324]/92 hover:bg-[#172542] border-white/20 text-[#cbd5e1]'
            }`}
          >
            <span>
              {hud.difficulty === 'nightmare'
                ? '10× Nightmare'
                : hud.difficulty === 'abyss'
                  ? 'Abyss'
                  : hud.difficulty === 'hard'
                    ? 'Hard'
                    : 'Normal'}
            </span>
          </button>

          {/* On-Screen VRM & 3D Asset Loader Debug Toggle */}
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleVrmDebug();
            }}
            aria-label="Panel Debug VRM & Model 3D"
            title="Panel Debug VRM, Status CDN GitHub & Force Reload"
            className={`${
              isMobileUi ? 'h-7 px-1.5 text-[10px]' : 'h-8 px-2 sm:h-9 sm:px-2.5 text-[11px]'
            } rounded-lg border font-display font-bold inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              vrmDebugOpen
                ? 'bg-[#0c2d48]/95 border-[#38bdf8] text-[#bae6fd] shadow-[0_0_12px_rgba(56,189,248,0.35)]'
                : 'bg-[#0b1324]/92 hover:bg-[#172542] border-[#38bdf8]/35 text-[#7dd3fc]'
            }`}
          >
            <Cpu className="w-3.5 h-3.5 shrink-0" />
            <span>VRM</span>
          </button>

          {/* Mobile Chat Toggle in Top Toolbar so Bottom-Left stays free for Analog Joystick */}
          {isMobileUi ? (
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleChat();
              }}
              aria-label="Obrolan Dunia Co-op"
              title="Obrolan Dunia Co-op"
              className={`h-7 w-7 rounded-lg border inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                chatOpen
                  ? 'bg-[#173254] border-[#38bdf8] text-[#bae6fd]'
                  : 'bg-[#0b1324]/92 hover:bg-[#172542] border-white/15 text-[#cbd5e1]'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5 text-[#38bdf8]" />
            </button>
          ) : null}

          {!isMobileUi ? (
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
          ) : null}

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            aria-label={muted ? 'Aktifkan Suara' : 'Matikan Suara'}
            title={muted ? 'Aktifkan Suara' : 'Matikan Suara'}
            className={`${
              isMobileUi ? 'flex w-7 h-7' : 'hidden sm:flex w-9 h-9'
            } rounded-lg bg-[#0b1324]/92 hover:bg-[#172542] border border-white/15 text-[#cbd5e1] items-center justify-center transition-colors cursor-pointer`}
          >
            {muted ? <VolumeX className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> : <Volume2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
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
            className={`${
              isMobileUi ? 'w-7 h-7' : 'w-8 h-8 sm:w-9 sm:h-9'
            } rounded-lg bg-[#0b1324]/92 hover:bg-[#172542] border border-white/15 text-[#cbd5e1] flex items-center justify-center transition-colors cursor-pointer`}
          >
            <Pause className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </button>
        </div>

        {/* Live 260m World Radar Minimap + Quick Waypoint & Echo Button (Desktop / Tablet non-mobile-landscape) */}
        {!isMobileUi ? (
          <div className="hidden sm:flex flex-col items-end gap-1.5">
            <div
              onClick={onOpenWaypoints}
              role="button"
              tabIndex={-1}
              title="Klik untuk membuka Peta Dunia & Echo Relic [V]"
              className="pointer-events-auto relative w-32 h-32 rounded-full bg-[#0b1526]/92 border-2 border-[#d4af72]/50 hover:border-[#38bdf8]/75 overflow-hidden shadow-lg cursor-pointer transition-colors"
              aria-label="Peta Mini Aetheria (Radius 260m)"
            >
              <div className="absolute inset-4 rounded-full border border-white/8 pointer-events-none" />
              <span className="absolute top-1 left-1/2 -translate-x-1/2 text-[9px] font-bold text-[#e8c584]">
                U
              </span>
              <span className="absolute bottom-1 left-1/2 -translate-x-1/2 text-[9px] text-white/40">
                S
              </span>
              {hud.minimapBlips.map((b, idx) => {
                const dx = b.x - hud.playerX;
                const dz = b.z - hud.playerZ;
                const dist = Math.hypot(dx, dz);
                if (b.kind === 'enemy' && dist > 155) return null;
                const radarRange = 160;
                const maxPixelRadius = 54;
                const norm = Math.min(1, dist / radarRange);
                const angle = Math.atan2(dz, dx);
                const rx = 64 + Math.cos(angle) * norm * maxPixelRadius;
                const ry = 64 + Math.sin(angle) * norm * maxPixelRadius;

                if (b.kind === 'waypoint') {
                  const wpColor = b.unlocked ? '#22d3ee' : '#f59e0b';
                  return (
                    <div
                      key={idx}
                      className="absolute -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[1.5px] border border-white/60"
                      style={{
                        left: rx,
                        top: ry,
                        width: 7,
                        height: 7,
                        backgroundColor: wpColor,
                        boxShadow: b.unlocked ? '0 0 6px #22d3ee' : 'none',
                      }}
                    />
                  );
                }

                if (b.kind === 'abyss') {
                  return (
                    <div
                      key={idx}
                      className="absolute rounded-full -translate-x-1/2 -translate-y-1/2 border border-[#f5d0fe]"
                      style={{
                        left: rx,
                        top: ry,
                        width: 8,
                        height: 8,
                        backgroundColor: '#a855f7',
                        boxShadow: '0 0 8px #d946ef',
                      }}
                    />
                  );
                }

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
              <div className="absolute left-1/2 top-1/2 w-2.5 h-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white border border-[#0b1220]" />
            </div>

            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onOpenWaypoints();
              }}
              className="pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#0d1d35]/94 hover:bg-[#163055] border border-[#38bdf8]/55 text-[11px] font-display font-bold text-[#bae6fd] shadow-md transition-colors cursor-pointer"
            >
              <Compass className="w-3.5 h-3.5 text-[#38bdf8]" />
              <span>Peta &amp; Echo [V]</span>
            </button>

            <div className="px-2.5 py-0.5 rounded-md bg-[#0b1324]/86 border border-white/10 text-[10px] text-[#e2e8f0] font-mono-num">
              {roomCode} · {wsConnected ? 'Co-op Aktif' : 'Offline'}
            </div>
          </div>
        ) : null}

        {/* 3-Resonator Quick-Swap Squad Roster + Concerto QTE Energy (Compact on Mobile Landscape, Full on Desktop) */}
        {hud.partySlots.length > 0 ? (
          <div
            style={{ touchAction: 'manipulation' }}
            className={`${
              isMobileUi ? 'flex w-[124px]' : 'hidden sm:flex w-[166px]'
            } flex-col items-end gap-1 pointer-events-auto mt-0.5`}
          >
            <div
              className={`flex items-center justify-between w-full px-1.5 py-0.5 rounded border text-[9px] sm:text-[10px] ${
                introReady
                  ? 'bg-[#2a2108]/94 border-[#fde047]/80 animate-pulse'
                  : 'bg-[#0b1324]/88 border-white/10'
              }`}
            >
              <span className={introReady ? 'font-display font-extrabold text-[#fde047]' : 'text-[#9fb2cc] font-semibold'}>
                {introReady ? 'QTE SIAP!' : 'Concerto'}
              </span>
              <span className="font-mono-num text-[#7dd3fc]">{concertoPct}%</span>
            </div>
            <div className="w-full h-1 bg-[#070c17] rounded-full overflow-hidden">
              <div
                className={`h-full transition-[width] duration-150 ${introReady ? 'bg-[#fde047]' : 'bg-[#38bdf8]'}`}
                style={{ width: `${concertoPct}%` }}
              />
            </div>
            <div className="flex flex-col gap-1 w-full">
              {hud.partySlots.map((slot) => {
                const slotHpPct = Math.max(0, Math.min(100, (slot.hp / Math.max(1, slot.maxHp)) * 100));
                const slotQteReady = !slot.isActive && !hud.swapLocked && slot.swapCooldown <= 0 && introReady;
                const slotElement = CLASS_ELEMENTS[slot.classId];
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
                    className={`w-full flex items-center gap-1.5 rounded-lg border text-left transition-all cursor-pointer ${
                      isMobileUi ? 'px-1.5 py-1' : 'px-2 py-1.5'
                    } ${
                      slot.isActive
                        ? 'bg-[#162744]/95 border-[#e8c584] shadow-[0_0_12px_rgba(232,197,132,0.28)]'
                        : hud.swapLocked
                          ? 'bg-[#1b0b12]/90 border-[#f43f5e]/55 opacity-65'
                          : slotQteReady
                            ? 'bg-[#2a2209]/95 hover:bg-[#382e0c] border-[#fde047] shadow-[0_0_12px_rgba(253,224,71,0.35)] animate-pulse'
                            : 'bg-[#0b1324]/86 hover:bg-[#132038] border-white/12'
                    }`}
                  >
                    <div
                      className={`${
                        isMobileUi ? 'w-5 h-5' : 'w-6 h-6'
                      } rounded flex items-center justify-center shrink-0 border border-white/15`}
                      style={{ backgroundColor: `${ELEMENT_COLORS[slotElement]}22` }}
                    >
                      <ClassCrestIcon
                        classId={slot.classId}
                        className={isMobileUi ? 'w-3.5 h-3.5' : 'w-4 h-4'}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className={`${
                            isMobileUi ? 'text-[10px]' : 'text-[11px]'
                          } font-semibold text-white truncate`}
                        >
                          {slot.name}
                        </span>
                        <span
                          className={`font-mono-num text-[8px] sm:text-[9px] ${
                            hud.swapLocked && !slot.isActive
                              ? 'text-[#fda4af]'
                              : slotQteReady
                                ? 'font-display font-black text-[#fde047]'
                                : 'text-[#e8c584]'
                          }`}
                        >
                          {slot.isActive
                            ? 'AKTIF'
                            : hud.swapLocked
                              ? 'STUN'
                              : slot.swapCooldown > 0
                                ? `${slot.swapCooldown.toFixed(1)}s`
                                : slotQteReady
                                  ? 'QTE!'
                                  : isMobileUi
                                    ? `#${slot.index + 1}`
                                    : `F${slot.index + 1}`}
                        </span>
                      </div>
                      <div className="h-1 mt-0.5 bg-[#070c17] rounded-full overflow-hidden">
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
        ) : null}
      </div>

      {/* MOBILE LANDSCAPE FLOATING CHAT PANEL (Anchored Top-Center so Bottom-Left Joystick is never blocked!) */}
      {isMobileUi && chatOpen ? (
        <div className="pointer-events-auto absolute top-11 left-1/2 -translate-x-1/2 z-30 w-[290px] bg-[#0b1324]/95 border border-[#d4af72]/40 rounded-lg overflow-hidden shadow-2xl">
          <div className="px-3 py-1.5 border-b border-white/10 flex items-center justify-between text-xs">
            <span className="font-semibold text-[#e8c584]">Obrolan Dunia · {roomCode}</span>
            <button
              type="button"
              onClick={onToggleChat}
              className="text-[#94a3b8] hover:text-white cursor-pointer"
            >
              Tutup
            </button>
          </div>
          <div className="h-28 overflow-y-auto anime-scroll p-2 space-y-1 text-[11px]">
            {chatMessages.length === 0 ? (
              <p className="text-[#94a3b8]">Belum ada pesan di saluran ini.</p>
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
              className="flex-1 bg-transparent px-2.5 py-1.5 text-xs text-white focus:outline-none"
            />
            <button
              type="submit"
              aria-label="Kirim pesan obrolan"
              className="px-2.5 text-[#d4af72] hover:text-white cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      ) : null}

      {/* BOTTOM-LEFT: Collapsible World/Party Chat Drawer (Desktop only) */}
      {!isMobileUi ? (
        <div className="absolute bottom-4 left-4 hidden sm:flex flex-col items-start gap-2 pointer-events-auto">
          {chatOpen ? (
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
          ) : null}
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
      ) : null}

      {/* CONTEXTUAL INTERACT PROMPT ([E] on Desktop) & Gliding Hint */}
      {(!isMobileUi && hud.nearbyInteractLabel) || hud.isGliding ? (
        <div
          className={`absolute left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5 ${
            isMobileUi ? 'bottom-20' : 'bottom-24 sm:bottom-28'
          }`}
        >
          {!isMobileUi && hud.nearbyInteractLabel ? (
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
          ) : null}
          {hud.isGliding ? (
            <span className="text-[10px] sm:text-[11px] font-display font-bold text-[#7dd3fc] hud-text-stroke">
              {isMobileUi
                ? 'Sayap Aether Aktif · Lepas Tombol Glide untuk Turun'
                : 'Sayap Aether Aktif · Lepas Spasi untuk Turun'}
            </span>
          ) : null}
        </div>
      ) : null}

      {/* BOTTOM-CENTER: Heal Channel Indicator + Forte Circuit Energy Bar + Real-Time Resonator Action Skill Bar */}
      <div
        className={`absolute left-1/2 -translate-x-1/2 max-w-[98vw] flex flex-col items-center ${
          isMobileUi ? 'bottom-2 gap-1' : 'bottom-3 sm:bottom-4 gap-1.5'
        }`}
      >
        {hud.healChannelProgress > 0 ? (
          <div className="w-[200px] sm:w-[270px] flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#06241c]/95 border border-[#34d399] shadow-lg">
            <span className="text-[9px] sm:text-[10px] font-display font-extrabold text-[#6ee7b7] whitespace-nowrap">
              CAST HEAL
            </span>
            <div className="relative flex-1 h-1.5 bg-[#04120e] rounded-full overflow-hidden">
              <div
                className="h-full bg-[#34d399] transition-[width] duration-75"
                style={{ width: `${Math.round(hud.healChannelProgress * 100)}%` }}
              />
            </div>
          </div>
        ) : null}

        {/* Forte Circuit Gauge Bar + Active Element & 5-Hit Combo Pips */}
        <div
          className={`${
            isMobileUi ? 'w-[248px] py-0.5' : 'w-[265px] sm:w-[390px] py-1'
          } flex items-center gap-1.5 sm:gap-2 px-2.5 rounded-md bg-[#0b1324]/88 border border-white/12`}
        >
          <span
            className="px-1.5 py-[0.5px] rounded text-[8px] sm:text-[9px] font-display font-extrabold border shrink-0"
            style={{
              color: activeElementColor,
              borderColor: `${activeElementColor}66`,
              backgroundColor: `${activeElementColor}1c`,
            }}
          >
            {activeElementLabel.toUpperCase()}
          </span>
          <div className="flex items-center gap-1 shrink-0" aria-label={`Kombo 5-Hit: tahap ${hud.comboStep}`}>
            {COMBO_PIPS.map((step) => {
              const lit = hud.comboStep >= step;
              const isFinisher = step === 5;
              return (
                <span
                  key={step}
                  className={`inline-block transition-all ${
                    isFinisher ? 'w-2 h-2 rotate-45 rounded-[1px]' : 'w-1.5 h-1.5 rounded-full'
                  }`}
                  style={{
                    backgroundColor: lit ? (isFinisher ? '#fde047' : activeElementColor) : 'rgba(255,255,255,0.16)',
                    boxShadow: lit ? `0 0 6px ${isFinisher ? '#fde047' : activeElementColor}` : 'none',
                  }}
                />
              );
            })}
          </div>
          <span
            className={`text-[8px] sm:text-[10px] font-display font-extrabold tracking-wide whitespace-nowrap ${
              forteReady ? 'text-[#fde047]' : 'text-[#7dd3fc]'
            }`}
          >
            {forteReady ? 'FORTE SIAP!' : 'FORTE'}
          </span>
          <div className="relative flex-1 h-1.5 bg-[#070c17] rounded-full overflow-hidden">
            <div
              className={`h-full transition-[width] duration-150 ${
                forteReady ? 'bg-[#fde047]' : 'bg-[#38bdf8]'
              }`}
              style={{ width: `${fortePct}%` }}
            />
          </div>
          <span className="font-mono-num text-[8px] sm:text-[10px] text-[#e2e8f0] shrink-0">{fortePct}%</span>
        </div>

        {/* Action Skill Dock */}
        <div
          style={{ touchAction: 'manipulation' }}
          className={`pointer-events-auto flex items-end rounded-xl bg-[#0b1324]/92 border border-[#d4af72]/35 shadow-2xl ${
            isMobileUi ? 'gap-1 px-1.5 py-1' : 'gap-[3px] sm:gap-2 px-1.5 py-1.5 sm:px-3 sm:py-2'
          }`}
        >
          {/* Basic Combo Attack [Klik/J] */}
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onTriggerAttack();
            }}
            aria-label="Serangan Kombo 5-Hit & Parry [Klik/J]"
            title="Serangan Kombo 5-Hit / Parry Cincin Emas [Klik Kiri / J]"
            className={`relative ${
              isMobileUi ? 'w-10 h-10' : 'w-9 h-11 sm:w-14 sm:h-14'
            } rounded-lg border flex flex-col items-center justify-center transition-colors cursor-pointer shrink-0 ${
              hud.counterReady
                ? 'bg-[#17365c] border-[#38bdf8] shadow-[0_0_12px_rgba(56,189,248,0.45)]'
                : 'bg-[#162440] hover:bg-[#21355c] border-[#d4af72]/55'
            }`}
          >
            <Swords className="w-4 h-4 sm:w-5 sm:h-5 text-[#f8fafc]" />
            <span className="text-[8px] sm:text-[9px] font-mono-num text-[#e8c584] mt-0.5">
              {hud.comboStep > 0 ? `${hud.comboStep}/5` : isMobileUi ? 'ATK' : 'J'}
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
                ? 'FORTE CIRCUIT BURST! [K] — Ledakan 2.9x ATK pemecah Vibrasi!'
                : 'Serangan Heavy Pemecah Vibrasi [Klik Kanan / K]'
            }
            className={`relative ${
              isMobileUi ? 'w-9 h-10' : 'w-9 h-11 sm:w-14 sm:h-14'
            } rounded-lg border flex flex-col items-center justify-center transition-colors cursor-pointer shrink-0 ${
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

          {/* 3 Active Resonator Class Skills + Real Anime UI Skill Icons */}
          {cls.skills.map((skill, idx) => {
            const cd = hud.cooldowns[idx];
            const notEnoughMp = hud.mp < skill.mpCost;
            const disabled = cd > 0 || notEnoughMp;
            const iconMap = [
              '/ui_icons/skill_1_crescent_slash.png',
              '/ui_icons/skill_2_wind_vortex.png',
              '/ui_icons/skill_4_meteor_blade.png',
            ];
            const resolvedIcon =
              skill.effectType === 'heal_aura' || skill.effectType === 'aegis_dome'
                ? '/ui_icons/skill_3_aether_shield.png'
                : iconMap[idx] ?? '/ui_icons/skill_4_meteor_blade.png';
            const cdRatio = cd > 0 ? Math.min(1, cd / Math.max(0.5, skill.cooldown)) : 0;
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
                className={`relative ${
                  isMobileUi ? 'w-11 h-10' : 'w-11 h-12 sm:w-16 sm:h-14'
                } rounded-lg border flex flex-col items-center justify-end pb-0.5 px-0.5 transition-all cursor-pointer shrink-0 overflow-hidden ${
                  disabled
                    ? 'bg-[#090f1d] border-white/15 opacity-75'
                    : 'bg-[#0b152a] hover:brightness-125 border-[#e8c584]/75 shadow-[0_0_14px_rgba(56,189,248,0.28)]'
                }`}
              >
                <img
                  src={resolvedIcon}
                  alt=""
                  className="absolute inset-0 w-full h-full object-cover pointer-events-none opacity-95"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#060b16]/95 via-[#060b16]/30 to-transparent pointer-events-none" />
                {cd > 0 ? (
                  <div
                    className="absolute inset-x-0 bottom-0 bg-[#04070e]/82 pointer-events-none"
                    style={{ height: `${Math.round(cdRatio * 100)}%` }}
                  />
                ) : null}
                <span
                  className="relative z-10 text-[8px] sm:text-[9px] font-bold leading-tight text-center truncate w-full drop-shadow"
                  style={{ color: skill.vfxColor }}
                >
                  {skill.name.split(' ')[0]}
                </span>
                <span className="relative z-10 text-[8px] sm:text-[9px] font-mono-num text-[#e2e8f0] leading-none">
                  {cd > 0 ? `${cd.toFixed(1)}s` : `${skill.mpCost}MP`}
                </span>
                {!isMobileUi ? (
                  <span className="hidden sm:inline absolute z-10 top-0.5 left-1 text-[9px] font-mono-num font-bold text-[#fde68a] hud-text-stroke">
                    {skill.keyLabel}
                  </span>
                ) : null}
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
            aria-label={`Panggil Echo ${hud.equippedEchoName} Lv.${equippedEchoLevel} [Q]`}
            title={`Panggil Echo Hologram: ${hud.equippedEchoName} (Lv.${equippedEchoLevel}) [Q]`}
            className={`relative ${
              isMobileUi ? 'w-9 h-10' : 'w-9 h-11 sm:w-14 sm:h-14'
            } rounded-lg border flex flex-col items-center justify-center transition-colors cursor-pointer shrink-0 ${
              hud.echoCooldown > 0
                ? 'bg-[#090f1d] border-white/10 opacity-65'
                : 'bg-[#0f263b] hover:bg-[#163856] border-[#38bdf8]/65'
            }`}
          >
            <span className="absolute top-0.5 right-0.5 text-[7px] sm:text-[8px] font-mono-num font-bold text-[#fde047] hud-text-stroke leading-none">
              Lv.{equippedEchoLevel}
            </span>
            <Ghost className="w-3.5 h-3.5 sm:w-5 sm:h-5 text-[#7dd3fc]" />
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
            title="Aether Overdrive [R] — Penuh di 100%: +35% ATK & Kecepatan selama 8.5 detik!"
            className={`relative overflow-hidden ${
              isMobileUi ? 'w-9 h-10' : 'w-9 h-11 sm:w-14 sm:h-14'
            } rounded-lg border flex flex-col items-center justify-center transition-colors cursor-pointer shrink-0 ${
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
            <Flame
              className={`relative z-10 w-3.5 h-3.5 sm:w-5 sm:h-5 ${
                hud.aetherGauge >= 100 || hud.overdriveTimer > 0 ? 'text-[#fde047]' : 'text-[#94a3b8]'
              }`}
            />
            <span className="relative z-10 text-[8px] sm:text-[9px] font-mono-num text-[#fef08a] mt-0.5">
              {hud.overdriveTimer > 0
                ? `${hud.overdriveTimer.toFixed(0)}s`
                : hud.aetherGauge >= 100
                  ? 'R!'
                  : `${hud.aetherGauge}%`}
            </span>
          </button>

          {/* Quick-Swap Resonator Button [Z] */}
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onSwapNextResonator();
            }}
            aria-label="Tukar Resonator & QTE Intro Skill [Z]"
            title="Tukar Resonator [Z]"
            className={`${
              isMobileUi ? 'flex w-9 h-10' : 'flex sm:hidden w-9 h-11'
            } relative rounded-lg border flex-col items-center justify-center cursor-pointer shrink-0 ${
              hud.swapLocked
                ? 'bg-[#2a0e18] border-[#f43f5e]/60 text-[#fda4af] opacity-75'
                : introReady
                  ? 'bg-[#3b2c0a] border-[#fde047] text-[#fef08a] animate-pulse'
                  : 'bg-[#162440] border-[#7dd3fc]/45 text-[#7dd3fc]'
            }`}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span className="font-mono-num text-[8px] mt-0.5">
              {hud.swapLocked ? 'STUN' : introReady ? 'QTE!' : 'Z'}
            </span>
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
            className={`relative ${
              isMobileUi ? 'w-8 h-10' : 'w-8 h-11 sm:w-12 sm:h-14'
            } rounded-lg border flex flex-col items-center justify-center cursor-pointer shrink-0 transition-colors ${
              hud.potionCooldown > 0 || hud.potions <= 0
                ? 'bg-[#091210] border-white/10 opacity-65'
                : 'bg-[#122620] hover:bg-[#1a382f] border-[#34d399]/40'
            }`}
          >
            <span className="text-[9px] sm:text-xs font-bold text-[#34d399]">HP+</span>
            <span className="font-mono-num text-[8px] sm:text-[10px] text-white">
              {hud.potionCooldown > 0 ? `${hud.potionCooldown.toFixed(0)}s` : `x${hud.potions}`}
            </span>
            {!isMobileUi ? (
              <span className="hidden sm:inline absolute top-0.5 left-1 text-[9px] font-mono-num text-[#a7f3d0]">
                4
              </span>
            ) : null}
          </button>

          {/* Evade Dash [Shift] — Max 2 Charges + WuWa Perfect Dodge Time-Slow */}
          {!isMobileUi ? (
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onTriggerDash();
              }}
              aria-label={`Dash Menghindar [Shift] (${hud.dashCharges ?? 2}/${hud.maxDashCharges ?? 2} muatan)`}
              title="Dash 2x Beruntun · Hindaran Sempurna memicu Time-Slow [Shift]"
              className={`hidden sm:flex relative w-12 h-14 rounded-lg border flex-col items-center justify-center cursor-pointer shrink-0 transition-colors ${
                hud.dashCooldown > 0
                  ? 'bg-[#0b1220] border-white/15 opacity-75'
                  : (hud.dashCharges ?? 2) === 1
                    ? 'bg-[#132540] hover:bg-[#1d365c] border-[#38bdf8]/75'
                    : 'bg-[#162033] hover:bg-[#23324d] border-[#7dd3fc]/55'
              }`}
            >
              {/* 2-Charge Dash Pips */}
              <div className="flex items-center gap-1 mb-0.5">
                {[0, 1].map((pip) => {
                  const filled = pip < (hud.dashCharges ?? 2);
                  return (
                    <span
                      key={pip}
                      className={`w-3.5 h-1 rounded-full transition-colors ${
                        filled
                          ? 'bg-[#38bdf8] shadow-[0_0_6px_rgba(56,189,248,0.85)]'
                          : 'bg-white/15'
                      }`}
                    />
                  );
                })}
              </div>
              <Wind className="w-4 h-4 text-[#7dd3fc]" />
              <span className="font-mono-num text-[9px] text-[#cbd5e1] mt-0.5">
                {hud.dashCooldown > 0
                  ? `${hud.dashCooldown.toFixed(1)}s`
                  : `${hud.dashCharges ?? 2}/${hud.maxDashCharges ?? 2}`}
              </span>
            </button>
          ) : null}

          {/* Target Lock-On [Tab] */}
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onTriggerCycleLock();
            }}
            aria-label="Kunci Target Musuh [Tab]"
            title="Kunci / Ganti Target [Tab / F]"
            className={`${
              isMobileUi ? 'flex w-8 h-10' : 'hidden sm:flex w-12 h-14'
            } relative rounded-lg border flex-col items-center justify-center cursor-pointer shrink-0 transition-colors ${
              hud.lockedTargetName
                ? 'bg-[#2a121d] border-[#f43f5e]/70 text-[#fda4af]'
                : 'bg-[#162033] hover:bg-[#23324d] border-white/20 text-[#cbd5e1]'
            }`}
          >
            <Crosshair className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            <span className="font-mono-num text-[8px] sm:text-[9px] mt-0.5">
              {isMobileUi ? 'LOCK' : 'Tab'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
});
