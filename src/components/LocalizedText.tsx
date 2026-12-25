import React, { useEffect } from 'react';
import { translateUiText, useAppLanguage } from '../lib/i18n';

export function LocalizedText({ children }: { children: React.ReactNode }) {
  const language = useAppLanguage();
  if (typeof children !== 'string') return <>{children}</>;
  const leading = children.match(/^\s*/)?.[0] ?? '';
  const trailing = children.match(/\s*$/)?.[0] ?? '';
  const core = children.slice(leading.length, children.length - trailing.length);
  return <>{leading}{translateUiText(core, language)}{trailing}</>;
}

export function LocalizedDomAttributes() {
  const language = useAppLanguage();
  useEffect(() => {
    const attributes = ['placeholder', 'title', 'aria-label', 'aria-description', 'alt'];
    const translateElement = (element: Element) => {
      for (const attribute of attributes) {
        const current = element.getAttribute(attribute);
        if (current === null || current === '') continue;
        const key = `data-i18n-original-${attribute}`;
        let original = element.getAttribute(key);
        if (original === null) {
          original = current;
          element.setAttribute(key, original);
        } else {
          const knownEnglish = translateUiText(original, 'en');
          const knownBangla = translateUiText(original, 'bn');
          if (current !== knownEnglish && current !== knownBangla) {
            original = current;
            element.setAttribute(key, original);
          }
        }
        const next = translateUiText(original, language);
        if (current !== next) element.setAttribute(attribute, next);
      }
    };
    const scan = (node: Node) => {
      if (node instanceof Element) {
        translateElement(node);
        node.querySelectorAll('*').forEach(translateElement);
      }
    };
    scan(document.documentElement);
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === 'attributes' && record.target instanceof Element) translateElement(record.target);
        record.addedNodes.forEach(scan);
      }
    });
    observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: attributes,
    });
    return () => observer.disconnect();
  }, [language]);
  return null;
}
