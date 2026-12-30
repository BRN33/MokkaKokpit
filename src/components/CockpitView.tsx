import {
  ArrowRight,
  BatteryCharging,
  Camera,
  Car,
  LocateFixed,
  MapPin,
  Music2,
  Navigation,
  Phone,
  Play,
  RotateCcw,
  Square,
  Sun,
  Trash2,
} from 'lucide-react';
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {MOKKA_IMAGES} from '../data/defaults';
import {DeviceTelemetry} from '../hooks/useDeviceTelemetry';
import {GpsSnapshot, headingToTurkish} from '../hooks/useGpsTelemetry';
import {FuelLog, MaintenanceItem, ParkedSpot, TabId, VehicleProfile} from '../types';
import {SpeedArcGauge} from './SpeedArcGauge';

interface CockpitViewProps {
  profile: VehicleProfile;
  parkedSpot: ParkedSpot | null;
  fuelLogs: FuelLog[];
  maintenance: MaintenanceItem[];
  deviceTelemetry: DeviceTelemetry;
  gps: GpsSnapshot & {
    startLive: () => void;
    startDemo: () => void;
    stopAll: () => void;
    resetTrip: () => void;
    openLocationSettings: () => void;
  };
  wakeLock: {
    supported: boolean;
    active: boolean;
    error: string | null;
    toggle: () => Promise<void>;
  };
  onSaveParkedSpot: (note: string) => void;
  onClearParkedSpot: () => void;
  onChangeHeroImage: (dataUrl: string | undefined) => void;
  onNavigate: (tab: TabId) => void;
}

function formatDuration(totalSeconds: number) {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function computeAvgConsumption(logs: FuelLog[]) {
  if (logs.length < 2) return null;
  const sorted = [...logs].sort((a, b) => a.odometerKm - b.odometerKm);
  const dist = sorted[sorted.length - 1].odometerKm - sorted[0].odometerKm;
  if (dist <= 0) return null;
  const consumed = sorted.slice(1).reduce((sum, item) => sum + item.amount, 0);
  return (consumed / dist) * 100;
}

export const CockpitView: React.FC<CockpitViewProps> = ({
  profile,
  parkedSpot,
  fuelLogs,
  maintenance,
  deviceTelemetry,
  gps,
  wakeLock,
  onSaveParkedSpot,
  onClearParkedSpot,
  onChangeHeroImage,
  onNavigate,
}) => {
  const [clock, setClock] = useState(() => new Date());
  const [parkNote, setParkNote] = useState('');
  const [showParkForm, setShowParkForm] = useState(false);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [panelImgFailed, setPanelImgFailed] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoMsg, setPhotoMsg] = useState<{type: 'ok' | 'err'; text: string} | null>(null);
  const heroFileInputRef = useRef<HTMLInputElement | null>(null);
  const autoGpsTriedRef = useRef(false);

  const heroImageSrc =
    profile.customHeroImage && profile.customHeroImage.startsWith('data:image/jpeg;base64,')
      ? profile.customHeroImage
      : MOKKA_IMAGES.heroStudio;

  useEffect(() => {
    setHeroImgFailed(false);
  }, [heroImageSrc]);

  const handleHeroFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const allowedTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
    if (!allowedTypes.has(file.type)) {
      setPhotoMsg({type: 'err', text: 'Lütfen yalnızca JPG, PNG veya WebP fotoğraf seçin.'});
      window.setTimeout(() => setPhotoMsg(null), 4000);
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setPhotoMsg({type: 'err', text: 'Fotoğraf boyutu çok büyük (en fazla 15 MB).'});
      window.setTimeout(() => setPhotoMsg(null), 4000);
      return;
    }

    setPhotoBusy(true);
    setPhotoMsg(null);
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('DECODE_FAIL'));
        el.src = objectUrl;
      });

      const compress = (maxSide: number, quality: number): string => {
        const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
        const h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('NO_CANVAS');
        ctx.drawImage(img, 0, 0, w, h);
        return canvas.toDataURL('image/jpeg', quality);
      };

      let dataUrl = compress(1280, 0.82);
      if (dataUrl.length > 600_000) {
        dataUrl = compress(960, 0.68);
      }
      if (!dataUrl.startsWith('data:image/jpeg;base64,') || dataUrl.length > 750_000) {
        throw new Error('TOO_LARGE');
      }

      onChangeHeroImage(dataUrl);
      setHeroImgFailed(false);
      setPhotoMsg({type: 'ok', text: 'Fotoğrafınız bu cihaza kaydedildi.'});
    } catch {
      setPhotoMsg({type: 'err', text: 'Fotoğraf işlenemedi. Farklı bir görsel deneyin.'});
    } finally {
      URL.revokeObjectURL(objectUrl);
      setPhotoBusy(false);
      window.setTimeout(() => setPhotoMsg(null), 3500);
    }
  };

  useEffect(() => {
    const t = window.setInterval(() => setClock(new Date()), 1000);
    return () => window.clearInterval(t);
  }, []);

  // Automatically start live GPS when cockpit opens (if already granted)
  // AND immediately start once user taps "Allow" on Android's startup dialog
  useEffect(() => {
    const onLocationPermUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<{granted?: boolean}>).detail;
      if (detail?.granted) {
        gps.startLive();
      }
    };
    window.addEventListener('mokka-location-permission-updated', onLocationPermUpdated);

    if (!autoGpsTriedRef.current && gps.mode === 'idle') {
      autoGpsTriedRef.current = true;
      const bridge = (
        window as unknown as {
          AndroidBridge?: {isNativeAndroid?: () => boolean; isLocationEnabled?: () => boolean};
        }
      ).AndroidBridge;
      if (bridge?.isNativeAndroid?.()) {
        gps.startLive();
      } else if ('permissions' in navigator && typeof navigator.permissions.query === 'function') {
        navigator.permissions
          .query({name: 'geolocation'})
          .then((res) => {
            if (res.state === 'granted') {
              gps.startLive();
            }
          })
          .catch(() => {});
      }
    }

    return () => {
      window.removeEventListener('mokka-location-permission-updated', onLocationPermUpdated);
    };
  }, [gps]);

  const avgConsumption = useMemo(() => computeAvgConsumption(fuelLogs), [fuelLogs]);
  const unitLabel = profile.powertrain === 'elektrik' ? 'kWh/100 km' : 'L/100 km';

  const nextMaintenance = useMemo(() => {
    const active = maintenance.filter((m) => !m.completed);
    if (active.length === 0) return null;
    const withKm = active
      .filter((m) => m.intervalKm && typeof m.lastDoneKm === 'number')
      .map((m) => ({
        item: m,
        remainingKm: (m.lastDoneKm ?? 0) + (m.intervalKm ?? 0) - profile.odometerKm,
      }))
      .sort((a, b) => a.remainingKm - b.remainingKm);
    if (withKm.length > 0) {
      return {
        title: withKm[0].item.title,
        meta: `${withKm[0].remainingKm.toLocaleString('tr-TR')} km kaldı`,
        overdue: withKm[0].remainingKm < 0,
      };
    }
    const withDate = active
      .filter((m) => m.dueDate)
      .sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''));
    if (withDate.length > 0) {
      const days = Math.ceil((new Date(withDate[0].dueDate!).getTime() - Date.now()) / 86400000);
      return {
        title: withDate[0].title,
        meta: days >= 0 ? `${days} gün kaldı` : `${Math.abs(days)} gün geçti`,
        overdue: days < 0,
      };
    }
    return {title: active[0].title, meta: 'Planlandı', overdue: false};
  }, [maintenance, profile.odometerKm]);

  const timeStr = clock.toLocaleTimeString('tr-TR', {hour: '2-digit', minute: '2-digit'});
  const dateStr = clock.toLocaleDateString('tr-TR', {weekday: 'long', day: 'numeric', month: 'long'});

  const parkedDirectionsUrl =
    parkedSpot?.lat !== null && parkedSpot?.lng !== null && parkedSpot
      ? `https://www.google.com/maps/dir/?api=1&destination=${parkedSpot.lat},${parkedSpot.lng}&travelmode=walking`
      : null;

  const quickActions = [
    {label: 'Google Haritalar', sub: 'Navigasyonu başlat', href: 'https://www.google.com/maps', icon: Navigation, external: true},
    {label: 'Waze', sub: 'Trafik ve rota', href: 'https://waze.com/ul', icon: MapPin, external: true},
    {label: 'Spotify', sub: 'Müzik ve podcast', href: 'https://open.spotify.com', icon: Music2, external: true},
    {label: 'YouTube Music', sub: 'Çalma listeleri', href: 'https://music.youtube.com', icon: Play, external: true},
    {label: 'Opel Yol Yardım', sub: '444 67 35 · 7/24', href: 'tel:4446735', icon: Phone, external: false},
    {label: 'Acil Çağrı', sub: '112 tek numara', href: 'tel:112', icon: Car, external: false},
  ];

  return (
    <div className="space-y-4">
      {/* Primary Pure Panel Dual-Screen Split — tuned for 7-inch landscape & desktop */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-12 items-stretch">
        {/* Left Display: Speedometer & Live Telemetry */}
        <div className="md:col-span-7 flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#121419] p-4 sm:p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2.5 border-b border-white/[0.06] pb-3">
            <div>
              <h1 className="font-display text-lg sm:text-2xl font-semibold tracking-tight text-white">
                Pure Panel Sürüş Ekranı
              </h1>
              <p className="mt-0.5 text-xs sm:text-sm text-[#9CA3AF] capitalize">
                {dateStr}
                <span className="mx-2 text-white/25" aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-[#E5E7EB]">{timeStr}</span>
                {deviceTelemetry.batteryPct !== null && (
                  <>
                    <span className="mx-2 text-white/25" aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-[#E5E7EB]">
                      Pil %{deviceTelemetry.batteryPct}
                      {deviceTelemetry.isCharging ? ' (Şarjda)' : ''}
                    </span>
                  </>
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void wakeLock.toggle()}
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                wakeLock.active
                  ? 'border-[#E11D2E]/60 bg-[#E11D2E]/15 text-[#FF6B78]'
                  : 'border-white/10 bg-white/[0.03] text-[#D1D5DB] hover:bg-white/[0.08]'
              }`}
              aria-pressed={wakeLock.active}
            >
              <Sun className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{wakeLock.active ? 'Ekran Açık' : 'Ekranı Açık Tut'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 items-center gap-4 py-2">
            <div className="sm:col-span-7 flex justify-center">
              <SpeedArcGauge
                speedKmh={gps.speedKmh}
                speedLimitKmh={profile.speedLimitAlertKmh}
                mode={gps.mode}
                compact
              />
            </div>

            <div className="sm:col-span-5 grid grid-cols-2 sm:grid-cols-1 gap-3.5">
              <div className="border-b border-white/[0.06] pb-2.5">
                <span className="text-xs text-[#9CA3AF]">Sefer Mesafesi</span>
                <p className="mt-0.5 font-mono text-2xl font-semibold tabular-nums text-white">
                  {gps.tripDistanceKm.toFixed(2)} <span className="text-xs font-normal text-[#9CA3AF]">km</span>
                </p>
              </div>
              <div className="border-b border-white/[0.06] pb-2.5">
                <span className="text-xs text-[#9CA3AF]">Sürüş Süresi</span>
                <p className="mt-0.5 font-mono text-2xl font-semibold tabular-nums text-white">
                  {formatDuration(gps.tripSeconds)}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3 pt-0.5 col-span-2 sm:col-span-1">
                <div>
                  <span className="text-xs text-[#9CA3AF]">Maksimum</span>
                  <p className="mt-0.5 font-mono text-lg font-medium tabular-nums text-[#E5E7EB]">
                    {gps.maxSpeedKmh} <span className="text-[11px] text-[#9CA3AF]">km/sa</span>
                  </p>
                </div>
                <div>
                  <span className="text-xs text-[#9CA3AF]">Pusula</span>
                  <p className="mt-0.5 font-mono text-lg font-medium tabular-nums text-[#E5E7EB]">
                    {headingToTurkish(gps.headingDeg)}
                    {gps.headingDeg !== null ? ` ${gps.headingDeg}°` : ''}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 col-span-2 sm:col-span-1 border-t border-white/[0.06] pt-2.5">
                <div>
                  <span className="text-xs text-[#9CA3AF]">Rakım</span>
                  <p className="mt-0.5 font-mono text-sm font-medium tabular-nums text-[#D1D5DB]">
                    {gps.altitudeM !== null ? `${gps.altitudeM} m` : '—'}
                  </p>
                </div>
                <div>
                  <span className="text-xs text-[#9CA3AF]">GPS Hassasiyet</span>
                  <p className="mt-0.5 font-mono text-sm font-medium tabular-nums text-[#D1D5DB]">
                    {gps.accuracyM !== null ? `±${gps.accuracyM} m` : '—'}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {gps.mode === 'live' && (
            <p className="mb-2.5 text-xs text-[#9CA3AF]">
              {gps.hasFix && gps.lat !== null && gps.lng !== null ? (
                <span className="text-[#22C55E]">
                  Canlı konum alınıyor ·{' '}
                  <span className="font-mono tabular-nums text-[#E5E7EB]">
                    {gps.lat.toFixed(4)}, {gps.lng.toFixed(4)}
                  </span>
                </span>
              ) : (
                <span>Uydu sinyali aranıyor... İlk konum alındığında hız ve yön canlı güncellenir.</span>
              )}
            </p>
          )}

          {(gps.error || wakeLock.error) && (
            <div role="alert" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E11D2E]/40 bg-[#E11D2E]/10 px-4 py-2 text-xs text-[#FCA5A5]">
              <span>{gps.error ?? wakeLock.error}</span>
              {gps.locationServiceOff && (
                <button
                  type="button"
                  onClick={gps.openLocationSettings}
                  className="inline-flex min-h-[34px] items-center rounded-lg bg-[#E11D2E] px-3 py-1 text-xs font-semibold text-white hover:bg-[#F43F4E] cursor-pointer whitespace-nowrap"
                >
                  Konumu Aç
                </button>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5 border-t border-white/[0.06] pt-3.5">
            {gps.mode === 'live' ? (
              <button
                type="button"
                onClick={gps.stopAll}
                className="inline-flex min-h-[46px] flex-1 sm:flex-none items-center justify-center gap-2 rounded-xl bg-white/10 px-5 py-2.5 text-sm font-semibold text-white hover:bg-white/15 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Square className="h-4 w-4 shrink-0 text-[#E11D2E]" aria-hidden="true" />
                <span>GPS Durdur</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={gps.startLive}
                className="inline-flex min-h-[46px] flex-1 sm:flex-none items-center justify-center gap-2 rounded-xl bg-[#E11D2E] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#F43F4E] transition-colors whitespace-nowrap cursor-pointer"
              >
                <LocateFixed className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>GPS Başlat</span>
              </button>
            )}

            <button
              type="button"
              onClick={gps.mode === 'demo' ? gps.stopAll : gps.startDemo}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.04] px-4 py-2.5 text-sm font-medium text-[#F4F5F7] hover:bg-white/[0.09] transition-colors whitespace-nowrap cursor-pointer"
            >
              <span>{gps.mode === 'demo' ? 'Önizlemeyi Durdur' : 'Önizleme'}</span>
            </button>

            <button
              type="button"
              onClick={gps.resetTrip}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-white/10 px-4 py-2.5 text-sm font-medium text-[#9CA3AF] hover:text-white hover:bg-white/[0.05] transition-colors whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Sıfırla</span>
            </button>
          </div>
        </div>

        {/* Right Display: Custom or Black & Red GS 2024 Opel Mokka Hero Card */}
        <div className="car-hero-card md:col-span-5 relative overflow-hidden rounded-2xl border border-white/[0.08] bg-[#121419] flex flex-col justify-end">
          {!heroImgFailed ? (
            <img
              src={heroImageSrc}
              alt={
                profile.customHeroImage
                  ? 'Kullanıcının seçtiği araç fotoğrafı'
                  : '2024 Opel Mokka GS siyah ve kırmızı çıtalı stüdyo görünümü'
              }
              referrerPolicy="no-referrer"
              onError={() => setHeroImgFailed(true)}
              className="absolute inset-0 h-full w-full object-cover object-center"
            />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-[#1A1D24] to-[#090A0D]">
              <Car className="h-20 w-20 text-[#E11D2E]/40" aria-hidden="true" />
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#090A0D] via-[#090A0D]/55 to-transparent" />

          {/* Top-right compact photo picker controls (kept off-center so car stays clear) */}
          <div
            data-no-swipe
            className="absolute top-3 right-3 z-10 flex items-center gap-2"
          >
            {profile.customHeroImage && (
              <button
                type="button"
                onClick={() => {
                  onChangeHeroImage(undefined);
                  setPhotoMsg({type: 'ok', text: 'Varsayılan Mokka görseline dönüldü.'});
                  window.setTimeout(() => setPhotoMsg(null), 3000);
                }}
                aria-label="Varsayılan fotoğrafa dön"
                title="Varsayılan fotoğrafa dön"
                className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-white/15 bg-[#090A0D]/75 text-[#E5E7EB] backdrop-blur-md hover:border-[#E11D2E]/60 hover:text-white transition-colors cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={() => heroFileInputRef.current?.click()}
              disabled={photoBusy}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/15 bg-[#090A0D]/75 px-3 py-2 text-xs font-medium text-white backdrop-blur-md hover:border-[#E11D2E] hover:bg-[#E11D2E] disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{photoBusy ? 'Kaydediliyor...' : 'Fotoğraf Değiştir'}</span>
            </button>
            <input
              ref={heroFileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => void handleHeroFileSelect(e)}
              className="hidden"
            />
          </div>

          {photoMsg && (
            <p
              role="status"
              className={`absolute top-15 right-3 left-3 z-10 rounded-xl border px-3 py-2 text-xs backdrop-blur-md ${
                photoMsg.type === 'ok'
                  ? 'border-[#22C55E]/40 bg-[#090A0D]/85 text-[#86EFAC]'
                  : 'border-[#E11D2E]/50 bg-[#090A0D]/90 text-[#FCA5A5]'
              }`}
            >
              {photoMsg.text}
            </p>
          )}

          <div className="relative p-5 sm:p-6">
            <p className="text-xs font-medium text-[#FF6B78]">
              {profile.plate}
              <span className="mx-2 text-white/30" aria-hidden="true">·</span>
              <span className="text-[#E5E7EB]">{profile.powertrain === 'elektrik' ? 'Elektrik' : 'Benzin'}</span>
            </p>
            <h2 className="mt-1 font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white">
              {profile.model}
            </h2>
            <p className="mt-0.5 text-sm text-[#D1D5DB]">
              {profile.trim}
              <span className="mx-2 text-white/30" aria-hidden="true">·</span>
              <span>{profile.color}</span>
            </p>

            <div className="mt-4 flex flex-wrap items-end justify-between gap-4 border-t border-white/15 pt-3.5">
              <div>
                <span className="text-xs text-[#9CA3AF]">Güncel Kilometre</span>
                <p className="mt-0.5 font-mono text-2xl font-semibold tabular-nums text-white">
                  {profile.odometerKm.toLocaleString('tr-TR')} <span className="text-xs font-normal text-[#9CA3AF]">km</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('bakim')}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-white/10 px-4 py-2 text-sm font-medium text-white backdrop-blur-sm hover:bg-white/20 transition-colors whitespace-nowrap cursor-pointer"
              >
                <span>Araç Profili</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 4-Column Vehicle Status & Parking Strip */}
      <section className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
        {/* Park Spot */}
        <div className="flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#121419] p-4">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#9CA3AF]">Park Konumu</span>
              {parkedSpot && (
                <button
                  type="button"
                  onClick={onClearParkedSpot}
                  aria-label="Park kaydını sil"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#9CA3AF] hover:bg-white/5 hover:text-[#FCA5A5] cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
            {parkedSpot ? (
              <>
                <p className="mt-2 font-display text-lg font-semibold text-white">
                  {parkedSpot.note || 'GPS Konumu Kaydedildi'}
                </p>
                <p className="mt-1 font-mono text-xs tabular-nums text-[#9CA3AF]">
                  {new Date(parkedSpot.savedAt).toLocaleString('tr-TR', {
                    day: '2-digit',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </p>
              </>
            ) : (
              <p className="mt-2 text-sm text-[#D1D5DB]">
                Aracınızı park ettiğiniz yeri tek dokunuşla kaydedin.
              </p>
            )}
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            {showParkForm ? (
              <form
                className="w-full space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  onSaveParkedSpot(parkNote.trim());
                  setParkNote('');
                  setShowParkForm(false);
                }}
              >
                <input
                  type="text"
                  value={parkNote}
                  onChange={(e) => setParkNote(e.target.value)}
                  placeholder="Örn: B1 Katı, A-14"
                  className="w-full min-h-[40px] rounded-lg border border-white/15 bg-[#090A0D] px-3 py-2 text-xs text-white placeholder:text-[#6B7280] focus:border-[#E11D2E] focus:outline-none"
                />
                <div className="flex gap-2">
                  <button
                    type="submit"
                    className="flex-1 min-h-[40px] rounded-lg bg-[#E11D2E] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                  >
                    Kaydet
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowParkForm(false)}
                    className="min-h-[40px] rounded-lg border border-white/10 px-3 py-1.5 text-xs text-[#D1D5DB] cursor-pointer"
                  >
                    İptal
                  </button>
                </div>
              </form>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setShowParkForm(true)}
                  className="flex-1 min-h-[44px] rounded-xl bg-white/[0.06] px-3 py-2 text-xs font-medium text-white hover:bg-white/[0.12] transition-colors whitespace-nowrap cursor-pointer"
                >
                  {parkedSpot ? 'Güncelle' : 'Konumu Kaydet'}
                </button>
                {parkedDirectionsUrl && (
                  <a
                    href={parkedDirectionsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#E11D2E] px-3 py-2 text-xs font-semibold text-white hover:bg-[#F43F4E] transition-colors whitespace-nowrap"
                  >
                    Aracıma Git
                  </a>
                )}
              </>
            )}
          </div>
        </div>

        {/* Next Maintenance */}
        <button
          type="button"
          onClick={() => onNavigate('bakim')}
          className="text-left flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#121419] p-5 hover:border-white/20 transition-colors cursor-pointer"
        >
          <div>
            <span className="text-xs font-medium text-[#9CA3AF]">Sonraki Bakım</span>
            <p className="mt-2 font-display text-lg font-semibold text-white line-clamp-2">
              {nextMaintenance ? nextMaintenance.title : 'Bekleyen bakım yok'}
            </p>
          </div>
          <p className={`mt-4 font-mono text-sm font-medium tabular-nums ${nextMaintenance?.overdue ? 'text-[#FF6B78]' : 'text-[#E11D2E]'}`}>
            {nextMaintenance ? nextMaintenance.meta : 'Takvimi görüntüle →'}
          </p>
        </button>

        {/* Avg Consumption */}
        <button
          type="button"
          onClick={() => onNavigate('seyir')}
          className="text-left flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#121419] p-5 hover:border-white/20 transition-colors cursor-pointer"
        >
          <div>
            <span className="text-xs font-medium text-[#9CA3AF]">
              {profile.powertrain === 'elektrik' ? 'Ortalama Tüketim (Şarj)' : 'Ortalama Yakıt Tüketimi'}
            </span>
            <p className="mt-2 font-mono text-3xl font-semibold tabular-nums text-white">
              {avgConsumption !== null ? avgConsumption.toFixed(1) : '—'}
              <span className="ml-1.5 text-xs font-normal text-[#9CA3AF]">{unitLabel}</span>
            </p>
          </div>
          <p className="mt-4 text-xs text-[#9CA3AF]">
            {fuelLogs.length} kayıt üzerinden hesaplandı
          </p>
        </button>

        {/* Real Sensor / Tire Reference */}
        <button
          type="button"
          onClick={() => onNavigate('baglanti')}
          className="text-left flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#121419] p-5 hover:border-white/20 transition-colors cursor-pointer"
        >
          <div>
            <span className="text-xs font-medium text-[#9CA3AF]">Lastik Ref. & Cihaz Durumu</span>
            <div className="mt-2 flex items-baseline gap-3 font-mono tabular-nums">
              <div>
                <span className="text-xs text-[#9CA3AF]">Ön </span>
                <span className="text-2xl font-semibold text-white">{profile.frontTireBar}</span>
              </div>
              <div>
                <span className="text-xs text-[#9CA3AF]">Arka </span>
                <span className="text-2xl font-semibold text-white">{profile.rearTireBar}</span>
              </div>
              <span className="text-xs text-[#9CA3AF]">bar</span>
            </div>
          </div>
          <p className="mt-4 flex items-center gap-1.5 text-xs text-[#9CA3AF]">
            <BatteryCharging className="h-3.5 w-3.5 text-[#E11D2E]" aria-hidden="true" />
            <span>
              {deviceTelemetry.accelG !== null
                ? `İvme: ${deviceTelemetry.accelG.toFixed(2)} G`
                : 'Canlı sensörleri gör →'}
            </span>
          </p>
        </button>
      </section>

      {/* Large Touch-Friendly Quick Actions */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-12 items-stretch">
        <div className="md:col-span-8 rounded-2xl border border-white/[0.08] bg-[#121419] p-4 sm:p-5">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="font-display text-xl font-semibold text-white">Hızlı Sürüş Kısayolları</h2>
            <button
              type="button"
              onClick={() => onNavigate('rotalar')}
              className="text-xs font-medium text-[#FF6B78] hover:underline whitespace-nowrap cursor-pointer min-h-[36px]"
            >
              Tüm Rotalar
            </button>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {quickActions.map((action) => {
              const Icon = action.icon;
              return (
                <a
                  key={action.label}
                  href={action.href}
                  target={action.external ? '_blank' : undefined}
                  rel={action.external ? 'noreferrer' : undefined}
                  className="flex min-h-[72px] flex-col justify-between rounded-xl border border-white/[0.07] bg-[#181B22] p-4 hover:border-[#E11D2E]/50 hover:bg-[#1E222B] transition-colors"
                >
                  <Icon className="h-5 w-5 text-[#E11D2E]" aria-hidden="true" />
                  <div className="mt-2.5">
                    <p className="text-sm font-semibold text-white truncate">{action.label}</p>
                    <p className="text-xs text-[#9CA3AF] truncate">{action.sub}</p>
                  </div>
                </a>
              );
            })}
          </div>
        </div>

        {/* Connection Hub Card */}
        <button
          type="button"
          onClick={() => onNavigate('baglanti')}
          className="md:col-span-4 relative overflow-hidden rounded-2xl border border-white/[0.08] bg-[#121419] p-5 text-left flex flex-col justify-end min-h-[168px] group cursor-pointer"
        >
          {!panelImgFailed && (
            <img
              src={MOKKA_IMAGES.purePanel}
              alt="Opel Mokka Pure Panel kokpit içi görünümü"
              referrerPolicy="no-referrer"
              onError={() => setPanelImgFailed(true)}
              className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#090A0D] via-[#090A0D]/72 to-[#090A0D]/20" />
          <div className="relative">
            <h3 className="font-display text-xl font-semibold text-white">
              Araç Verileri & Bağlantı
            </h3>
            <p className="mt-1.5 text-sm text-[#D1D5DB]">
              Bluetooth, canlı sensörler ve 7 inç ekran ayarlarını açın.
            </p>
            <span className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#FF6B78]">
              Bağlantı Merkezini Aç
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
        </button>
      </section>
    </div>
  );
};
