import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { AetheriaEngine, type RemoteLabelProjection } from './game/AetheriaEngine';
import {
  ABYSS_RANK_ORDER,
  applyGuildXp,
  applyXpGain,
  computeCharacterStats,
  computeEchoRelicBonuses,
  computeForgeCost,
  ECHO_DEFINITIONS,
  sanitizeAppearance,
  WAYPOINT_DEFINITIONS,
} from './game/combatMath';
import { soundEngine } from './game/soundEngine';
import {
  consumeGoogleRedirectResult,
  contributeGuildExpInCloud,
  createGuildInCloud,
  fetchGuildById,
  fetchRecruitingGuilds,
  formatGoogleAuthError,
  joinGuildInCloud,
  leaveGuildInCloud,
  loadCharacterFromCloud,
  postGuildMessageInCloud,
  saveCharacterToCloud,
  signInWithGoogle,
  signOutAccount,
  subscribeAuth,
  subscribeGuildMembers,
  subscribeGuildMessages,
} from './services/firebase';
import { MultiplayerClient } from './services/multiplayerClient';
import {
  DEFAULT_CHARACTER,
  type ActiveOverlay,
  type CharacterProfile,
  type ChatMessage,
  type CoopRallyPing,
  type EchoId,
  type EchoRelicProgress,
  type EmblemIconId,
  type EnemyBarProjection,
  type FloatingDamage,
  type GamePhase,
  type GenderId,
  type GraphicsQuality,
  type GuildInfo,
  type GuildMember,
  type GuildMessage,
  type HudSnapshot,
  type RemotePlayerState,
  type RunOutcomeSnapshot,
  type WorldBossSyncState,
} from './types/game';
import {
  isDocumentFullscreen,
  isForcedCssLandscapeActive,
  isMobileOrTouchDevice,
  requestMobileLandscapeFullscreen,
  syncRootLandscapeClass,
  toggleFullscreenLandscape,
} from './utils/mobileLandscape';
import { TitleScreen } from './components/TitleScreen';
import { GameHud } from './components/GameHud';
import { MobileTouchControls } from './components/MobileTouchControls';
import { VrmDebugPanel } from './components/VrmDebugPanel';
import type { AssetLoaderOverrideMode } from './game/assetLoaderDiagnostics';

const CustomizationStudio = lazy(() =>
  import('./components/CustomizationStudio').then((m) => ({ default: m.CustomizationStudio })),
);
const GuildModal = lazy(() =>
  import('./components/GuildModal').then((m) => ({ default: m.GuildModal })),
);
const CoopModal = lazy(() =>
  import('./components/CoopModal').then((m) => ({ default: m.CoopModal })),
);
const ForgeModal = lazy(() =>
  import('./components/ForgeModal').then((m) => ({ default: m.ForgeModal })),
);
const AbyssalTrialModal = lazy(() =>
  import('./components/AbyssalTrialModal').then((m) => ({ default: m.AbyssalTrialModal })),
);
const StatusModal = lazy(() =>
  import('./components/StatusModal').then((m) => ({ default: m.StatusModal })),
);

const STORAGE_CHAR_KEY = 'aetheria_character_v1';
const STORAGE_GUILD_KEY = 'aetheria_local_guild_v1';
const STORAGE_GUILD_MSGS_KEY = 'aetheria_local_guild_msgs_v1';
const STORAGE_QUALITY_KEY = 'aetheria_graphics_quality_v1';
const STORAGE_VRM_MIGRATED_KEY = 'aetheria_vrm_default_v2';
const STORAGE_CLOUD_VRM_MIGRATED_KEY = 'aetheria_cloud_vrm_v2';

interface NavigatorWithMemory extends Navigator {
  deviceMemory?: number;
}

function getInitialRoomCode(): string {
  if (typeof window === 'undefined') return 'AETHERIA-1';
  const raw = new URLSearchParams(window.location.search).get('room') || '';
  const sanitized = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 12);
  return sanitized || 'AETHERIA-1';
}

function loadInitialQuality(): GraphicsQuality {
  try {
    const raw = localStorage.getItem(STORAGE_QUALITY_KEY);
    if (raw === 'low' || raw === 'medium' || raw === 'high') return raw;
  } catch {
    // ignore
  }
  if (isMobileOrTouchDevice()) {
    const mem =
      typeof navigator !== 'undefined'
        ? (navigator as NavigatorWithMemory).deviceMemory
        : undefined;
    if (typeof mem === 'number' && mem <= 4) {
      return 'low';
    }
    return 'medium';
  }
  return 'medium';
}

const SEEDED_GUEST_GUILDS: GuildInfo[] = [
  {
    id: 'seed_skyward',
    name: 'Skyward Valkyries',
    tag: 'SKY',
    motto: 'Penjaga langit Aetheria — Raid World Boss setiap sore.',
    emblemColor: '#38bdf8',
    emblemIcon: 'wing',
    leaderId: 'npc_seraphina',
    leaderName: 'Seraphina',
    level: 4,
    exp: 140,
    memberCount: 12,
    isRecruiting: true,
  },
  {
    id: 'seed_sakura',
    name: 'Sakura Blade Order',
    tag: 'SKR',
    motto: 'Santai, ramah pemula, dan aktif berburu di Hutan Sakura.',
    emblemColor: '#f472b6',
    emblemIcon: 'blade',
    leaderId: 'npc_renji',
    leaderName: 'Renji',
    level: 3,
    exp: 85,
    memberCount: 8,
    isRecruiting: true,
  },
  {
    id: 'seed_crimson',
    name: 'Ignis Dragon Slayers',
    tag: 'IGN',
    motto: 'Fokus menaklukkan Aether Wyrm Ignis dan Misi Guild elit.',
    emblemColor: '#f97316',
    emblemIcon: 'flame',
    leaderId: 'npc_drake',
    leaderName: 'Kurogane',
    level: 6,
    exp: 310,
    memberCount: 19,
    isRecruiting: true,
  },
];

function hydrateCharacterDefaults(raw: Partial<CharacterProfile> | null | undefined): CharacterProfile {
  const base = raw ?? {};
  const unlockedWaypoints = Array.from(
    new Set([
      'wp_sanctuary',
      ...(Array.isArray(base.unlockedWaypoints) ? base.unlockedWaypoints.filter((id) => typeof id === 'string') : []),
    ]),
  );
  const rawRelics = base.echoRelics && typeof base.echoRelics === 'object' ? base.echoRelics : {};
  const echoRelics: EchoRelicProgress = { wolf: 1 };
  for (const [k, v] of Object.entries(rawRelics)) {
    if (k in ECHO_DEFINITIONS && typeof v === 'number' && Number.isFinite(v) && v > 0) {
      const id = k as EchoId;
      echoRelics[id] = Math.max(echoRelics[id] ?? 0, Math.min(5, Math.floor(v)));
    }
  }
  const equippedCandidate = base.equippedEchoId;
  const equippedEchoId: EchoId =
    equippedCandidate && equippedCandidate in ECHO_DEFINITIONS && (echoRelics[equippedCandidate] ?? 0) > 0
      ? equippedCandidate
      : 'wolf';
  const abyssClears =
    typeof base.abyssClears === 'number' && Number.isFinite(base.abyssClears) && base.abyssClears >= 0
      ? Math.floor(base.abyssClears)
      : 0;
  const bestAbyssRank =
    base.bestAbyssRank && base.bestAbyssRank in ABYSS_RANK_ORDER ? base.bestAbyssRank : undefined;

  return {
    ...DEFAULT_CHARACTER,
    ...base,
    unlockedWaypoints,
    echoRelics,
    equippedEchoId,
    abyssClears,
    bestAbyssRank,
    appearance: sanitizeAppearance({ ...DEFAULT_CHARACTER.appearance, ...(base.appearance || {}) }),
  };
}

function loadInitialCharacter(): CharacterProfile {
  try {
    const raw = localStorage.getItem(STORAGE_CHAR_KEY);
    if (!raw) {
      localStorage.setItem(STORAGE_VRM_MIGRATED_KEY, '1');
      return hydrateCharacterDefaults(DEFAULT_CHARACTER);
    }
    const parsed = JSON.parse(raw) as Partial<CharacterProfile>;
    const hydrated = hydrateCharacterDefaults(parsed);
    if (!localStorage.getItem(STORAGE_VRM_MIGRATED_KEY)) {
      localStorage.setItem(STORAGE_VRM_MIGRATED_KEY, '1');
      hydrated.appearance = {
        ...hydrated.appearance,
        modelFormat: 'vrm',
      };
    }
    return hydrated;
  } catch {
    return hydrateCharacterDefaults(DEFAULT_CHARACTER);
  }
}

const INITIAL_HUD: HudSnapshot = {
  hp: 220,
  maxHp: 220,
  trailingHp: 220,
  mp: 100,
  maxMp: 100,
  stamina: 100,
  maxStamina: 100,
  potions: 3,
  comboStep: 0,
  comboTimer: 0,
  hitComboCount: 0,
  comboRank: '',
  cooldowns: [0, 0, 0],
  heavyCooldown: 0,
  dashCooldown: 0,
  dashCharges: 2,
  maxDashCharges: 2,
  counterReady: false,
  aetherGauge: 30,
  overdriveTimer: 0,
  forteGauge: 35,
  concertoGauge: 55,
  slowMoActive: false,
  slowMoProgress: 0,
  equippedEchoId: 'wolf',
  equippedEchoName: 'Serigala',
  echoCooldown: 0,
  activeSlotIndex: 0,
  activeClassId: 'bladeweaver',
  partySlots: [],
  isGliding: false,
  nearbyInteractLabel: '',
  timeOfDay: 'day',
  zoneName: 'Alun-Alun Aetheria',
  playerX: 0,
  playerZ: 4,
  playerYaw: Math.PI,
  enemiesDefeated: 0,
  difficulty: 'nightmare',
  potionCooldown: 0,
  bossNear: false,
  bossName: 'Aether Wyrm Ignis',
  bossTitle: 'World Boss · Kawah Naga',
  bossHp: 3200,
  bossMaxHp: 3200,
  bossStagger: 520,
  bossMaxStagger: 520,
  bossPhase: 1,
  bossAlive: true,
  bossRespawnIn: 0,
  bossShieldActive: false,
  aegisShieldActive: false,
  bossUnparryableWarning: false,
  bossArenaLocked: false,
  bossArenaName: '',
  bossDelayedWarning: false,
  healChannelProgress: 0,
  staminaExhausted: false,
  swapLocked: false,
  debuffs: [],
  targetName: '',
  targetHp: 0,
  targetMaxHp: 0,
  targetStagger: 0,
  targetMaxStagger: 0,
  targetParryable: false,
  lockedTargetName: '',
  minimapBlips: [],
  activeQuestTitle: 'Latihan Hutan Sakura',
  activeQuestProgress: 0,
  activeQuestTarget: 4,
  activeQuestStage: 1,
  companionActive: false,
  activeElement: 'aero',
  equippedEchoLevel: 1,
  unlockedWaypoints: ['wp_sanctuary'],
  bossObelisksRemaining: 0,
  bossCataclysmTimer: 0,
  abyssTrial: {
    active: false,
    wave: 0,
    totalWaves: 3,
    remainingSeconds: 180,
    timeLimitSeconds: 180,
    enemiesRemaining: 0,
    lastRank: null,
  },
  lastReactionLabel: '',
  zoneDanger: 'Zona Aman · Anti-Serangan Mob',
  inSafeZone: true,
  fps: 60,
  coopNearbyAllies: 0,
  coopAtkBonusPct: 0,
};

export default function App() {
  const autoStart =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('autostart') === '1';

  const [phase, setPhase] = useState<GamePhase>(autoStart ? 'playing' : 'title');
  const [previousPhase, setPreviousPhase] = useState<GamePhase>('title');
  const [overlay, setOverlay] = useState<ActiveOverlay>('none');
  const [character, setCharacter] = useState<CharacterProfile>(loadInitialCharacter);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [floatingDamages, setFloatingDamages] = useState<FloatingDamage[]>([]);
  const [enemyBars, setEnemyBars] = useState<EnemyBarProjection[]>([]);
  const [remoteLabels, setRemoteLabels] = useState<RemoteLabelProjection[]>([]);
  const [outcome, setOutcome] = useState<RunOutcomeSnapshot | null>(null);
  const [muted, setMuted] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [vrmDebugOpen, setVrmDebugOpen] = useState(false);
  const [graphicsQuality, setGraphicsQuality] = useState<GraphicsQuality>(loadInitialQuality);
  const [customVrmNames, setCustomVrmNames] = useState<Partial<Record<GenderId, string>>>({});

  // Mobile Auto-Landscape & Fullscreen state
  const [isMobileUi, setIsMobileUi] = useState<boolean>(() => isMobileOrTouchDevice());
  const [, setForcedLandscape] = useState<boolean>(() => isForcedCssLandscapeActive());
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => isDocumentFullscreen());

  // Firebase Auth & Guild state
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSuggestNewTab, setAuthSuggestNewTab] = useState(false);
  const [currentGuild, setCurrentGuild] = useState<GuildInfo | null>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_GUILD_KEY);
      return raw ? (JSON.parse(raw) as GuildInfo) : null;
    } catch {
      return null;
    }
  });
  const [guildMembers, setGuildMembers] = useState<GuildMember[]>([]);
  const [guildMessages, setGuildMessages] = useState<GuildMessage[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_GUILD_MSGS_KEY);
      return raw ? (JSON.parse(raw) as GuildMessage[]) : [];
    } catch {
      return [];
    }
  });
  const [directoryGuilds, setDirectoryGuilds] = useState<GuildInfo[]>(SEEDED_GUEST_GUILDS);

  // Multiplayer WebSocket & Co-op 2.0 state
  const [wsConnected, setWsConnected] = useState(false);
  const [roomCode, setRoomCode] = useState<string>(getInitialRoomCode);
  const [pingMs, setPingMs] = useState<number>(0);
  const [activeRallyPing, setActiveRallyPing] = useState<CoopRallyPing | null>(null);
  const [remotePlayers, setRemotePlayers] = useState<RemotePlayerState[]>([]);
  const [bossState, setBossState] = useState<WorldBossSyncState | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  // Refs for isolated WebGL canvas & stable callbacks
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<AetheriaEngine | null>(null);
  const mpRef = useRef<MultiplayerClient | null>(null);
  const rallyTimerRef = useRef<number | null>(null);
  const prevForcedLandscapeRef = useRef<boolean>(isForcedCssLandscapeActive());
  const characterRef = useRef(character);
  const guildRef = useRef(currentGuild);
  const userRef = useRef(user);
  const phaseRef = useRef(phase);
  const overlayRef = useRef(overlay);
  const hudRef = useRef(hud);

  characterRef.current = character;
  guildRef.current = currentGuild;
  userRef.current = user;
  phaseRef.current = phase;
  overlayRef.current = overlay;
  hudRef.current = hud;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3200);
  }, []);

  // Auto-Landscape CSS Root Synchronization & Fullscreen Lifecycle
  useEffect(() => {
    const syncViewportState = () => {
      const nextForced = syncRootLandscapeClass();
      setForcedLandscape(nextForced);
      setIsMobileUi(isMobileOrTouchDevice());
      setIsFullscreen(isDocumentFullscreen());

      if (prevForcedLandscapeRef.current !== nextForced) {
        prevForcedLandscapeRef.current = nextForced;
        window.dispatchEvent(new Event('resize'));
      }
    };

    const handleOrientationFlip = () => {
      syncViewportState();
      window.requestAnimationFrame(() => {
        syncRootLandscapeClass();
        window.dispatchEvent(new Event('resize'));
      });
    };

    syncViewportState();

    window.addEventListener('resize', syncViewportState);
    window.addEventListener('orientationchange', handleOrientationFlip);
    document.addEventListener('fullscreenchange', syncViewportState);
    document.addEventListener('webkitfullscreenchange', syncViewportState);

    return () => {
      window.removeEventListener('resize', syncViewportState);
      window.removeEventListener('orientationchange', handleOrientationFlip);
      document.removeEventListener('fullscreenchange', syncViewportState);
      document.removeEventListener('webkitfullscreenchange', syncViewportState);
    };
  }, []);

  // Clean up rally timeout on unmount
  useEffect(() => {
    return () => {
      if (rallyTimerRef.current !== null) {
        window.clearTimeout(rallyTimerRef.current);
      }
    };
  }, []);

  // Mirror game state machine to document.body.dataset.state
  useEffect(() => {
    const bodyState = phase === 'customizing' ? (previousPhase === 'playing' ? 'playing' : 'title') : phase;
    document.body.dataset.state = bodyState;
    engineRef.current?.setPhase(phase);
  }, [phase, previousPhase]);

  useEffect(() => {
    engineRef.current?.setInputSuppressed(overlay !== 'none');
  }, [overlay]);

  // Persist local character backup
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CHAR_KEY, JSON.stringify(character));
    } catch {
      // ignore storage quota
    }
  }, [character]);

  // Sync Firebase Auth & load cloud character/guild
  useEffect(() => {
    void consumeGoogleRedirectResult().then((redirectUser) => {
      if (redirectUser) {
        setAuthError(null);
        setAuthSuggestNewTab(false);
        showToast('Berhasil masuk dengan akun Google!');
      }
    });
    const unsub = subscribeAuth(async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        setAuthError(null);
        setAuthSuggestNewTab(false);
      }
      if (!firebaseUser) return;
      try {
        const cloudChar = await loadCharacterFromCloud(firebaseUser.uid);
        if (cloudChar) {
          const local = characterRef.current;
          const mergedWaypoints = Array.from(
            new Set([
              'wp_sanctuary',
              ...(local.unlockedWaypoints ?? []),
              ...(cloudChar.unlockedWaypoints ?? []),
            ]),
          );
          const mergedRelics: EchoRelicProgress = { wolf: 1, ...(local.echoRelics ?? {}) };
          for (const [k, v] of Object.entries(cloudChar.echoRelics ?? {})) {
            if (k in ECHO_DEFINITIONS && typeof v === 'number' && v > 0) {
              const id = k as EchoId;
              mergedRelics[id] = Math.max(mergedRelics[id] ?? 0, Math.min(5, Math.floor(v)));
            }
          }
          const localRank = local.bestAbyssRank;
          const cloudRank = cloudChar.bestAbyssRank;
          const mergedBestRank =
            cloudRank && localRank
              ? ABYSS_RANK_ORDER[cloudRank] >= ABYSS_RANK_ORDER[localRank]
                ? cloudRank
                : localRank
              : cloudRank ?? localRank;
          const hydratedCloud = hydrateCharacterDefaults({
            ...cloudChar,
            unlockedWaypoints: mergedWaypoints,
            echoRelics: mergedRelics,
            equippedEchoId: cloudChar.equippedEchoId ?? local.equippedEchoId ?? 'wolf',
            bestAbyssRank: mergedBestRank,
            abyssClears: Math.max(cloudChar.abyssClears ?? 0, local.abyssClears ?? 0),
          });
          try {
            if (!localStorage.getItem(STORAGE_CLOUD_VRM_MIGRATED_KEY)) {
              localStorage.setItem(STORAGE_CLOUD_VRM_MIGRATED_KEY, '1');
              if (hydratedCloud.appearance.modelFormat !== 'vrm') {
                hydratedCloud.appearance = {
                  ...hydratedCloud.appearance,
                  modelFormat: 'vrm',
                };
                void saveCharacterToCloud(firebaseUser.uid, hydratedCloud).catch(() => {});
              }
            }
          } catch {
            // ignore storage errors
          }
          setCharacter(hydratedCloud);
          engineRef.current?.updateProfile(hydratedCloud, guildRef.current?.level || 0);
          if (hydratedCloud.guildId) {
            const g = await fetchGuildById(hydratedCloud.guildId);
            if (g) setCurrentGuild(g);
          }
        } else {
          const initial = { ...characterRef.current, ownerId: firebaseUser.uid };
          await saveCharacterToCloud(firebaseUser.uid, initial);
          setCharacter(initial);
        }
        const recruiting = await fetchRecruitingGuilds();
        setDirectoryGuilds(recruiting.length > 0 ? recruiting : SEEDED_GUEST_GUILDS);
      } catch (err) {
        console.warn('Cloud sync warning:', err);
      }
    });
    return unsub;
  }, []);

  // Subscribe to Firestore Guild members & messages when authenticated and in a cloud guild
  useEffect(() => {
    if (!currentGuild) {
      setGuildMembers([]);
      return;
    }

    if (user && !currentGuild.id.startsWith('seed_') && !currentGuild.id.startsWith('local_')) {
      const unsubMembers = subscribeGuildMembers(currentGuild.id, (list) => {
        setGuildMembers(list);
      });
      const unsubMsgs = subscribeGuildMessages(currentGuild.id, (list) => {
        setGuildMessages(list);
      });
      return () => {
        unsubMembers();
        unsubMsgs();
      };
    }

    // Guest/local guild roster derived from character + leader
    const selfUid = user?.uid || 'guest';
    const localMembers: GuildMember[] = [
      {
        userId: selfUid,
        guildId: currentGuild.id,
        characterName: character.name,
        classId: character.classId,
        level: character.level,
        role: currentGuild.leaderId === selfUid ? 'leader' : 'member',
        contribution: Math.max(0, currentGuild.exp),
      },
    ];
    if (currentGuild.leaderId !== selfUid) {
      localMembers.unshift({
        userId: currentGuild.leaderId,
        guildId: currentGuild.id,
        characterName: currentGuild.leaderName,
        classId: 'valkyrie',
        level: Math.max(5, currentGuild.level * 2),
        role: 'leader',
        contribution: 420,
      });
    }
    setGuildMembers(localMembers);
  }, [currentGuild, user, character.name, character.classId, character.level]);

  // Mount WebGL 3D Engine & WebSocket Multiplayer Client ONCE
  useEffect(() => {
    const container = canvasMountRef.current;
    if (!container) return;

    const initialRoomCode = getInitialRoomCode();

    const mp = new MultiplayerClient({
      onConnectionChange: (connected, code) => {
        setWsConnected(connected);
        setRoomCode(code);
      },
      onPlayersChange: (players) => {
        setRemotePlayers(players);
        engineRef.current?.syncRemotePlayers(players);
      },
      onRemotePlayerMove: (player) => {
        engineRef.current?.updateRemotePlayerTransform(player);
      },
      onBossUpdate: (boss) => {
        setBossState(boss);
        engineRef.current?.syncBossFromServer(boss);
      },
      onChatHistory: (msgs) => {
        setChatMessages(msgs);
      },
      onChatMessage: (msg) => {
        setChatMessages((prev) => [...prev.slice(-39), msg]);
      },
      onRemoteSkill: (evt) => {
        engineRef.current?.playRemoteSkillVfx(evt);
      },
      onPingUpdate: (ms) => {
        setPingMs(ms);
      },
      onRallyPing: (ping) => {
        setActiveRallyPing(ping);
        if (rallyTimerRef.current !== null) {
          window.clearTimeout(rallyTimerRef.current);
        }
        rallyTimerRef.current = window.setTimeout(() => {
          setActiveRallyPing((curr) => (curr?.id === ping.id ? null : curr));
        }, 12000);
        engineRef.current?.playRallyBeaconVfx(ping.x, ping.z, ping.kind);
        const kindLabel =
          ping.kind === 'boss'
            ? '🐉 Serbu Boss'
            : ping.kind === 'help'
              ? '🆘 Butuh Bantuan'
              : '📍 Panggilan Tim';
        showToast(`${kindLabel}: ${ping.senderName} di ${ping.zoneName}!`);
      },
    });
    mpRef.current = mp;

    const initialChar = characterRef.current;
    const initialEchoId = initialChar.equippedEchoId ?? 'wolf';
    const initialEchoBonus = computeEchoRelicBonuses(
      initialEchoId,
      initialChar.echoRelics?.[initialEchoId] ?? 1,
    );
    const stats = computeCharacterStats(
      initialChar.classId,
      initialChar.level,
      guildRef.current?.level || 0,
      initialChar.weaponLevel || 1,
      initialChar.armorLevel || 1,
      initialEchoBonus,
    );
    mp.connect({
      name: initialChar.name,
      guildTag: guildRef.current?.tag || '',
      classId: initialChar.classId,
      level: initialChar.level,
      appearance: initialChar.appearance,
      hp: stats.maxHp,
      maxHp: stats.maxHp,
      roomCode: initialRoomCode,
    });

    const engine = new AetheriaEngine(
      container,
      initialChar,
      {
        onHudUpdate: (snap) => setHud(snap),
        onFloatingDamages: (list) => setFloatingDamages(list),
        onEnemyBars: (bars) => setEnemyBars(bars),
        onRemoteLabels: (labels) => setRemoteLabels(labels),
        onProgressionEvent: ({ xpGain, goldGain, bossKill }) => {
          setCharacter((prev) => {
            const xpRes = applyXpGain(prev.level, prev.xp, xpGain);
            const next: CharacterProfile = {
              ...prev,
              level: xpRes.level,
              xp: xpRes.xp,
              gold: prev.gold + goldGain,
              bossKills: prev.bossKills + (bossKill ? 1 : 0),
            };
            engineRef.current?.updateProfile(next, guildRef.current?.level || 0);
            if (xpRes.leveledUp) {
              showToast(`Naik ke Level ${xpRes.level}! Atribut meningkat.`);
              if (userRef.current) {
                void saveCharacterToCloud(userRef.current.uid, next).catch(() => {});
              }
            }
            return next;
          });
        },
        onChestOpened: ({ chestId, label, goldGain, xpGain }) => {
          setCharacter((prev) => {
            const opened = prev.chestsOpened || [];
            if (opened.includes(chestId)) return prev;
            const xpRes = applyXpGain(prev.level, prev.xp, xpGain);
            const next: CharacterProfile = {
              ...prev,
              level: xpRes.level,
              xp: xpRes.xp,
              gold: prev.gold + goldGain,
              chestsOpened: [...opened, chestId],
            };
            engineRef.current?.updateProfile(next, guildRef.current?.level || 0);
            showToast(`${label} dibuka! +${goldGain}G, +${xpGain}XP & +1 Ramuan HP.`);
            return next;
          });
        },
        onPlayerStateBroadcast: (state) => {
          mpRef.current?.sendPlayerState({
            ...state,
            level: characterRef.current.level,
            name: characterRef.current.name,
            guildTag: guildRef.current?.tag || '',
          });
        },
        onSkillBroadcast: (evt) => {
          mpRef.current?.sendSkillVfx(evt);
        },
        onBossDamageDealt: (damage, bossId) => {
          mpRef.current?.sendBossDamage(damage, bossId);
        },
        onGameOver: (snap) => {
          setOutcome(snap);
          setOverlay('none');
          setPhase('gameover');
        },
        onPauseToggle: () => {
          if (overlayRef.current !== 'none') {
            setOverlay('none');
            return;
          }
          setPhase((curr) => (curr === 'playing' ? 'paused' : curr === 'paused' ? 'playing' : curr));
        },
        onHotkeyOverlay: (target) => {
          if (target === 'chat') {
            setChatOpen((v) => !v);
            return;
          }
          if (target === 'customize') {
            setPreviousPhase('playing');
            setOverlay('none');
            setPhase('customizing');
            return;
          }
          setOverlay((curr) => (curr === target ? 'none' : target));
        },
        onWaypointUnlocked: ({ waypointId, name }) => {
          setCharacter((prev) => {
            const existing = prev.unlockedWaypoints ?? ['wp_sanctuary'];
            if (existing.includes(waypointId)) return prev;
            const next: CharacterProfile = {
              ...prev,
              unlockedWaypoints: [...existing, waypointId],
            };
            engineRef.current?.updateProfile(next, guildRef.current?.level || 0);
            if (userRef.current) {
              void saveCharacterToCloud(userRef.current.uid, next).catch(() => {});
            }
            showToast(`Kristal Waypoint Terbuka: ${name}! [V]`);
            return next;
          });
        },
        onEchoRelicDropped: ({ echoId, newLevel }) => {
          setCharacter((prev) => {
            const currLvl = prev.echoRelics?.[echoId] ?? 0;
            const clamped = Math.max(currLvl, Math.min(5, Math.floor(newLevel)));
            const next: CharacterProfile = {
              ...prev,
              echoRelics: {
                wolf: 1,
                ...(prev.echoRelics ?? {}),
                [echoId]: clamped,
              },
            };
            engineRef.current?.updateProfile(next, guildRef.current?.level || 0);
            if (userRef.current) {
              void saveCharacterToCloud(userRef.current.uid, next).catch(() => {});
            }
            const echoName = ECHO_DEFINITIONS[echoId]?.name ?? echoId;
            showToast(`Echo Relic Diserap: ${echoName} · Lv.${clamped} ${'★'.repeat(clamped)}!`);
            return next;
          });
        },
        onAbyssalTrialCompleted: ({ cleared, rank, elapsedSeconds, wavesCleared, goldGain, xpGain }) => {
          setCharacter((prev) => {
            const prevRank = prev.bestAbyssRank;
            const nextBestRank = cleared
              ? !prevRank || ABYSS_RANK_ORDER[rank] > ABYSS_RANK_ORDER[prevRank]
                ? rank
                : prevRank
              : prevRank;
            const nextClears = (prev.abyssClears ?? 0) + (cleared ? 1 : 0);
            const next: CharacterProfile = {
              ...prev,
              bestAbyssRank: nextBestRank,
              abyssClears: nextClears,
            };
            engineRef.current?.updateProfile(next, guildRef.current?.level || 0);
            if (userRef.current) {
              void saveCharacterToCloud(userRef.current.uid, next).catch(() => {});
            }
            return next;
          });
          if (cleared) {
            showToast(
              `Abyssal Trial Selesai! RANK ${rank} (${elapsedSeconds.toFixed(1)}d) · +${goldGain}G, +${xpGain}XP!`,
            );
          } else {
            showToast(
              `Ujian Abyssal Berakhir (Gelombang ${wavesCleared}/3 · Rank ${rank}) · +${goldGain}G, +${xpGain}XP`,
            );
          }
        },
      },
      loadInitialQuality(),
    );
    engineRef.current = engine;
    if (autoStart) {
      engine.setPhase('playing');
    }

    return () => {
      engine.dispose();
      engineRef.current = null;
      mp.dispose();
      mpRef.current = null;
    };
  }, [autoStart, showToast]);

  const handleStartGame = useCallback(() => {
    setOutcome(null);
    setOverlay('none');
    setPhase('playing');
    if (isMobileOrTouchDevice()) {
      void requestMobileLandscapeFullscreen().then(() => {
        setIsFullscreen(isDocumentFullscreen());
        setForcedLandscape(syncRootLandscapeClass());
        window.dispatchEvent(new Event('resize'));
      });
    }
  }, []);

  const handleToggleFullscreen = useCallback(() => {
    void toggleFullscreenLandscape().then(() => {
      setIsFullscreen(isDocumentFullscreen());
      setForcedLandscape(syncRootLandscapeClass());
      window.dispatchEvent(new Event('resize'));
    });
  }, []);

  const handleOpenCustomize = useCallback((fromPhase: GamePhase) => {
    setPreviousPhase(fromPhase);
    setOverlay('none');
    setPhase('customizing');
  }, []);

  const handleUploadCustomVrm = useCallback(
    (gender: GenderId, file: File | null) => {
      engineRef.current?.setCustomVrmFile(gender, file);
      setCustomVrmNames((prev) => {
        const next = { ...prev };
        if (file) {
          next[gender] = file.name;
        } else {
          delete next[gender];
        }
        return next;
      });
      if (file) {
        showToast(`Model VRM "${file.name}" dimuat!`);
      } else {
        showToast('Kembali ke model VRM bawaan.');
      }
    },
    [showToast],
  );

  const handleSaveCharacter = useCallback(
    async (saved: CharacterProfile) => {
      const updated = {
        ...saved,
        ownerId: user?.uid || saved.ownerId || 'guest',
      };
      setCharacter(updated);
      engineRef.current?.updateProfile(updated, currentGuild?.level || 0);
      mpRef.current?.sendPlayerState({
        x: hud.playerX,
        y: 0,
        z: hud.playerZ,
        yaw: hud.playerYaw,
        animState: 'idle',
        hp: hud.hp,
        maxHp: hud.maxHp,
        level: updated.level,
        name: updated.name,
        guildTag: currentGuild?.tag || '',
        classId: updated.classId,
        appearance: updated.appearance,
        force: true,
      });

      if (user) {
        try {
          await saveCharacterToCloud(user.uid, updated);
          showToast('Karakter tersimpan ke Cloud Firestore.');
        } catch {
          showToast('Tersimpan lokal (Cloud memerlukan email terverifikasi).');
        }
      } else {
        showToast('Karakter tersimpan!');
      }
      setPhase('playing');
    },
    [user, currentGuild, hud, showToast],
  );

  const handleCancelCustomize = useCallback(() => {
    engineRef.current?.updateProfile(character, currentGuild?.level || 0);
    setPhase(previousPhase);
  }, [character, currentGuild, previousPhase]);

  const handleGoogleSignIn = async () => {
    if (authLoading) return;
    setAuthLoading(true);
    setAuthError(null);
    setAuthSuggestNewTab(false);
    try {
      const result = await signInWithGoogle();
      if (result.redirected) {
        showToast('Mengalihkan ke halaman login Google...');
      } else {
        showToast('Berhasil masuk dengan akun Google!');
      }
    } catch (err) {
      const formatted = formatGoogleAuthError(err);
      console.error('Google Sign-In error:', formatted.code, err);
      setAuthError(formatted.message);
      setAuthSuggestNewTab(formatted.suggestNewTab);
      showToast(formatted.message);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    setAuthError(null);
    setAuthSuggestNewTab(false);
    await signOutAccount();
    showToast('Keluar dari akun Google.');
  };

  // --- Guild Handlers (Cloud Firestore when signed in, local persistence for Guest) ---
  const handleCreateGuild = async (payload: {
    name: string;
    tag: string;
    motto: string;
    emblemColor: string;
    emblemIcon: EmblemIconId;
  }) => {
    if (user && user.emailVerified) {
      const created = await createGuildInCloud({
        uid: user.uid,
        character,
        ...payload,
      });
      setCurrentGuild(created);
      const nextChar = { ...character, guildId: created.id };
      setCharacter(nextChar);
      await saveCharacterToCloud(user.uid, nextChar).catch(() => {});
      engineRef.current?.updateProfile(nextChar, created.level);
      showToast(`Guild [${created.tag}] ${created.name} berhasil didirikan!`);
      return;
    }

    const localGuild: GuildInfo = {
      id: `local_${Date.now().toString(36)}`,
      name: payload.name,
      tag: payload.tag,
      motto: payload.motto,
      emblemColor: payload.emblemColor,
      emblemIcon: payload.emblemIcon,
      leaderId: user?.uid || 'guest',
      leaderName: character.name,
      level: 1,
      exp: 0,
      memberCount: 1,
      isRecruiting: true,
    };
    setCurrentGuild(localGuild);
    localStorage.setItem(STORAGE_GUILD_KEY, JSON.stringify(localGuild));
    const welcomeMsg: GuildMessage = {
      id: `gm_${Date.now()}`,
      guildId: localGuild.id,
      authorId: localGuild.leaderId,
      authorName: character.name,
      authorRole: 'leader',
      type: 'announcement',
      content: `Guild ${localGuild.name} [${localGuild.tag}] resmi berdiri!`,
      createdAtMs: Date.now(),
    };
    setGuildMessages([welcomeMsg]);
    localStorage.setItem(STORAGE_GUILD_MSGS_KEY, JSON.stringify([welcomeMsg]));
    engineRef.current?.updateProfile({ ...character, guildId: localGuild.id }, localGuild.level);
    showToast(`Guild [${localGuild.tag}] ${localGuild.name} berhasil didirikan!`);
  };

  const handleJoinGuild = async (guild: GuildInfo) => {
    if (user && user.emailVerified && !guild.id.startsWith('seed_') && !guild.id.startsWith('local_')) {
      await joinGuildInCloud(guild, user.uid, character);
      const joined = { ...guild, memberCount: guild.memberCount + 1 };
      setCurrentGuild(joined);
      const nextChar = { ...character, guildId: guild.id };
      setCharacter(nextChar);
      await saveCharacterToCloud(user.uid, nextChar).catch(() => {});
      engineRef.current?.updateProfile(nextChar, joined.level);
      showToast(`Bergabung dengan Guild ${guild.name}!`);
      return;
    }

    const joined = { ...guild, memberCount: guild.memberCount + 1 };
    setCurrentGuild(joined);
    localStorage.setItem(STORAGE_GUILD_KEY, JSON.stringify(joined));
    engineRef.current?.updateProfile({ ...character, guildId: joined.id }, joined.level);
    showToast(`Bergabung dengan Guild ${guild.name}!`);
  };

  const handleLeaveGuild = async () => {
    if (!currentGuild) return;
    if (user && user.emailVerified && !currentGuild.id.startsWith('seed_') && !currentGuild.id.startsWith('local_')) {
      await leaveGuildInCloud(currentGuild, user.uid);
      const nextChar = { ...character, guildId: '' };
      setCharacter(nextChar);
      await saveCharacterToCloud(user.uid, nextChar).catch(() => {});
    }
    setCurrentGuild(null);
    setGuildMessages([]);
    localStorage.removeItem(STORAGE_GUILD_KEY);
    localStorage.removeItem(STORAGE_GUILD_MSGS_KEY);
    engineRef.current?.updateProfile({ ...character, guildId: '' }, 0);
    showToast('Keluar dari Guild.');
  };

  const handleContributeGuildQuest = async () => {
    if (!currentGuild) return;
    const uid = user?.uid || 'guest';
    if (user && user.emailVerified && !currentGuild.id.startsWith('seed_') && !currentGuild.id.startsWith('local_')) {
      const selfMember = guildMembers.find((m) => m.userId === uid) || {
        userId: uid,
        guildId: currentGuild.id,
        characterName: character.name,
        classId: character.classId,
        level: character.level,
        role: 'member' as const,
        contribution: 0,
      };
      const next = await contributeGuildExpInCloud(currentGuild, uid, selfMember, 120);
      setCurrentGuild({ ...currentGuild, level: next.level, exp: next.exp });
      engineRef.current?.updateProfile(character, next.level);
      showToast('Kontribusi +120 EXP Guild berhasil dikirim!');
      return;
    }

    const next = applyGuildXp(currentGuild.level, currentGuild.exp, 120);
    const updated = { ...currentGuild, level: next.level, exp: next.exp };
    setCurrentGuild(updated);
    localStorage.setItem(STORAGE_GUILD_KEY, JSON.stringify(updated));
    engineRef.current?.updateProfile(character, updated.level);
    showToast(
      next.leveledUp
        ? `Guild naik ke Level ${next.level}! Buff diperkuat.`
        : 'Kontribusi +120 EXP Guild diterima!',
    );
  };

  const handleSendGuildMessage = async (content: string, type: 'chat' | 'announcement') => {
    if (!currentGuild) return;
    const uid = user?.uid || 'guest';
    const role = guildMembers.find((m) => m.userId === uid)?.role || 'member';

    if (user && user.emailVerified && !currentGuild.id.startsWith('seed_') && !currentGuild.id.startsWith('local_')) {
      await postGuildMessageInCloud({
        guildId: currentGuild.id,
        uid: user.uid,
        authorName: character.name,
        authorRole: role,
        type,
        content,
      });
      return;
    }

    const msg: GuildMessage = {
      id: `gm_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      guildId: currentGuild.id,
      authorId: uid,
      authorName: character.name,
      authorRole: role,
      type,
      content,
      createdAtMs: Date.now(),
    };
    setGuildMessages((prev) => {
      const next = [...prev.slice(-29), msg];
      localStorage.setItem(STORAGE_GUILD_MSGS_KEY, JSON.stringify(next));
      return next;
    });
  };

  const handleJoinRoom = (code: string) => {
    setActiveRallyPing(null);
    const stats = computeCharacterStats(character.classId, character.level, currentGuild?.level || 0);
    mpRef.current?.joinRoom(code, {
      name: character.name,
      guildTag: currentGuild?.tag || '',
      classId: character.classId,
      level: character.level,
      appearance: character.appearance,
      hp: hud.hp || stats.maxHp,
      maxHp: stats.maxHp,
    });
    showToast(`Berpindah ke saluran Co-op ${code.toUpperCase()}`);
  };

  const handleSendRallyPing = useCallback(
    (kind: 'rally' | 'boss' | 'help') => {
      const snap = hudRef.current;
      mpRef.current?.sendRallyPing({
        x: snap.playerX,
        y: 0,
        z: snap.playerZ,
        zoneName: snap.zoneName || 'Aetheria',
        kind,
      });
      engineRef.current?.playRallyBeaconVfx(snap.playerX, snap.playerZ, kind);
      const label =
        kind === 'boss'
          ? 'Sinyal Serbu Boss dikirim ke tim!'
          : kind === 'help'
            ? 'Sinyal SOS Bantuan dikirim ke tim!'
            : 'Sinyal Kumpul Tim dikirim!';
      showToast(label);
    },
    [showToast],
  );

  const handleSendQuickRally = useCallback(() => {
    handleSendRallyPing('rally');
  }, [handleSendRallyPing]);

  const handleTeleportToAlly = useCallback(
    (ally: RemotePlayerState) => {
      const ok = engineRef.current?.teleportToCoordinates(ally.x, ally.z, ally.name);
      if (ok) {
        setOverlay('none');
        showToast(`Teleportasi menyusul ${ally.name} di ${ally.zoneName || 'Aetheria'}!`);
      } else {
        showToast('Tidak dapat teleportasi saat arena terkunci atau ujian aktif.');
      }
    },
    [showToast],
  );

  const handleTeleportToRally = useCallback(
    (ping: CoopRallyPing) => {
      const ok = engineRef.current?.teleportToCoordinates(ping.x, ping.z, ping.senderName);
      if (ok) {
        engineRef.current?.playRallyBeaconVfx(ping.x, ping.z, ping.kind);
        setActiveRallyPing(null);
        setOverlay('none');
        showToast(`Menyusul panggilan ${ping.senderName} di ${ping.zoneName}!`);
      } else {
        showToast('Tidak dapat teleportasi saat arena terkunci atau ujian aktif.');
      }
    },
    [showToast],
  );

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      soundEngine.setMuted(next);
      return next;
    });
  }, []);

  const handleChangeGraphicsQuality = useCallback(
    (q: GraphicsQuality) => {
      setGraphicsQuality(q);
      try {
        localStorage.setItem(STORAGE_QUALITY_KEY, q);
      } catch {
        // ignore
      }
      engineRef.current?.setGraphicsQuality(q);
      const label = q === 'low' ? 'Hemat (FPS Maks)' : q === 'medium' ? 'Seimbang' : 'Tinggi';
      showToast(`Kualitas Grafis: ${label}`);
    },
    [showToast],
  );

  const handleToggleChat = useCallback(() => setChatOpen((v) => !v), []);
  const handleSendWorldChat = useCallback((text: string) => mpRef.current?.sendChat(text, 'world'), []);
  const handleOpenCustomizePlaying = useCallback(() => handleOpenCustomize('playing'), [handleOpenCustomize]);
  const handleOpenGuild = useCallback(() => setOverlay('guild'), []);
  const handleOpenCoop = useCallback(() => setOverlay('coop'), []);
  const handleOpenForge = useCallback(() => setOverlay('forge'), []);
  const handleOpenWaypoints = useCallback(() => setOverlay('waypoints'), []);
  const handleOpenAbyss = useCallback(() => setOverlay('abyss'), []);
  const handleTeleportWaypoint = useCallback(
    (waypointId: string) => {
      const ok = engineRef.current?.teleportToWaypoint(waypointId);
      if (ok) {
        setOverlay('none');
        const wp = WAYPOINT_DEFINITIONS.find((w) => w.id === waypointId);
        showToast(`Teleportasi ke ${wp?.name ?? 'Kristal Waypoint'}!`);
      } else {
        showToast('Teleportasi tidak tersedia saat ini.');
      }
    },
    [showToast],
  );
  const handleSelectEcho = useCallback(
    (echoId: EchoId) => {
      setCharacter((prev) => {
        const unlockedLvl = prev.echoRelics?.[echoId] ?? (echoId === 'wolf' ? 1 : 0);
        if (unlockedLvl <= 0) return prev;
        const next: CharacterProfile = { ...prev, equippedEchoId: echoId };
        engineRef.current?.setEquippedEcho(echoId);
        engineRef.current?.updateProfile(next, guildRef.current?.level || 0);
        if (userRef.current) {
          void saveCharacterToCloud(userRef.current.uid, next).catch(() => {});
        }
        showToast(`Echo Dipasang [Q]: ${ECHO_DEFINITIONS[echoId].name} (Lv.${unlockedLvl})`);
        return next;
      });
    },
    [showToast],
  );
  const handleStartAbyssTrial = useCallback(() => {
    const ok = engineRef.current?.startAbyssalTrial();
    if (ok) {
      setOverlay('none');
      showToast('Abyssal Spire Trial dimulai! Taklukkan 3 Gelombang!');
    } else {
      showToast('Tidak dapat memulai Ujian Abyssal saat ini.');
    }
  }, [showToast]);
  const handleAbandonAbyssTrial = useCallback(() => {
    engineRef.current?.abandonAbyssalTrial();
    setOverlay('none');
    showToast('Keluar dari Ujian Abyssal.');
  }, [showToast]);
  const handleCycleTimeOfDay = useCallback(() => {
    const next = engineRef.current?.cycleTimeOfDay();
    if (next) {
      const label = next === 'day' ? 'Pagi Cerah' : next === 'sunset' ? 'Senja Sakura' : 'Malam Bintang';
      showToast(`Suasana Langit: ${label}`);
    }
  }, [showToast]);
  const handleCycleDifficulty = useCallback(() => {
    const next = engineRef.current?.cycleDifficulty();
    if (next) {
      const label = next === 'abyss' ? 'Abyss (Ekstrem)' : next === 'hard' ? 'Hard (Sulit)' : 'Normal';
      showToast(`Tingkat Kesulitan: ${label}`);
    }
  }, [showToast]);
  const handleUpgradeWeapon = useCallback(() => {
    setCharacter((prev) => {
      const wLvl = prev.weaponLevel || 1;
      const cost = computeForgeCost(wLvl);
      if (wLvl >= 20 || prev.gold < cost) return prev;
      const next: CharacterProfile = { ...prev, gold: prev.gold - cost, weaponLevel: wLvl + 1 };
      engineRef.current?.updateProfile(next, guildRef.current?.level || 0);
      engineRef.current?.playForgeEffect();
      showToast(`Senjata ditempa ke +${wLvl + 1}! ATK & Crit meningkat.`);
      return next;
    });
  }, [showToast]);
  const handleUpgradeArmor = useCallback(() => {
    setCharacter((prev) => {
      const aLvl = prev.armorLevel || 1;
      const cost = computeForgeCost(aLvl);
      if (aLvl >= 20 || prev.gold < cost) return prev;
      const next: CharacterProfile = { ...prev, gold: prev.gold - cost, armorLevel: aLvl + 1 };
      engineRef.current?.updateProfile(next, guildRef.current?.level || 0);
      engineRef.current?.playForgeEffect();
      showToast(`Zirah ditempa ke +${aLvl + 1}! Max HP & DEF meningkat.`);
      return next;
    });
  }, [showToast]);
  const handleBuyPotion = useCallback(() => {
    const cost = 45;
    setCharacter((prev) => {
      if (prev.gold < cost) return prev;
      engineRef.current?.addPotionsFromForge(1);
      soundEngine.playOrbPickup();
      showToast('Membeli +1 Ramuan Pemulih HP!');
      return { ...prev, gold: prev.gold - cost };
    });
  }, [showToast]);
  const handleTogglePause = useCallback(
    () => setPhase((p) => (p === 'playing' ? 'paused' : 'playing')),
    [],
  );
  const handleTriggerAttack = useCallback(() => engineRef.current?.triggerAttackFromUi(), []);
  const handleTriggerHeavyAttack = useCallback(() => engineRef.current?.triggerHeavyAttackFromUi(), []);
  const handleTriggerOverdrive = useCallback(() => engineRef.current?.triggerOverdriveFromUi(), []);
  const handleTriggerInteract = useCallback(() => engineRef.current?.triggerInteractFromUi(), []);
  const handleTriggerCycleLock = useCallback(() => engineRef.current?.triggerCycleLockTarget(), []);
  const handleTriggerSkill = useCallback((slot: 1 | 2 | 3) => engineRef.current?.triggerSkillFromUi(slot), []);
  const handleTriggerPotion = useCallback(() => engineRef.current?.triggerPotionFromUi(), []);
  const handleTriggerDash = useCallback(() => engineRef.current?.triggerDashFromUi(), []);
  const handleTriggerEcho = useCallback(() => engineRef.current?.triggerEchoFromUi(), []);
  const handleSwapResonator = useCallback((slot: 0 | 1 | 2) => engineRef.current?.triggerSwapResonator(slot), []);
  const handleSwapNextResonator = useCallback(() => engineRef.current?.triggerSwapNextResonator(), []);
  const handleToggleVrmDebug = useCallback(() => setVrmDebugOpen((v) => !v), []);
  const handleForceReloadAssets = useCallback(
    (mode: AssetLoaderOverrideMode) => {
      engineRef.current?.forceReloadModelsAndTextures(mode);
      showToast(
        mode === 'cdn'
          ? 'Memuat ulang VRM & aset langsung dari GitHub Raw CDN...'
          : mode === 'fallback'
            ? 'Mode Paksa Fallback 3D procedural diaktifkan.'
            : 'Membersihkan cache & memuat ulang VRM, GLB, serta tekstur...',
      );
    },
    [showToast],
  );

  // Mobile Virtual Analog Joystick & Hold-to-Glide callbacks
  const handleVirtualMoveInput = useCallback((x: number, z: number) => {
    engineRef.current?.setVirtualMoveInput(x, z);
  }, []);
  const handleVirtualJumpPress = useCallback(() => {
    engineRef.current?.triggerJumpOrGlidePress();
  }, []);
  const handleVirtualJumpRelease = useCallback(() => {
    engineRef.current?.triggerJumpOrGlideRelease();
  }, []);

  return (
    <main className="relative w-full h-full overflow-hidden bg-[#0b1220]">
      {/* Isolated WebGL Canvas Mount Container — NEVER re-mounted on HUD state changes */}
      <div ref={canvasMountRef} className="fixed inset-0 z-0" />

      {/* Title Screen */}
      {phase === 'title' ? (
        <TitleScreen
          character={character}
          user={user}
          authLoading={authLoading}
          authError={authError}
          authSuggestNewTab={authSuggestNewTab}
          isMobileUi={isMobileUi}
          onToggleFullscreen={handleToggleFullscreen}
          onStart={handleStartGame}
          onOpenCustomize={() => handleOpenCustomize('title')}
          onGoogleSignIn={handleGoogleSignIn}
          onSignOut={handleSignOut}
        />
      ) : null}

      {/* Playing HUD */}
      {phase === 'playing' || phase === 'paused' ? (
        <GameHud
          character={character}
          guild={currentGuild}
          hud={hud}
          floatingDamages={floatingDamages}
          enemyBars={enemyBars}
          remoteLabels={remoteLabels}
          roomCode={roomCode}
          wsConnected={wsConnected}
          onlineCount={remotePlayers.length + 1}
          isMobileUi={isMobileUi}
          isFullscreen={isFullscreen}
          pingMs={pingMs}
          remotePlayers={remotePlayers}
          activeRallyPing={activeRallyPing}
          chatMessages={chatMessages}
          chatOpen={chatOpen}
          muted={muted}
          vrmDebugOpen={vrmDebugOpen}
          onToggleVrmDebug={handleToggleVrmDebug}
          onToggleFullscreen={handleToggleFullscreen}
          onSendQuickRally={handleSendQuickRally}
          onAcceptRallyPing={handleTeleportToRally}
          onToggleChat={handleToggleChat}
          onSendChat={handleSendWorldChat}
          onOpenCustomize={handleOpenCustomizePlaying}
          onOpenGuild={handleOpenGuild}
          onOpenCoop={handleOpenCoop}
          onOpenForge={handleOpenForge}
          onOpenWaypoints={handleOpenWaypoints}
          onOpenAbyss={handleOpenAbyss}
          onCycleTimeOfDay={handleCycleTimeOfDay}
          onCycleDifficulty={handleCycleDifficulty}
          onToggleMute={handleToggleMute}
          onPause={handleTogglePause}
          onTriggerAttack={handleTriggerAttack}
          onTriggerHeavyAttack={handleTriggerHeavyAttack}
          onTriggerOverdrive={handleTriggerOverdrive}
          onTriggerInteract={handleTriggerInteract}
          onTriggerCycleLock={handleTriggerCycleLock}
          onTriggerSkill={handleTriggerSkill}
          onTriggerPotion={handleTriggerPotion}
          onTriggerDash={handleTriggerDash}
          onTriggerEcho={handleTriggerEcho}
          onSwapResonator={handleSwapResonator}
          onSwapNextResonator={handleSwapNextResonator}
        />
      ) : null}

      {/* On-Screen VRM & 3D Asset Loader Debug Panel */}
      <VrmDebugPanel
        open={vrmDebugOpen && (phase === 'playing' || phase === 'paused')}
        onClose={() => setVrmDebugOpen(false)}
        onForceReload={handleForceReloadAssets}
      />

      {/* Ergonomic Multi-Touch Mobile Analog Joystick & Mobility Overlay */}
      <MobileTouchControls
        visible={isMobileUi && phase === 'playing' && overlay === 'none'}
        isGliding={hud.isGliding}
        dashCooldown={hud.dashCooldown}
        dashCharges={hud.dashCharges}
        maxDashCharges={hud.maxDashCharges}
        nearbyInteractLabel={hud.nearbyInteractLabel}
        onMoveInput={handleVirtualMoveInput}
        onJumpPress={handleVirtualJumpPress}
        onJumpRelease={handleVirtualJumpRelease}
        onDash={handleTriggerDash}
        onInteract={handleTriggerInteract}
      />

      {/* Code-Split Heavy Modal Overlays */}
      <Suspense fallback={null}>
        {/* Live 3D Character Customization Studio */}
        {phase === 'customizing' ? (
          <CustomizationStudio
            initialProfile={character}
            guildLevel={currentGuild?.level || 0}
            isCloudSignedIn={Boolean(user)}
            customVrmNames={customVrmNames}
            onUploadCustomVrm={handleUploadCustomVrm}
            onLivePreviewChange={(draft) => {
              engineRef.current?.updateProfile(draft, currentGuild?.level || 0);
            }}
            onCameraModeChange={(mode) => {
              engineRef.current?.setCustomCameraMode(mode);
            }}
            onSaveAndPlay={handleSaveCharacter}
            onCancel={handleCancelCustomize}
          />
        ) : null}

        {/* Bengkel Tempa & Misi Modal */}
        {phase === 'playing' && overlay === 'forge' ? (
          <ForgeModal
            character={character}
            guildLevel={currentGuild?.level || 0}
            enemiesDefeated={hud.enemiesDefeated}
            potions={hud.potions}
            onUpgradeWeapon={handleUpgradeWeapon}
            onUpgradeArmor={handleUpgradeArmor}
            onBuyPotion={handleBuyPotion}
            onClose={() => setOverlay('none')}
          />
        ) : null}

        {/* Guild Hall Modal */}
        {phase === 'playing' && overlay === 'guild' ? (
          <GuildModal
            character={character}
            currentGuild={currentGuild}
            members={guildMembers}
            messages={guildMessages}
            directoryGuilds={directoryGuilds}
            isCloudSignedIn={Boolean(user)}
            authLoading={authLoading}
            currentUid={user?.uid || 'guest'}
            onGoogleSignIn={handleGoogleSignIn}
            onCreateGuild={handleCreateGuild}
            onJoinGuild={handleJoinGuild}
            onLeaveGuild={handleLeaveGuild}
            onContributeQuest={handleContributeGuildQuest}
            onSendMessage={handleSendGuildMessage}
            onClose={() => setOverlay('none')}
          />
        ) : null}

        {/* Co-op 2.0 Multiplayer & World Boss Modal */}
        {phase === 'playing' && overlay === 'coop' ? (
          <CoopModal
            character={character}
            guildTag={currentGuild?.tag || ''}
            roomCode={roomCode}
            wsConnected={wsConnected}
            pingMs={pingMs}
            remotePlayers={remotePlayers}
            bossState={bossState}
            activeRallyPing={activeRallyPing}
            companionActive={hud.companionActive}
            onJoinRoom={handleJoinRoom}
            onTeleportZone={(zone) => engineRef.current?.teleportToZone(zone)}
            onSendRallyPing={handleSendRallyPing}
            onTeleportToAlly={handleTeleportToAlly}
            onTeleportToRally={handleTeleportToRally}
            onCopyNotice={showToast}
            onToggleCompanion={() => {
              const active = engineRef.current?.toggleCompanion();
              showToast(active ? 'Roh Penjaga dipanggil!' : 'Roh Penjaga dinonaktifkan.');
            }}
            onClose={() => setOverlay('none')}
          />
        ) : null}

        {/* World Map Waypoints, Echo Relic Switcher & Abyssal Spire Trial Modal */}
        {phase === 'playing' && (overlay === 'waypoints' || overlay === 'abyss') ? (
          <AbyssalTrialModal
            mode={overlay}
            character={character}
            hud={hud}
            onSwitchMode={(nextMode) => setOverlay(nextMode)}
            onTeleportWaypoint={handleTeleportWaypoint}
            onSelectEcho={handleSelectEcho}
            onStartAbyssTrial={handleStartAbyssTrial}
            onAbandonAbyssTrial={handleAbandonAbyssTrial}
            onClose={() => setOverlay('none')}
          />
        ) : null}

        {/* Pause / Victory / Defeat Status Modal */}
        {phase === 'paused' || phase === 'gameover' ? (
          <StatusModal
            mode={phase}
            outcome={outcome}
            character={character}
            guildLevel={currentGuild?.level || 0}
            level={character.level}
            enemiesDefeated={hud.enemiesDefeated}
            gold={character.gold}
            graphicsQuality={graphicsQuality}
            onChangeGraphicsQuality={handleChangeGraphicsQuality}
            onResume={() => setPhase('playing')}
            onRespawn={() => {
              engineRef.current?.respawnPlayerAtSanctuary();
              setOutcome(null);
              setPhase('playing');
            }}
            onReturnTitle={() => {
              setOverlay('none');
              setOutcome(null);
              setPhase('title');
            }}
          />
        ) : null}
      </Suspense>

      {/* Subtle Transient Toast */}
      {toast ? (
        <div
          role="status"
          className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-lg bg-[#0d1526]/95 border border-[#d4af72]/50 text-xs font-semibold text-[#f5f3ef] shadow-xl pointer-events-none"
        >
          {toast}
        </div>
      ) : null}
    </main>
  );
}
