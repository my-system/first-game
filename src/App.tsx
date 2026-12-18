import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { AetheriaEngine, type RemoteLabelProjection } from './game/AetheriaEngine';
import { applyGuildXp, applyXpGain, computeCharacterStats, computeForgeCost } from './game/combatMath';
import { soundEngine } from './game/soundEngine';
import {
  contributeGuildExpInCloud,
  createGuildInCloud,
  fetchGuildById,
  fetchRecruitingGuilds,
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
  type EmblemIconId,
  type EnemyBarProjection,
  type FloatingDamage,
  type GamePhase,
  type GraphicsQuality,
  type GuildInfo,
  type GuildMember,
  type GuildMessage,
  type HudSnapshot,
  type RemotePlayerState,
  type RunOutcomeSnapshot,
  type WorldBossSyncState,
} from './types/game';
import { TitleScreen } from './components/TitleScreen';
import { CustomizationStudio } from './components/CustomizationStudio';
import { GameHud } from './components/GameHud';
import { GuildModal } from './components/GuildModal';
import { CoopModal } from './components/CoopModal';
import { ForgeModal } from './components/ForgeModal';
import { StatusModal } from './components/StatusModal';

const STORAGE_CHAR_KEY = 'aetheria_character_v1';
const STORAGE_GUILD_KEY = 'aetheria_local_guild_v1';
const STORAGE_GUILD_MSGS_KEY = 'aetheria_local_guild_msgs_v1';
const STORAGE_QUALITY_KEY = 'aetheria_graphics_quality_v1';

function loadInitialQuality(): GraphicsQuality {
  try {
    const raw = localStorage.getItem(STORAGE_QUALITY_KEY);
    if (raw === 'low' || raw === 'medium' || raw === 'high') return raw;
  } catch {
    // ignore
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

function loadInitialCharacter(): CharacterProfile {
  try {
    const raw = localStorage.getItem(STORAGE_CHAR_KEY);
    if (!raw) return DEFAULT_CHARACTER;
    const parsed = JSON.parse(raw) as CharacterProfile;
    return {
      ...DEFAULT_CHARACTER,
      ...parsed,
      appearance: { ...DEFAULT_CHARACTER.appearance, ...(parsed.appearance || {}) },
    };
  } catch {
    return DEFAULT_CHARACTER;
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
  counterReady: false,
  aetherGauge: 30,
  overdriveTimer: 0,
  forteGauge: 35,
  concertoGauge: 55,
  slowMoActive: false,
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
  bossNear: false,
  bossHp: 1800,
  bossMaxHp: 1800,
  bossStagger: 320,
  bossMaxStagger: 320,
  bossPhase: 1,
  bossAlive: true,
  bossRespawnIn: 0,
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
  const [graphicsQuality, setGraphicsQuality] = useState<GraphicsQuality>(loadInitialQuality);

  // Firebase Auth & Guild state
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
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

  // Multiplayer WebSocket state
  const [wsConnected, setWsConnected] = useState(false);
  const [roomCode, setRoomCode] = useState('AETHERIA-1');
  const [remotePlayers, setRemotePlayers] = useState<RemotePlayerState[]>([]);
  const [bossState, setBossState] = useState<WorldBossSyncState | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  // Refs for isolated WebGL canvas & stable callbacks
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<AetheriaEngine | null>(null);
  const mpRef = useRef<MultiplayerClient | null>(null);
  const characterRef = useRef(character);
  const guildRef = useRef(currentGuild);
  const userRef = useRef(user);
  const phaseRef = useRef(phase);
  const overlayRef = useRef(overlay);

  characterRef.current = character;
  guildRef.current = currentGuild;
  userRef.current = user;
  phaseRef.current = phase;
  overlayRef.current = overlay;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3200);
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
    const unsub = subscribeAuth(async (firebaseUser) => {
      setUser(firebaseUser);
      if (!firebaseUser) return;
      try {
        const cloudChar = await loadCharacterFromCloud(firebaseUser.uid);
        if (cloudChar) {
          setCharacter(cloudChar);
          engineRef.current?.updateProfile(cloudChar, guildRef.current?.level || 0);
          if (cloudChar.guildId) {
            const g = await fetchGuildById(cloudChar.guildId);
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
    });
    mpRef.current = mp;

    const initialChar = characterRef.current;
    const stats = computeCharacterStats(initialChar.classId, initialChar.level, guildRef.current?.level || 0);
    mp.connect({
      name: initialChar.name,
      guildTag: guildRef.current?.tag || '',
      classId: initialChar.classId,
      level: initialChar.level,
      appearance: initialChar.appearance,
      hp: stats.maxHp,
      maxHp: stats.maxHp,
      roomCode: 'AETHERIA-1',
    });

    const engine = new AetheriaEngine(container, initialChar, {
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
      onBossDamageDealt: (damage) => {
        mpRef.current?.sendBossDamage(damage);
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
    }, loadInitialQuality());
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
  }, []);

  const handleOpenCustomize = useCallback((fromPhase: GamePhase) => {
    setPreviousPhase(fromPhase);
    setOverlay('none');
    setPhase('customizing');
  }, []);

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
    setAuthLoading(true);
    try {
      await signInWithGoogle();
      showToast('Berhasil masuk dengan akun Google!');
    } catch {
      showToast('Login Google dibatalkan.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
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
  const handleCycleTimeOfDay = useCallback(() => {
    const next = engineRef.current?.cycleTimeOfDay();
    if (next) {
      const label = next === 'day' ? 'Pagi Cerah' : next === 'sunset' ? 'Senja Sakura' : 'Malam Bintang';
      showToast(`Suasana Langit: ${label}`);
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

  return (
    <main className="relative w-full h-full overflow-hidden bg-[#0b1220]">
      {/* Isolated WebGL Canvas Mount Container — NEVER re-mounted on HUD state changes */}
      <div ref={canvasMountRef} className="fixed inset-0 z-0" />

      {/* Title Screen */}
      {phase === 'title' && (
        <TitleScreen
          character={character}
          user={user}
          authLoading={authLoading}
          onStart={handleStartGame}
          onOpenCustomize={() => handleOpenCustomize('title')}
          onGoogleSignIn={handleGoogleSignIn}
          onSignOut={handleSignOut}
        />
      )}

      {/* Live 3D Character Customization Studio */}
      {phase === 'customizing' && (
        <CustomizationStudio
          initialProfile={character}
          guildLevel={currentGuild?.level || 0}
          isCloudSignedIn={Boolean(user)}
          onLivePreviewChange={(draft) => {
            engineRef.current?.updateProfile(draft, currentGuild?.level || 0);
          }}
          onCameraModeChange={(mode) => {
            engineRef.current?.setCustomCameraMode(mode);
          }}
          onSaveAndPlay={handleSaveCharacter}
          onCancel={handleCancelCustomize}
        />
      )}

      {/* Playing HUD */}
      {(phase === 'playing' || phase === 'paused') && (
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
          chatMessages={chatMessages}
          chatOpen={chatOpen}
          muted={muted}
          onToggleChat={handleToggleChat}
          onSendChat={handleSendWorldChat}
          onOpenCustomize={handleOpenCustomizePlaying}
          onOpenGuild={handleOpenGuild}
          onOpenCoop={handleOpenCoop}
          onOpenForge={handleOpenForge}
          onCycleTimeOfDay={handleCycleTimeOfDay}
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
      )}

      {/* Bengkel Tempa & Misi Modal */}
      {phase === 'playing' && overlay === 'forge' && (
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
      )}

      {/* Guild Hall Modal */}
      {phase === 'playing' && overlay === 'guild' && (
        <GuildModal
          character={character}
          currentGuild={currentGuild}
          members={guildMembers}
          messages={guildMessages}
          directoryGuilds={directoryGuilds}
          isCloudSignedIn={Boolean(user)}
          currentUid={user?.uid || 'guest'}
          onCreateGuild={handleCreateGuild}
          onJoinGuild={handleJoinGuild}
          onLeaveGuild={handleLeaveGuild}
          onContributeQuest={handleContributeGuildQuest}
          onSendMessage={handleSendGuildMessage}
          onClose={() => setOverlay('none')}
        />
      )}

      {/* Co-op Multiplayer & World Boss Modal */}
      {phase === 'playing' && overlay === 'coop' && (
        <CoopModal
          character={character}
          guildTag={currentGuild?.tag || ''}
          roomCode={roomCode}
          wsConnected={wsConnected}
          remotePlayers={remotePlayers}
          bossState={bossState}
          companionActive={hud.companionActive}
          onJoinRoom={handleJoinRoom}
          onTeleportZone={(zone) => engineRef.current?.teleportToZone(zone)}
          onToggleCompanion={() => {
            const active = engineRef.current?.toggleCompanion();
            showToast(active ? 'Roh Penjaga dipanggil!' : 'Roh Penjaga dinonaktifkan.');
          }}
          onClose={() => setOverlay('none')}
        />
      )}

      {/* Pause / Victory / Defeat Status Modal */}
      {(phase === 'paused' || phase === 'gameover') && (
        <StatusModal
          mode={phase}
          outcome={outcome}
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
      )}

      {/* Subtle Transient Toast */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-lg bg-[#0d1526]/95 border border-[#d4af72]/50 text-xs font-semibold text-[#f5f3ef] shadow-xl pointer-events-none"
        >
          {toast}
        </div>
      )}
    </main>
  );
}
