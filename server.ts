import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';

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
}

interface RoomBoss {
  name: string;
  hp: number;
  maxHp: number;
  phase: 1 | 2;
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

function sanitizeRoomCode(raw: string): string {
  const clean = String(raw || 'AETHERIA-1')
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 12);
  return clean || 'AETHERIA-1';
}

function getOrCreateRoom(code: string): GameRoom {
  const safeCode = sanitizeRoomCode(code);
  let room = rooms.get(safeCode);
  if (!room) {
    room = {
      code: safeCode,
      players: new Map(),
      sockets: new Map(),
      boss: {
        name: 'Aether Wyrm Ignis',
        hp: 1800,
        maxHp: 1800,
        phase: 1,
        alive: true,
        respawnAt: 0,
        x: 0,
        z: -66,
        contributors: new Map(),
      },
      recentChat: [],
    };
    rooms.set(safeCode, room);
  }
  return room;
}

function serializeBoss(boss: RoomBoss) {
  const now = Date.now();
  if (!boss.alive && boss.respawnAt > 0 && now >= boss.respawnAt) {
    boss.alive = true;
    boss.hp = boss.maxHp;
    boss.phase = 1;
    boss.respawnAt = 0;
    boss.contributors.clear();
  }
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
    const summary = Array.from(rooms.values()).map((r) => ({
      code: r.code,
      playerCount: r.players.size,
      bossAlive: serializeBoss(r.boss).alive,
    }));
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

  // Authoritative boss respawn ticker (checks once per second, only broadcasts if respawn occurs)
  setInterval(() => {
    const now = Date.now();
    for (const room of rooms.values()) {
      if (!room.boss.alive && room.boss.respawnAt > 0 && now >= room.boss.respawnAt) {
        room.boss.alive = true;
        room.boss.hp = room.boss.maxHp;
        room.boss.phase = 1;
        room.boss.respawnAt = 0;
        room.boss.contributors.clear();
        broadcast(room, { type: 'boss:state', boss: serializeBoss(room.boss) });
      }
    }
  }, 1000);

  wss.on('connection', (ws) => {
    let activeRoom: GameRoom | null = null;
    let activePlayerId: string | null = null;

    const leaveCurrentRoom = () => {
      if (!activeRoom || !activePlayerId) return;
      const departed = activeRoom.players.get(activePlayerId);
      activeRoom.players.delete(activePlayerId);
      activeRoom.sockets.delete(activePlayerId);
      broadcast(activeRoom, {
        type: 'player:left',
        playerId: activePlayerId,
        playerName: departed?.name || 'Petualang',
      });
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

      if (type === 'room:join') {
        leaveCurrentRoom();
        const code = sanitizeRoomCode(String(msg.roomCode || 'AETHERIA-1'));
        const room = getOrCreateRoom(code);
        const playerId = String(msg.playerId || `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`).slice(0, 64);

        const player: RoomPlayer = {
          id: playerId,
          name: String(msg.name || 'Petualang').slice(0, 24),
          guildTag: String(msg.guildTag || '').slice(0, 5),
          classId: String(msg.classId || 'bladeweaver'),
          level: Math.max(1, Math.min(99, Number(msg.level || 1))),
          appearance: (msg.appearance as Record<string, unknown>) || {},
          x: Number(msg.x || 0),
          y: Number(msg.y || 0),
          z: Number(msg.z || 4),
          yaw: Number(msg.yaw || 0),
          animState: 'idle',
          hp: Number(msg.hp || 220),
          maxHp: Number(msg.maxHp || 220),
          lastUpdated: Date.now(),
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
            boss: serializeBoss(room.boss),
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
        self.x = Number(msg.x ?? self.x);
        self.y = Number(msg.y ?? self.y);
        self.z = Number(msg.z ?? self.z);
        self.yaw = Number(msg.yaw ?? self.yaw);
        self.animState = String(msg.animState || 'idle');
        self.hp = Number(msg.hp ?? self.hp);
        self.maxHp = Number(msg.maxHp ?? self.maxHp);
        self.level = Number(msg.level ?? self.level);
        if (typeof msg.name === 'string' && msg.name.trim()) {
          self.name = msg.name.trim().slice(0, 24);
        }
        if (typeof msg.guildTag === 'string') {
          self.guildTag = msg.guildTag.slice(0, 5);
        }
        if (typeof msg.classId === 'string') {
          self.classId = msg.classId;
        }
        if (msg.appearance && typeof msg.appearance === 'object') {
          self.appearance = msg.appearance as Record<string, unknown>;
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
        broadcast(
          activeRoom,
          {
            type: 'player:skill',
            playerId: activePlayerId,
            effectType: String(msg.effectType || 'slash_nova'),
            vfxColor: String(msg.vfxColor || '#38bdf8'),
            x: Number(msg.x ?? self.x),
            y: Number(msg.y ?? self.y),
            z: Number(msg.z ?? self.z),
            yaw: Number(msg.yaw ?? self.yaw),
          },
          activePlayerId,
        );
        return;
      }

      if (type === 'boss:damage') {
        const dmg = Math.max(1, Math.min(800, Math.round(Number(msg.damage || 0))));
        if (!activeRoom.boss.alive || dmg <= 0) return;
        activeRoom.boss.hp = Math.max(0, activeRoom.boss.hp - dmg);
        if (activeRoom.boss.hp <= activeRoom.boss.maxHp * 0.5) {
          activeRoom.boss.phase = 2;
        }
        const prev = activeRoom.boss.contributors.get(activePlayerId);
        activeRoom.boss.contributors.set(activePlayerId, {
          id: activePlayerId,
          name: self.name,
          damage: (prev?.damage || 0) + dmg,
        });
        if (activeRoom.boss.hp === 0) {
          activeRoom.boss.alive = false;
          activeRoom.boss.respawnAt = Date.now() + 25000;
          const sysMsg = {
            id: `sys_${Date.now()}`,
            channel: 'system' as const,
            senderId: 'system',
            senderName: 'Aetheria',
            guildTag: '',
            text: `World Boss Aether Wyrm Ignis berhasil dikalahkan bersama tim di ${activeRoom.code}!`,
            timestamp: Date.now(),
          };
          activeRoom.recentChat.push(sysMsg);
          if (activeRoom.recentChat.length > 40) activeRoom.recentChat.shift();
          broadcast(activeRoom, { type: 'chat:message', message: sysMsg });
        }
        broadcast(activeRoom, {
          type: 'boss:state',
          boss: serializeBoss(activeRoom.boss),
          lastHitBy: activePlayerId,
          lastDamage: dmg,
        });
        return;
      }

      if (type === 'chat:message') {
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
