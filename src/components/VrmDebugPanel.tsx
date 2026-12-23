import { useSyncExternalStore } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudDownload,
  Cpu,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  getAssetDiagnosticsSnapshot,
  subscribeAssetDiagnostics,
  type AssetFetchRecord,
  type AssetLoaderOverrideMode,
} from '../game/assetLoaderDiagnostics';

interface VrmDebugPanelProps {
  open: boolean;
  onClose: () => void;
  onForceReload: (mode: AssetLoaderOverrideMode) => void;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

function statusBadge(rec: AssetFetchRecord): { label: string; cls: string } {
  switch (rec.status) {
    case 'ok_local':
      return { label: 'LOKAL OK', cls: 'bg-[#052e16] text-[#86efac] border-[#22c55e]/50' };
    case 'ok_cdn':
      return { label: 'CDN GITHUB', cls: 'bg-[#0c2d48] text-[#7dd3fc] border-[#38bdf8]/55' };
    case 'ok_blob':
      return { label: 'CUSTOM VRM', cls: 'bg-[#2e1065] text-[#d8b4fe] border-[#a855f7]/55' };
    case 'skipped_fallback':
      return { label: 'FALLBACK', cls: 'bg-[#3b2306] text-[#fde68a] border-[#f59e0b]/55' };
    case 'error':
      return { label: 'GAGAL', cls: 'bg-[#3b0a14] text-[#fda4af] border-[#f43f5e]/60' };
    default:
      return { label: 'MEMUAT...', cls: 'bg-[#1e293b] text-[#cbd5e1] border-white/20' };
  }
}

export function VrmDebugPanel({ open, onClose, onForceReload }: VrmDebugPanelProps) {
  const snap = useSyncExternalStore(
    subscribeAssetDiagnostics,
    getAssetDiagnosticsSnapshot,
    getAssetDiagnosticsSnapshot,
  );

  if (!open) return null;

  const rig = snap.activePlayerRig;
  const rigTone =
    rig.kind === 'vrm'
      ? 'text-[#86efac] border-[#22c55e]/45 bg-[#052e16]/75'
      : rig.kind === 'glb' || rig.kind === 'fbx'
        ? 'text-[#fde68a] border-[#f59e0b]/45 bg-[#3b2306]/75'
        : rig.kind === 'procedural'
          ? 'text-[#fda4af] border-[#f43f5e]/50 bg-[#3b0a14]/75'
          : 'text-[#7dd3fc] border-[#38bdf8]/45 bg-[#0c2d48]/75';

  const cdnErrors = snap.records.filter((r) => Boolean(r.cdnError));

  return (
    <aside
      role="region"
      aria-label="Panel Debug VRM & Loader Model 3D"
      className="fixed top-14 right-3 z-40 w-[340px] sm:w-[410px] max-h-[78vh] flex flex-col rounded-xl bg-[#080f1e]/96 border border-[#38bdf8]/45 shadow-[0_12px_36px_rgba(0,0,0,0.72)] text-white pointer-events-auto overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-3.5 py-2.5 bg-[#0c182f] border-b border-white/10">
        <div className="flex items-center gap-2 min-w-0">
          <Cpu className="w-4 h-4 text-[#38bdf8] shrink-0" />
          <div className="min-w-0">
            <h2 className="text-xs font-display font-extrabold tracking-wide text-[#e0f2fe] truncate">
              DEBUG LOADER 3D & VRM
            </h2>
            <p className="text-[10px] text-[#94a3b8] truncate">
              Mode: <span className="font-bold text-[#fde68a] uppercase">{snap.mode}</span> ·
              Reload #{snap.cacheBustNonce}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup Panel Debug VRM"
          className="w-7 h-7 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 flex items-center justify-center text-[#cbd5e1] cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Active Player 3D Rig Summary */}
      <div className="p-3 border-b border-white/10 space-y-2.5">
        <div className={`rounded-lg border px-2.5 py-2 ${rigTone}`}>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-display font-extrabold uppercase tracking-wide flex items-center gap-1.5">
              {rig.kind === 'vrm' ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              )}
              Rig Aktif: {rig.kind.toUpperCase()}
            </span>
            <span className="text-[10px] font-mono-num opacity-90">
              {rig.source === 'github_cdn'
                ? 'GitHub Raw CDN'
                : rig.source === 'custom_blob'
                  ? 'Upload Lokal'
                  : rig.source === 'procedural'
                    ? 'Procedural 3D'
                    : 'Server Lokal'}
            </span>
          </div>
          <p className="text-[10px] font-mono text-white/90 truncate mt-1">{rig.url}</p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-white/80 mt-1">
            <span>Ukuran: {formatBytes(rig.sizeBytes)}</span>
            <span>Muat: {rig.loadMs > 0 ? `${Math.round(rig.loadMs)} ms` : '—'}</span>
            {rig.materialCount > 0 ? <span>Mat: {rig.materialCount}</span> : null}
            {rig.boneCount > 0 ? <span>Tulang: {rig.boneCount}</span> : null}
          </div>
          {rig.note ? <p className="text-[10px] text-white/75 mt-1 leading-snug">{rig.note}</p> : null}
        </div>

        {/* Action Buttons: Force Reload / Force GitHub CDN / Force Fallback */}
        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={() => onForceReload('auto')}
            className="px-2 py-2 rounded-lg bg-[#0d2a47] hover:bg-[#143d66] border border-[#38bdf8]/60 text-[10px] font-display font-bold text-[#e0f2fe] flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors"
            title="Bersihkan cache buffer & muat ulang VRM, GLB, serta tekstur karakter"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[#38bdf8]" />
            <span className="leading-tight text-center">Reload VRM & Tekstur</span>
          </button>

          <button
            type="button"
            onClick={() => onForceReload('cdn')}
            className="px-2 py-2 rounded-lg bg-[#1d1740] hover:bg-[#2b225e] border border-[#a78bfa]/55 text-[10px] font-display font-bold text-[#ede9fe] flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors"
            title="Lewati file lokal sandbox dan paksa unduh VRM/GLB langsung dari GitHub Raw CDN"
          >
            <CloudDownload className="w-3.5 h-3.5 text-[#c084fc]" />
            <span className="leading-tight text-center">Paksa CDN GitHub</span>
          </button>

          <button
            type="button"
            onClick={() => onForceReload('fallback')}
            className="px-2 py-2 rounded-lg bg-[#331a08] hover:bg-[#4a260c] border border-[#f59e0b]/55 text-[10px] font-display font-bold text-[#fef3c7] flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors"
            title="Paksa gunakan model anime procedural 3D lokal (tanpa fetch VRM/GLB)"
          >
            <ShieldAlert className="w-3.5 h-3.5 text-[#fbbf24]" />
            <span className="leading-tight text-center">Paksa Fallback 3D</span>
          </button>
        </div>

        {/* GitHub CDN Error Banner */}
        {cdnErrors.length > 0 ? (
          <div className="rounded-lg bg-[#3b0a14]/85 border border-[#f43f5e]/55 px-2.5 py-2">
            <p className="text-[10px] font-display font-extrabold text-[#fda4af] uppercase">
              Error Fetch CDN GitHub ({cdnErrors.length})
            </p>
            <div className="mt-1 space-y-1 max-h-20 overflow-y-auto pr-1">
              {cdnErrors.slice(0, 4).map((err) => (
                <p key={err.url} className="text-[10px] font-mono text-[#fecdd3] leading-tight">
                  {err.url}: {err.cdnError}
                </p>
              ))}
            </div>
          </div>
        ) : (
          <div className="rounded-lg bg-[#0a1a2e] border border-white/10 px-2.5 py-1.5 flex items-center justify-between text-[10px] text-[#94a3b8]">
            <span>Status CDN GitHub</span>
            <span className="text-[#86efac] font-semibold">
              0 Error · {snap.totalLoadedCount} aset termuat
            </span>
          </div>
        )}
      </div>

      {/* Per-Asset Fetch Log List */}
      <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
        <div className="flex items-center justify-between px-1 text-[10px] text-[#94a3b8] uppercase tracking-wider font-semibold">
          <span>Log Loader Model & Tekstur ({snap.records.length})</span>
          <span>VRM Aktif: {snap.vrmReadyCount}</span>
        </div>

        {snap.records.length === 0 ? (
          <p className="text-[11px] text-[#94a3b8] text-center py-4">
            Belum ada permintaan aset tercatat.
          </p>
        ) : (
          snap.records.map((rec) => {
            const badge = statusBadge(rec);
            return (
              <div
                key={rec.url}
                className="rounded-lg bg-[#0d172b] border border-white/10 px-2.5 py-1.5 space-y-0.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-mono text-[#e2e8f0] truncate">{rec.url}</span>
                  <span
                    className={`px-1.5 py-[1px] rounded border text-[9px] font-display font-bold shrink-0 ${badge.cls}`}
                  >
                    {badge.label}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[9px] text-[#94a3b8] font-mono-num">
                  <span>
                    {rec.kind.toUpperCase()} · {formatBytes(rec.sizeBytes)} ·{' '}
                    {rec.durationMs > 0 ? `${Math.round(rec.durationMs)}ms` : '—'}
                  </span>
                  {rec.localHttpStatus ? <span>Lokal HTTP {rec.localHttpStatus}</span> : null}
                </div>
                {rec.localError ? (
                  <p className="text-[9px] font-mono text-[#fde68a] leading-tight">
                    Lokal: {rec.localError}
                  </p>
                ) : null}
                {rec.cdnError ? (
                  <p className="text-[9px] font-mono text-[#fda4af] leading-tight">
                    CDN: {rec.cdnError}
                  </p>
                ) : null}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
