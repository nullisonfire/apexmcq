import { useEffect, useRef, useState } from 'react';

interface NavigatorWithDeviceHints extends Navigator {
  deviceMemory?: number;
  connection?: {
    saveData?: boolean;
    effectiveType?: string;
  };
}

/**
 * Applies saved theme preference synchronously before first React paint to avoid FOUC.
 */
export function initThemeEarly(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  try {
    const saved = window.localStorage.getItem('apexmcq_theme');
    const prefersDark =
      !saved &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches;
    const isDark = saved === 'dark' || prefersDark;
    document.documentElement.classList.toggle('dark', isDark);
  } catch {
    // Ignore storage access errors in restricted sandboxes
  }
}

/**
 * Detects prefers-reduced-motion and low-end / data-saver mobile hardware hints
 * and marks `data-motion="reduced"` on `<html>` so CSS animations automatically
 * degrade to crisp, zero-jank instant transitions.
 */
export function detectReducedMotionPreference(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return true;
    }
    const nav = navigator as NavigatorWithDeviceHints;
    if (nav.connection?.saveData) return true;
    if (typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 2) return true;
    if (typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency <= 2) return true;
  } catch {
    return false;
  }
  return false;
}

export function initMotionProfile(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const apply = () => {
    const reduced = detectReducedMotionPreference();
    document.documentElement.setAttribute('data-motion', reduced ? 'reduced' : 'full');
  };
  apply();
  if (typeof window.matchMedia === 'function') {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', apply);
    }
  }
}

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => detectReducedMotionPreference());

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(detectReducedMotionPreference());
    update();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', update);
      return () => mq.removeEventListener('change', update);
    }
    return undefined;
  }, []);

  return reduced;
}

/**
 * Lightweight IntersectionObserver hook for subtle entrance reveals on landing sections.
 * Fires once and cleans up immediately to keep scroll performance at 60fps.
 */
export function useInViewReveal<T extends HTMLElement = HTMLDivElement>(threshold = 0.08) {
  const ref = useRef<T | null>(null);
  const reduced = useReducedMotion();
  const [visible, setVisible] = useState<boolean>(() => reduced);

  useEffect(() => {
    if (reduced || visible) {
      setVisible(true);
      return;
    }
    const node = ref.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold, rootMargin: '0px 0px -24px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [reduced, visible, threshold]);

  return { ref, visible };
}

/**
 * Reactive online/offline status hook for resilient exam & study UX on unstable mobile connections.
 */
export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return online;
}
