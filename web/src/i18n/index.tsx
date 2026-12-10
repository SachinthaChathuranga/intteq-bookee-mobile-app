import { createContext, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { en } from './en';
import type { TranslationKey } from './en';
import { si } from './si';
import { ta } from './ta';

export type Language = 'en' | 'si' | 'ta';
export type Translate = (key: TranslationKey, values?: Record<string, string | number>) => string;
const dictionaries = { en, si, ta };
const Locale = createContext<{ language: Language; setLanguage: (language: Language) => void; t: Translate } | null>(null);

export function Locales({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<Language>(() => {
    const saved = localStorage.getItem('bookee-language');
    const preferred = saved || navigator.language.split('-')[0];
    return preferred === 'si' || preferred === 'ta' ? preferred : 'en';
  });
  useEffect(() => {
    document.documentElement.lang = language;
    localStorage.setItem('bookee-language', language);
  }, [language]);
  const t: Translate = (key, values) => dictionaries[language][key].replace(/\{(\w+)\}/g, (_, name: string) => String(values?.[name] ?? ''));
  return <Locale.Provider value={{ language, t, setLanguage }}>{children}</Locale.Provider>;
}

export function useLocale() {
  const context = useContext(Locale);
  if (!context) throw new Error('Locale provider is required');
  return context;
}
