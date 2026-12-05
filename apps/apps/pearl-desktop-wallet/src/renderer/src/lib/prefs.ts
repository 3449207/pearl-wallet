/** Small, non-secret UI preferences persisted in localStorage. */

export type Language = 'en' | 'zh';
export type FeeLevel = 'fast' | 'medium' | 'slow';

export interface UiPrefs {
  language: Language;
  feeLevel: FeeLevel;
}

const KEY = 'pearl.prefs.v1';

export const DEFAULT_PREFS: UiPrefs = {
  language: typeof navigator !== 'undefined' && /^zh/i.test(navigator.language) ? 'zh' : 'en',
  feeLevel: 'fast',
};

export function readPrefs(): UiPrefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<UiPrefs>;
    return {
      language: parsed.language === 'zh' ? 'zh' : parsed.language === 'en' ? 'en' : DEFAULT_PREFS.language,
      feeLevel:
        parsed.feeLevel === 'fast' || parsed.feeLevel === 'medium' || parsed.feeLevel === 'slow'
          ? parsed.feeLevel
          : DEFAULT_PREFS.feeLevel,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function writePrefs(next: Partial<UiPrefs>): UiPrefs {
  const merged = { ...readPrefs(), ...next };
  try {
    localStorage.setItem(KEY, JSON.stringify(merged));
  } catch {
    // ignore storage failures (private mode etc.)
  }
  return merged;
}
