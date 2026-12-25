import {useCallback, useEffect, useRef, useState} from 'react';

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
  addEventListener: (type: string, listener: () => void) => void;
}

export function useWakeLock() {
  const [supported] = useState(
    () => typeof navigator !== 'undefined' && 'wakeLock' in navigator,
  );
  const [active, setActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sentinelRef = useRef<WakeLockSentinelLike | null>(null);
  const desiredRef = useRef(false);

  const requestLock = useCallback(async () => {
    if (!supported) {
      setError('Tarayıcınız ekranı açık tutma özelliğini desteklemiyor.');
      return;
    }
    try {
      setError(null);
      const nav = navigator as unknown as {
        wakeLock: {request: (type: 'screen') => Promise<WakeLockSentinelLike>};
      };
      const sentinel = await nav.wakeLock.request('screen');
      sentinelRef.current = sentinel;
      setActive(true);
      sentinel.addEventListener('release', () => {
        setActive(false);
        sentinelRef.current = null;
      });
    } catch {
      setActive(false);
      setError('Ekran kilidi etkinleştirilemedi. Cihaz güç tasarrufunu kontrol edin.');
    }
  }, [supported]);

  const toggle = useCallback(async () => {
    if (active || desiredRef.current) {
      desiredRef.current = false;
      try {
        await sentinelRef.current?.release();
      } catch {
        // Ignore release error
      }
      sentinelRef.current = null;
      setActive(false);
      setError(null);
    } else {
      desiredRef.current = true;
      await requestLock();
    }
  }, [active, requestLock]);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && desiredRef.current && !sentinelRef.current) {
        void requestLock();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      void sentinelRef.current?.release().catch(() => {});
    };
  }, [requestLock]);

  return {supported, active, error, toggle};
}
