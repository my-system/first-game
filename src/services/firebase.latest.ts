import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  initializeAuth,
  inMemoryPersistence,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type Auth,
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
import {
  buildFirestoreAppearancePayload,
  extractFirebaseAuthCode,
  formatGoogleAuthError,
  isEmbeddedIframe,
} from './firebaseAuthHelpers';
export { formatGoogleAuthError } from './firebaseAuthHelpers';
import {
  DEFAULT_CHARACTER,
  type AbyssRank,
  type CharacterProfile,
  type ClassId,
  type EchoId,
  type EchoRelicProgress,
  type EmblemIconId,
  type GuildInfo,
  type GuildMember,
  type GuildMessage,
  type GuildRole,
} from '../types/game';

const VALID_CLASS_IDS = new Set<ClassId>(['bladeweaver', 'arcanist', 'valkyrie', 'shadowblade']);
const VALID_ECHO_IDS = new Set<EchoId>(['wolf', 'sentinel', 'golem', 'boss']);
const VALID_ABYSS_RANKS = new Set<AbyssRank>(['C', 'B', 'A', 'S', 'SSS']);
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const EMAIL_SCRUB_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  if (val === null || val === undefined || val === '' || typeof val === 'boolean') {
    return fallback;
  }
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

function hydrateStringIdList(raw: unknown, maxItems: number, fallback: string[]): string[] {
  if (!Array.isArray(raw)) return [...fallback];
  const valid: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item === 'string' && SAFE_ID_RE.test(item) && !seen.has(item)) {
      seen.add(item);
      valid.push(item);
      if (valid.length >= maxItems) break;
    }
  }
  return valid;
}

function hydrateEchoRelics(raw: unknown): EchoRelicProgress {
  const defaultRelics: EchoRelicProgress = { ...(DEFAULT_CHARACTER.echoRelics ?? { wolf: 1 }) };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return defaultRelics;
  }
  const record = raw as Record<string, unknown>;
  const hydrated: EchoRelicProgress = {};
  let count = 0;
  for (const echoId of VALID_ECHO_IDS) {
    const val = record[echoId];
    if (val !== undefined && val !== null && val !== '' && typeof val !== 'boolean') {
      const n = Number(val);
      if (Number.isFinite(n) && n >= 1) {
        hydrated[echoId] = Math.max(1, Math.min(5, Math.floor(n)));
        count += 1;
      }
    }
  }
  return count > 0 ? hydrated : defaultRelics;
}

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

function initResilientAuth(): Auth {
  try {
    // Use synchronous localStorage persistence first so heavy 3D asset loading or partitioned iframes
    // NEVER trigger Firebase Auth's IndexedDB `DB_TIMEOUT (auth/internal-error)`.
    return initializeAuth(app, {
      persistence: [
        browserLocalPersistence,
        browserSessionPersistence,
        inMemoryPersistence,
      ],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    return getAuth(app);
  }
}

export const auth = initResilientAuth();
const googleProvider = new GoogleAuthProvider();
googleProvider.addScope('profile');
googleProvider.addScope('email');
googleProvider.setCustomParameters({ prompt: 'select_account' });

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
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const rawMessage = error instanceof Error ? error.message : String(error);
  const errInfo: FirestoreErrorInfo = {
    error: rawMessage.replace(EMAIL_SCRUB_RE, '[REDACTED]'),
    authInfo: {
      userId: auth.currentUser?.uid,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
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

export async function consumeGoogleRedirectResult(): Promise<User | null> {
  try {
    const res = await getRedirectResult(auth, browserPopupRedirectResolver);
    return res?.user ?? null;
  } catch (err) {
    console.warn('Google redirect result warning:', extractFirebaseAuthCode(err), err);
    return null;
  }
}

export async function signInWithGoogle(): Promise<{ user: User | null; redirected: boolean }> {
  try {
    const res = await signInWithPopup(auth, googleProvider, browserPopupRedirectResolver);
    return { user: res.user, redirected: false };
  } catch (err) {
    const code = extractFirebaseAuthCode(err);
    const shouldTryRedirect =
      !isEmbeddedIframe() &&
      (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment');

    if (shouldTryRedirect) {
      await signInWithRedirect(auth, googleProvider, browserPopupRedirectResolver);
      return { user: null, redirected: true };
    }
    throw err;
  }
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

    const nameCheck =
      typeof data.name === 'string' ? validateCharacterName(data.name) : { valid: false, sanitized: '' };
    const safeName = nameCheck.valid ? nameCheck.sanitized : DEFAULT_CHARACTER.name;
    const safeClassId: ClassId =
      typeof data.classId === 'string' && VALID_CLASS_IDS.has(data.classId as ClassId)
        ? (data.classId as ClassId)
        : DEFAULT_CHARACTER.classId;
    const safeGuildId =
      typeof data.guildId === 'string' && (data.guildId === '' || SAFE_ID_RE.test(data.guildId))
        ? data.guildId
        : DEFAULT_CHARACTER.guildId;

    const defaultWaypoints = DEFAULT_CHARACTER.unlockedWaypoints ?? ['wp_sanctuary'];
    const parsedWaypoints = hydrateStringIdList(data.unlockedWaypoints, 16, defaultWaypoints);
    const unlockedWaypoints = parsedWaypoints.length > 0 ? parsedWaypoints : [...defaultWaypoints];

    const equippedEchoId: EchoId =
      typeof data.equippedEchoId === 'string' && VALID_ECHO_IDS.has(data.equippedEchoId as EchoId)
        ? (data.equippedEchoId as EchoId)
        : (DEFAULT_CHARACTER.equippedEchoId ?? 'wolf');

    const bestAbyssRank: AbyssRank | undefined =
      typeof data.bestAbyssRank === 'string' && VALID_ABYSS_RANKS.has(data.bestAbyssRank as AbyssRank)
        ? (data.bestAbyssRank as AbyssRank)
        : DEFAULT_CHARACTER.bestAbyssRank;

    const profile: CharacterProfile = {
      ownerId: uid,
      name: safeName,
      classId: safeClassId,
      level: clampInt(data.level, 1, 99, DEFAULT_CHARACTER.level),
      xp: clampInt(data.xp, 0, 9999999, DEFAULT_CHARACTER.xp),
      gold: clampInt(data.gold, 0, 99999999, DEFAULT_CHARACTER.gold),
      bossKills: clampInt(data.bossKills, 0, 999999, DEFAULT_CHARACTER.bossKills),
      guildId: safeGuildId,
      weaponLevel: clampInt(data.weaponLevel, 1, 20, DEFAULT_CHARACTER.weaponLevel),
      armorLevel: clampInt(data.armorLevel, 1, 20, DEFAULT_CHARACTER.armorLevel),
      chestsOpened: hydrateStringIdList(data.chestsOpened, 64, DEFAULT_CHARACTER.chestsOpened),
      unlockedWaypoints,
      echoRelics: hydrateEchoRelics(data.echoRelics),
      equippedEchoId,
      abyssClears: clampInt(data.abyssClears, 0, 999999, DEFAULT_CHARACTER.abyssClears ?? 0),
      appearance: sanitizeAppearance(data.appearance),
    };

    if (bestAbyssRank) {
      profile.bestAbyssRank = bestAbyssRank;
    }

    return profile;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveCharacterToCloud(uid: string, profile: CharacterProfile): Promise<void> {
  const path = `characters/${uid}`;
  const nameCheck = validateCharacterName(profile.name);
  const safeName = nameCheck.valid ? nameCheck.sanitized : DEFAULT_CHARACTER.name;

  const safeClassId: ClassId = VALID_CLASS_IDS.has(profile.classId)
    ? profile.classId
    : DEFAULT_CHARACTER.classId;
  const safeGuildId =
    typeof profile.guildId === 'string' && (profile.guildId === '' || SAFE_ID_RE.test(profile.guildId))
      ? profile.guildId
      : '';
  const safeLevel = clampInt(profile.level, 1, 99, 1);
  const safeXp = clampInt(profile.xp, 0, 9999999, 0);
  const safeGold = clampInt(profile.gold, 0, 99999999, 0);
  const safeBossKills = clampInt(profile.bossKills, 0, 999999, 0);

  const ref = doc(db, 'characters', uid);
  const appearance = buildFirestoreAppearancePayload(sanitizeAppearance(profile.appearance));
  try {
    const existingSnap = await getDoc(ref);
    // Deliberately write ONLY the exact 11 core keys so an un-redeployed remote Firestore ruleset NEVER throws PERMISSION_DENIED
    if (!existingSnap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        name: safeName,
        classId: safeClassId,
        level: safeLevel,
        xp: safeXp,
        gold: safeGold,
        bossKills: safeBossKills,
        guildId: safeGuildId,
        appearance,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        name: safeName,
        classId: safeClassId,
        level: safeLevel,
        xp: safeXp,
        gold: safeGold,
        bossKills: safeBossKills,
        guildId: safeGuildId,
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
