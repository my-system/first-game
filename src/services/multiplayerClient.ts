import type {
  CharacterAppearance,
  ChatMessage,
  ClassId,
  RemotePlayerState,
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
  }) => void;
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private destroyed = false;
  private roomCode = 'AETHERIA-1';
  private selfId: string;
  private remotePlayers = new Map<string, RemotePlayerState>();
  private lastJoinPayload: Record<string, unknown> | null = null;
  private lastStateSentAt = 0;
  private callbacks: MultiplayerCallbacks;

  constructor(callbacks: MultiplayerCallbacks) {
    this.callbacks = callbacks;
    this.selfId = `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  }

  public getSelfId(): string {
    return this.selfId;
  }

  public getRoomCode(): string {
    return this.roomCode;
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

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws`;

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        if (this.lastJoinPayload) {
          ws.send(JSON.stringify(this.lastJoinPayload));
        }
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
        if (type === 'room:init') {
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
          if (p && p.id !== this.selfId && !this.remotePlayers.has(p.id)) {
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
          });
        } else if (type === 'boss:state') {
          if (data.boss) {
            this.callbacks.onBossUpdate(data.boss as WorldBossSyncState);
          }
        } else if (type === 'chat:message') {
          if (data.message) {
            this.callbacks.onChatMessage(data.message as ChatMessage);
          }
        }
      };

      ws.onclose = () => {
        this.callbacks.onConnectionChange(false, this.roomCode);
        if (!this.destroyed) {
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
    this.lastJoinPayload = {
      type: 'room:join',
      roomCode: this.roomCode,
      playerId: this.selfId,
      ...profile,
      x: 0,
      y: 0,
      z: 4,
      yaw: 0,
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
    force?: boolean;
  }) {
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
  }) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'player:skill', ...payload }));
    }
  }

  public sendBossDamage(damage: number) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'boss:damage', damage }));
    }
  }

  public sendChat(text: string, channel: 'world' | 'party' = 'world') {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'chat:message', text, channel }));
    }
  }

  public dispose() {
    this.destroyed = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
    }
    this.ws?.close();
    this.ws = null;
  }
}
