import React, { createContext, useContext, useEffect, useState } from 'react';
import { ptBR, type Translations } from './pt-BR';
import { enUS } from './en-US';

export type Language = 'pt-BR' | 'en-US';

const dictionaries: Record<Language, Translations> = {
  'pt-BR': ptBR,
  'en-US': enUS,
};

interface I18nContextValue {
  language: Language;
  setLanguage: (lang: Language) => void;
  t: Translations;
}

const I18nContext = createContext<I18nContextValue>({
  language: 'pt-BR',
  setLanguage: () => undefined,
  t: ptBR,
});

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguageState] = useState<Language>(() => {
    const saved = localStorage.getItem('cb_language');
    return saved === 'en-US' ? 'en-US' : 'pt-BR';
  });

  const setLanguage = (lang: Language) => {
    setLanguageState(lang);
    localStorage.setItem('cb_language', lang);
    document.documentElement.lang = lang;
  };

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  return (
    <I18nContext.Provider value={{ language, setLanguage, t: dictionaries[language] }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n() {
  return useContext(I18nContext);
}
