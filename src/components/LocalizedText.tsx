import React from 'react';
import { translateUiText, useAppLanguage } from '../lib/i18n';

export function LocalizedText({ children }: { children: React.ReactNode }) {
  const language = useAppLanguage();
  if (typeof children !== 'string') return <>{children}</>;
  return <>{translateUiText(children, language)}</>;
}
