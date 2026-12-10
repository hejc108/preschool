'use client';

import React, { createContext, useContext, useState, useEffect } from 'react';
import vi from '@/locales/vi.json';
import en from '@/locales/en.json';

type Language = 'vi' | 'en';
type TranslationParams = Record<string, string | number | null | undefined>;

interface LanguageContextType {
  language: Language;
  setLanguage: (lang: Language) => void;
  t: (
    keyPath: string,
    fallbackOrParams?: string | TranslationParams,
    fallback?: string
  ) => string;
}

const dictionaries: Record<Language, any> = { vi, en };

const LanguageContext = createContext<LanguageContextType>({
  language: 'vi',
  setLanguage: () => {},
  t: (keyPath: string) => keyPath,
});

function interpolateParams(template: string, params?: TranslationParams): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, key) => {
    const val = params[key];
    return val !== undefined && val !== null ? String(val) : match;
  });
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguageState] = useState<Language>('vi');

  useEffect(() => {
    const saved = localStorage.getItem('preschool_lang') as Language;
    if (saved === 'vi' || saved === 'en') {
      setLanguageState(saved);
    }
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = language;
    }
  }, [language]);

  const setLanguage = (lang: Language) => {
    setLanguageState(lang);
    if (typeof window !== 'undefined') {
      localStorage.setItem('preschool_lang', lang);
    }
  };

  const t = (
    keyPath: string,
    fallbackOrParams?: string | TranslationParams,
    fallbackArg?: string
  ): string => {
    const params =
      fallbackOrParams && typeof fallbackOrParams === 'object'
        ? fallbackOrParams
        : undefined;
    const fallback =
      typeof fallbackOrParams === 'string' ? fallbackOrParams : fallbackArg;

    const keys = keyPath.split('.');
    let current = dictionaries[language];
    for (const key of keys) {
      if (current && current[key] !== undefined) {
        current = current[key];
      } else {
        const resolvedFallback = fallback ?? keyPath;
        return interpolateParams(resolvedFallback, params);
      }
    }
    const rawValue = typeof current === 'string' ? current : fallback ?? keyPath;
    return interpolateParams(rawValue, params);
  };

  return (
    <LanguageContext.Provider value={{ language, setLanguage, t }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  return useContext(LanguageContext);
}
