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
  trail: {lat: number; lng: number}[];
  hasFix: boolean;
  locationServiceOff: boolean;
  error: string | null;
}

interface AndroidLocationBridge {
  isNativeAndroid?: () => boolean;
  isLocationEnabled?: () => boolean;
  openLocationSettings?: () => void;
}

function getLocationBridge(): AndroidLocationBridge | null {
  if (typeof window === 'undefined') return null;
  const candidate = (window as unknown as {AndroidBridge?: AndroidLocationBridge}).AndroidBridge;
  return candidate && typeof candidate.isNativeAndroid === 'function' ? candidate : null;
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
    trail: [],
    hasFix: false,
    locationServiceOff: false,
    error: null,
  });

  const watchIdRef = useRef<number | null>(null);
  const demoTimerRef = useRef<number | null>(null);
  const clockTimerRef = useRef<number | null>(null);
  const lastCoordRef = useRef<{lat: number; lng: number} | null>(null);
  const demoTickRef = useRef(0);
  const manuallyStoppedRef = useRef(false);
  const stateRef = useRef(state);
  stateRef.current = state;

  const openLocationSettings = useCallback(() => {
    getLocationBridge()?.openLocationSettings?.();
  }, []);

  const stopAllInternal = useCallback((userInitiated: boolean) => {
    if (userInitiated) {
      manuallyStoppedRef.current = true;
    }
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
      hasFix: false,
      error: null,
    }));
  }, []);

  const stopAll = useCallback(() => {
    stopAllInternal(true);
  }, [stopAllInternal]);

  const resetTrip = useCallback(() => {
    lastCoordRef.current = null;
    setState((prev) => ({
      ...prev,
      maxSpeedKmh: prev.speedKmh,
      tripDistanceKm: 0,
      tripSeconds: 0,
      trail: [],
    }));
  }, []);

  const applyPosition = useCallback((pos: GeolocationPosition) => {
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

    setState((prev) => {
      const shouldAppend =
        deltaKm > 0 || prev.trail.length === 0;
      const nextTrail = shouldAppend
        ? [...prev.trail, {lat, lng}].slice(-60)
        : prev.trail;
      return {
        ...prev,
        mode: 'live',
        speedKmh,
        maxSpeedKmh: Math.max(prev.maxSpeedKmh, speedKmh),
        headingDeg:
          pos.coords.heading !== null && !Number.isNaN(pos.coords.heading)
            ? Math.round(pos.coords.heading)
            : prev.headingDeg,
        altitudeM: pos.coords.altitude !== null ? Math.round(pos.coords.altitude) : prev.altitudeM,
        accuracyM: Math.round(pos.coords.accuracy),
        tripDistanceKm: prev.tripDistanceKm + deltaKm,
        lat,
        lng,
        trail: nextTrail,
        hasFix: true,
        locationServiceOff: false,
        error: null,
      };
    });
  }, []);

  const startLive = useCallback(() => {
    manuallyStoppedRef.current = false;
    stopAllInternal(false);
    const bridge = getLocationBridge();
    if (bridge && typeof bridge.isLocationEnabled === 'function' && !bridge.isLocationEnabled()) {
      setState((prev) => ({
        ...prev,
        mode: 'idle',
        hasFix: false,
        locationServiceOff: true,
        error: 'Telefonunuzun Konum (GPS) anahtarı kapalı. Açmak için "Konumu Aç" düğmesine dokunun.',
      }));
      return;
    }

    if (!('geolocation' in navigator)) {
      setState((prev) => ({
        ...prev,
        mode: 'idle',
        hasFix: false,
        locationServiceOff: false,
        error: 'Bu cihazda GPS / Konum servisi kullanılamıyor.',
      }));
      return;
    }

    setState((prev) => ({
      ...prev,
      mode: 'live',
      hasFix: false,
      locationServiceOff: false,
      error: null,
    }));

    clockTimerRef.current = window.setInterval(() => {
      setState((prev) => ({...prev, tripSeconds: prev.tripSeconds + 1}));
    }, 1000);

    // Quick initial fix so user immediately sees real coordinates even indoors
    navigator.geolocation.getCurrentPosition(
      applyPosition,
      () => {
        // Ignore initial error; continuous watchPosition handles final status
      },
      {enableHighAccuracy: false, maximumAge: 15000, timeout: 6000},
    );

    watchIdRef.current = navigator.geolocation.watchPosition(
      applyPosition,
      (err) => {
        const currentBridge = getLocationBridge();
        const gpsOff =
          currentBridge && typeof currentBridge.isLocationEnabled === 'function'
            ? !currentBridge.isLocationEnabled()
            : false;
        const msg = gpsOff
          ? 'Telefonunuzun Konum (GPS) anahtarı kapalı. Açmak için "Konumu Aç" düğmesine dokunun.'
          : err.code === 1
            ? 'Konum izni reddedildi. Uygulama ayarlarından izin verip tekrar deneyin.'
            : err.code === 2
              ? 'GPS sinyali alınamıyor. Açık alana çıktığınızda tekrar deneyin.'
              : 'Uydu sinyali zaman aşımına uğradı. Tekrar deneyin.';
        stopAllInternal(false);
        setState((prev) => ({
          ...prev,
          mode: 'idle',
          hasFix: false,
          locationServiceOff: gpsOff,
          error: msg,
        }));
      },
      {enableHighAccuracy: true, maximumAge: 1000, timeout: 15000},
    );
  }, [applyPosition, stopAllInternal]);

  const startDemo = useCallback(() => {
    stopAllInternal(false);
    demoTickRef.current = 0;
    setState((prev) => ({
      ...prev,
      mode: 'demo',
      error: null,
      locationServiceOff: false,
      hasFix: false,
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
        tripDistanceKm: prev.tripDistanceKm + (speed / 3600) * 0.5,
      }));
    }, 500);
  }, [stopAllInternal]);

  useEffect(() => {
    const syncWithDeviceState = (detail?: {locationEnabled?: boolean; locationPermission?: boolean}) => {
      const bridge = getLocationBridge();
      const locEnabled =
        typeof detail?.locationEnabled === 'boolean'
          ? detail.locationEnabled
          : bridge && typeof bridge.isLocationEnabled === 'function'
            ? bridge.isLocationEnabled()
            : true;
      const cur = stateRef.current;

      if (locEnabled) {
        if (
          cur.locationServiceOff ||
          (cur.mode === 'idle' &&
            !manuallyStoppedRef.current &&
            (detail?.locationPermission === true || (bridge && cur.error !== null)))
        ) {
          startLive();
        }
      } else if (cur.mode === 'live') {
        stopAllInternal(false);
        setState((prev) => ({
          ...prev,
          mode: 'idle',
          hasFix: false,
          locationServiceOff: true,
          error: 'Telefonunuzun Konum (GPS) anahtarı kapalı. Açmak için "Konumu Aç" düğmesine dokunun.',
        }));
      }
    };

    const onSystemState = (ev: Event) => {
      const detail = (ev as CustomEvent<{locationEnabled?: boolean; locationPermission?: boolean}>).detail;
      syncWithDeviceState(detail);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncWithDeviceState();
      }
    };
    const onFocus = () => syncWithDeviceState();

    window.addEventListener('mokka-system-state-updated', onSystemState);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);

    return () => {
      window.removeEventListener('mokka-system-state-updated', onSystemState);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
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
  }, [startLive, stopAllInternal]);

  return {
    ...state,
    startLive,
    startDemo,
    stopAll,
    resetTrip,
    openLocationSettings,
  };
}
