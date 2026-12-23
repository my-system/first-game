export type AssetLoaderOverrideMode = 'auto' | 'cdn' | 'fallback';

export type AssetKind = 'vrm' | 'glb' | 'fbx' | 'texture';

export type AssetLoadStatus =
  | 'loading'
  | 'ok_local'
  | 'ok_cdn'
  | 'ok_blob'
  | 'error'
  | 'skipped_fallback';

export interface AssetFetchRecord {
  url: string;
  kind: AssetKind;
  status: AssetLoadStatus;
  sourceUrl: string;
  localHttpStatus: number | null;
  localError: string;
  cdnHttpStatus: number | null;
  cdnError: string;
  sizeBytes: number;
  durationMs: number;
  updatedAt: number;
}

export interface ActivePlayerRigDiagnostic {
  kind: 'loading' | 'vrm' | 'glb' | 'fbx' | 'procedural';
  url: string;
  source: 'local' | 'github_cdn' | 'custom_blob' | 'procedural';
  sizeBytes: number;
  loadMs: number;
  materialCount: number;
  boneCount: number;
  note: string;
  updatedAt: number;
}

export interface AssetDiagnosticsSnapshot {
  mode: AssetLoaderOverrideMode;
  cacheBustNonce: number;
  activePlayerRig: ActivePlayerRigDiagnostic;
  records: AssetFetchRecord[];
  cdnErrorCount: number;
  vrmReadyCount: number;
  totalLoadedCount: number;
}

type Listener = () => void;

const listeners = new Set<Listener>();
const recordsMap = new Map<string, AssetFetchRecord>();

let overrideMode: AssetLoaderOverrideMode = 'auto';
let cacheBustNonce = 0;

let activePlayerRig: ActivePlayerRigDiagnostic = {
  kind: 'loading',
  url: '/models/character.vrm',
  source: 'local',
  sizeBytes: 0,
  loadMs: 0,
  materialCount: 0,
  boneCount: 0,
  note: 'Memuat model 3D karakter...',
  updatedAt: Date.now(),
};

let cachedSnapshot: AssetDiagnosticsSnapshot | null = null;

function notify() {
  cachedSnapshot = null;
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function subscribeAssetDiagnostics(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getAssetLoaderMode(): AssetLoaderOverrideMode {
  return overrideMode;
}

export function setAssetLoaderMode(mode: AssetLoaderOverrideMode): void {
  overrideMode = mode;
  notify();
}

export function bumpAssetCacheBustNonce(): number {
  cacheBustNonce += 1;
  notify();
  return cacheBustNonce;
}

export function getAssetCacheBustNonce(): number {
  return cacheBustNonce;
}

export function appendCacheBustIfNeeded(url: string): string {
  if (cacheBustNonce <= 0 || url.startsWith('blob:') || url.startsWith('data:')) {
    return url;
  }
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}_r=${cacheBustNonce}`;
}

export function recordAssetFetch(
  url: string,
  kind: AssetKind,
  patch: Partial<Omit<AssetFetchRecord, 'url' | 'kind'>>,
): void {
  const prev = recordsMap.get(url);
  const next: AssetFetchRecord = {
    url,
    kind,
    status: patch.status ?? prev?.status ?? 'loading',
    sourceUrl: patch.sourceUrl ?? prev?.sourceUrl ?? url,
    localHttpStatus:
      patch.localHttpStatus !== undefined ? patch.localHttpStatus : (prev?.localHttpStatus ?? null),
    localError: patch.localError !== undefined ? patch.localError : (prev?.localError ?? ''),
    cdnHttpStatus:
      patch.cdnHttpStatus !== undefined ? patch.cdnHttpStatus : (prev?.cdnHttpStatus ?? null),
    cdnError: patch.cdnError !== undefined ? patch.cdnError : (prev?.cdnError ?? ''),
    sizeBytes: patch.sizeBytes !== undefined ? patch.sizeBytes : (prev?.sizeBytes ?? 0),
    durationMs: patch.durationMs !== undefined ? patch.durationMs : (prev?.durationMs ?? 0),
    updatedAt: Date.now(),
  };
  recordsMap.set(url, next);
  notify();
}

export function setActivePlayerRigDiagnostic(
  next: Partial<ActivePlayerRigDiagnostic> & Pick<ActivePlayerRigDiagnostic, 'kind' | 'url' | 'source'>,
): void {
  activePlayerRig = {
    kind: next.kind,
    url: next.url,
    source: next.source,
    sizeBytes: next.sizeBytes ?? activePlayerRig.sizeBytes,
    loadMs: next.loadMs ?? activePlayerRig.loadMs,
    materialCount: next.materialCount ?? activePlayerRig.materialCount,
    boneCount: next.boneCount ?? activePlayerRig.boneCount,
    note: next.note ?? '',
    updatedAt: Date.now(),
  };
  notify();
}

export function resetAssetDiagnosticsLogs(): void {
  recordsMap.clear();
  notify();
}

export function getAssetDiagnosticsSnapshot(): AssetDiagnosticsSnapshot {
  if (cachedSnapshot) return cachedSnapshot;
  const records = Array.from(recordsMap.values()).sort((a, b) => {
    // Prioritize VRM first, then errors, then most recent
    const rank = (r: AssetFetchRecord) =>
      r.kind === 'vrm' ? 0 : r.status === 'error' ? 1 : r.kind === 'glb' ? 2 : 3;
    const diff = rank(a) - rank(b);
    if (diff !== 0) return diff;
    return b.updatedAt - a.updatedAt;
  });

  let cdnErrorCount = 0;
  let vrmReadyCount = 0;
  let totalLoadedCount = 0;
  for (const r of records) {
    if (r.cdnError) cdnErrorCount += 1;
    if (r.status === 'ok_local' || r.status === 'ok_cdn' || r.status === 'ok_blob') {
      totalLoadedCount += 1;
      if (r.kind === 'vrm') vrmReadyCount += 1;
    }
  }

  cachedSnapshot = {
    mode: overrideMode,
    cacheBustNonce,
    activePlayerRig,
    records,
    cdnErrorCount,
    vrmReadyCount,
    totalLoadedCount,
  };
  return cachedSnapshot;
}
