import { useRef, useState } from 'react';
import { Check, Dices, RotateCcw, Save, Sparkles, Swords, Trash2, Upload, X } from 'lucide-react';
import type {
  AccessoryId,
  CharacterAppearance,
  CharacterModelFormat,
  CharacterProfile,
  ClassId,
  EyeStyleId,
  GenderId,
  HairStyleId,
  OutfitStyleId,
} from '../types/game';
import {
  CLASS_DEFINITIONS,
  computeCharacterStats,
  validateCharacterName,
} from '../game/combatMath';
import { validateCustomVrmFile } from '../game/vrmCharacterRig';
import { ClassCrestIcon } from './GameIcons';

interface CustomizationStudioProps {
  initialProfile: CharacterProfile;
  guildLevel: number;
  isCloudSignedIn: boolean;
  customVrmNames?: Partial<Record<GenderId, string>>;
  onUploadCustomVrm?: (gender: GenderId, file: File | null) => void;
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
  customVrmNames,
  onUploadCustomVrm,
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
  const [vrmError, setVrmError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const vrmInputRef = useRef<HTMLInputElement | null>(null);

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

  const updateTintColor = (
    key: 'hairColor' | 'hairHighlight' | 'eyeColor' | 'primaryColor' | 'secondaryColor',
    color: string,
  ) => {
    updateDraft((prev) => ({
      ...prev,
      appearance: { ...prev.appearance, [key]: color, vrmTintEnabled: true },
    }));
  };

  const randomize = () => {
    const pick = <T,>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)];
    const classes: ClassId[] = ['bladeweaver', 'arcanist', 'valkyrie', 'shadowblade'];
    updateDraft((prev) => ({
      ...prev,
      classId: pick(classes),
      appearance: {
        gender: prev.appearance.gender ?? 'female',
        modelFormat: prev.appearance.modelFormat ?? 'vrm',
        vrmTintEnabled: true,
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

  const activeGender: GenderId = draft.appearance.gender ?? 'female';
  const activeModelFormat: CharacterModelFormat = draft.appearance.modelFormat ?? 'vrm';
  const activeCustomVrmName = customVrmNames?.[activeGender];

  const handleVrmFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const check = await validateCustomVrmFile(file);
    if (!check.valid) {
      setVrmError(check.reason);
      return;
    }
    setVrmError(null);
    onUploadCustomVrm?.(activeGender, file);
    if (activeModelFormat !== 'vrm') {
      updateAppearance('modelFormat', 'vrm');
    }
  };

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

        {/* Live VRM Tint Reset Bar */}
        {activeModelFormat === 'vrm' && draft.appearance.vrmTintEnabled ? (
          <div className="px-5 py-2 border-b border-[#d4af72]/20 bg-[#0d1930] flex items-center justify-between gap-2">
            <span className="text-[11px] text-[#cbd5e1] truncate">Pewarnaan kustom VRM aktif</span>
            <button
              type="button"
              onClick={() => updateAppearance('vrmTintEnabled', false)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#16233b] hover:bg-[#1f3152] border border-[#d4af72]/45 text-[11px] font-semibold text-[#e8c584] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Reset Warna Asli VRM
            </button>
          </div>
        ) : null}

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

              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-[#d4af72]">Model Karakter 3D</p>
                  <div className="inline-flex rounded-md bg-[#090f1d] border border-white/10 p-0.5">
                    {[
                      { id: 'vrm' as const, label: 'Anime VRM HD' },
                      { id: 'glb' as const, label: 'Colab 3D (.glb)' },
                    ].map((fmt) => (
                      <button
                        key={fmt.id}
                        type="button"
                        onClick={() => updateAppearance('modelFormat', fmt.id)}
                        className={`px-2 py-1 rounded text-[10px] font-semibold transition-colors cursor-pointer ${
                          activeModelFormat === fmt.id
                            ? 'bg-[#d4af72] text-[#0b1220]'
                            : 'text-[#94a3b8] hover:text-white'
                        }`}
                      >
                        {fmt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    {
                      id: 'female' as const,
                      label: activeModelFormat === 'vrm' ? 'Heroine (Wanita)' : 'Astral Heroine (Wanita)',
                      sub:
                        activeModelFormat === 'vrm'
                          ? customVrmNames?.female || 'character.vrm'
                          : 'character.glb',
                    },
                    {
                      id: 'male' as const,
                      label: activeModelFormat === 'vrm' ? 'Hero (Pria)' : 'Stormblade Hero (Pria)',
                      sub:
                        activeModelFormat === 'vrm'
                          ? customVrmNames?.male || 'character_male.vrm'
                          : 'character_male.glb',
                    },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateAppearance('gender', opt.id)}
                      className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                        activeGender === opt.id
                          ? 'bg-[#1a2b49] border-[#d4af72] text-white'
                          : 'bg-[#101a2e] border-white/10 text-[#b5c4d8] hover:text-white'
                      }`}
                    >
                      <div className="text-xs font-semibold truncate">{opt.label}</div>
                      <div className="text-[10px] text-[#94a3b8] mt-0.5 truncate">{opt.sub}</div>
                    </button>
                  ))}
                </div>
                {/* Astral Moon Heroine Concept Art -> Instant 3D Preset */}
                <div className="p-2.5 rounded-lg bg-[#0d172c] border border-[#38bdf8]/40 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11px] font-display font-bold text-[#e0f2fe] truncate">
                        Astral Moon Heroine · Preset 3D
                      </p>
                      <p className="text-[10px] text-[#94a3b8]">
                        Rambut perak-lavender, mata heterochromia emas/cyan & halo sabit bulan
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { src: '/assets/aistudio/01_astral_hero_front_2dd15cf8.png', alt: 'Tampak Depan' },
                      { src: '/assets/aistudio/03_astral_hero_side_345dcde7.png', alt: 'Tampak Samping' },
                      { src: '/assets/aistudio/02_astral_hero_back_025f14f1.png', alt: 'Tampak Belakang' },
                    ].map((img) => (
                      <div
                        key={img.src}
                        className="relative aspect-[3/4] rounded-md overflow-hidden bg-[#070d19] border border-white/15"
                      >
                        <img
                          src={img.src}
                          alt={img.alt}
                          className="w-full h-full object-cover object-top"
                          loading="lazy"
                        />
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      updateDraft((prev) => ({
                        ...prev,
                        appearance: {
                          ...prev.appearance,
                          gender: 'female',
                          vrmTintEnabled: true,
                          hairStyle: 'flowing',
                          hairColor: '#e2e8f0',
                          hairHighlight: '#a78bfa',
                          eyeStyle: 'mystic',
                          eyeColor: '#f59e0b',
                          eyeColorSecondary: '#38bdf8',
                          skinTone: '#fde0c8',
                          outfitStyle: 'arcanerobe',
                          primaryColor: '#f1f5f9',
                          secondaryColor: '#312e81',
                          accessory: 'halo',
                          auraColor: '#38bdf8',
                          heightScale: 1.0,
                          buildScale: 0.96,
                        },
                      }))
                    }
                    className="w-full py-1.5 px-3 rounded-md bg-gradient-to-r from-[#1d4ed8] via-[#4f46e5] to-[#0284c7] hover:brightness-110 text-white text-[11px] font-display font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#fde047]" />
                    Terapkan Gaya 3D Astral Moon Heroine
                  </button>
                </div>
                {onUploadCustomVrm && (
                  <div className="p-2.5 rounded-lg bg-[#0b1324] border border-white/10 space-y-1.5">
                    <input
                      ref={vrmInputRef}
                      type="file"
                      accept=".vrm"
                      onChange={handleVrmFileChange}
                      className="hidden"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => vrmInputRef.current?.click()}
                        className="flex-1 py-1.5 px-2.5 rounded-md bg-[#16233b] hover:bg-[#1f3152] border border-[#38bdf8]/35 text-[11px] font-semibold text-[#e0f2fe] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5 text-[#38bdf8]" />
                        Unggah .vrm Kustom (VRoid Studio)
                      </button>
                      {activeCustomVrmName && (
                        <button
                          type="button"
                          onClick={() => {
                            setVrmError(null);
                            onUploadCustomVrm(activeGender, null);
                          }}
                          title="Reset ke model bawaan"
                          aria-label="Reset model VRM kustom"
                          className="p-1.5 rounded-md bg-[#2a1520] hover:bg-[#3f1d2e] border border-rose-500/35 text-rose-300 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    {vrmError && <p className="text-[11px] text-[#fb7185]">{vrmError}</p>}
                    <p className="text-[10px] text-[#94a3b8] leading-snug">
                      Bawa karakter .vrm buatanmu sendiri dari VRoid Studio / VRoid Hub — langsung mendukung animasi & pedang.
                    </p>
                  </div>
                )}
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
                        title={`${c.name} (${c.jobBadge}) · ${c.weaponName} · Pasif ${c.passiveTitle}: ${c.passiveSummary}`}
                        onClick={() =>
                          updateDraft((prev) => ({
                            ...prev,
                            classId: cid,
                            appearance: { ...prev.appearance, auraColor: c.accentColor },
                          }))
                        }
                        className={`text-left p-3 rounded-lg border transition-all cursor-pointer ${
                          active
                            ? 'bg-[#192844] border-[#d4af72] shadow-[0_0_16px_rgba(212,175,114,0.16)]'
                            : 'bg-[#111b30] border-white/10 hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <ClassCrestIcon classId={cid} className="w-5 h-5 shrink-0" />
                            <span
                              className="px-1.5 py-0.5 rounded text-[9px] font-display font-bold border truncate"
                              style={{
                                color: c.accentColor,
                                borderColor: `${c.accentColor}55`,
                                backgroundColor: `${c.accentColor}18`,
                              }}
                            >
                              {c.jobBadge}
                            </span>
                          </div>
                          {active ? <Check className="w-4 h-4 text-[#d4af72] shrink-0" /> : null}
                        </div>
                        <div className="mt-2 font-display font-bold text-sm text-white leading-tight">
                          {c.name}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#cbd5e1] flex items-center gap-1 truncate">
                          <Swords className="w-3 h-3 text-[#9fb2cc] shrink-0" />
                          <span className="truncate">{c.weaponName}</span>
                        </div>
                        <div
                          className="mt-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#090f1d]/90 border border-white/10 text-[10px] text-[#e8c584] max-w-full"
                          title={`Pasif Unik: ${c.passiveTitle} — ${c.passiveSummary}`}
                        >
                          <Sparkles className="w-2.5 h-2.5 text-[#d4af72] shrink-0" />
                          <span className="truncate">{c.passiveTitle}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
                <p className="mt-3 text-xs text-[#cbd5e1] leading-relaxed">{cls.description}</p>

                {/* Compact Pasif Unik + 3 Skill Kelas Preview Card */}
                <div className="mt-3 p-3 rounded-lg bg-[#0a101e] border border-[#d4af72]/25 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="px-1.5 py-0.5 rounded text-[9px] font-display font-bold border shrink-0"
                        style={{
                          color: cls.accentColor,
                          borderColor: `${cls.accentColor}55`,
                          backgroundColor: `${cls.accentColor}18`,
                        }}
                      >
                        {cls.jobBadge}
                      </span>
                      <span className="text-xs font-display font-bold text-white truncate">
                        Pasif Unik + 3 Skill Kelas
                      </span>
                    </div>
                    <span className="text-[10px] font-semibold text-[#e8c584] whitespace-nowrap shrink-0">
                      {cls.weaponName}
                    </span>
                  </div>

                  <div className="p-2 rounded-md bg-[#101a2e]/90 border border-white/8">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#fde68a]">
                      <Sparkles className="w-3 h-3 text-[#d4af72] shrink-0" />
                      <span>{cls.passiveTitle}</span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-[#cbd5e1] leading-snug">{cls.passiveSummary}</p>
                  </div>

                  <div className="space-y-1.5 pt-0.5">
                    {cls.skills.map((sk) => (
                      <div
                        key={sk.id}
                        className="flex items-center justify-between gap-2 text-xs py-1 border-b border-white/5 last:border-0 last:pb-0"
                      >
                        <div className="min-w-0 flex items-center gap-1.5">
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: sk.vfxColor }}
                          />
                          <span className="font-mono-num text-[#e8c584] shrink-0">[{sk.keyLabel}]</span>
                          <span className="font-semibold text-white truncate">{sk.name}</span>
                          <span className="text-[#9fb2cc] truncate">· {sk.roleClue}</span>
                        </div>
                        <span className="font-mono-num text-[#38bdf8] whitespace-nowrap shrink-0">
                          {sk.mpCost} MP
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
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
                onSelect={(c) => updateTintColor('hairColor', c)}
              />
              <SwatchRow
                label="Warna Highlight Rambut"
                colors={HIGHLIGHT_COLORS}
                selected={draft.appearance.hairHighlight}
                onSelect={(c) => updateTintColor('hairHighlight', c)}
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
                onSelect={(c) => updateTintColor('eyeColor', c)}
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
                onSelect={(c) => updateTintColor('primaryColor', c)}
              />
              <SwatchRow
                label="Warna Aksen & Trim"
                colors={OUTFIT_SECONDARY}
                selected={draft.appearance.secondaryColor}
                onSelect={(c) => updateTintColor('secondaryColor', c)}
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
