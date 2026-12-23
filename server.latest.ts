import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
import type {
  CoopRallyPing,
  RegionalBossSyncEntry,
  SyncedBossId,
  WorldBossSyncState,
} from './src/types/game';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

interface RoomPlayer {
  id: string;
  name: string;
  guildTag: string;
  classId: string;
  level: number;
  appearance: Record<string, unknown>;
  x: number;
  y: number;
  z: number;
  yaw: number;
  animState: string;
  hp: number;
  maxHp: number;
  lastUpdated: number;
  comboStep?: number;
  zoneName?: string;
}

interface RoomBoss {
  id: SyncedBossId;
  name: string;
  hp: number;
  maxHp: number;
  phase: 1 | 2 | 3;
  alive: boolean;
  respawnAt: number;
  x: number;
  z: number;
  contributors: Map<string, { id: string; name: string; damage: number }>;
}

interface GameRoom {
  code: string;
  players: Map<string, RoomPlayer>;
  sockets: Map<string, WebSocket>;
  boss: RoomBoss;
  regionalBosses: Map<SyncedBossId, RoomBoss>;
  recentChat: {
    id: string;
    channel: 'world' | 'party' | 'system';
    senderId: string;
    senderName: string;
    guildTag: string;
    text: string;
    timestamp: number;
  }[];
}

const rooms = new Map<string, GameRoom>();
const playerLastRallyPingAt = new Map<string, number>();

const VALID_BOSS_IDS = new Set<SyncedBossId>(['boss', 'frostfang', 'tidewarden', 'colossus']);
const VALID_PING_KINDS = new Set<CoopRallyPing['kind']>(['rally', 'boss', 'help']);
const VALID_CLASS_IDS = new Set(['bladeweaver', 'arcanist', 'valkyrie', 'shadowblade']);
const VALID_ANIM_STATES = new Set(['idle', 'run', 'jump', 'attack', 'skill', 'dash']);
const VALID_SKILL_EFFECTS = new Set([
  'slash_nova',
  'dash_strike',
  'meteor_burst',
  'heal_aura',
  'lance_drop',
  'shadow_flurry',
  'arcane_barrage',
  'aegis_dome',
  'eclipse_cross',
  'basic_slash',
  'heavy_burst',
  'echo_summon',
  'elemental_reaction',
  'intro_qte',
]);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const VALID_HAIR_STYLES = new Set(['spiky', 'flowing', 'twintails', 'ponytail', 'bob', 'crest']);
const VALID_EYE_STYLES = new Set(['sharp', 'bright', 'calm', 'mystic']);
const VALID_OUTFIT_STYLES = new Set(['skyknight', 'ronin', 'arcanerobe', 'shadowcloak']);
const VALID_ACCESSORIES = new Set(['none', 'wings', 'cape', 'halo', 'scarf', 'nekomimi']);

function clampFinite(val: unknown, min: number, max: number, fallback: number): number {
  if (val === null || val === undefined || val === '' || typeof val === 'boolean') {
    return fallback;
  }
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function sanitizeBroadcastAppearance(raw: unknown): Record<string, unknown> {
  const src =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const safeHex = (v: unknown, fallback: string) =>
    typeof v === 'string' && HEX_COLOR_RE.test(v) ? v : fallback;
  const pickEnum = (v: unknown, allowed: Set<string>, fallback: string) =>
    typeof v === 'string' && allowed.has(v) ? v : fallback;

  return {
    gender: src.gender === 'male' ? 'male' : 'female',
    modelFormat: src.modelFormat === 'glb' ? 'glb' : 'vrm',
    vrmTintEnabled: Boolean(src.vrmTintEnabled),
    hairStyle: pickEnum(src.hairStyle, VALID_HAIR_STYLES, 'spiky'),
    hairColor: safeHex(src.hairColor, '#1f2b4d'),
    hairHighlight: safeHex(src.hairHighlight, '#5ec8ff'),
    eyeStyle: pickEnum(src.eyeStyle, VALID_EYE_STYLES, 'sharp'),
    eyeColor: safeHex(src.eyeColor, '#38bdf8'),
    skinTone: safeHex(src.skinTone, '#fde0c8'),
    outfitStyle: pickEnum(src.outfitStyle, VALID_OUTFIT_STYLES, 'skyknight'),
    primaryColor: safeHex(src.primaryColor, '#1e3a5f'),
    secondaryColor: safeHex(src.secondaryColor, '#e5b869'),
    accessory: pickEnum(src.accessory, VALID_ACCESSORIES, 'cape'),
    auraColor: safeHex(src.auraColor, '#38bdf8'),
    heightScale: Math.round(clampFinite(src.heightScale, 0.85, 1.2, 1.0) * 100) / 100,
    buildScale: Math.round(clampFinite(src.buildScale, 0.85, 1.2, 1.0) * 100) / 100,
  };
}

function sanitizeRoomCode(raw: string): string {
  const clean = String(raw || 'AETHERIA-1')
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 12);
  return clean || 'AETHERIA-1';
}

function sanitizeZoneName(raw: unknown, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[\u0000-\u001F\u007F<>]/g, '').trim().slice(0, 48);
  return cleaned || fallback;
}

function createRoomBoss(id: SyncedBossId, name: string, maxHp: number, x: number, z: number): RoomBoss {
  return {
    id,
    name,
    hp: maxHp,
    maxHp,
    phase: 1,
    alive: true,
    respawnAt: 0,
    x,
    z,
    contributors: new Map(),
  };
}

function getOrCreateRoom(code: string): GameRoom {
  const safeCode = sanitizeRoomCode(code);
  let room = rooms.get(safeCode);
  if (!room) {
    const mainBoss = createRoomBoss('boss', 'Aether Wyrm Ignis', 4800, 0, -205);
    const regionalBosses = new Map<SyncedBossId, RoomBoss>([
      ['boss', mainBoss],
      ['frostfang', createRoomBoss('frostfang', 'Frostfang Alpha', 1250, 118, -48)],
      ['tidewarden', createRoomBoss('tidewarden', 'Tide Warden', 1420, 112, 104)],
      ['colossus', createRoomBoss('colossus', 'Aether Colossus', 1850, -124, -46)],
    ]);
    room = {
      code: safeCode,
      players: new Map(),
      sockets: new Map(),
      boss: mainBoss,
      regionalBosses,
      recentChat: [],
    };
    rooms.set(safeCode, room);
  }
  return room;
}

function refreshBossRespawn(boss: RoomBoss, now: number): boolean {
  if (!boss.alive && boss.respawnAt > 0 && now >= boss.respawnAt) {
    boss.alive = true;
    boss.hp = boss.maxHp;
    boss.phase = 1;
    boss.respawnAt = 0;
    boss.contributors.clear();
    return true;
  }
  return false;
}

function serializeBoss(room: GameRoom): WorldBossSyncState {
  const now = Date.now();
  const regionalBosses: RegionalBossSyncEntry[] = [];
  for (const [id, b] of room.regionalBosses.entries()) {
    refreshBossRespawn(b, now);
    regionalBosses.push({
      id,
      name: b.name,
      hp: b.hp,
      maxHp: b.maxHp,
      phase: b.phase,
      alive: b.alive,
      respawnIn: b.alive ? 0 : Math.max(0, Math.ceil((b.respawnAt - now) / 1000)),
      x: b.x,
      z: b.z,
    });
  }

  const boss = room.boss;
  return {
    name: boss.name,
    hp: boss.hp,
    maxHp: boss.maxHp,
    phase: boss.phase,
    alive: boss.alive,
    respawnIn: boss.alive ? 0 : Math.max(0, Math.ceil((boss.respawnAt - now) / 1000)),
    x: boss.x,
    z: boss.z,
    contributors: Array.from(boss.contributors.values())
      .sort((a, b) => b.damage - a.damage)
      .slice(0, 6),
    regionalBosses,
  };
}

function broadcast(room: GameRoom, payload: Record<string, unknown>, excludeId?: string) {
  const encoded = JSON.stringify(payload);
  for (const [playerId, sock] of room.sockets.entries()) {
    if (excludeId && playerId === excludeId) continue;
    if (sock.readyState === WebSocket.OPEN) {
      sock.send(encoded);
    }
  }
}

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size });
  });

  app.get('/api/rooms', (_req, res) => {
    // Ensure default open-world channel is always listed
    getOrCreateRoom('AETHERIA-1');
    const summary = Array.from(rooms.values()).map((r) => {
      const bossState = serializeBoss(r);
      return {
        code: r.code,
        playerCount: r.players.size,
        maxPlayers: 16,
        bossAlive: bossState.alive,
        bossHpPct: Math.round((r.boss.hp / Math.max(1, r.boss.maxHp)) * 100),
      };
    });
    res.json({ rooms: summary });
  });

  if (isProduction) {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  // Authoritative boss respawn & stale ghost eviction ticker (checks once per second)
  setInterval(() => {
    const now = Date.now();
    for (const room of Array.from(rooms.values())) {
      // Evict stale ghost avatars from killed/backgrounded mobile tabs (> 45s without state or ping)
      const staleIds: string[] = [];
      for (const [pid, player] of room.players.entries()) {
        if (now - player.lastUpdated > 45000) {
          staleIds.push(pid);
        }
      }
      for (const pid of staleIds) {
        const departed = room.players.get(pid);
        const staleSock = room.sockets.get(pid);
        room.players.delete(pid);
        room.sockets.delete(pid);
        playerLastRallyPingAt.delete(pid);
        broadcast(room, {
          type: 'player:left',
          playerId: pid,
          playerName: departed?.name || 'Petualang',
        });
        if (staleSock) {
          try {
            staleSock.close(4000, 'Stale connection evicted');
          } catch {
            // Ignore socket close error
          }
        }
      }

      if (room.players.size === 0 && room.code !== 'AETHERIA-1') {
        rooms.delete(room.code);
        continue;
      }

      let anyRespawned = false;
      for (const b of room.regionalBosses.values()) {
        if (refreshBossRespawn(b, now)) {
          anyRespawned = true;
        }
      }
      if (anyRespawned) {
        broadcast(room, { type: 'boss:state', boss: serializeBoss(room) });
      }
    }
  }, 1000);

  wss.on('connection', (ws) => {
    let activeRoom: GameRoom | null = null;
    let activePlayerId: string | null = null;

    const leaveCurrentRoom = () => {
      if (!activeRoom || !activePlayerId) return;
      const registeredSocket = activeRoom.sockets.get(activePlayerId);
      if (registeredSocket && registeredSocket !== ws) {
        // Newer reconnected socket has already claimed this playerId
        activeRoom = null;
        activePlayerId = null;
        return;
      }
      const existed = activeRoom.players.has(activePlayerId);
      const departed = activeRoom.players.get(activePlayerId);
      activeRoom.players.delete(activePlayerId);
      activeRoom.sockets.delete(activePlayerId);
      playerLastRallyPingAt.delete(activePlayerId);
      if (existed) {
        broadcast(activeRoom, {
          type: 'player:left',
          playerId: activePlayerId,
          playerName: departed?.name || 'Petualang',
        });
      }
      if (activeRoom.players.size === 0 && activeRoom.code !== 'AETHERIA-1') {
        rooms.delete(activeRoom.code);
      }
      activeRoom = null;
      activePlayerId = null;
    };

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }

      const type = String(msg.type || '');

      if (type === 'net:ping') {
        const now = Date.now();
        if (activeRoom && activePlayerId) {
          const currentSelf = activeRoom.players.get(activePlayerId);
          if (currentSelf) currentSelf.lastUpdated = now;
        }
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: 'net:pong',
              clientTs: clampFinite(msg.clientTs, 0, Number.MAX_SAFE_INTEGER, now),
              serverTs: now,
            }),
          );
        }
        return;
      }

      if (type === 'room:join') {
        leaveCurrentRoom();
        const code = sanitizeRoomCode(String(msg.roomCode || 'AETHERIA-1'));
        const room = getOrCreateRoom(code);
        const rawPlayerId = typeof msg.playerId === 'string' ? msg.playerId.replace(/[^a-zA-Z0-9_-]/g, '') : '';
        const playerId = (rawPlayerId || `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`).slice(0, 64);
        const rawName = typeof msg.name === 'string' ? msg.name.trim().slice(0, 24) : '';
        const rawClassId = typeof msg.classId === 'string' && VALID_CLASS_IDS.has(msg.classId) ? msg.classId : 'bladeweaver';
        const safeAppearance = sanitizeBroadcastAppearance(msg.appearance);
        const safeMaxHp = Math.round(clampFinite(msg.maxHp, 1, 99999, 220));
        const safeHp = Math.round(clampFinite(msg.hp, 0, 99999, safeMaxHp));

        const prevSock = room.sockets.get(playerId);
        if (prevSock && prevSock !== ws) {
          try {
            prevSock.close(4001, 'Replaced by newer session');
          } catch {
            // Ignore close error
          }
        }

        const player: RoomPlayer = {
          id: playerId,
          name: rawName || 'Petualang',
          guildTag: typeof msg.guildTag === 'string' ? msg.guildTag.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 5) : '',
          classId: rawClassId,
          level: Math.floor(clampFinite(msg.level, 1, 99, 1)),
          appearance: safeAppearance,
          x: clampFinite(msg.x, -280, 280, 0),
          y: clampFinite(msg.y, -15, 120, 0),
          z: clampFinite(msg.z, -280, 280, 4),
          yaw: clampFinite(msg.yaw, -Math.PI * 4, Math.PI * 4, 0),
          animState: 'idle',
          hp: safeHp,
          maxHp: safeMaxHp,
          lastUpdated: Date.now(),
          comboStep: Math.round(clampFinite(msg.comboStep, 0, 5, 0)),
          zoneName: sanitizeZoneName(msg.zoneName, ''),
        };

        activeRoom = room;
        activePlayerId = playerId;
        room.players.set(playerId, player);
        room.sockets.set(playerId, ws);

        // Send initial room snapshot to joining client
        ws.send(
          JSON.stringify({
            type: 'room:init',
            roomCode: room.code,
            selfId: playerId,
            players: Array.from(room.players.values()),
            boss: serializeBoss(room),
            chat: room.recentChat.slice(-20),
          }),
        );

        // Notify everyone else in the room
        broadcast(room, { type: 'player:joined', player }, playerId);
        return;
      }

      if (!activeRoom || !activePlayerId) return;
      const self = activeRoom.players.get(activePlayerId);
      if (!self) return;

      if (type === 'player:state') {
        self.x = clampFinite(msg.x, -280, 280, self.x);
        self.y = clampFinite(msg.y, -15, 120, self.y);
        self.z = clampFinite(msg.z, -280, 280, self.z);
        self.yaw = clampFinite(msg.yaw, -Math.PI * 4, Math.PI * 4, self.yaw);
        self.animState =
          typeof msg.animState === 'string' && VALID_ANIM_STATES.has(msg.animState)
            ? msg.animState
            : 'idle';
        self.maxHp = Math.round(clampFinite(msg.maxHp, 1, 99999, self.maxHp));
        self.hp = Math.round(clampFinite(msg.hp, 0, 99999, self.hp));
        self.level = Math.floor(clampFinite(msg.level, 1, 99, self.level));
        if (typeof msg.name === 'string' && msg.name.trim()) {
          self.name = msg.name.trim().slice(0, 24);
        }
        if (typeof msg.guildTag === 'string') {
          self.guildTag = msg.guildTag.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 5);
        }
        if (typeof msg.classId === 'string' && VALID_CLASS_IDS.has(msg.classId)) {
          self.classId = msg.classId;
        }
        if (msg.appearance && typeof msg.appearance === 'object' && !Array.isArray(msg.appearance)) {
          self.appearance = sanitizeBroadcastAppearance(msg.appearance);
        }
        if (msg.comboStep !== undefined) {
          self.comboStep = Math.round(clampFinite(msg.comboStep, 0, 5, self.comboStep ?? 0));
        }
        if (typeof msg.zoneName === 'string') {
          self.zoneName = sanitizeZoneName(msg.zoneName, self.zoneName ?? '');
        }
        self.lastUpdated = Date.now();

        broadcast(
          activeRoom,
          {
            type: 'player:state',
            player: self,
          },
          activePlayerId,
        );
        return;
      }

      if (type === 'player:skill') {
        self.lastUpdated = Date.now();
        const safeEffectType =
          typeof msg.effectType === 'string' && VALID_SKILL_EFFECTS.has(msg.effectType)
            ? msg.effectType
            : 'slash_nova';
        const safeVfxColor =
          typeof msg.vfxColor === 'string' && HEX_COLOR_RE.test(msg.vfxColor)
            ? msg.vfxColor
            : '#38bdf8';
        const safeComboStep = Math.round(clampFinite(msg.comboStep, 0, 5, 0));
        const safeClassId =
          typeof msg.classId === 'string' && VALID_CLASS_IDS.has(msg.classId)
            ? msg.classId
            : self.classId;

        broadcast(
          activeRoom,
          {
            type: 'player:skill',
            playerId: activePlayerId,
            effectType: safeEffectType,
            vfxColor: safeVfxColor,
            x: clampFinite(msg.x, -280, 280, self.x),
            y: clampFinite(msg.y, -15, 120, self.y),
            z: clampFinite(msg.z, -280, 280, self.z),
            yaw: clampFinite(msg.yaw, -Math.PI * 4, Math.PI * 4, self.yaw),
            comboStep: safeComboStep,
            classId: safeClassId,
          },
          activePlayerId,
        );
        return;
      }

      if (type === 'boss:damage') {
        self.lastUpdated = Date.now();
        const rawBossId = String(msg.bossId || 'boss');
        const targetId: SyncedBossId = VALID_BOSS_IDS.has(rawBossId as SyncedBossId)
          ? (rawBossId as SyncedBossId)
          : 'boss';
        const targetBoss = activeRoom.regionalBosses.get(targetId);
        const rawDmg = Number(msg.damage);
        if (!targetBoss || !targetBoss.alive || !Number.isFinite(rawDmg) || rawDmg <= 0) return;
        const dmg = Math.round(clampFinite(rawDmg, 1, 4500, 0));
        if (dmg <= 0) return;
        targetBoss.hp = Math.max(0, targetBoss.hp - dmg);
        if (targetBoss.hp <= targetBoss.maxHp * 0.3) {
          targetBoss.phase = 3;
        } else if (targetBoss.hp <= targetBoss.maxHp * 0.55) {
          targetBoss.phase = 2;
        } else {
          targetBoss.phase = 1;
        }
        const prev = targetBoss.contributors.get(activePlayerId);
        targetBoss.contributors.set(activePlayerId, {
          id: activePlayerId,
          name: self.name,
          damage: (prev?.damage || 0) + dmg,
        });
        if (targetBoss.hp === 0) {
          targetBoss.alive = false;
          targetBoss.respawnAt = Date.now() + 25000;
          const bossLabel = targetId === 'boss' ? 'World Boss' : 'Regional Boss';
          const sysMsg = {
            id: `sys_${Date.now()}_${targetId}`,
            channel: 'system' as const,
            senderId: 'system',
            senderName: 'Aetheria',
            guildTag: '',
            text: `${bossLabel} ${targetBoss.name} berhasil dikalahkan bersama tim di ${activeRoom.code}!`,
            timestamp: Date.now(),
          };
          activeRoom.recentChat.push(sysMsg);
          if (activeRoom.recentChat.length > 40) activeRoom.recentChat.shift();
          broadcast(activeRoom, { type: 'chat:message', message: sysMsg });
        }
        broadcast(activeRoom, {
          type: 'boss:state',
          boss: serializeBoss(activeRoom),
          bossId: targetId,
          lastHitBy: activePlayerId,
          lastDamage: dmg,
        });
        return;
      }

      if (type === 'party:ping') {
        const now = Date.now();
        self.lastUpdated = now;
        const prevPingAt = playerLastRallyPingAt.get(activePlayerId) ?? 0;
        if (now - prevPingAt < 1800) return;
        playerLastRallyPingAt.set(activePlayerId, now);

        const rawKind = String(msg.kind || 'rally');
        const safeKind: CoopRallyPing['kind'] = VALID_PING_KINDS.has(
          rawKind as CoopRallyPing['kind'],
        )
          ? (rawKind as CoopRallyPing['kind'])
          : 'rally';

        const ping: CoopRallyPing = {
          id: `ping_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          senderId: activePlayerId,
          senderName: self.name,
          x: clampFinite(msg.x, -280, 280, self.x),
          y: clampFinite(msg.y, -15, 120, self.y),
          z: clampFinite(msg.z, -280, 280, self.z),
          zoneName: sanitizeZoneName(msg.zoneName, self.zoneName || 'Aetheria'),
          kind: safeKind,
          timestamp: now,
        };

        broadcast(activeRoom, { type: 'party:ping', ping });
        return;
      }

      if (type === 'chat:message') {
        self.lastUpdated = Date.now();
        const text = String(msg.text || '').trim().slice(0, 200);
        if (!text) return;
        const channel = msg.channel === 'party' ? 'party' : 'world';
        const chatMsg = {
          id: `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          channel: channel as 'world' | 'party',
          senderId: activePlayerId,
          senderName: self.name,
          guildTag: self.guildTag,
          text,
          timestamp: Date.now(),
        };
        activeRoom.recentChat.push(chatMsg);
        if (activeRoom.recentChat.length > 40) activeRoom.recentChat.shift();
        broadcast(activeRoom, { type: 'chat:message', message: chatMsg });
      }
    });

    ws.on('close', leaveCurrentRoom);
    ws.on('error', leaveCurrentRoom);
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Aetheria Chronicles server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
