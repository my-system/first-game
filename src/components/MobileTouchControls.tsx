import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUp, Feather, Sparkles, Wind } from 'lucide-react';
import { mapClientPointToLogical } from '../utils/mobileLandscape';

export interface MobileTouchControlsProps {
  visible: boolean;
  isGliding: boolean;
  dashCooldown: number;
  dashCharges?: number;
  maxDashCharges?: number;
  nearbyInteractLabel: string;
  onMoveInput: (normX: number, normZ: number) => void;
  onJumpPress: () => void;
  onJumpRelease: () => void;
  onDash: () => void;
  onInteract: () => void;
}

const JOYSTICK_SIZE_PX = 112;
const KNOB_SIZE_PX = 46;
const MAX_RADIUS_PX = 42;
const DEADZONE_PX = 3.5;

export const MobileTouchControls = memo(function MobileTouchControls({
  visible,
  isGliding,
  dashCooldown,
  dashCharges = 2,
  maxDashCharges = 2,
  nearbyInteractLabel,
  onMoveInput,
  onJumpPress,
  onJumpRelease,
  onDash,
  onInteract,
}: MobileTouchControlsProps) {
  const joyBaseRef = useRef<HTMLDivElement | null>(null);
  const knobRef = useRef<HTMLDivElement | null>(null);
  const joyPointerIdRef = useRef<number | null>(null);
  const joyCenterLogicalRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const jumpPointerIdRef = useRef<number | null>(null);

  const [joyActive, setJoyActive] = useState(false);
  const [jumpHeld, setJumpHeld] = useState(false);

  const resetJoystick = useCallback(() => {
    joyPointerIdRef.current = null;
    if (knobRef.current) {
      knobRef.current.style.transform = 'translate3d(0px, 0px, 0)';
    }
    setJoyActive(false);
    onMoveInput(0, 0);
  }, [onMoveInput]);

  const releaseJump = useCallback(() => {
    if (jumpPointerIdRef.current !== null) {
      jumpPointerIdRef.current = null;
      setJumpHeld(false);
      onJumpRelease();
    }
  }, [onJumpRelease]);

  useEffect(() => {
    if (!visible) {
      resetJoystick();
      releaseJump();
    }
  }, [visible, resetJoystick, releaseJump]);

  useEffect(() => {
    const handleWindowBlur = () => {
      resetJoystick();
      releaseJump();
    };
    window.addEventListener('blur', handleWindowBlur);
    return () => {
      window.removeEventListener('blur', handleWindowBlur);
      onMoveInput(0, 0);
      if (jumpPointerIdRef.current !== null) {
        jumpPointerIdRef.current = null;
        onJumpRelease();
      }
    };
  }, [onMoveInput, onJumpRelease, resetJoystick, releaseJump]);

  const updateJoystickFromClientPoint = useCallback(
    (clientX: number, clientY: number) => {
      const pt = mapClientPointToLogical(clientX, clientY);
      let dx = pt.x - joyCenterLogicalRef.current.x;
      let dy = pt.y - joyCenterLogicalRef.current.y;
      const dist = Math.hypot(dx, dy);

      if (dist > MAX_RADIUS_PX) {
        const scale = MAX_RADIUS_PX / dist;
        dx *= scale;
        dy *= scale;
      }

      if (knobRef.current) {
        knobRef.current.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
      }

      if (dist < DEADZONE_PX) {
        onMoveInput(0, 0);
      } else {
        onMoveInput(dx / MAX_RADIUS_PX, dy / MAX_RADIUS_PX);
      }
    },
    [onMoveInput],
  );

  const handleJoyPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.stopPropagation();
      if (joyPointerIdRef.current !== null) return;

      const baseEl = joyBaseRef.current;
      if (!baseEl) return;

      joyPointerIdRef.current = e.pointerId;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture errors on synthetic events
      }

      const rect = baseEl.getBoundingClientRect();
      const centerClientX = rect.left + rect.width * 0.5;
      const centerClientY = rect.top + rect.height * 0.5;
      joyCenterLogicalRef.current = mapClientPointToLogical(centerClientX, centerClientY);

      setJoyActive(true);
      updateJoystickFromClientPoint(e.clientX, e.clientY);
    },
    [updateJoystickFromClientPoint],
  );

  const handleJoyPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (joyPointerIdRef.current !== e.pointerId) return;
      e.stopPropagation();
      updateJoystickFromClientPoint(e.clientX, e.clientY);
    },
    [updateJoystickFromClientPoint],
  );

  const handleJoyPointerEnd = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (joyPointerIdRef.current !== e.pointerId) return;
      e.stopPropagation();
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
      resetJoystick();
    },
    [resetJoystick],
  );

  const handleJumpPointerDown = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      e.preventDefault();
      if (jumpPointerIdRef.current !== null) return;
      jumpPointerIdRef.current = e.pointerId;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      setJumpHeld(true);
      onJumpPress();
    },
    [onJumpPress],
  );

  const handleJumpPointerEnd = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      if (jumpPointerIdRef.current !== e.pointerId) return;
      e.stopPropagation();
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
      releaseJump();
    },
    [releaseJump],
  );

  const handleDashPointerDown = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      e.preventDefault();
      onDash();
    },
    [onDash],
  );

  const handleInteractPointerDown = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      e.preventDefault();
      onInteract();
    },
    [onInteract],
  );

  if (!visible) return null;

  const dashCdRatio = dashCooldown > 0 ? Math.min(1, dashCooldown / 2.25) : 0;
  const cleanedInteractText = nearbyInteractLabel.replace(/^\[E\]\s*/i, '');

  return (
    <div
      className="fixed inset-0 z-30 pointer-events-none select-none overflow-hidden"
      aria-label="Kontrol Sentuh Mobile"
    >
      {/* LEFT-THUMB VIRTUAL ANALOG JOYSTICK */}
      <div
        ref={joyBaseRef}
        onPointerDown={handleJoyPointerDown}
        onPointerMove={handleJoyPointerMove}
        onPointerUp={handleJoyPointerEnd}
        onPointerCancel={handleJoyPointerEnd}
        onLostPointerCapture={resetJoystick}
        style={{
          width: JOYSTICK_SIZE_PX,
          height: JOYSTICK_SIZE_PX,
          marginLeft: 'env(safe-area-inset-left, 0px)',
          marginBottom: 'env(safe-area-inset-bottom, 0px)',
          touchAction: 'none',
        }}
        className={`pointer-events-auto absolute bottom-4 left-4 rounded-full flex items-center justify-center transition-colors ${
          joyActive
            ? 'bg-[#091529]/70 border-2 border-[#38bdf8]/85 shadow-[0_0_22px_rgba(56,189,248,0.38)]'
            : 'bg-[#091324]/48 border-[1.5px] border-[#d4af72]/55 shadow-[0_4px_18px_rgba(0,0,0,0.45)]'
        }`}
        role="slider"
        aria-label="Analog Gerak Karakter"
        aria-valuetext={joyActive ? 'Bergerak' : 'Diam'}
      >
        {/* Subtle inner compass accent ticks */}
        <div className="absolute inset-2.5 rounded-full border border-white/10 pointer-events-none" />
        <span className="absolute top-1.5 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rotate-45 bg-[#d4af72]/70 pointer-events-none" />
        <span className="absolute bottom-1.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-white/30 pointer-events-none" />
        <span className="absolute left-1.5 top-1/2 -translate-y-1/2 w-1 h-1 rounded-full bg-white/30 pointer-events-none" />
        <span className="absolute right-1.5 top-1/2 -translate-y-1/2 w-1 h-1 rounded-full bg-white/30 pointer-events-none" />

        {/* Glowing Inner Thumb Knob */}
        <div
          ref={knobRef}
          style={{
            width: KNOB_SIZE_PX,
            height: KNOB_SIZE_PX,
            transform: 'translate3d(0px, 0px, 0)',
          }}
          className={`rounded-full pointer-events-none flex items-center justify-center border transition-colors ${
            joyActive
              ? 'bg-gradient-to-br from-[#38bdf8]/90 via-[#0ea5e9]/80 to-[#1e3a8a]/90 border-white/90 shadow-[0_0_16px_rgba(56,189,248,0.75)]'
              : 'bg-gradient-to-br from-[#e8c584]/85 via-[#d4af72]/75 to-[#1e293b]/90 border-[#fde68a]/80 shadow-[0_2px_10px_rgba(0,0,0,0.55)]'
          }`}
        >
          <div className="w-3.5 h-3.5 rounded-full bg-white/75 shadow-sm" />
        </div>
      </div>

      {/* RIGHT-THUMB ERGONOMIC MOBILITY CLUSTER */}
      <div
        style={{
          marginRight: 'env(safe-area-inset-right, 0px)',
          marginBottom: 'env(safe-area-inset-bottom, 0px)',
          touchAction: 'none',
        }}
        className="pointer-events-auto absolute bottom-20 right-3 flex flex-col items-end gap-2.5"
      >
        {/* Prominent Golden Interact [E] Pill right above the right thumb */}
        {nearbyInteractLabel ? (
          <button
            type="button"
            tabIndex={-1}
            onPointerDown={handleInteractPointerDown}
            aria-label={nearbyInteractLabel}
            style={{ touchAction: 'none' }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-gradient-to-r from-[#3a2707]/95 via-[#54380a]/95 to-[#2b1d06]/95 border-[1.5px] border-[#fde047] text-[#fef08a] text-xs font-display font-extrabold shadow-[0_0_18px_rgba(253,224,71,0.45)] active:scale-95 transition-transform max-w-[210px] cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#fde047] shrink-0" />
            <span className="truncate">{cleanedInteractText}</span>
          </button>
        ) : null}

        {/* Mobility Action Pair: Dash / Perfect Dodge + Jump / Hold-to-Glide */}
        <div className="flex items-center gap-2.5">
          {/* Dash / Perfect Dodge Button (48x48) — 2-Charge Pips */}
          <button
            type="button"
            tabIndex={-1}
            onPointerDown={handleDashPointerDown}
            aria-label={`Dash dan Perfect Dodge (${dashCharges}/${maxDashCharges})`}
            style={{ width: 48, height: 48, touchAction: 'none' }}
            className={`relative rounded-full border-[1.5px] flex flex-col items-center justify-center overflow-hidden active:scale-95 transition-transform cursor-pointer ${
              dashCooldown > 0
                ? 'bg-[#09111f]/85 border-white/20 text-[#94a3b8]'
                : 'bg-[#0d1e38]/88 border-[#7dd3fc]/80 text-[#e0f2fe] shadow-[0_0_14px_rgba(56,189,248,0.35)]'
            }`}
          >
            {dashCooldown > 0 ? (
              <div
                className="absolute inset-x-0 bottom-0 bg-[#040812]/80 pointer-events-none"
                style={{ height: `${Math.round(dashCdRatio * 100)}%` }}
              />
            ) : null}
            <div className="relative z-10 flex items-center gap-1 mb-0.5">
              {Array.from({ length: maxDashCharges }).map((_, idx) => (
                <span
                  key={idx}
                  className={`w-2 h-1 rounded-full ${
                    idx < dashCharges ? 'bg-[#38bdf8]' : 'bg-white/20'
                  }`}
                />
              ))}
            </div>
            <Wind className="relative z-10 w-3.5 h-3.5 text-[#7dd3fc]" />
            <span className="relative z-10 text-[7px] font-mono-num font-bold leading-none mt-0.5">
              {dashCooldown > 0 ? `${dashCooldown.toFixed(1)}s` : `${dashCharges}/${maxDashCharges}`}
            </span>
          </button>

          {/* Jump / Hold-to-Glide Button (48x48) */}
          <button
            type="button"
            tabIndex={-1}
            onPointerDown={handleJumpPointerDown}
            onPointerUp={handleJumpPointerEnd}
            onPointerCancel={handleJumpPointerEnd}
            onLostPointerCapture={releaseJump}
            aria-label={isGliding ? 'Melayang Sayap Aether Aktif' : 'Lompat dan Tahan untuk Glide'}
            style={{ width: 48, height: 48, touchAction: 'none' }}
            className={`relative rounded-full border-[1.5px] flex flex-col items-center justify-center active:scale-95 transition-all cursor-pointer ${
              isGliding
                ? 'bg-[#0a2e46]/92 border-[#22d3ee] text-[#a5f3fc] shadow-[0_0_18px_rgba(34,211,238,0.7)] animate-pulse'
                : jumpHeld
                  ? 'bg-[#13385c]/92 border-[#38bdf8] text-white shadow-[0_0_16px_rgba(56,189,248,0.55)]'
                  : 'bg-[#0f213b]/88 border-[#d4af72]/75 text-[#fef3c7] shadow-[0_4px_14px_rgba(0,0,0,0.45)]'
            }`}
          >
            {isGliding ? (
              <Feather className="w-4 h-4 text-[#22d3ee]" />
            ) : (
              <ArrowUp className="w-4 h-4 text-[#fde68a]" />
            )}
            <span className="text-[8px] font-display font-extrabold tracking-wide leading-none mt-0.5">
              {isGliding ? 'GLIDE' : 'JUMP'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
});
