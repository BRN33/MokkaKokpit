import {useCallback, useEffect, useRef, useState} from 'react';

export type GpsMode = 'idle' | 'live' | 'demo';

export interface GpsSnapshot {
  mode: GpsMode;
  speedKmh: number;
  maxSpeedKmh: number;
  headingDeg: number | null;
  altitudeM: number | null;
  accuracyM: number | null;
  tripDistanceKm: number;
  tripSeconds: number;
  lat: number | null;
  lng: number | null;
  error: string | null;
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function headingToTurkish(deg: number | null): string {
  if (deg === null || Number.isNaN(deg)) return '—';
  const dirs = ['K', 'KD', 'D', 'GD', 'G', 'GB', 'B', 'KB'];
  const idx = Math.round(((deg % 360) + 360) % 360 / 45) % 8;
  return dirs[idx];
}

export function useGpsTelemetry() {
  const [state, setState] = useState<GpsSnapshot>({
    mode: 'idle',
    speedKmh: 0,
    maxSpeedKmh: 0,
    headingDeg: null,
    altitudeM: null,
    accuracyM: null,
    tripDistanceKm: 0,
    tripSeconds: 0,
    lat: null,
    lng: null,
    error: null,
  });

  const watchIdRef = useRef<number | null>(null);
  const demoTimerRef = useRef<number | null>(null);
  const clockTimerRef = useRef<number | null>(null);
  const lastCoordRef = useRef<{lat: number; lng: number} | null>(null);
  const demoTickRef = useRef(0);

  const stopAll = useCallback(() => {
    if (watchIdRef.current !== null) {
      navigator.geolocation?.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (demoTimerRef.current !== null) {
      window.clearInterval(demoTimerRef.current);
      demoTimerRef.current = null;
    }
    if (clockTimerRef.current !== null) {
      window.clearInterval(clockTimerRef.current);
      clockTimerRef.current = null;
    }
    lastCoordRef.current = null;
    setState((prev) => ({
      ...prev,
      mode: 'idle',
      speedKmh: 0,
      error: null,
    }));
  }, []);

  const resetTrip = useCallback(() => {
    lastCoordRef.current = null;
    setState((prev) => ({
      ...prev,
      maxSpeedKmh: prev.speedKmh,
      tripDistanceKm: 0,
      tripSeconds: 0,
    }));
  }, []);

  const startLive = useCallback(() => {
    stopAll();
    if (!('geolocation' in navigator)) {
      setState((prev) => ({
        ...prev,
        mode: 'idle',
        error: 'Bu cihazda GPS / Konum servisi kullanılamıyor.',
      }));
      return;
    }

    setState((prev) => ({
      ...prev,
      mode: 'live',
      error: null,
    }));

    clockTimerRef.current = window.setInterval(() => {
      setState((prev) => ({...prev, tripSeconds: prev.tripSeconds + 1}));
    }, 1000);

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const speedMs = pos.coords.speed;
        const speedKmh = speedMs !== null && speedMs > 0 ? Math.round(speedMs * 3.6) : 0;
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        let deltaKm = 0;
        if (lastCoordRef.current) {
          const d = haversineKm(lastCoordRef.current.lat, lastCoordRef.current.lng, lat, lng);
          // Filter GPS jitter below 8 meters or above unrealistic jumps
          if (d >= 0.008 && d < 2) {
            deltaKm = d;
            lastCoordRef.current = {lat, lng};
          }
        } else {
          lastCoordRef.current = {lat, lng};
        }

        setState((prev) => ({
          ...prev,
          mode: 'live',
          speedKmh,
          maxSpeedKmh: Math.max(prev.maxSpeedKmh, speedKmh),
          headingDeg: pos.coords.heading !== null && !Number.isNaN(pos.coords.heading) ? Math.round(pos.coords.heading) : prev.headingDeg,
          altitudeM: pos.coords.altitude !== null ? Math.round(pos.coords.altitude) : prev.altitudeM,
          accuracyM: Math.round(pos.coords.accuracy),
          tripDistanceKm: prev.tripDistanceKm + deltaKm,
          lat,
          lng,
          error: null,
        }));
      },
      (err) => {
        const msg =
          err.code === 1
            ? 'Konum izni reddedildi. Tarayıcı ayarlarından izin verip tekrar deneyin.'
            : err.code === 2
              ? 'GPS sinyali alınamıyor. Açık alana çıktığınızda tekrar deneyin.'
              : 'Konum isteği zaman aşımına uğradı.';
        stopAll();
        setState((prev) => ({...prev, mode: 'idle', error: msg}));
      },
      {enableHighAccuracy: true, maximumAge: 1000, timeout: 12000},
    );
  }, [stopAll]);

  const startDemo = useCallback(() => {
    stopAll();
    demoTickRef.current = 0;
    setState((prev) => ({
      ...prev,
      mode: 'demo',
      error: null,
      headingDeg: 42,
      altitudeM: 118,
      accuracyM: 6,
    }));

    clockTimerRef.current = window.setInterval(() => {
      setState((prev) => ({...prev, tripSeconds: prev.tripSeconds + 1}));
    }, 1000);

    demoTimerRef.current = window.setInterval(() => {
      demoTickRef.current += 0.35;
      const t = demoTickRef.current;
      const speed = Math.max(0, Math.round(62 + Math.sin(t) * 38 + Math.cos(t * 0.43) * 18));
      const heading = Math.round(((42 + Math.sin(t * 0.25) * 65) + 360) % 360);
      setState((prev) => ({
        ...prev,
        speedKmh: speed,
        maxSpeedKmh: Math.max(prev.maxSpeedKmh, speed),
        headingDeg: heading,
        tripDistanceKm: prev.tripDistanceKm + speed / 3600 * 0.5,
      }));
    }, 500);
  }, [stopAll]);

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation?.clearWatch(watchIdRef.current);
      }
      if (demoTimerRef.current !== null) {
        window.clearInterval(demoTimerRef.current);
      }
      if (clockTimerRef.current !== null) {
        window.clearInterval(clockTimerRef.current);
      }
    };
  }, []);

  return {
    ...state,
    startLive,
    startDemo,
    stopAll,
    resetTrip,
  };
}
