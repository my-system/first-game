import type { CharacterAppearance } from '../types/game';

export interface FormattedAuthError {
  code: string;
  message: string;
  isCancelled: boolean;
  suggestNewTab: boolean;
}

/**
 * Pure helper to check whether the app is running inside a cross-origin/embedded iframe.
 */
export function isEmbeddedIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

/**
 * Extracts a Firebase Auth error code (`auth/...`) from unknown thrown values.
 */
export function extractFirebaseAuthCode(error: unknown): string {
  if (error && typeof error === 'object') {
    const rec = error as { code?: unknown; message?: unknown };
    if (typeof rec.code === 'string' && rec.code.trim()) {
      return rec.code.trim();
    }
    if (typeof rec.message === 'string') {
      const match = rec.message.match(/auth\/[a-z0-9-]+/i);
      if (match) return match[0].toLowerCase();
    }
  }
  if (typeof error === 'string') {
    const match = error.match(/auth\/[a-z0-9-]+/i);
    if (match) return match[0].toLowerCase();
  }
  return 'auth/unknown';
}

/**
 * Maps Firebase Google Sign-In errors to clear, actionable Indonesian messages
 * instead of silently masking real failures as "dibatalkan".
 */
export function formatGoogleAuthError(
  error: unknown,
  context?: { isEmbedded?: boolean; hostname?: string },
): FormattedAuthError {
  const code = extractFirebaseAuthCode(error);
  const embedded = context?.isEmbedded ?? isEmbeddedIframe();
  const host =
    context?.hostname ??
    (typeof window !== 'undefined' && window.location?.hostname ? window.location.hostname : '');

  switch (code) {
    case 'auth/popup-closed-by-user':
      return {
        code,
        message: 'Jendela login Google ditutup sebelum selesai. Klik lagi untuk mencoba.',
        isCancelled: true,
        suggestNewTab: embedded,
      };
    case 'auth/cancelled-popup-request':
      return {
        code,
        message: 'Permintaan login sebelumnya dibatalkan. Silakan klik Masuk Google sekali lagi.',
        isCancelled: true,
        suggestNewTab: false,
      };
    case 'auth/popup-blocked':
      return {
        code,
        message: embedded
          ? 'Pop-up login Google diblokir browser. Izinkan pop-up atau buka game di tab baru.'
          : 'Pop-up login Google diblokir browser. Izinkan pop-up untuk situs ini lalu coba lagi.',
        isCancelled: false,
        suggestNewTab: embedded,
      };
    case 'auth/unauthorized-domain':
      return {
        code,
        message: host
          ? `Domain "${host}" belum terdaftar di Authorized Domains Firebase Auth.`
          : 'Domain saat ini belum terdaftar di Authorized Domains Firebase Auth.',
        isCancelled: false,
        suggestNewTab: false,
      };
    case 'auth/operation-not-allowed':
      return {
        code,
        message: 'Provider Google Sign-In belum aktif di proyek Firebase ini.',
        isCancelled: false,
        suggestNewTab: false,
      };
    case 'auth/network-request-failed':
      return {
        code,
        message: 'Gagal terhubung ke server Google. Periksa koneksi internet lalu coba lagi.',
        isCancelled: false,
        suggestNewTab: false,
      };
    case 'auth/web-storage-unsupported':
    case 'auth/operation-not-supported-in-this-environment':
      return {
        code,
        message: embedded
          ? 'Cookie/penyimpanan pihak ketiga diblokir di mode pratinjau. Buka game di tab baru untuk Login Google.'
          : 'Penyimpanan browser diblokir (mode privat/cookie dibatasi). Aktifkan cookie untuk masuk Google.',
        isCancelled: false,
        suggestNewTab: embedded,
      };
    case 'auth/account-exists-with-different-credential':
      return {
        code,
        message: 'Email ini sudah terdaftar dengan metode login lain.',
        isCancelled: false,
        suggestNewTab: false,
      };
    case 'auth/internal-error':
      return {
        code,
        message: embedded
          ? 'Terjadi kendala pop-up Google di dalam iframe. Coba izinkan pop-up atau buka di tab baru.'
          : 'Terjadi kesalahan internal saat menghubungi Google Sign-In. Coba lagi sebentar.',
        isCancelled: false,
        suggestNewTab: embedded,
      };
    default:
      return {
        code,
        message: `Login Google gagal (${code}). Coba lagi atau buka di tab baru.`,
        isCancelled: false,
        suggestNewTab: embedded,
      };
  }
}

/**
 * Strips any client-only appearance fields (such as `eyeColorSecondary`) that are not
 * in the Firestore security rules `isValidAppearance` allowlist so Cloud Save never
 * throws PERMISSION_DENIED on write.
 */
export function buildFirestoreAppearancePayload(
  appearance: CharacterAppearance,
): Omit<CharacterAppearance, 'eyeColorSecondary'> {
  return {
    gender: appearance.gender,
    modelFormat: appearance.modelFormat,
    vrmTintEnabled: appearance.vrmTintEnabled,
    hairStyle: appearance.hairStyle,
    hairColor: appearance.hairColor,
    hairHighlight: appearance.hairHighlight,
    eyeStyle: appearance.eyeStyle,
    eyeColor: appearance.eyeColor,
    skinTone: appearance.skinTone,
    outfitStyle: appearance.outfitStyle,
    primaryColor: appearance.primaryColor,
    secondaryColor: appearance.secondaryColor,
    accessory: appearance.accessory,
    auraColor: appearance.auraColor,
    heightScale: appearance.heightScale,
    buildScale: appearance.buildScale,
  };
}
