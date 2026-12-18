import { CheckCircle2, Coins, Flame, Hammer, Heart, Shield, Sparkles, Swords, X } from 'lucide-react';
import type { CharacterProfile } from '../types/game';
import {
  CLASS_DEFINITIONS,
  computeCharacterStats,
  computeForgeCost,
  evaluateQuestProgress,
  getEquipmentTier,
  QUEST_STAGES,
} from '../game/combatMath';

interface ForgeModalProps {
  character: CharacterProfile;
  guildLevel: number;
  enemiesDefeated: number;
  potions: number;
  onUpgradeWeapon: () => void;
  onUpgradeArmor: () => void;
  onBuyPotion: () => void;
  onClose: () => void;
}

export function ForgeModal({
  character,
  guildLevel,
  enemiesDefeated,
  potions,
  onUpgradeWeapon,
  onUpgradeArmor,
  onBuyPotion,
  onClose,
}: ForgeModalProps) {
  const cls = CLASS_DEFINITIONS[character.classId];
  const weaponLevel = character.weaponLevel || 1;
  const armorLevel = character.armorLevel || 1;
  const weaponCost = computeForgeCost(weaponLevel);
  const armorCost = computeForgeCost(armorLevel);
  const potionCost = 45;

  const weaponTier = getEquipmentTier(weaponLevel);
  const armorTier = getEquipmentTier(armorLevel);
  const stats = computeCharacterStats(character.classId, character.level, guildLevel, weaponLevel, armorLevel);
  const nextWeaponStats = computeCharacterStats(character.classId, character.level, guildLevel, weaponLevel + 1, armorLevel);
  const nextArmorStats = computeCharacterStats(character.classId, character.level, guildLevel, weaponLevel, armorLevel + 1);

  const questState = evaluateQuestProgress({
    enemiesDefeated,
    chestsOpenedCount: (character.chestsOpened || []).length,
    weaponLevel,
    armorLevel,
    bossKills: character.bossKills,
  });

  const canUpgradeWeapon = weaponLevel < 20 && character.gold >= weaponCost;
  const canUpgradeArmor = armorLevel < 20 && character.gold >= armorCost;
  const canBuyPotion = potions < 9 && character.gold >= potionCost;

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/65 p-4">
      <div className="w-full max-w-3xl max-h-[88vh] bg-[#0b1324] border border-[#d4af72]/45 rounded-2xl shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#2b1a14] border border-[#f59e0b]/55 flex items-center justify-center">
              <Hammer className="w-5 h-5 text-[#fbbf24]" />
            </div>
            <div>
              <h2 className="font-display font-bold text-lg text-white">Bengkel Tempa Master Elara</h2>
              <p className="text-xs text-[#9fb2cc]">
                Perkuat senjata &amp; zirahmu dengan Gold untuk meningkatkan kekuatan dan aura 3D!
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="px-3 py-1.5 rounded-lg bg-[#18233a] border border-[#fbbf24]/40 flex items-center gap-1.5">
              <Coins className="w-4 h-4 text-[#fbbf24]" />
              <span className="font-mono-num text-sm font-bold text-[#fde68a]">{character.gold} G</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup Bengkel Tempa"
              className="w-9 h-9 rounded-lg bg-white/5 hover:bg-white/15 text-[#cbd5e1] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto anime-scroll grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* LEFT: Forge Upgrades & Supply */}
          <div className="space-y-4">
            {/* Weapon Forge Card */}
            <div className="p-4 rounded-xl bg-[#101c33] border border-white/12 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <Swords className="w-5 h-5" style={{ color: weaponTier.color }} />
                  <div>
                    <div className="text-sm font-bold text-white">
                      {cls.weaponName} <span className="font-mono-num text-[#fbbf24]">+{weaponLevel}</span>
                    </div>
                    <div className="text-xs font-medium" style={{ color: weaponTier.color }}>
                      Tingkat {weaponTier.label}
                    </div>
                  </div>
                </div>
                <span className="font-mono-num text-xs text-[#94a3b8]">Maks +20</span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs bg-[#091120] rounded-lg p-2.5">
                <div>
                  <span className="text-[#94a3b8]">ATK: </span>
                  <span className="font-mono-num font-bold text-white">{stats.atk}</span>
                  {weaponLevel < 20 && (
                    <span className="font-mono-num text-[#34d399]"> → {nextWeaponStats.atk}</span>
                  )}
                </div>
                <div>
                  <span className="text-[#94a3b8]">CRIT: </span>
                  <span className="font-mono-num font-bold text-white">{Math.round(stats.critChance * 100)}%</span>
                  {weaponLevel < 20 && (
                    <span className="font-mono-num text-[#34d399]">
                      {' '}
                      → {Math.round(nextWeaponStats.critChance * 100)}%
                    </span>
                  )}
                </div>
              </div>

              <button
                type="button"
                disabled={!canUpgradeWeapon}
                onClick={onUpgradeWeapon}
                className={`w-full py-2.5 px-4 rounded-lg font-display font-bold text-sm flex items-center justify-center gap-2 transition-colors ${
                  canUpgradeWeapon
                    ? 'bg-[#d4af72] hover:bg-[#e5c489] text-[#0b1220] cursor-pointer'
                    : 'bg-white/5 text-[#64748b] cursor-not-allowed'
                }`}
              >
                <Flame className="w-4 h-4" />
                {weaponLevel >= 20 ? 'Senjata Maksimal' : `Tempa Senjata (${weaponCost} G)`}
              </button>
            </div>

            {/* Armor Forge Card */}
            <div className="p-4 rounded-xl bg-[#101c33] border border-white/12 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <Shield className="w-5 h-5" style={{ color: armorTier.color }} />
                  <div>
                    <div className="text-sm font-bold text-white">
                      Zirah Aetheria <span className="font-mono-num text-[#fbbf24]">+{armorLevel}</span>
                    </div>
                    <div className="text-xs font-medium" style={{ color: armorTier.color }}>
                      Tingkat {armorTier.label}
                    </div>
                  </div>
                </div>
                <span className="font-mono-num text-xs text-[#94a3b8]">Maks +20</span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs bg-[#091120] rounded-lg p-2.5">
                <div>
                  <span className="text-[#94a3b8]">HP: </span>
                  <span className="font-mono-num font-bold text-white">{stats.maxHp}</span>
                  {armorLevel < 20 && (
                    <span className="font-mono-num text-[#34d399]"> → {nextArmorStats.maxHp}</span>
                  )}
                </div>
                <div>
                  <span className="text-[#94a3b8]">DEF: </span>
                  <span className="font-mono-num font-bold text-white">{stats.def}</span>
                  {armorLevel < 20 && (
                    <span className="font-mono-num text-[#34d399]"> → {nextArmorStats.def}</span>
                  )}
                </div>
              </div>

              <button
                type="button"
                disabled={!canUpgradeArmor}
                onClick={onUpgradeArmor}
                className={`w-full py-2.5 px-4 rounded-lg font-display font-bold text-sm flex items-center justify-center gap-2 transition-colors ${
                  canUpgradeArmor
                    ? 'bg-[#38bdf8] hover:bg-[#7dd3fc] text-[#0b1220] cursor-pointer'
                    : 'bg-white/5 text-[#64748b] cursor-not-allowed'
                }`}
              >
                <Shield className="w-4 h-4" />
                {armorLevel >= 20 ? 'Zirah Maksimal' : `Tempa Zirah (${armorCost} G)`}
              </button>
            </div>

            {/* HP Potion Restock */}
            <div className="p-3.5 rounded-xl bg-[#0e201b] border border-[#34d399]/35 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Heart className="w-5 h-5 text-[#34d399]" />
                <div>
                  <div className="text-sm font-bold text-white">
                    Ramuan Pemulih HP <span className="font-mono-num text-[#34d399]">({potions}/9)</span>
                  </div>
                  <div className="text-[11px] text-[#a7f3d0]">Pulihkan 55% HP seketika [Tombol 4]</div>
                </div>
              </div>
              <button
                type="button"
                disabled={!canBuyPotion}
                onClick={onBuyPotion}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                  canBuyPotion
                    ? 'bg-[#22c55e] hover:bg-[#4ade80] text-[#06180f] cursor-pointer'
                    : 'bg-white/5 text-[#64748b] cursor-not-allowed'
                }`}
              >
                Beli ({potionCost} G)
              </button>
            </div>
          </div>

          {/* RIGHT: 4-Stage Open-World Quest Journey & Exploration */}
          <div className="p-4 rounded-xl bg-[#101c33] border border-white/12 flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-display font-bold text-sm text-[#e8c584] flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-[#fde047]" />
                  Perjalanan Misi Aetheria
                </h3>
                <span className="font-mono-num text-xs text-[#7dd3fc]">
                  Peti: {(character.chestsOpened || []).length}/6
                </span>
              </div>

              <div className="space-y-2.5">
                {QUEST_STAGES.map((q) => {
                  const isDone = questState.completedAll || q.stage < questState.stage;
                  const isActive = !questState.completedAll && q.stage === questState.stage;
                  return (
                    <div
                      key={q.stage}
                      className={`p-3 rounded-lg border text-xs ${
                        isDone
                          ? 'bg-[#0d211b] border-[#34d399]/35 text-[#a7f3d0]'
                          : isActive
                            ? 'bg-[#172744] border-[#d4af72]/60 text-white'
                            : 'bg-[#091120] border-white/10 text-[#64748b]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 font-semibold">
                        <span className="flex items-center gap-1.5">
                          {isDone ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#34d399] shrink-0" />
                          ) : (
                            <span className="font-mono-num text-[#fbbf24]">#{q.stage}</span>
                          )}
                          {q.title}
                        </span>
                        {isActive && (
                          <span className="font-mono-num text-[#fde047]">
                            {questState.progress}/{questState.target}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] opacity-85">{q.description}</p>
                      <div className="mt-1.5 text-[10px] font-mono-num text-[#e8c584]">
                        Hadiah: +{q.rewardGold}G · +{q.rewardXp}XP
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="p-3 rounded-lg bg-[#091120] border border-[#38bdf8]/25 text-[11px] text-[#bae6fd] leading-relaxed">
              <strong className="text-white">Tips Eksplorasi &amp; Aksi:</strong> Tahan{' '}
              <span className="font-mono-num text-[#fde047]">Spasi</span> di udara untuk membentangkan{' '}
              <strong>Sayap Aether (Glide)</strong>! Isi gauge Aether hingga 100% lalu tekan{' '}
              <span className="font-mono-num text-[#fde047]">R</span> untuk mengaktifkan{' '}
              <strong>Aether Overdrive</strong> (+35% ATK &amp; kecepatan).
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
