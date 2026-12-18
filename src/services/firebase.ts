import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { applyGuildXp, sanitizeAppearance, validateCharacterName, validateGuildInput } from '../game/combatMath';
import type {
  CharacterProfile,
  EmblemIconId,
  GuildInfo,
  GuildMember,
  GuildMessage,
  GuildRole,
} from '../types/game';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export function subscribeAuth(cb: (user: User | null) => void): Unsubscribe {
  return onAuthStateChanged(auth, cb);
}

export async function signInWithGoogle(): Promise<User> {
  const res = await signInWithPopup(auth, googleProvider);
  return res.user;
}

export async function signOutAccount(): Promise<void> {
  await signOut(auth);
}

export async function loadCharacterFromCloud(uid: string): Promise<CharacterProfile | null> {
  const path = `characters/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'characters', uid));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      ownerId: uid,
      name: String(data.name || 'Kaelen'),
      classId: data.classId || 'bladeweaver',
      level: Number(data.level || 1),
      xp: Number(data.xp || 0),
      gold: Number(data.gold || 0),
      bossKills: Number(data.bossKills || 0),
      guildId: String(data.guildId || ''),
      weaponLevel: 1,
      armorLevel: 1,
      chestsOpened: [],
      appearance: sanitizeAppearance(data.appearance),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveCharacterToCloud(uid: string, profile: CharacterProfile): Promise<void> {
  const path = `characters/${uid}`;
  const nameCheck = validateCharacterName(profile.name);
  if (!nameCheck.valid) {
    throw new Error(nameCheck.error || 'Nama karakter tidak valid.');
  }

  const ref = doc(db, 'characters', uid);
  const appearance = sanitizeAppearance(profile.appearance);
  try {
    const existingSnap = await getDoc(ref);
    if (!existingSnap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        name: nameCheck.sanitized,
        classId: profile.classId,
        level: Math.max(1, Math.min(99, Math.floor(profile.level))),
        xp: Math.max(0, Math.floor(profile.xp)),
        gold: Math.max(0, Math.floor(profile.gold)),
        bossKills: Math.max(0, Math.floor(profile.bossKills)),
        guildId: profile.guildId || '',
        appearance,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        name: nameCheck.sanitized,
        classId: profile.classId,
        level: Math.max(1, Math.min(99, Math.floor(profile.level))),
        xp: Math.max(0, Math.floor(profile.xp)),
        gold: Math.max(0, Math.floor(profile.gold)),
        bossKills: Math.max(0, Math.floor(profile.bossKills)),
        guildId: profile.guildId || '',
        appearance,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchRecruitingGuilds(): Promise<GuildInfo[]> {
  const path = 'guilds';
  if (!auth.currentUser) return [];
  try {
    const q = query(collection(db, path), where('isRecruiting', '==', true), limit(25));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: String(data.name),
        tag: String(data.tag),
        motto: String(data.motto),
        emblemColor: String(data.emblemColor),
        emblemIcon: data.emblemIcon as EmblemIconId,
        leaderId: String(data.leaderId),
        leaderName: String(data.leaderName),
        level: Number(data.level || 1),
        exp: Number(data.exp || 0),
        memberCount: Number(data.memberCount || 1),
        isRecruiting: Boolean(data.isRecruiting),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchGuildById(guildId: string): Promise<GuildInfo | null> {
  const path = `guilds/${guildId}`;
  if (!auth.currentUser || !guildId) return null;
  try {
    const snap = await getDoc(doc(db, 'guilds', guildId));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      id: snap.id,
      name: String(data.name),
      tag: String(data.tag),
      motto: String(data.motto),
      emblemColor: String(data.emblemColor),
      emblemIcon: data.emblemIcon as EmblemIconId,
      leaderId: String(data.leaderId),
      leaderName: String(data.leaderName),
      level: Number(data.level || 1),
      exp: Number(data.exp || 0),
      memberCount: Number(data.memberCount || 1),
      isRecruiting: Boolean(data.isRecruiting),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function createGuildInCloud(params: {
  uid: string;
  character: CharacterProfile;
  name: string;
  tag: string;
  motto: string;
  emblemColor: string;
  emblemIcon: EmblemIconId;
}): Promise<GuildInfo> {
  const check = validateGuildInput({ name: params.name, tag: params.tag, motto: params.motto });
  if (!check.valid) throw new Error(check.error || 'Data guild tidak valid.');

  const guildId = `g_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const path = `guilds/${guildId}`;
  const batch = writeBatch(db);
  const guildRef = doc(db, 'guilds', guildId);
  const memberRef = doc(db, 'guilds', guildId, 'members', params.uid);

  batch.set(guildRef, {
    name: check.sanitized.name,
    tag: check.sanitized.tag,
    motto: check.sanitized.motto,
    emblemColor: params.emblemColor,
    emblemIcon: params.emblemIcon,
    leaderId: params.uid,
    leaderName: params.character.name,
    level: 1,
    exp: 0,
    memberCount: 1,
    isRecruiting: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(memberRef, {
    userId: params.uid,
    guildId,
    characterName: params.character.name,
    classId: params.character.classId,
    level: params.character.level,
    role: 'leader',
    contribution: 0,
    joinedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return {
      id: guildId,
      name: check.sanitized.name,
      tag: check.sanitized.tag,
      motto: check.sanitized.motto,
      emblemColor: params.emblemColor,
      emblemIcon: params.emblemIcon,
      leaderId: params.uid,
      leaderName: params.character.name,
      level: 1,
      exp: 0,
      memberCount: 1,
      isRecruiting: true,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function joinGuildInCloud(
  guild: GuildInfo,
  uid: string,
  character: CharacterProfile,
): Promise<void> {
  const path = `guilds/${guild.id}`;
  const batch = writeBatch(db);
  batch.set(doc(db, 'guilds', guild.id, 'members', uid), {
    userId: uid,
    guildId: guild.id,
    characterName: character.name,
    classId: character.classId,
    level: character.level,
    role: 'member',
    contribution: 0,
    joinedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'guilds', guild.id), {
    memberCount: guild.memberCount + 1,
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function leaveGuildInCloud(guild: GuildInfo, uid: string): Promise<void> {
  const path = `guilds/${guild.id}`;
  try {
    if (guild.leaderId === uid) {
      await deleteDoc(doc(db, 'guilds', guild.id));
      return;
    }
    const batch = writeBatch(db);
    batch.delete(doc(db, 'guilds', guild.id, 'members', uid));
    batch.update(doc(db, 'guilds', guild.id), {
      memberCount: Math.max(1, guild.memberCount - 1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function contributeGuildExpInCloud(
  guild: GuildInfo,
  uid: string,
  member: GuildMember,
  expGain: number,
): Promise<{ level: number; exp: number }> {
  const capped = Math.max(10, Math.min(500, Math.floor(expGain)));
  const next = applyGuildXp(guild.level, guild.exp, capped);
  const path = `guilds/${guild.id}`;
  const batch = writeBatch(db);
  batch.update(doc(db, 'guilds', guild.id), {
    exp: next.exp,
    level: next.level,
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'guilds', guild.id, 'members', uid), {
    characterName: member.characterName,
    classId: member.classId,
    level: member.level,
    contribution: member.contribution + capped,
  });
  try {
    await batch.commit();
    return { level: next.level, exp: next.exp };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function postGuildMessageInCloud(params: {
  guildId: string;
  uid: string;
  authorName: string;
  authorRole: GuildRole;
  type: 'chat' | 'announcement';
  content: string;
}): Promise<void> {
  const text = params.content.trim().slice(0, 280);
  if (!text) return;
  const msgId = `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const path = `guilds/${params.guildId}/messages/${msgId}`;
  try {
    await setDoc(doc(db, 'guilds', params.guildId, 'messages', msgId), {
      guildId: params.guildId,
      authorId: params.uid,
      authorName: params.authorName,
      authorRole: params.authorRole,
      type: params.type,
      content: text,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeGuildMembers(
  guildId: string,
  cb: (members: GuildMember[]) => void,
): Unsubscribe {
  const path = `guilds/${guildId}/members`;
  const q = query(collection(db, 'guilds', guildId, 'members'), where('guildId', '==', guildId), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => {
        const data = d.data();
        return {
          userId: String(data.userId),
          guildId: String(data.guildId),
          characterName: String(data.characterName),
          classId: data.classId,
          level: Number(data.level || 1),
          role: data.role as GuildRole,
          contribution: Number(data.contribution || 0),
        };
      });
      cb(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path),
  );
}

export function subscribeGuildMessages(
  guildId: string,
  cb: (messages: GuildMessage[]) => void,
): Unsubscribe {
  const path = `guilds/${guildId}/messages`;
  const q = query(
    collection(db, 'guilds', guildId, 'messages'),
    where('guildId', '==', guildId),
    orderBy('createdAt', 'desc'),
    limit(30),
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => {
          const data = d.data();
          const ts = data.createdAt?.toMillis ? data.createdAt.toMillis() : Date.now();
          return {
            id: d.id,
            guildId: String(data.guildId),
            authorId: String(data.authorId),
            authorName: String(data.authorName),
            authorRole: data.authorRole as GuildRole,
            type: data.type as 'chat' | 'announcement',
            content: String(data.content),
            createdAtMs: ts,
          };
        })
        .reverse();
      cb(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path),
  );
}
