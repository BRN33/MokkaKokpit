/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Bluetooth,
  ChevronLeft,
  ChevronRight,
  Fuel,
  Gauge,
  MapPin,
  Maximize2,
  Minimize2,
  Radio,
  Wrench,
} from 'lucide-react';
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {CockpitView} from './components/CockpitView';
import {ConnectionView} from './components/ConnectionView';
import {MaintenanceView} from './components/MaintenanceView';
import {OfflineBanner} from './components/OfflineBanner';
import {PWAInstallButton} from './components/PWAInstallButton';
import {RoutesView} from './components/RoutesView';
import {TelsizView} from './components/TelsizView';
import {TripsFuelView} from './components/TripsFuelView';
import {
  DEFAULT_CONTACTS,
  DEFAULT_DESTINATIONS,
  DEFAULT_FUEL_LOGS,
  DEFAULT_MAINTENANCE,
  DEFAULT_PROFILE,
} from './data/defaults';
import {useDeviceTelemetry} from './hooks/useDeviceTelemetry';
import {useGpsTelemetry} from './hooks/useGpsTelemetry';
import {useLocalStorage} from './hooks/useLocalStorage';
import {usePWAInstall} from './hooks/usePWAInstall';
import {useWakeLock} from './hooks/useWakeLock';
import {
  FuelLog,
  MaintenanceItem,
  MokkaBackupPayload,
  ParkedSpot,
  QuickContact,
  SavedDestination,
  TabId,
  VehicleProfile,
} from './types';

const NAV_ITEMS: {id: TabId; label: string; icon: React.ComponentType<{className?: string}>}[] = [
  {id: 'kokpit', label: 'Kokpit', icon: Gauge},
  {id: 'seyir', label: 'Seyir', icon: Fuel},
  {id: 'bakim', label: 'Bakım', icon: Wrench},
  {id: 'telsiz', label: 'Telsiz', icon: Radio},
  {id: 'rotalar', label: 'Rotalar', icon: MapPin},
  {id: 'baglanti', label: 'Bağlantı', icon: Bluetooth},
];

function createId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function shouldIgnoreSwipe(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest('input, select, textarea, table, [data-no-swipe]'));
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('kokpit');
  const [swipeDir, setSwipeDir] = useState<1 | -1>(1);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const touchStartRef = useRef<{x: number; y: number; time: number; ignored: boolean} | null>(null);

  const [profile, setProfile] = useLocalStorage<VehicleProfile>('mokka.profile.v1', DEFAULT_PROFILE);
  const [parkedSpot, setParkedSpot] = useLocalStorage<ParkedSpot | null>('mokka.parked.v1', null);
  const [fuelLogs, setFuelLogs] = useLocalStorage<FuelLog[]>('mokka.fuel.v1', DEFAULT_FUEL_LOGS);
  const [maintenance, setMaintenance] = useLocalStorage<MaintenanceItem[]>('mokka.maintenance.v1', DEFAULT_MAINTENANCE);
  const [destinations, setDestinations] = useLocalStorage<SavedDestination[]>('mokka.destinations.v1', DEFAULT_DESTINATIONS);
  const [contacts, setContacts] = useLocalStorage<QuickContact[]>('mokka.contacts.v1', DEFAULT_CONTACTS);
  const [uiScale, setUiScale] = useLocalStorage<'auto' | '75' | '85' | '100'>('mokka.uiscale.v1', 'auto');

  useEffect(() => {
    document.documentElement.dataset.uiScale = uiScale;
  }, [uiScale]);

  useEffect(() => {
    const applyCarFlag = (isCar?: boolean) => {
      const landscapeShort = window.innerWidth >= 560 && window.innerWidth > window.innerHeight && window.innerHeight <= 600;
      const active = Boolean(isCar) || landscapeShort;
      document.documentElement.dataset.carDisplay = active ? 'true' : 'false';
    };

    const bridge = (window as unknown as {AndroidBridge?: {isCarDisplay?: () => boolean}}).AndroidBridge;
    applyCarFlag(bridge?.isCarDisplay?.());

    const onResize = () => applyCarFlag(bridge?.isCarDisplay?.());
    const onDisplayMode = (ev: Event) => {
      const detail = (ev as CustomEvent<{isCarDisplay?: boolean}>).detail;
      applyCarFlag(detail?.isCarDisplay);
    };

    window.addEventListener('resize', onResize);
    window.addEventListener('mokka-display-mode', onDisplayMode);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('mokka-display-mode', onDisplayMode);
    };
  }, []);

  const gps = useGpsTelemetry();
  const deviceTelemetry = useDeviceTelemetry();
  const wakeLock = useWakeLock();
  const pwa = usePWAInstall();

  const activeIndex = useMemo(
    () => Math.max(0, NAV_ITEMS.findIndex((item) => item.id === activeTab)),
    [activeTab],
  );

  const navigateTo = useCallback(
    (nextTab: TabId) => {
      if (nextTab === activeTab) return;
      const curIdx = NAV_ITEMS.findIndex((item) => item.id === activeTab);
      const nxtIdx = NAV_ITEMS.findIndex((item) => item.id === nextTab);
      setSwipeDir(nxtIdx >= curIdx ? 1 : -1);
      setActiveTab(nextTab);
    },
    [activeTab],
  );

  const stepPage = useCallback(
    (delta: 1 | -1) => {
      const nextIdx = activeIndex + delta;
      if (nextIdx < 0 || nextIdx >= NAV_ITEMS.length) return;
      setSwipeDir(delta);
      setActiveTab(NAV_ITEMS[nextIdx].id);
    },
    [activeIndex],
  );

  const handleTouchStart = useCallback((e: React.TouchEvent<HTMLElement>) => {
    if (e.touches.length !== 1) {
      touchStartRef.current = null;
      return;
    }
    const t = e.touches[0];
    touchStartRef.current = {
      x: t.clientX,
      y: t.clientY,
      time: Date.now(),
      ignored: shouldIgnoreSwipe(e.target),
    };
  }, []);

  const handleTouchEnd = useCallback(
    (e: React.TouchEvent<HTMLElement>) => {
      const start = touchStartRef.current;
      touchStartRef.current = null;
      if (!start || start.ignored || e.changedTouches.length !== 1) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - start.x;
      const dy = t.clientY - start.y;
      const dt = Date.now() - start.time;
      // Trigger clean horizontal swipe (ignore vertical scroll and slow drags)
      if (dt < 750 && Math.abs(dx) >= 58 && Math.abs(dx) > Math.abs(dy) * 1.45) {
        if (dx < 0) stepPage(1);
        else stepPage(-1);
      }
    },
    [stepPage],
  );

  useEffect(() => {
    const onFsChange = () => {
      if (document.fullscreenElement) setIsFullscreen(true);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) {
        setIsFullscreen(false);
        const bridge = (window as unknown as {AndroidBridge?: {setFullscreen?: (v: boolean) => void}}).AndroidBridge;
        bridge?.setFullscreen?.(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isFullscreen]);

  const toggleFullscreen = useCallback(async () => {
    const next = !isFullscreen;
    setIsFullscreen(next);

    // 1. Inside Android APK: toggle native immersive system bars too
    const bridge = (window as unknown as {AndroidBridge?: {setFullscreen?: (v: boolean) => void}}).AndroidBridge;
    if (bridge && typeof bridge.setFullscreen === 'function') {
      try {
        bridge.setFullscreen(next);
      } catch {
        // Keep in-app fullscreen active even if bridge throws
      }
    }

    // 2. Inside desktop/mobile browser: also request native browser Fullscreen API
    try {
      if (next && !document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      } else if (!next && document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch {
      // iOS Safari / iframe may block native API; in-app fullscreen still applies cleanly
    }
  }, [isFullscreen]);

  const handleSaveParkedSpot = useCallback(
    (note: string) => {
      const saveWith = (lat: number | null, lng: number | null, accuracyM?: number | null) => {
        setParkedSpot({
          lat,
          lng,
          note: note || (lat !== null ? 'GPS ile kaydedildi' : 'Park konumu'),
          savedAt: new Date().toISOString(),
          accuracyM: accuracyM ?? null,
        });
      };

      if (gps.lat !== null && gps.lng !== null && gps.mode === 'live') {
        saveWith(gps.lat, gps.lng, gps.accuracyM);
        return;
      }

      if ('geolocation' in navigator) {
        navigator.geolocation.getCurrentPosition(
          (pos) => saveWith(pos.coords.latitude, pos.coords.longitude, Math.round(pos.coords.accuracy)),
          () => saveWith(null, null, null),
          {enableHighAccuracy: true, timeout: 7000},
        );
      } else {
        saveWith(null, null, null);
      }
    },
    [gps.accuracyM, gps.lat, gps.lng, gps.mode, setParkedSpot],
  );

  const handleAddFuelLog = useCallback(
    (entry: Omit<FuelLog, 'id'>) => {
      setFuelLogs((prev) => [...prev, {...entry, id: createId('fuel')}]);
      if (entry.odometerKm > profile.odometerKm) {
        setProfile((prev) => ({...prev, odometerKm: entry.odometerKm}));
      }
    },
    [profile.odometerKm, setFuelLogs, setProfile],
  );

  const handleImportBackup = useCallback(
    (payload: MokkaBackupPayload) => {
      setProfile(payload.profile);
      setParkedSpot(payload.parkedSpot ?? null);
      setFuelLogs(payload.fuelLogs);
      setMaintenance(payload.maintenance);
      if (Array.isArray(payload.destinations)) setDestinations(payload.destinations);
      if (Array.isArray(payload.contacts)) setContacts(payload.contacts);
    },
    [setContacts, setDestinations, setFuelLogs, setMaintenance, setParkedSpot, setProfile],
  );

  const backupPayload = useMemo<MokkaBackupPayload>(
    () => ({
      version: 1,
      exportedAt: new Date().toISOString(),
      profile,
      parkedSpot,
      fuelLogs,
      maintenance,
      destinations,
      contacts,
    }),
    [contacts, destinations, fuelLogs, maintenance, parkedSpot, profile],
  );

  return (
    <div className="min-h-screen bg-[#090A0D] text-[#F4F5F7] flex flex-col">
      {/* Floating compact exit button when in Tam Ekran / Odak Sürüş Modu */}
      {isFullscreen && (
        <button
          type="button"
          onClick={() => void toggleFullscreen()}
          aria-label="Tam ekrandan çık"
          className="fixed top-3 right-3 z-50 inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-white/20 bg-[#090A0D]/85 px-3.5 py-2 text-xs font-semibold text-white backdrop-blur-md hover:border-[#E11D2E] hover:bg-[#E11D2E] transition-colors cursor-pointer"
        >
          <Minimize2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Çıkış</span>
        </button>
      )}

      {/* Compact GS Black & Red Top Bar tailored for 7-inch landscape screens */}
      {!isFullscreen && (
        <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#090A0D]/95 backdrop-blur-md">
        <div className="car-header-bar mx-auto flex h-12 sm:h-13 max-w-[1440px] items-center justify-between gap-3 sm:gap-6 px-3 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => navigateTo('kokpit')}
            className="font-display text-sm sm:text-base font-semibold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-2"
          >
            <span className="inline-block h-2 w-2 rounded-full bg-[#E11D2E]" aria-hidden="true" />
            <span>Mokka Kokpit</span>
          </button>

          <nav className="car-top-nav items-center gap-4 lg:gap-7" aria-label="Ana menü">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTo(item.id)}
                  className={`relative py-1 text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active ? 'text-white' : 'text-[#9CA3AF] hover:text-white'
                  }`}
                  aria-current={active ? 'page' : undefined}
                >
                  {item.label}
                  {active && (
                    <span className="absolute -bottom-[11px] left-0 right-0 h-[2px] bg-[#E11D2E]" />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center shrink-0">
            {pwa.isInstallable || (pwa.isIOS && !pwa.isInstalled) ? (
              <PWAInstallButton variant="header" />
            ) : (
              <button
                type="button"
                onClick={() => void toggleFullscreen()}
                className="inline-flex min-h-[36px] sm:min-h-[40px] items-center gap-1.5 sm:gap-2 rounded-lg bg-[#E11D2E] px-3 sm:px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#F43F4E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isFullscreen ? (
                  <Minimize2 className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <Maximize2 className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" aria-hidden="true" />
                )}
                <span>{isFullscreen ? 'Çıkış' : 'Tam Ekran'}</span>
              </button>
            )}
          </div>
        </div>
      </header>
      )}

      {/* Main Content with Horizontal Left/Right Swipe Support */}
      <main
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className={`car-main-pad mx-auto w-full flex-1 overflow-x-clip ${
          isFullscreen
            ? 'max-w-none px-3 sm:px-5 pt-2.5 pb-3'
            : 'max-w-[1440px] px-3 sm:px-5 lg:px-8 pt-3.5 sm:pt-4 pb-20 md:pb-6'
        }`}
      >
        <div
          key={activeTab}
          className="mokka-page-enter"
          style={{'--swipe-offset': swipeDir === 1 ? '22px' : '-22px'} as React.CSSProperties}
        >
          {activeTab === 'kokpit' && (
            <CockpitView
              profile={profile}
              parkedSpot={parkedSpot}
              fuelLogs={fuelLogs}
              maintenance={maintenance}
              deviceTelemetry={deviceTelemetry}
              gps={gps}
              wakeLock={wakeLock}
              onSaveParkedSpot={handleSaveParkedSpot}
              onClearParkedSpot={() => setParkedSpot(null)}
              onChangeHeroImage={(dataUrl) =>
                setProfile((prev) => ({...prev, customHeroImage: dataUrl}))
              }
              onNavigate={navigateTo}
            />
          )}
          {activeTab === 'seyir' && (
            <TripsFuelView
              profile={profile}
              logs={fuelLogs}
              onAddLog={handleAddFuelLog}
              onDeleteLog={(id) => setFuelLogs((prev) => prev.filter((item) => item.id !== id))}
              onClearAll={() => setFuelLogs([])}
            />
          )}
          {activeTab === 'bakim' && (
            <MaintenanceView
              profile={profile}
              items={maintenance}
              onSaveProfile={setProfile}
              onAddItem={(item) =>
                setMaintenance((prev) => [...prev, {...item, id: createId('mnt'), completed: false}])
              }
              onToggleItem={(id) =>
                setMaintenance((prev) =>
                  prev.map((m) =>
                    m.id === id
                      ? {
                          ...m,
                          completed: !m.completed,
                          lastDoneKm: !m.completed ? profile.odometerKm : m.lastDoneKm,
                          lastDoneDate: !m.completed ? new Date().toISOString().slice(0, 10) : m.lastDoneDate,
                        }
                      : m,
                  ),
                )
              }
              onDeleteItem={(id) => setMaintenance((prev) => prev.filter((m) => m.id !== id))}
            />
          )}
          {activeTab === 'telsiz' && <TelsizView />}
          {activeTab === 'rotalar' && (
            <RoutesView
              destinations={destinations}
              contacts={contacts}
              onAddDestination={(dest) =>
                setDestinations((prev) => [...prev, {...dest, id: createId('dest')}])
              }
              onDeleteDestination={(id) => setDestinations((prev) => prev.filter((d) => d.id !== id))}
              onReorderDestinations={setDestinations}
              onAddContact={(contact) =>
                setContacts((prev) => [...prev, {...contact, id: createId('cnt')}])
              }
              onDeleteContact={(id) => setContacts((prev) => prev.filter((c) => c.id !== id))}
              onReorderContacts={setContacts}
            />
          )}
          {activeTab === 'baglanti' && (
            <ConnectionView
              backupPayload={backupPayload}
              onImportBackup={handleImportBackup}
              deviceTelemetry={deviceTelemetry}
              gps={gps}
              uiScale={uiScale}
              onChangeUiScale={setUiScale}
            />
          )}
        </div>

        {/* Subtle Swipe Page Indicator & Prev/Next Touch Controls (great for 7-inch car screens) */}
        {!isFullscreen && (
          <div
            className="car-pager mt-4 flex items-center justify-center gap-3 select-none"
            aria-label="Sayfa geçişi"
          >
            <button
              type="button"
              onClick={() => stepPage(-1)}
              disabled={activeIndex === 0}
              aria-label="Önceki sayfa"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-[#121419] text-[#E5E7EB] hover:border-[#E11D2E]/60 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>

            <div className="flex items-center gap-2 px-2">
              {NAV_ITEMS.map((item, idx) => {
                const active = idx === activeIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateTo(item.id)}
                    aria-label={`${item.label} sayfasına geç`}
                    aria-current={active ? 'page' : undefined}
                    className={`h-2 rounded-full transition-all cursor-pointer ${
                      active ? 'w-6 bg-[#E11D2E]' : 'w-2 bg-white/25 hover:bg-white/45'
                    }`}
                  />
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => stepPage(1)}
              disabled={activeIndex === NAV_ITEMS.length - 1}
              aria-label="Sonraki sayfa"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-[#121419] text-[#E5E7EB] hover:border-[#E11D2E]/60 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </main>

      {/* Mobile Bottom Thumb-Zone Navigation Bar (hidden on landscape car displays) */}
      {!isFullscreen && (
        <nav
          aria-label="Mobil menü"
          className="car-bottom-nav fixed bottom-0 left-0 right-0 z-40 border-t border-white/[0.08] bg-[#090A0D]/95 backdrop-blur-md pb-safe"
        >
          <div className="grid grid-cols-6 h-[54px]">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTo(item.id)}
                  className={`flex flex-col items-center justify-center gap-0.5 min-h-[48px] transition-colors cursor-pointer ${
                    active ? 'text-[#E11D2E]' : 'text-[#9CA3AF]'
                  }`}
                  aria-current={active ? 'page' : undefined}
                >
                  <Icon className="h-5 w-5" aria-hidden="true" />
                  <span className="text-[10px] font-medium whitespace-nowrap">{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      <OfflineBanner />
    </div>
  );
}
