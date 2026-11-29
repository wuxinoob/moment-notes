import { ref } from 'vue';

export type LocaleTag = 'zh-CN' | 'en-US';

export const currentLocale = ref<LocaleTag>('zh-CN');

export function resolveLocaleTag(snapshot: any): LocaleTag {
  const raw = String(snapshot?.resolvedLocale || snapshot?.locale || 'zh-CN').toLowerCase();
  return raw.startsWith('en') ? 'en-US' : 'zh-CN';
}

export async function bindToolkitI18n(sdk: any): Promise<() => void> {
  let off: (() => void) | null = null;
  if (sdk?.i18n?.onChange) {
    off = sdk.i18n.onChange((snapshot: any) => {
      const next = resolveLocaleTag(snapshot);
      if (next !== currentLocale.value) {
        currentLocale.value = next;
      }
    });
  }
  if (sdk?.i18n?.get) {
    try {
      const snap = await sdk.i18n.get();
      currentLocale.value = resolveLocaleTag(snap);
    } catch (_) {
      // ignore i18n fetch fallback
    }
  }
  return () => {
    try {
      off?.();
    } catch (_) {
      // ignore unsubscribe errors
    }
  };
}

export function tNote(zh: string, en: string): string {
  return currentLocale.value === 'en-US' ? en : zh;
}
