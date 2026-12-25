import React from 'react';
import { translateUiText, useAppLanguage } from '../lib/i18n';

export function LocalizedText({ children }: { children: React.ReactNode }) {
  const language = useAppLanguage();
  if (typeof children !== 'string') return <>{children}</>;
  const leading = children.match(/^\s*/)?.[0] ?? '';
  const trailing = children.match(/\s*$/)?.[0] ?? '';
  const core = children.slice(leading.length, children.length - trailing.length);
  return <>{leading}{translateUiText(core, language)}{trailing}</>;
}
