import {
  DEFAULT_SELECTED_FORMATS,
  DELIVERABLE_FORMATS,
  OUTPUT_LANGUAGES,
  SCAN_MODES,
  type DeliverableFormat,
  type OutputLanguage,
  type SavedAnalysisRecord,
  type ScanMode,
  type ThemeMode,
} from '../types/normative';

export const HISTORY_STORAGE_KEY = 'fejex_lex_scan_history_v1';
const LEGACY_HISTORY_STORAGE_KEY = 'fejex_decodificador_normativo_v1';
export const PREFS_STORAGE_KEY = 'fejex_lex_scan_prefs_v1';
export const SESSION_STORAGE_KEY = 'fejex_lex_scan_session_v1';
export const MAX_SAVED_RECORDS = 20;

export interface LocalSessionInfo {
  sessionId: string;
  createdAt: string;
  lastActiveAt: string;
}

export interface UserPreferences {
  theme: ThemeMode;
  outputLanguage: OutputLanguage;
  scanMode: ScanMode;
  selectedFormats: DeliverableFormat[];
}

const DEFAULT_PREFS: UserPreferences = {
  theme: 'dark',
  outputLanguage: 'pt-BR',
  scanMode: 'Scan de Normativas Legais',
  selectedFormats: [...DEFAULT_SELECTED_FORMATS],
};

const VALID_SCAN_MODES = new Set<string>(SCAN_MODES.map((m) => m.id));
const VALID_LANGUAGES = new Set<string>(OUTPUT_LANGUAGES.map((l) => l.id));
const VALID_FORMATS = new Set<string>(DELIVERABLE_FORMATS.map((f) => f.id));

export function sanitizeSelectedFormats(input: unknown): DeliverableFormat[] {
  if (!Array.isArray(input)) return [...DEFAULT_SELECTED_FORMATS];
  const seen = new Set<DeliverableFormat>();
  const valid: DeliverableFormat[] = [];
  for (const item of input) {
    if (typeof item === 'string' && VALID_FORMATS.has(item)) {
      const fmt = item as DeliverableFormat;
      if (!seen.has(fmt)) {
        seen.add(fmt);
        valid.push(fmt);
      }
    }
  }
  return valid.length > 0 ? valid : [...DEFAULT_SELECTED_FORMATS];
}

function generateSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `lx-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `lx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function getOrCreateLocalSession(): LocalSessionInfo {
  const now = new Date().toISOString();
  try {
    const rawSession = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (rawSession) {
      const parsed = JSON.parse(rawSession) as Partial<LocalSessionInfo>;
      if (parsed && typeof parsed.sessionId === 'string' && parsed.sessionId.trim()) {
        const updated: LocalSessionInfo = {
          sessionId: parsed.sessionId,
          createdAt: parsed.createdAt || now,
          lastActiveAt: now,
        };
        window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(updated));
        return updated;
      }
    }

    const created: LocalSessionInfo = {
      sessionId: generateSessionId(),
      createdAt: now,
      lastActiveAt: now,
    };
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(created));
    return created;
  } catch {
    return {
      sessionId: generateSessionId(),
      createdAt: now,
      lastActiveAt: now,
    };
  }
}

export function loadUserPreferences(): UserPreferences {
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS, selectedFormats: [...DEFAULT_SELECTED_FORMATS] };
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    const theme: ThemeMode = parsed.theme === 'light' ? 'light' : 'dark';
    const outputLanguage: OutputLanguage =
      typeof parsed.outputLanguage === 'string' && VALID_LANGUAGES.has(parsed.outputLanguage)
        ? (parsed.outputLanguage as OutputLanguage)
        : DEFAULT_PREFS.outputLanguage;
    const scanMode: ScanMode =
      typeof parsed.scanMode === 'string' && VALID_SCAN_MODES.has(parsed.scanMode)
        ? (parsed.scanMode as ScanMode)
        : DEFAULT_PREFS.scanMode;
    const selectedFormats = sanitizeSelectedFormats(parsed.selectedFormats);

    return { theme, outputLanguage, scanMode, selectedFormats };
  } catch {
    return { ...DEFAULT_PREFS, selectedFormats: [...DEFAULT_SELECTED_FORMATS] };
  }
}

export function saveUserPreferences(prefs: UserPreferences): void {
  try {
    window.localStorage.setItem(
      PREFS_STORAGE_KEY,
      JSON.stringify({
        ...prefs,
        selectedFormats: sanitizeSelectedFormats(prefs.selectedFormats),
      })
    );
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function normalizeStoredRecords(parsed: unknown): SavedAnalysisRecord[] {
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((item) => item && item.analysis && item.analysis.identification)
    .map((item) => {
      const resolvedMode: ScanMode =
        typeof item.scanMode === 'string' && VALID_SCAN_MODES.has(item.scanMode)
          ? (item.scanMode as ScanMode)
          : typeof item.analysis?.identification?.scanMode === 'string' &&
              VALID_SCAN_MODES.has(item.analysis.identification.scanMode)
            ? (item.analysis.identification.scanMode as ScanMode)
            : 'Scan de Normativas Legais';
      const resolvedLanguage: OutputLanguage =
        typeof item.outputLanguage === 'string' && VALID_LANGUAGES.has(item.outputLanguage)
          ? (item.outputLanguage as OutputLanguage)
          : typeof item.analysis?.identification?.outputLanguage === 'string' &&
              VALID_LANGUAGES.has(item.analysis.identification.outputLanguage)
            ? (item.analysis.identification.outputLanguage as OutputLanguage)
            : 'pt-BR';
      const resolvedFormats = sanitizeSelectedFormats(item.selectedFormats);

      return {
        ...item,
        scanMode: resolvedMode,
        outputLanguage: resolvedLanguage,
        selectedFormats: resolvedFormats,
        analysis: {
          ...item.analysis,
          isNormative: resolvedMode === 'Scan de Livros / Obras' ? false : true,
          identification: {
            ...item.analysis.identification,
            scanMode: resolvedMode,
            outputLanguage: resolvedLanguage,
          },
        },
      };
    });
}

export function loadSavedHistory(): SavedAnalysisRecord[] {
  try {
    const currentRaw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (currentRaw) {
      return normalizeStoredRecords(JSON.parse(currentRaw));
    }

    // Seamless one-time migration from legacy storage key if present
    const legacyRaw = window.localStorage.getItem(LEGACY_HISTORY_STORAGE_KEY);
    if (!legacyRaw) return [];
    const migrated = normalizeStoredRecords(JSON.parse(legacyRaw));
    if (migrated.length > 0) {
      window.localStorage.setItem(
        HISTORY_STORAGE_KEY,
        JSON.stringify(migrated.slice(0, MAX_SAVED_RECORDS))
      );
    }
    window.localStorage.removeItem(LEGACY_HISTORY_STORAGE_KEY);
    return migrated;
  } catch {
    return [];
  }
}

export function saveHistory(records: SavedAnalysisRecord[]): void {
  try {
    window.localStorage.setItem(
      HISTORY_STORAGE_KEY,
      JSON.stringify(records.slice(0, MAX_SAVED_RECORDS))
    );
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function clearLocalSessionCache(options?: { keepTheme?: boolean }): LocalSessionInfo {
  try {
    const currentPrefs = loadUserPreferences();
    window.localStorage.removeItem(HISTORY_STORAGE_KEY);
    window.localStorage.removeItem(LEGACY_HISTORY_STORAGE_KEY);
    window.sessionStorage.removeItem(SESSION_STORAGE_KEY);

    if (options?.keepTheme) {
      saveUserPreferences({
        ...DEFAULT_PREFS,
        theme: currentPrefs.theme,
      });
    } else {
      window.localStorage.removeItem(PREFS_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access errors gracefully
  }
  return getOrCreateLocalSession();
}
