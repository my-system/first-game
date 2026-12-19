import type {
  CharacterAppearance,
  ChatMessage,
  ClassId,
  CoopRallyPing,
  RemotePlayerState,
  SyncedBossId,
  WorldBossSyncState,
} from '../types/game';

export interface MultiplayerCallbacks {
  onConnectionChange: (connected: boolean, roomCode: string) => void;
  onPlayersChange: (players: RemotePlayerState[]) => void;
  onRemotePlayerMove: (player: RemotePlayerState) => void;
  onBossUpdate: (boss: WorldBossSyncState) => void;
  onChatMessage: (msg: ChatMessage) => void;
  onChatHistory: (msgs: ChatMessage[]) => void;
  onRemoteSkill: (evt: {
    playerId: string;
    effectType: string;
    vfxColor: string;
    x: number;
    y: number;
    z: number;
    yaw: number;
    comboStep?: number;
    classId?: ClassId;
  }) => void;
  onPingUpdate?: (pingMs: number) => void;
  onRallyPing?: (ping: CoopRallyPing) => void;
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private pingMs = 0;
  private destroyed = false;
  private roomCode = 'AETHERIA-1';
  private selfId: string;
  private remotePlayers = new Map<string, RemotePlayerState>();
  private lastJoinPayload: Record<string, unknown> | null = null;
  private lastStateSentAt = 0;
  private callbacks: MultiplayerCallbacks;
  private readonly handleVisibilityChange: () => void;
  private readonly handleOnline: () => void;

  constructor(callbacks: MultiplayerCallbacks) {
    this.callbacks = callbacks;
    this.selfId = `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    this.handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        this.resumeIfDisconnected();
      }
    };
    this.handleOnline = () => {
      this.resumeIfDisconnected();
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.handleOnline);
    }
  }

  public getSelfId(): string {
    return this.selfId;
  }

  public getRoomCode(): string {
    return this.roomCode;
  }

  public getPingMs(): number {
    return this.pingMs;
  }

  private clearPingTimer() {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private clearReconnectTimer() {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private sendNetPing() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'net:ping', clientTs: Date.now() }));
    }
  }

  private resumeIfDisconnected() {
    if (this.destroyed || !this.lastJoinPayload) return;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.sendNetPing();
      return;
    }
    if (this.ws && this.ws.readyState === WebSocket.CONNECTING) {
      return;
    }
    this.clearReconnectTimer();
    this.openSocket();
  }

  public connect(initialProfile: {
    name: string;
    guildTag: string;
    classId: ClassId;
    level: number;
    appearance: CharacterAppearance;
    hp: number;
    maxHp: number;
    roomCode?: string;
  }) {
    if (initialProfile.roomCode) {
      this.roomCode = initialProfile.roomCode.toUpperCase().slice(0, 12) || 'AETHERIA-1';
    }
    this.lastJoinPayload = {
      type: 'room:join',
      roomCode: this.roomCode,
      playerId: this.selfId,
      name: initialProfile.name,
      guildTag: initialProfile.guildTag,
      classId: initialProfile.classId,
      level: initialProfile.level,
      appearance: initialProfile.appearance,
      hp: initialProfile.hp,
      maxHp: initialProfile.maxHp,
      x: 0,
      y: 0,
      z: 4,
      yaw: 0,
    };
    this.openSocket();
  }

  private openSocket() {
    if (this.destroyed) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.clearReconnectTimer();

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws`;

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        if (this.lastJoinPayload) {
          ws.send(JSON.stringify(this.lastJoinPayload));
        }
        this.clearPingTimer();
        this.sendNetPing();
        this.pingTimer = window.setInterval(() => this.sendNetPing(), 4500);
        this.callbacks.onConnectionChange(true, this.roomCode);
      };

      ws.onmessage = (event) => {
        let data: Record<string, unknown>;
        try {
          data = JSON.parse(String(event.data));
        } catch {
          return;
        }
        const type = String(data.type || '');
        if (type === 'net:pong') {
          const clientTs = Number(data.clientTs);
          if (Number.isFinite(clientTs) && clientTs > 0) {
            const rawRtt = Math.max(1, Math.round(Date.now() - clientTs));
            this.pingMs =
              this.pingMs > 0
                ? Math.max(1, Math.round(this.pingMs * 0.65 + rawRtt * 0.35))
                : rawRtt;
            this.callbacks.onPingUpdate?.(this.pingMs);
          }
        } else if (type === 'room:init') {
          this.roomCode = String(data.roomCode || this.roomCode);
          this.remotePlayers.clear();
          const players = (data.players as RemotePlayerState[]) || [];
          for (const p of players) {
            if (p.id !== this.selfId) {
              this.remotePlayers.set(p.id, p);
            }
          }
          this.callbacks.onConnectionChange(true, this.roomCode);
          this.callbacks.onPlayersChange(Array.from(this.remotePlayers.values()));
          if (data.boss) {
            this.callbacks.onBossUpdate(data.boss as WorldBossSyncState);
          }
          if (Array.isArray(data.chat)) {
            this.callbacks.onChatHistory(data.chat as ChatMessage[]);
          }
        } else if (type === 'player:joined') {
          const p = data.player as RemotePlayerState;
          if (p && p.id !== this.selfId) {
            this.remotePlayers.set(p.id, p);
            this.callbacks.onPlayersChange(Array.from(this.remotePlayers.values()));
          }
        } else if (type === 'player:left') {
          const pid = String(data.playerId || '');
          if (this.remotePlayers.delete(pid)) {
            this.callbacks.onPlayersChange(Array.from(this.remotePlayers.values()));
          }
        } else if (type === 'player:state') {
          const p = data.player as RemotePlayerState;
          if (p && p.id !== this.selfId) {
            const existed = this.remotePlayers.has(p.id);
            this.remotePlayers.set(p.id, p);
            if (!existed) {
              this.callbacks.onPlayersChange(Array.from(this.remotePlayers.values()));
            } else {
              // Fast path: move 3D rig directly without triggering a React re-render!
              this.callbacks.onRemotePlayerMove(p);
            }
          }
        } else if (type === 'player:skill') {
          this.callbacks.onRemoteSkill({
            playerId: String(data.playerId || ''),
            effectType: String(data.effectType || 'slash_nova'),
            vfxColor: String(data.vfxColor || '#38bdf8'),
            x: Number(data.x || 0),
            y: Number(data.y || 0),
            z: Number(data.z || 0),
            yaw: Number(data.yaw || 0),
            comboStep: data.comboStep !== undefined ? Number(data.comboStep) : undefined,
            classId: typeof data.classId === 'string' ? (data.classId as ClassId) : undefined,
          });
        } else if (type === 'boss:state') {
          if (data.boss) {
            this.callbacks.onBossUpdate(data.boss as WorldBossSyncState);
          }
        } else if (type === 'party:ping') {
          if (data.ping && typeof data.ping === 'object') {
            this.callbacks.onRallyPing?.(data.ping as CoopRallyPing);
          }
        } else if (type === 'chat:message') {
          if (data.message) {
            this.callbacks.onChatMessage(data.message as ChatMessage);
          }
        }
      };

      ws.onclose = () => {
        this.clearPingTimer();
        this.callbacks.onConnectionChange(false, this.roomCode);
        if (!this.destroyed) {
          this.clearReconnectTimer();
          this.reconnectTimer = window.setTimeout(() => this.openSocket(), 2500);
        }
      };

      ws.onerror = () => {
        ws.close();
      };
    } catch {
      this.callbacks.onConnectionChange(false, this.roomCode);
    }
  }

  public joinRoom(
    roomCode: string,
    profile: {
      name: string;
      guildTag: string;
      classId: ClassId;
      level: number;
      appearance: CharacterAppearance;
      hp: number;
      maxHp: number;
    },
  ) {
    this.roomCode = roomCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 12) || 'AETHERIA-1';
    const prev = this.lastJoinPayload;
    this.lastJoinPayload = {
      type: 'room:join',
      roomCode: this.roomCode,
      playerId: this.selfId,
      ...profile,
      x: typeof prev?.x === 'number' ? prev.x : 0,
      y: typeof prev?.y === 'number' ? prev.y : 0,
      z: typeof prev?.z === 'number' ? prev.z : 4,
      yaw: typeof prev?.yaw === 'number' ? prev.yaw : 0,
      comboStep: typeof prev?.comboStep === 'number' ? prev.comboStep : 0,
      zoneName: typeof prev?.zoneName === 'string' ? prev.zoneName : '',
    };
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(this.lastJoinPayload));
    } else {
      this.openSocket();
    }
  }

  public sendPlayerState(state: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    animState: string;
    hp: number;
    maxHp: number;
    level: number;
    name?: string;
    guildTag?: string;
    classId?: ClassId;
    appearance?: CharacterAppearance;
    comboStep?: number;
    zoneName?: string;
    force?: boolean;
  }) {
    if (this.lastJoinPayload) {
      this.lastJoinPayload.x = state.x;
      this.lastJoinPayload.y = state.y;
      this.lastJoinPayload.z = state.z;
      this.lastJoinPayload.yaw = state.yaw;
      this.lastJoinPayload.hp = state.hp;
      this.lastJoinPayload.maxHp = state.maxHp;
      this.lastJoinPayload.level = state.level;
      if (state.name !== undefined) this.lastJoinPayload.name = state.name;
      if (state.guildTag !== undefined) this.lastJoinPayload.guildTag = state.guildTag;
      if (state.classId !== undefined) this.lastJoinPayload.classId = state.classId;
      if (state.appearance !== undefined) this.lastJoinPayload.appearance = state.appearance;
      if (state.comboStep !== undefined) this.lastJoinPayload.comboStep = state.comboStep;
      if (state.zoneName !== undefined) this.lastJoinPayload.zoneName = state.zoneName;
    }

    const now = performance.now();
    if (!state.force && now - this.lastStateSentAt < 80) return;
    this.lastStateSentAt = now;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'player:state', ...state }));
    }
  }

  public sendSkillVfx(payload: {
    effectType: string;
    vfxColor: string;
    x: number;
    y: number;
    z: number;
    yaw: number;
    comboStep?: number;
    classId?: ClassId;
  }) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'player:skill', ...payload }));
    }
  }

  public sendBossDamage(damage: number, bossId: SyncedBossId = 'boss') {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'boss:damage', damage, bossId }));
    }
  }

  public sendRallyPing(payload: {
    x: number;
    y: number;
    z: number;
    zoneName: string;
    kind?: 'rally' | 'boss' | 'help';
  }): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(
        JSON.stringify({
          type: 'party:ping',
          x: payload.x,
          y: payload.y,
          z: payload.z,
          zoneName: payload.zoneName,
          kind: payload.kind ?? 'rally',
        }),
      );
    }
  }

  public sendChat(text: string, channel: 'world' | 'party' = 'world') {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'chat:message', text, channel }));
    }
  }

  public dispose() {
    this.destroyed = true;
    this.clearPingTimer();
    this.clearReconnectTimer();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.handleOnline);
    }
    this.ws?.close();
    this.ws = null;
  }
}
