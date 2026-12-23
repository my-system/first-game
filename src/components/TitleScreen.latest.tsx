import { useEffect } from 'react';
import { ExternalLink, LogIn, LogOut, Maximize2, Play, Sparkles, UserCheck } from 'lucide-react';
import type { User } from 'firebase/auth';
import type { CharacterProfile } from '../types/game';
import { CLASS_DEFINITIONS } from '../game/combatMath';
import { AetheriaTitleEmblem, ClassCrestIcon } from './GameIcons';

interface TitleScreenProps {
  character: CharacterProfile;
  user: User | null;
  authLoading: boolean;
  authError?: string | null;
  authSuggestNewTab?: boolean;
  isMobileUi?: boolean;
  onToggleFullscreen?: () => void;
  onStart: () => void;
  onOpenCustomize: () => void;
  onGoogleSignIn: () => void;
  onSignOut: () => void;
}

export function TitleScreen({
  character,
  user,
  authLoading,
  authError = null,
  authSuggestNewTab = false,
  isMobileUi = false,
  onToggleFullscreen,
  onStart,
  onOpenCustomize,
  onGoogleSignIn,
  onSignOut,
}: TitleScreenProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        onStart();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onStart]);

  const cls = CLASS_DEFINITIONS[character.classId];

  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between overflow-hidden">
      {/* Measured directional scrim over left third so live 3D Sanctuary & Aether Spire shine on the right */}
      <div
        className="absolute inset-y-0 left-0 w-full md:w-[58%] pointer-events-none"
        style={{
          background:
            'linear-gradient(90deg, rgba(8,14,26,0.88) 0%, rgba(8,14,26,0.62) 55%, rgba(8,14,26,0) 100%)',
        }}
      />

      {/* Top safe margin: mobile landscape badge + quiet account bar on top-right */}
      <div
        className={`relative z-10 flex items-center justify-between gap-3 ${
          isMobileUi ? 'px-4 pt-3' : 'px-6 pt-5 sm:px-10 sm:pt-7'
        }`}
      >
        <div>
          {isMobileUi ? (
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleFullscreen?.();
              }}
              className="pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#0c1b33]/90 hover:bg-[#142c52] border border-[#38bdf8]/50 text-[11px] font-display font-bold text-[#bae6fd] shadow-md transition-colors cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5 text-[#38bdf8]" />
              <span>Mode Landscape &amp; Layar Penuh Otomatis</span>
            </button>
          ) : null}
        </div>

        <div className="pointer-events-auto flex flex-col items-end gap-1.5 text-sm text-[#e8e3d8]">
          <div className="flex items-center gap-3">
            {user ? (
              <>
                <span className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium hud-text-stroke">
                  <UserCheck className="w-4 h-4 text-[#e8c584]" />
                  <span className="max-w-[160px] truncate">{user.displayName || 'Akun Cloud'}</span>
                </span>
                <span aria-hidden="true" className="text-white/40">
                  ·
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onSignOut();
                  }}
                  className="inline-flex items-center gap-1.5 text-xs sm:text-sm text-[#cbd5e1] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Keluar
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onGoogleSignIn();
                }}
                disabled={authLoading}
                className={`pointer-events-auto inline-flex items-center gap-2 rounded-lg bg-[#0d1526]/90 border border-[#d4af72]/40 font-semibold text-[#f5f3ef] hover:bg-[#172542] disabled:opacity-65 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isMobileUi ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-xs sm:text-sm'
                }`}
              >
                <LogIn className="w-4 h-4 text-[#e8c584]" />
                {authLoading ? 'Menghubungkan...' : 'Masuk Google (Cloud Save)'}
              </button>
            )}
          </div>
          {!user && authError ? (
            <div
              role="alert"
              className="max-w-[320px] rounded-lg bg-[#1c1018]/92 border border-[#f87171]/45 px-3 py-2 text-[11px] leading-snug text-[#fecaca] shadow-lg text-right"
            >
              <p>{authError}</p>
              {authSuggestNewTab && typeof window !== 'undefined' ? (
                <a
                  href={window.location.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1.5 inline-flex items-center gap-1 text-[#fde68a] hover:text-white underline font-semibold"
                >
                  <ExternalLink className="w-3 h-3" />
                  Buka Game di Tab Baru
                </a>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {/* Main Left-Third Title Lockup & Menu */}
      <div
        className={`relative z-10 my-auto max-w-xl ${
          isMobileUi ? 'px-5 scale-[0.92] origin-left' : 'px-6 sm:px-12 lg:px-16'
        }`}
      >
        <AetheriaTitleEmblem />

        <div
          className={`${
            isMobileUi ? 'mt-3' : 'mt-5'
          } flex items-center gap-2.5 text-sm text-[#e6dfd1] hud-text-stroke`}
        >
          <ClassCrestIcon classId={character.classId} className="w-5 h-5" />
          <span className="font-semibold text-white">{character.name}</span>
          <span aria-hidden="true" className="text-[#d4af72]">
            ·
          </span>
          <span>{cls.name}</span>
          <span aria-hidden="true" className="text-[#d4af72]">
            ·
          </span>
          <span className="font-mono-num text-[#e8c584]">Lv. {character.level}</span>
        </div>

        <div
          className={`${
            isMobileUi ? 'mt-4 flex-row' : 'mt-7 flex-col sm:flex-row'
          } flex items-stretch sm:items-center gap-3 pointer-events-auto`}
        >
          <button
            type="button"
            data-start="true"
            onClick={(e) => {
              e.currentTarget.blur();
              onStart();
            }}
            className={`inline-flex items-center justify-center gap-2.5 rounded-lg bg-[#d4af72] hover:bg-[#e5c489] active:scale-[0.99] text-[#0b1220] font-display font-bold tracking-wide shadow-[0_6px_22px_rgba(0,0,0,0.45)] transition-all whitespace-nowrap shrink-0 cursor-pointer ${
              isMobileUi ? 'px-5 py-2.5 text-sm' : 'px-7 py-3.5 text-base'
            }`}
          >
            <Play className="w-5 h-5 fill-current" />
            Mulai Petualangan
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenCustomize();
            }}
            className={`inline-flex items-center justify-center gap-2 rounded-lg bg-[#101a2e]/92 hover:bg-[#192847] border border-[#d4af72]/45 text-[#f5f3ef] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isMobileUi ? 'px-4 py-2.5 text-xs' : 'px-5 py-3.5 text-sm'
            }`}
          >
            <Sparkles className="w-4 h-4 text-[#38bdf8]" />
            Kustomisasi Karakter
          </button>
        </div>
      </div>

      {/* Bottom safe margin: single flat borderless inline control hint */}
      <div className={`relative z-10 ${isMobileUi ? 'px-5 pb-2.5' : 'px-6 pb-5 sm:px-12 sm:pb-7'}`}>
        <p className="text-xs sm:text-sm text-[#dbe7f5]/90 hud-text-stroke truncate">
          {isMobileUi
            ? 'Analog Kiri Gerak · Geser Kanan Kamera · Tap Tombol Skill, Dodge, Glide & QTE Tim'
            : 'WASD Gerak · Spasi Lompat/Glide · Klik/J Kombo & Parry · K Heavy/Forte · 1-3 Skill · Q Echo · Z Tukar Tim · R Overdrive · Shift Hindar'}
        </p>
      </div>
    </div>
  );
}
