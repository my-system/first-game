import type { ClassId, EmblemIconId } from '../types/game';

export function AetheriaTitleEmblem() {
  return (
    <div className="flex flex-col items-start gap-3">
      <svg
        viewBox="0 0 380 112"
        className="w-[300px] sm:w-[370px] h-auto overflow-visible"
        aria-label="Aetheria Chronicles"
        role="img"
      >
        <defs>
          <linearGradient id="goldCrest" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#fef0c7" />
            <stop offset="50%" stopColor="#e6b85c" />
            <stop offset="100%" stopColor="#a67c37" />
          </linearGradient>
          <linearGradient id="skyGem" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#bae6fd" />
            <stop offset="100%" stopColor="#0284c7" />
          </linearGradient>
          <filter id="emblemDrop" x="-10%" y="-10%" width="120%" height="130%">
            <feDropShadow dx="0" dy="3" stdDeviation="4" floodColor="#070d19" floodOpacity="0.85" />
          </filter>
        </defs>

        {/* Winged Anime Crest Badge */}
        <g transform="translate(8, 12)" filter="url(#emblemDrop)">
          <path
            d="M36 6 L64 28 L56 66 L36 82 L16 66 L8 28 Z"
            fill="#0d172a"
            stroke="url(#goldCrest)"
            strokeWidth="2.5"
          />
          <path
            d="M36 16 L50 34 L36 68 L22 34 Z"
            fill="url(#skyGem)"
            stroke="#e0f2fe"
            strokeWidth="1.2"
          />
          <path d="M36 4 L40 24 L36 28 L32 24 Z" fill="url(#goldCrest)" />
          <path d="M4 32 L18 28 L15 44 Z" fill="url(#goldCrest)" />
          <path d="M68 32 L54 28 L57 44 Z" fill="url(#goldCrest)" />
        </g>

        {/* Stylized Display Typography */}
        <g filter="url(#emblemDrop)">
          <text
            x="90"
            y="58"
            fill="#f8f6f1"
            stroke="#0b1220"
            strokeWidth="4"
            paintOrder="stroke fill"
            fontFamily="Outfit, sans-serif"
            fontWeight="800"
            fontSize="44"
            letterSpacing="2.5"
          >
            AETHERIA
          </text>
          <line x1="92" y1="68" x2="352" y2="68" stroke="url(#goldCrest)" strokeWidth="2" />
          <polygon points="358,68 352,64 346,68 352,72" fill="url(#goldCrest)" />
          <text
            x="92"
            y="92"
            fill="#e8c584"
            stroke="#0b1220"
            strokeWidth="3"
            paintOrder="stroke fill"
            fontFamily="Outfit, sans-serif"
            fontWeight="700"
            fontSize="17"
            letterSpacing="6.5"
          >
            CHRONICLES
          </text>
        </g>
      </svg>
    </div>
  );
}

export function ClassCrestIcon({ classId, className = 'w-5 h-5' }: { classId: ClassId; className?: string }) {
  if (classId === 'bladeweaver') {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
        <path d="M19 3L9 13L7 11L17 3H19Z" fill="#38bdf8" stroke="#0b1220" strokeWidth="1.5" />
        <path d="M6 12L12 18L10 20L4 14L6 12Z" fill="#e6b85c" stroke="#0b1220" strokeWidth="1.3" />
        <path d="M5 17L3 21L7 19" stroke="#f8fafc" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }
  if (classId === 'arcanist') {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
        <polygon points="12,2 17,9 12,16 7,9" fill="#c084fc" stroke="#0b1220" strokeWidth="1.5" />
        <path d="M12 16V22" stroke="#e6b85c" strokeWidth="2.2" strokeLinecap="round" />
        <circle cx="12" cy="9" r="2" fill="#f8fafc" />
      </svg>
    );
  }
  if (classId === 'valkyrie') {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
        <path d="M12 2L16 9H8L12 2Z" fill="#fbbf24" stroke="#0b1220" strokeWidth="1.4" />
        <path d="M12 9V22" stroke="#e2e8f0" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M7 11H17" stroke="#fbbf24" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
      <path d="M5 4L14 13L11 16L4 7L5 4Z" fill="#fb7185" stroke="#0b1220" strokeWidth="1.4" />
      <path d="M19 4L10 13L13 16L20 7L19 4Z" fill="#f43f5e" stroke="#0b1220" strokeWidth="1.4" />
      <path d="M9 17L6 20M15 17L18 20" stroke="#e6b85c" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function GuildEmblemSvg({
  icon,
  color,
  size = 36,
}: {
  icon: EmblemIconId;
  color: string;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M18 2 L32 8 V19 C32 26.5 25.5 32 18 34 C10.5 32 4 26.5 4 19 V8 L18 2 Z"
        fill="#0f172a"
        stroke={color}
        strokeWidth="2.2"
      />
      {icon === 'blade' && (
        <path d="M18 8 L21 20 H15 L18 8 Z M14 21 H22 M18 21 V27" stroke={color} strokeWidth="2" fill={color} />
      )}
      {icon === 'star' && (
        <polygon
          points="18,8 20.8,14.2 27.5,14.8 22.3,19.2 23.9,26 18,22.4 12.1,26 13.7,19.2 8.5,14.8 15.2,14.2"
          fill={color}
        />
      )}
      {icon === 'crown' && (
        <path d="M9 23 L11 12 L15 17 L18 10 L21 17 L25 12 L27 23 Z" fill={color} />
      )}
      {icon === 'wing' && (
        <path d="M8 14 C12 10 17 12 18 18 C19 12 24 10 28 14 C25 20 21 23 18 25 C15 23 11 20 8 14 Z" fill={color} />
      )}
      {icon === 'flame' && (
        <path d="M18 8 C22 13 24 16 24 20 A6 6 0 1 1 12 20 C12 16 14 13 18 8 Z" fill={color} />
      )}
      {icon === 'crystal' && (
        <polygon points="18,7 25,18 18,29 11,18" fill={color} />
      )}
    </svg>
  );
}
