import { useState } from 'react';
import { Award, Crown, LogIn, LogOut, Plus, Send, Shield, Users, X } from 'lucide-react';
import type {
  CharacterProfile,
  EmblemIconId,
  GuildInfo,
  GuildMember,
  GuildMessage,
} from '../types/game';
import { computeGuildBuffs, guildXpForLevel, validateGuildInput } from '../game/combatMath';
import { GuildEmblemSvg } from './GameIcons';

interface GuildModalProps {
  character: CharacterProfile;
  currentGuild: GuildInfo | null;
  members: GuildMember[];
  messages: GuildMessage[];
  directoryGuilds: GuildInfo[];
  isCloudSignedIn: boolean;
  authLoading?: boolean;
  currentUid: string;
  onGoogleSignIn?: () => void;
  onCreateGuild: (payload: {
    name: string;
    tag: string;
    motto: string;
    emblemColor: string;
    emblemIcon: EmblemIconId;
  }) => Promise<void>;
  onJoinGuild: (guild: GuildInfo) => Promise<void>;
  onLeaveGuild: () => Promise<void>;
  onContributeQuest: () => Promise<void>;
  onSendMessage: (content: string, type: 'chat' | 'announcement') => Promise<void>;
  onClose: () => void;
}

const EMBLEM_ICONS: { id: EmblemIconId; label: string }[] = [
  { id: 'blade', label: 'Pedang' },
  { id: 'star', label: 'Bintang' },
  { id: 'crown', label: 'Mahkota' },
  { id: 'wing', label: 'Sayap' },
  { id: 'flame', label: 'Api' },
  { id: 'crystal', label: 'Kristal' },
];

const EMBLEM_COLORS = ['#d4af72', '#38bdf8', '#f43f5e', '#a855f7', '#34d399', '#f97316'];

export function GuildModal({
  character,
  currentGuild,
  members,
  messages,
  directoryGuilds,
  isCloudSignedIn,
  authLoading = false,
  currentUid,
  onGoogleSignIn,
  onCreateGuild,
  onJoinGuild,
  onLeaveGuild,
  onContributeQuest,
  onSendMessage,
  onClose,
}: GuildModalProps) {
  const [browseTab, setBrowseTab] = useState<'directory' | 'create'>('directory');
  const [hallTab, setHallTab] = useState<'overview' | 'members' | 'chat'>('overview');

  // Create form state
  const [name, setName] = useState('');
  const [tag, setTag] = useState('');
  const [motto, setMotto] = useState('');
  const [emblemIcon, setEmblemIcon] = useState<EmblemIconId>('wing');
  const [emblemColor, setEmblemColor] = useState('#d4af72');
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Guild chat input
  const [msgText, setMsgText] = useState('');
  const [msgType, setMsgType] = useState<'chat' | 'announcement'>('chat');

  const selfMember = members.find((m) => m.userId === currentUid);
  const canAnnounce = selfMember?.role === 'leader' || selfMember?.role === 'officer';

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateGuildInput({ name, tag, motto });
    if (!check.valid) {
      setFormError(check.error || 'Data Guild tidak valid.');
      return;
    }
    setFormError(null);
    setBusy(true);
    try {
      await onCreateGuild({
        name: check.sanitized.name,
        tag: check.sanitized.tag,
        motto: check.sanitized.motto,
        emblemColor,
        emblemIcon,
      });
      setName('');
      setTag('');
      setMotto('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal membuat Guild.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendGuildMsg = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = msgText.trim();
    if (!clean) return;
    setBusy(true);
    try {
      await onSendMessage(clean, canAnnounce ? msgType : 'chat');
      setMsgText('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 bg-[#050a14]/75 flex items-center justify-center p-4"
      role="dialog"
      aria-label="Sistem Guild Aetheria"
    >
      <div className="w-full max-w-2xl max-h-[86vh] bg-[#0d1526] border border-[#d4af72]/40 rounded-xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-[#090f1d]">
          <div className="flex items-center gap-3">
            {currentGuild ? (
              <GuildEmblemSvg icon={currentGuild.emblemIcon} color={currentGuild.emblemColor} size={38} />
            ) : (
              <div className="w-9 h-9 rounded-lg bg-[#16233b] border border-[#d4af72]/40 flex items-center justify-center">
                <Shield className="w-5 h-5 text-[#e8c584]" />
              </div>
            )}
            <div>
              <h2 className="font-display text-lg font-bold text-white">
                {currentGuild ? `${currentGuild.name} [${currentGuild.tag}]` : 'Balai Guild Aetheria'}
              </h2>
              <p className="text-xs text-[#9fb2cc]">
                {isCloudSignedIn
                  ? 'Sinkronisasi Cloud Firestore aktif'
                  : 'Mode Tamu — Masuk Google untuk simpan Guild permanen antar perangkat'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {!isCloudSignedIn && onGoogleSignIn ? (
              <button
                type="button"
                onClick={onGoogleSignIn}
                disabled={authLoading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16233b] hover:bg-[#223454] border border-[#d4af72]/45 text-xs font-semibold text-[#f5f3ef] disabled:opacity-60 cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5 text-[#e8c584]" />
                {authLoading ? 'Menghubungkan...' : 'Masuk Google'}
              </button>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup Balai Guild"
              className="p-2 rounded-lg bg-[#16233b] hover:bg-[#223454] text-[#cbd5e1] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        {!currentGuild ? (
          <div className="flex-1 flex flex-col overflow-hidden">
            <div className="flex gap-2 px-6 pt-4 pb-3 border-b border-white/10">
              <button
                type="button"
                onClick={() => setBrowseTab('directory')}
                className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  browseTab === 'directory'
                    ? 'bg-[#d4af72] text-[#0b1220]'
                    : 'bg-[#142036] text-[#cbd5e1] hover:text-white'
                }`}
              >
                Cari Guild ({directoryGuilds.length})
              </button>
              <button
                type="button"
                onClick={() => setBrowseTab('create')}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  browseTab === 'create'
                    ? 'bg-[#d4af72] text-[#0b1220]'
                    : 'bg-[#142036] text-[#cbd5e1] hover:text-white'
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                Buat Guild Baru
              </button>
            </div>

            <div className="flex-1 overflow-y-auto anime-scroll p-6">
              {browseTab === 'directory' ? (
                <div className="space-y-3">
                  {directoryGuilds.length === 0 ? (
                    <div className="py-10 text-center text-sm text-[#94a3b8]">
                      Belum ada Guild yang membuka rekrutmen. Buat Guild pertamamu sekarang!
                    </div>
                  ) : (
                    directoryGuilds.map((g) => {
                      const buffs = computeGuildBuffs(g.level);
                      return (
                        <div
                          key={g.id}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-lg bg-[#111b30] border border-white/10"
                        >
                          <div className="flex items-start gap-3">
                            <GuildEmblemSvg icon={g.emblemIcon} color={g.emblemColor} size={42} />
                            <div>
                              <div className="font-display font-bold text-sm text-white">
                                {g.name}{' '}
                                <span className="font-mono-num text-[#e8c584]">[{g.tag}]</span>
                              </div>
                              <p className="text-xs text-[#cbd5e1] mt-0.5">{g.motto}</p>
                              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-[#94a3b8]">
                                <span className="font-mono-num">Lv. {g.level}</span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono-num">{g.memberCount} Anggota</span>
                                <span aria-hidden="true">·</span>
                                <span>
                                  Buff +{buffs.expBonusPct}% EXP / +{buffs.atkBonusPct}% ATK
                                </span>
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              try {
                                await onJoinGuild(g);
                              } finally {
                                setBusy(false);
                              }
                            }}
                            className="px-4 py-2 rounded-lg bg-[#d4af72] hover:bg-[#e5c489] text-[#0b1220] font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Gabung Guild
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              ) : (
                <form onSubmit={handleCreateSubmit} className="space-y-4">
                  <div className="flex items-center gap-4 p-3.5 rounded-lg bg-[#111b30] border border-white/10">
                    <GuildEmblemSvg icon={emblemIcon} color={emblemColor} size={48} />
                    <div>
                      <div className="font-display font-bold text-base text-white">
                        {name.trim() || 'Nama Guild Baru'}{' '}
                        <span className="font-mono-num text-[#e8c584]">
                          [{tag.trim().toUpperCase() || 'TAG'}]
                        </span>
                      </div>
                      <p className="text-xs text-[#9fb2cc]">
                        Ketua: {character.name} · Buff Awal +7% EXP, +4% ATK
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label htmlFor="guild-name" className="block text-xs font-semibold text-[#d4af72] mb-1">
                        Nama Guild
                      </label>
                      <input
                        id="guild-name"
                        type="text"
                        maxLength={28}
                        value={name}
                        onChange={(e) => {
                          setFormError(null);
                          setName(e.target.value);
                        }}
                        placeholder="Contoh: Knights of Aetheria"
                        className="w-full px-3 py-2 rounded-lg bg-[#090f1d] border border-white/15 focus:border-[#d4af72] focus:outline-none text-sm text-white"
                      />
                    </div>
                    <div>
                      <label htmlFor="guild-tag" className="block text-xs font-semibold text-[#d4af72] mb-1">
                        Tag (2–5 Huruf)
                      </label>
                      <input
                        id="guild-tag"
                        type="text"
                        maxLength={5}
                        value={tag}
                        onChange={(e) => {
                          setFormError(null);
                          setTag(e.target.value.toUpperCase());
                        }}
                        placeholder="SKY"
                        className="w-full px-3 py-2 rounded-lg bg-[#090f1d] border border-white/15 focus:border-[#d4af72] focus:outline-none text-sm font-mono-num text-white uppercase"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="guild-motto" className="block text-xs font-semibold text-[#d4af72] mb-1">
                      Motto & Pengumuman Rekrutmen
                    </label>
                    <input
                      id="guild-motto"
                      type="text"
                      maxLength={120}
                      value={motto}
                      onChange={(e) => {
                        setFormError(null);
                        setMotto(e.target.value);
                      }}
                      placeholder="Bersama menaklukkan Kawah Naga setiap hari!"
                      className="w-full px-3 py-2 rounded-lg bg-[#090f1d] border border-white/15 focus:border-[#d4af72] focus:outline-none text-sm text-white"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <p className="text-xs font-semibold text-[#d4af72] mb-1.5">Ikon Lambang</p>
                      <div className="grid grid-cols-3 gap-1.5">
                        {EMBLEM_ICONS.map((ic) => (
                          <button
                            key={ic.id}
                            type="button"
                            onClick={() => setEmblemIcon(ic.id)}
                            className={`py-1.5 px-2 rounded-md text-xs border cursor-pointer ${
                              emblemIcon === ic.id
                                ? 'bg-[#1b2b4a] border-[#d4af72] text-white'
                                : 'bg-[#101a2e] border-white/10 text-[#9fb2cc]'
                            }`}
                          >
                            {ic.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-[#d4af72] mb-1.5">Warna Lambang</p>
                      <div className="flex flex-wrap gap-2">
                        {EMBLEM_COLORS.map((c) => (
                          <button
                            key={c}
                            type="button"
                            aria-label={`Warna lambang ${c}`}
                            onClick={() => setEmblemColor(c)}
                            className={`w-7 h-7 rounded-full border-2 cursor-pointer ${
                              emblemColor === c ? 'border-white scale-110' : 'border-white/20'
                            }`}
                            style={{ backgroundColor: c }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>

                  {formError && <p className="text-xs text-[#fb7185]">{formError}</p>}

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full py-2.5 rounded-lg bg-[#d4af72] hover:bg-[#e5c489] text-[#0b1220] font-display font-bold text-sm cursor-pointer"
                  >
                    {busy ? 'Mendirikan Guild...' : 'Dirikan Guild'}
                  </button>
                </form>
              )}
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col overflow-hidden">
            {/* Guild Hall Tabs */}
            <div className="flex items-center justify-between px-6 pt-3 pb-3 border-b border-white/10">
              <div className="flex gap-2">
                {[
                  { id: 'overview', label: 'Ringkasan & Misi' },
                  { id: 'members', label: `Anggota (${members.length})` },
                  { id: 'chat', label: 'Obrolan Guild' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setHallTab(t.id as 'overview' | 'members' | 'chat')}
                    className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      hallTab === t.id
                        ? 'bg-[#d4af72] text-[#0b1220]'
                        : 'bg-[#142036] text-[#cbd5e1] hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={onLeaveGuild}
                className="inline-flex items-center gap-1.5 text-xs text-[#fb7185] hover:text-[#fda4af] cursor-pointer whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                {currentGuild.leaderId === currentUid ? 'Bubarkan' : 'Keluar'}
              </button>
            </div>

            <div className="flex-1 overflow-y-auto anime-scroll p-6">
              {hallTab === 'overview' && (
                <div className="space-y-5">
                  <div className="p-4 rounded-lg bg-[#111b30] border border-white/10">
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-display font-bold text-base text-white">
                        Guild Level {currentGuild.level}
                      </span>
                      <span className="font-mono-num text-xs text-[#e8c584]">
                        {currentGuild.exp} / {guildXpForLevel(currentGuild.level)} EXP
                      </span>
                    </div>
                    <div className="h-2 bg-[#070c17] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#d4af72]"
                        style={{
                          width: `${Math.min(100, (currentGuild.exp / guildXpForLevel(currentGuild.level)) * 100)}%`,
                        }}
                      />
                    </div>
                    <p className="mt-3 text-xs text-[#cbd5e1]">{currentGuild.motto}</p>
                    <div className="mt-3 flex flex-wrap gap-4 text-xs text-[#9fb2cc]">
                      <span>Ketua: {currentGuild.leaderName}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Buff Aktif: +{computeGuildBuffs(currentGuild.level).expBonusPct}% EXP & +
                        {computeGuildBuffs(currentGuild.level).atkBonusPct}% ATK
                      </span>
                    </div>
                  </div>

                  {/* Guild Quest Contribution */}
                  <div className="p-4 rounded-lg bg-[#111b30] border border-[#d4af72]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2 font-display font-bold text-sm text-white">
                        <Award className="w-4 h-4 text-[#e8c584]" />
                        Misi Kontribusi Harian Guild
                      </div>
                      <p className="text-xs text-[#cbd5e1] mt-1">
                        Setorkan pencapaian berburu monster & Boss untuk menaikkan level Guild dan memperkuat buff seluruh anggota.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          await onContributeQuest();
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="px-4 py-2.5 rounded-lg bg-[#d4af72] hover:bg-[#e5c489] text-[#0b1220] font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Kirim Kontribusi (+120 EXP)
                    </button>
                  </div>
                </div>
              )}

              {hallTab === 'members' && (
                <div className="space-y-2.5">
                  {members.map((m) => (
                    <div
                      key={m.userId}
                      className="flex items-center justify-between p-3.5 rounded-lg bg-[#111b30] border border-white/10"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-md bg-[#1a2844] flex items-center justify-center">
                          {m.role === 'leader' ? (
                            <Crown className="w-4 h-4 text-[#fbbf24]" />
                          ) : (
                            <Users className="w-4 h-4 text-[#7dd3fc]" />
                          )}
                        </div>
                        <div>
                          <div className="text-sm font-semibold text-white">{m.characterName}</div>
                          <div className="text-[11px] text-[#9fb2cc]">
                            {m.role === 'leader' ? 'Ketua Guild' : m.role === 'officer' ? 'Perwira' : 'Anggota'} · Lv.{' '}
                            <span className="font-mono-num">{m.level}</span>
                          </div>
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="font-mono-num text-xs font-bold text-[#e8c584]">{m.contribution}</div>
                        <div className="text-[10px] text-[#94a3b8]">Kontribusi</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {hallTab === 'chat' && (
                <div className="flex flex-col h-[340px]">
                  <div className="flex-1 overflow-y-auto anime-scroll space-y-2.5 pr-1">
                    {messages.length === 0 ? (
                      <p className="text-xs text-[#94a3b8] text-center py-8">
                        Belum ada pesan di ruang Guild. Mulai koordinasi Raid Boss!
                      </p>
                    ) : (
                      messages.map((m) => (
                        <div
                          key={m.id}
                          className={`p-3 rounded-lg text-xs ${
                            m.type === 'announcement'
                              ? 'bg-[#2a2013] border border-[#d4af72]/40'
                              : 'bg-[#111b30] border border-white/8'
                          }`}
                        >
                          <div className="flex items-center justify-between mb-1">
                            <span className="font-semibold text-[#e8c584]">
                              {m.authorName} · {m.type === 'announcement' ? 'Pengumuman' : 'Pesan'}
                            </span>
                            <span className="font-mono-num text-[10px] text-[#94a3b8]">
                              {new Date(m.createdAtMs).toLocaleTimeString('id-ID', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                          <p className="text-[#f1f5f9] leading-relaxed">{m.content}</p>
                        </div>
                      ))
                    )}
                  </div>

                  <form onSubmit={handleSendGuildMsg} className="mt-3 flex items-center gap-2">
                    {canAnnounce && (
                      <select
                        aria-label="Jenis pesan Guild"
                        value={msgType}
                        onChange={(e) => setMsgType(e.target.value as 'chat' | 'announcement')}
                        className="px-2.5 py-2 rounded-lg bg-[#090f1d] border border-white/15 text-xs text-white"
                      >
                        <option value="chat">Chat</option>
                        <option value="announcement">Pengumuman</option>
                      </select>
                    )}
                    <input
                      type="text"
                      maxLength={280}
                      value={msgText}
                      onChange={(e) => setMsgText(e.target.value)}
                      placeholder="Tulis pesan untuk anggota Guild..."
                      className="flex-1 px-3.5 py-2 rounded-lg bg-[#090f1d] border border-white/15 focus:border-[#d4af72] focus:outline-none text-xs text-white"
                    />
                    <button
                      type="submit"
                      disabled={busy}
                      aria-label="Kirim pesan Guild"
                      className="px-4 py-2 rounded-lg bg-[#d4af72] hover:bg-[#e5c489] text-[#0b1220] font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Kirim
                    </button>
                  </form>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
