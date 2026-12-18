import { useState } from 'react';
import { Check, Dices, RotateCcw, Save, X } from 'lucide-react';
import type {
  AccessoryId,
  CharacterAppearance,
  CharacterProfile,
  ClassId,
  EyeStyleId,
  HairStyleId,
  OutfitStyleId,
} from '../types/game';
import {
  CLASS_DEFINITIONS,
  computeCharacterStats,
  validateCharacterName,
} from '../game/combatMath';
import { ClassCrestIcon } from './GameIcons';

interface CustomizationStudioProps {
  initialProfile: CharacterProfile;
  guildLevel: number;
  isCloudSignedIn: boolean;
  onLivePreviewChange: (draft: CharacterProfile) => void;
  onCameraModeChange?: (mode: 'full' | 'closeup') => void;
  onSaveAndPlay: (saved: CharacterProfile) => Promise<void> | void;
  onCancel: () => void;
}

const HAIR_STYLES: { id: HairStyleId; label: string }[] = [
  { id: 'spiky', label: 'Spiky Shonen' },
  { id: 'flowing', label: 'Panjang Terurai' },
  { id: 'twintails', label: 'Twin-Tails' },
  { id: 'ponytail', label: 'Ponytail' },
  { id: 'bob', label: 'Bob Cut' },
  { id: 'crest', label: 'Royal Crest' },
];

const EYE_STYLES: { id: EyeStyleId; label: string }[] = [
  { id: 'sharp', label: 'Tajam' },
  { id: 'bright', label: 'Cerah' },
  { id: 'calm', label: 'Tenang' },
  { id: 'mystic', label: 'Mistik' },
];

const OUTFIT_STYLES: { id: OutfitStyleId; label: string }[] = [
  { id: 'skyknight', label: 'Sky Knight' },
  { id: 'ronin', label: 'Haori Ronin' },
  { id: 'arcanerobe', label: 'Jubah Arkan' },
  { id: 'shadowcloak', label: 'Mantel Bayangan' },
];

const ACCESSORIES: { id: AccessoryId; label: string }[] = [
  { id: 'none', label: 'Tanpa' },
  { id: 'wings', label: 'Sayap Aether' },
  { id: 'cape', label: 'Jubah Ksatria' },
  { id: 'halo', label: 'Halo Cahaya' },
  { id: 'scarf', label: 'Syal Angin' },
  { id: 'nekomimi', label: 'Nekomimi' },
];

const HAIR_COLORS = ['#1f2b4d', '#e2e8f0', '#27272a', '#b91c1c', '#d97706', '#ec4899', '#7c3aed', '#0d9488'];
const HIGHLIGHT_COLORS = ['#5ec8ff', '#fbbf24', '#f472b6', '#c084fc', '#34d399', '#fb7185', '#ffffff'];
const EYE_COLORS = ['#38bdf8', '#f59e0b', '#f43f5e', '#a855f7', '#10b981', '#60a5fa'];
const SKIN_TONES = ['#fde0c8', '#f5cba7', '#e5b28a', '#c68b59', '#9c6644'];
const OUTFIT_PRIMARY = ['#1e3a5f', '#7f1d1d', '#3b1d5e', '#14532d', '#1e293b', '#f1f5f9'];
const OUTFIT_SECONDARY = ['#e5b869', '#38bdf8', '#f43f5e', '#c084fc', '#cbd5e1', '#10b981'];
const AURA_COLORS = ['#38bdf8', '#fbbf24', '#c084fc', '#f43f5e', '#34d399', '#f97316'];

export function CustomizationStudio({
  initialProfile,
  guildLevel,
  isCloudSignedIn,
  onLivePreviewChange,
  onCameraModeChange,
  onSaveAndPlay,
  onCancel,
}: CustomizationStudioProps) {
  const [draft, setDraft] = useState<CharacterProfile>(() => ({
    ...initialProfile,
    appearance: { ...initialProfile.appearance },
  }));
  const [tab, setTab] = useState<'identity' | 'face' | 'outfit'>('identity');
  const [camMode, setCamMode] = useState<'full' | 'closeup'>('full');
  const [nameError, setNameError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const selectCamMode = (mode: 'full' | 'closeup') => {
    setCamMode(mode);
    onCameraModeChange?.(mode);
  };

  const updateDraft = (updater: (prev: CharacterProfile) => CharacterProfile) => {
    setDraft((prev) => {
      const next = updater(prev);
      onLivePreviewChange(next);
      return next;
    });
  };

  const updateAppearance = <K extends keyof CharacterAppearance>(key: K, value: CharacterAppearance[K]) => {
    updateDraft((prev) => ({
      ...prev,
      appearance: { ...prev.appearance, [key]: value },
    }));
  };

  const randomize = () => {
    const pick = <T,>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)];
    const classes: ClassId[] = ['bladeweaver', 'arcanist', 'valkyrie', 'shadowblade'];
    updateDraft((prev) => ({
      ...prev,
      classId: pick(classes),
      appearance: {
        hairStyle: pick(HAIR_STYLES).id,
        hairColor: pick(HAIR_COLORS),
        hairHighlight: pick(HIGHLIGHT_COLORS),
        eyeStyle: pick(EYE_STYLES).id,
        eyeColor: pick(EYE_COLORS),
        skinTone: pick(SKIN_TONES),
        outfitStyle: pick(OUTFIT_STYLES).id,
        primaryColor: pick(OUTFIT_PRIMARY),
        secondaryColor: pick(OUTFIT_SECONDARY),
        accessory: pick(ACCESSORIES).id,
        auraColor: pick(AURA_COLORS),
        heightScale: Number((0.92 + Math.random() * 0.18).toFixed(2)),
        buildScale: Number((0.92 + Math.random() * 0.18).toFixed(2)),
      },
    }));
  };

  const handleSave = async () => {
    const check = validateCharacterName(draft.name);
    if (!check.valid) {
      setNameError(check.error || 'Nama karakter tidak valid.');
      setTab('identity');
      return;
    }
    setNameError(null);
    setSaving(true);
    try {
      await onSaveAndPlay({ ...draft, name: check.sanitized });
    } finally {
      setSaving(false);
    }
  };

  const cls = CLASS_DEFINITIONS[draft.classId];
  const stats = computeCharacterStats(draft.classId, draft.level, guildLevel);

  return (
    <div
      className="fixed inset-0 z-30 pointer-events-none flex justify-end"
      role="dialog"
      aria-label="Studio Kustomisasi Karakter"
    >
      {/* Left drag hint & portrait zoom toggle over live 3D character turntable */}
      <div className="hidden md:flex flex-col justify-between items-start p-6 flex-1 pointer-events-none">
        <div className="flex flex-col gap-2">
          <div className="px-4 py-2.5 rounded-lg bg-[#0b1324]/86 border border-[#d4af72]/30 shadow-lg">
            <h2 className="font-display text-xl font-bold text-white">Studio Karakter</h2>
            <p className="text-xs text-[#cbd5e1] mt-0.5">
              Geser area kiri untuk memutar karakter 360°
            </p>
          </div>
          <div className="pointer-events-auto inline-flex items-center gap-1 p-1 rounded-lg bg-[#0b1324]/90 border border-white/15 w-fit">
            <button
              type="button"
              onClick={() => selectCamMode('full')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                camMode === 'full'
                  ? 'bg-[#d4af72] text-[#0b1220]'
                  : 'text-[#cbd5e1] hover:text-white'
              }`}
            >
              Seluruh Tubuh
            </button>
            <button
              type="button"
              onClick={() => selectCamMode('closeup')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                camMode === 'closeup'
                  ? 'bg-[#d4af72] text-[#0b1220]'
                  : 'text-[#cbd5e1] hover:text-white'
              }`}
            >
              Zoom Wajah
            </button>
          </div>
        </div>

        <div className="inline-flex items-center gap-2.5 px-3.5 py-2 rounded-lg bg-[#0b1324]/88 border border-white/15 text-xs text-[#e8e3d8] shadow-lg">
          <ClassCrestIcon classId={draft.classId} className="w-4 h-4" />
          <span className="font-semibold text-white">{draft.name || 'Petualang'}</span>
          <span aria-hidden="true" className="text-[#d4af72]">
            ·
          </span>
          <span>{cls.title}</span>
          <span aria-hidden="true" className="text-[#d4af72]">
            ·
          </span>
          <span>Senjata: {cls.weaponName}</span>
        </div>
      </div>

      {/* Right Customization Panel */}
      <aside className="pointer-events-auto w-full sm:w-[440px] h-full bg-[#0d1526]/96 border-l border-[#d4af72]/30 flex flex-col shadow-2xl">
        {/* Panel Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div>
            <h2 className="font-display text-lg font-bold text-white">Kustomisasi Karakter</h2>
            <p className="text-xs text-[#9fb2cc]">
              {isCloudSignedIn ? 'Tersinkron ke Cloud Firestore' : 'Tersimpan di perangkat lokal'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={randomize}
              aria-label="Acak Penampilan"
              title="Acak Penampilan"
              className="p-2 rounded-lg bg-[#16233b] hover:bg-[#1f3152] text-[#e8c584] border border-white/10 transition-colors cursor-pointer"
            >
              <Dices className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onCancel}
              aria-label="Tutup Kustomisasi"
              className="p-2 rounded-lg bg-[#16233b] hover:bg-[#1f3152] text-[#cbd5e1] border border-white/10 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Section Tabs */}
        <div className="grid grid-cols-3 gap-1.5 p-3 border-b border-white/10 bg-[#0a101e]">
          {[
            { id: 'identity', label: 'Kelas & Nama' },
            { id: 'face', label: 'Rambut & Wajah' },
            { id: 'outfit', label: 'Kostum & Aura' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as 'identity' | 'face' | 'outfit')}
              className={`py-2 px-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                tab === item.id
                  ? 'bg-[#d4af72] text-[#0b1220]'
                  : 'text-[#b5c4d8] hover:text-white hover:bg-white/5'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto anime-scroll p-5 space-y-5">
          {tab === 'identity' && (
            <>
              <div>
                <label htmlFor="char-name-input" className="block text-xs font-semibold text-[#d4af72] mb-1.5">
                  Nama Karakter
                </label>
                <input
                  id="char-name-input"
                  type="text"
                  maxLength={24}
                  value={draft.name}
                  onChange={(e) => {
                    setNameError(null);
                    updateDraft((prev) => ({ ...prev, name: e.target.value }));
                  }}
                  placeholder="Masukkan nama petualang..."
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#090f1d] border border-white/15 focus:border-[#d4af72] focus:outline-none text-sm text-white"
                />
                {nameError && <p className="mt-1.5 text-xs text-[#fb7185]">{nameError}</p>}
              </div>

              <div>
                <p className="text-xs font-semibold text-[#d4af72] mb-2">Pilih Kelas Pertarungan</p>
                <div className="grid grid-cols-2 gap-2.5">
                  {(Object.keys(CLASS_DEFINITIONS) as ClassId[]).map((cid) => {
                    const c = CLASS_DEFINITIONS[cid];
                    const active = draft.classId === cid;
                    return (
                      <button
                        key={cid}
                        type="button"
                        onClick={() =>
                          updateDraft((prev) => ({
                            ...prev,
                            classId: cid,
                            appearance: { ...prev.appearance, auraColor: c.accentColor },
                          }))
                        }
                        className={`text-left p-3 rounded-lg border transition-all cursor-pointer ${
                          active
                            ? 'bg-[#192844] border-[#d4af72]'
                            : 'bg-[#111b30] border-white/10 hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <ClassCrestIcon classId={cid} className="w-5 h-5" />
                          {active && <Check className="w-4 h-4 text-[#d4af72]" />}
                        </div>
                        <div className="mt-2 font-display font-bold text-sm text-white">{c.name}</div>
                        <div className="text-[11px] text-[#9fb2cc]">{c.weaponName}</div>
                      </button>
                    );
                  })}
                </div>
                <p className="mt-3 text-xs text-[#cbd5e1] leading-relaxed">{cls.description}</p>
              </div>

              {/* Computed Stats Preview */}
              <div className="pt-3 border-t border-white/10">
                <p className="text-xs font-semibold text-[#d4af72] mb-2.5">
                  Atribut Karakter (Lv. {draft.level})
                </p>
                <div className="grid grid-cols-4 gap-2 text-center">
                  {[
                    { k: 'HP', v: stats.maxHp },
                    { k: 'MP', v: stats.maxMp },
                    { k: 'ATK', v: stats.atk },
                    { k: 'DEF', v: stats.def },
                  ].map((s) => (
                    <div key={s.k} className="py-2 px-1 rounded-md bg-[#0a101e] border border-white/8">
                      <div className="text-[10px] text-[#9fb2cc]">{s.k}</div>
                      <div className="font-mono-num text-sm font-bold text-white">{s.v}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Active Class Skills Preview */}
              <div className="pt-3 border-t border-white/10 space-y-2">
                <p className="text-xs font-semibold text-[#d4af72]">Skill Aktif {cls.name}</p>
                {cls.skills.map((sk) => (
                  <div
                    key={sk.id}
                    className="flex items-center justify-between text-xs py-1.5 border-b border-white/5 last:border-0"
                  >
                    <div>
                      <span className="font-mono-num text-[#e8c584] mr-2">[{sk.keyLabel}]</span>
                      <span className="font-semibold text-white">{sk.name}</span>
                      <span className="text-[#94a3b8] ml-1.5">· {sk.roleClue}</span>
                    </div>
                    <span className="font-mono-num text-[#38bdf8] whitespace-nowrap">{sk.mpCost} MP</span>
                  </div>
                ))}
              </div>
            </>
          )}

          {tab === 'face' && (
            <>
              <div>
                <p className="text-xs font-semibold text-[#d4af72] mb-2">Gaya Rambut</p>
                <div className="grid grid-cols-2 gap-2">
                  {HAIR_STYLES.map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => updateAppearance('hairStyle', h.id)}
                      className={`py-2 px-3 rounded-lg text-xs font-medium border text-left transition-colors cursor-pointer ${
                        draft.appearance.hairStyle === h.id
                          ? 'bg-[#1a2b49] border-[#d4af72] text-white'
                          : 'bg-[#101a2e] border-white/10 text-[#b5c4d8] hover:text-white'
                      }`}
                    >
                      {h.label}
                    </button>
                  ))}
                </div>
              </div>

              <SwatchRow
                label="Warna Rambut Utama"
                colors={HAIR_COLORS}
                selected={draft.appearance.hairColor}
                onSelect={(c) => updateAppearance('hairColor', c)}
              />
              <SwatchRow
                label="Warna Highlight Rambut"
                colors={HIGHLIGHT_COLORS}
                selected={draft.appearance.hairHighlight}
                onSelect={(c) => updateAppearance('hairHighlight', c)}
              />

              <div>
                <p className="text-xs font-semibold text-[#d4af72] mb-2">Gaya Mata Anime</p>
                <div className="grid grid-cols-4 gap-2">
                  {EYE_STYLES.map((es) => (
                    <button
                      key={es.id}
                      type="button"
                      onClick={() => updateAppearance('eyeStyle', es.id)}
                      className={`py-2 px-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                        draft.appearance.eyeStyle === es.id
                          ? 'bg-[#1a2b49] border-[#d4af72] text-white'
                          : 'bg-[#101a2e] border-white/10 text-[#b5c4d8] hover:text-white'
                      }`}
                    >
                      {es.label}
                    </button>
                  ))}
                </div>
              </div>

              <SwatchRow
                label="Warna Mata"
                colors={EYE_COLORS}
                selected={draft.appearance.eyeColor}
                onSelect={(c) => updateAppearance('eyeColor', c)}
              />
              <SwatchRow
                label="Warna Kulit"
                colors={SKIN_TONES}
                selected={draft.appearance.skinTone}
                onSelect={(c) => updateAppearance('skinTone', c)}
              />
            </>
          )}

          {tab === 'outfit' && (
            <>
              <div>
                <p className="text-xs font-semibold text-[#d4af72] mb-2">Model Kostum</p>
                <div className="grid grid-cols-2 gap-2">
                  {OUTFIT_STYLES.map((o) => (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() => updateAppearance('outfitStyle', o.id)}
                      className={`py-2 px-3 rounded-lg text-xs font-medium border text-left transition-colors cursor-pointer ${
                        draft.appearance.outfitStyle === o.id
                          ? 'bg-[#1a2b49] border-[#d4af72] text-white'
                          : 'bg-[#101a2e] border-white/10 text-[#b5c4d8] hover:text-white'
                      }`}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
              </div>

              <SwatchRow
                label="Warna Utama Kostum"
                colors={OUTFIT_PRIMARY}
                selected={draft.appearance.primaryColor}
                onSelect={(c) => updateAppearance('primaryColor', c)}
              />
              <SwatchRow
                label="Warna Aksen & Trim"
                colors={OUTFIT_SECONDARY}
                selected={draft.appearance.secondaryColor}
                onSelect={(c) => updateAppearance('secondaryColor', c)}
              />

              <div>
                <p className="text-xs font-semibold text-[#d4af72] mb-2">Aksesori & Ornamen</p>
                <div className="grid grid-cols-3 gap-2">
                  {ACCESSORIES.map((acc) => (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => updateAppearance('accessory', acc.id)}
                      className={`py-2 px-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                        draft.appearance.accessory === acc.id
                          ? 'bg-[#1a2b49] border-[#d4af72] text-white'
                          : 'bg-[#101a2e] border-white/10 text-[#b5c4d8] hover:text-white'
                      }`}
                    >
                      {acc.label}
                    </button>
                  ))}
                </div>
              </div>

              <SwatchRow
                label="Warna Aura & Senjata"
                colors={AURA_COLORS}
                selected={draft.appearance.auraColor}
                onSelect={(c) => updateAppearance('auraColor', c)}
              />

              {/* Body proportion sliders */}
              <div className="space-y-3 pt-2 border-t border-white/10">
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <label htmlFor="height-slider" className="text-[#d4af72] font-semibold">
                      Tinggi Tubuh
                    </label>
                    <span className="font-mono-num text-[#cbd5e1]">
                      {Math.round(draft.appearance.heightScale * 100)}%
                    </span>
                  </div>
                  <input
                    id="height-slider"
                    type="range"
                    min={0.85}
                    max={1.2}
                    step={0.01}
                    value={draft.appearance.heightScale}
                    onChange={(e) => updateAppearance('heightScale', Number(e.target.value))}
                    className="w-full accent-[#d4af72]"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <label htmlFor="build-slider" className="text-[#d4af72] font-semibold">
                      Postur Tubuh
                    </label>
                    <span className="font-mono-num text-[#cbd5e1]">
                      {Math.round(draft.appearance.buildScale * 100)}%
                    </span>
                  </div>
                  <input
                    id="build-slider"
                    type="range"
                    min={0.85}
                    max={1.2}
                    step={0.01}
                    value={draft.appearance.buildScale}
                    onChange={(e) => updateAppearance('buildScale', Number(e.target.value))}
                    className="w-full accent-[#d4af72]"
                  />
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer Actions */}
        <div className="p-4 border-t border-white/10 bg-[#0a101e] flex items-center gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#16233b] hover:bg-[#1f3152] text-xs font-semibold text-[#cbd5e1] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Batal
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#d4af72] hover:bg-[#e5c489] text-[#0b1220] font-display font-bold text-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Menyimpan...' : 'Simpan & Main'}
          </button>
        </div>
      </aside>
    </div>
  );
}

function SwatchRow({
  label,
  colors,
  selected,
  onSelect,
}: {
  label: string;
  colors: string[];
  selected: string;
  onSelect: (c: string) => void;
}) {
  return (
    <div>
      <p className="text-xs font-semibold text-[#d4af72] mb-2">{label}</p>
      <div className="flex flex-wrap items-center gap-2">
        {colors.map((hex) => {
          const active = selected.toLowerCase() === hex.toLowerCase();
          return (
            <button
              key={hex}
              type="button"
              aria-label={`${label} ${hex}`}
              onClick={() => onSelect(hex)}
              className={`w-7 h-7 rounded-full border-2 transition-transform cursor-pointer ${
                active ? 'border-white scale-110' : 'border-white/20 hover:scale-105'
              }`}
              style={{ backgroundColor: hex }}
            />
          );
        })}
      </div>
    </div>
  );
}
