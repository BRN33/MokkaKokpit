/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Bluetooth,
  Fuel,
  Gauge,
  MapPin,
  Maximize2,
  Minimize2,
  Wrench,
} from 'lucide-react';
import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {CockpitView} from './components/CockpitView';
import {ConnectionView} from './components/ConnectionView';
import {MaintenanceView} from './components/MaintenanceView';
import {OfflineBanner} from './components/OfflineBanner';
import {PWAInstallButton} from './components/PWAInstallButton';
import {RoutesView} from './components/RoutesView';
import {TripsFuelView} from './components/TripsFuelView';
import {
  DEFAULT_CONTACTS,
  DEFAULT_DESTINATIONS,
  DEFAULT_FUEL_LOGS,
  DEFAULT_MAINTENANCE,
  DEFAULT_PROFILE,
} from './data/defaults';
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
  {id: 'rotalar', label: 'Rotalar', icon: MapPin},
  {id: 'baglanti', label: 'Bağlantı', icon: Bluetooth},
];

function createId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('kokpit');
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [profile, setProfile] = useLocalStorage<VehicleProfile>('mokka.profile.v1', DEFAULT_PROFILE);
  const [parkedSpot, setParkedSpot] = useLocalStorage<ParkedSpot | null>('mokka.parked.v1', null);
  const [fuelLogs, setFuelLogs] = useLocalStorage<FuelLog[]>('mokka.fuel.v1', DEFAULT_FUEL_LOGS);
  const [maintenance, setMaintenance] = useLocalStorage<MaintenanceItem[]>('mokka.maintenance.v1', DEFAULT_MAINTENANCE);
  const [destinations, setDestinations] = useLocalStorage<SavedDestination[]>('mokka.destinations.v1', DEFAULT_DESTINATIONS);
  const [contacts, setContacts] = useLocalStorage<QuickContact[]>('mokka.contacts.v1', DEFAULT_CONTACTS);

  const gps = useGpsTelemetry();
  const wakeLock = useWakeLock();
  const pwa = usePWAInstall();

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore if browser blocks fullscreen in iframe/iOS
    }
  }, []);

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
    <div className="min-h-screen bg-[#0B0D10] text-[#F1F3F5] flex flex-col">
      {/* Strict 3-Zone Top Bar Contract (<= 56px height on mobile) */}
      <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#0B0D10]/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('kokpit')}
            className="font-display text-lg font-semibold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            Mokka Kokpit
          </button>

          {/* Zone 2: 5 concise single-line nav links (desktop/tablet) */}
          <nav className="hidden md:flex items-center gap-6" aria-label="Ana menü">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`relative py-1.5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active ? 'text-[#F5C400]' : 'text-[#9AA4B2] hover:text-white'
                  }`}
                  aria-current={active ? 'page' : undefined}
                >
                  {item.label}
                  {active && (
                    <span className="absolute -bottom-[17px] left-0 right-0 h-[2px] bg-[#F5C400]" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center shrink-0">
            {pwa.isInstallable || (pwa.isIOS && !pwa.isInstalled) ? (
              <PWAInstallButton variant="header" />
            ) : (
              <button
                type="button"
                onClick={() => void toggleFullscreen()}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#F5C400] px-4 py-2 text-xs font-semibold text-[#0B0D10] hover:bg-[#FFD329] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isFullscreen ? (
                  <Minimize2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <Maximize2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span>{isFullscreen ? 'Çıkış' : 'Sürüş Modu'}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 pt-6 pb-24 sm:px-6 md:pb-12 lg:px-8">
        {activeTab === 'kokpit' && (
          <CockpitView
            profile={profile}
            parkedSpot={parkedSpot}
            fuelLogs={fuelLogs}
            maintenance={maintenance}
            gps={gps}
            wakeLock={wakeLock}
            onSaveParkedSpot={handleSaveParkedSpot}
            onClearParkedSpot={() => setParkedSpot(null)}
            onNavigate={setActiveTab}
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
        {activeTab === 'rotalar' && (
          <RoutesView
            destinations={destinations}
            contacts={contacts}
            onAddDestination={(dest) =>
              setDestinations((prev) => [...prev, {...dest, id: createId('dest')}])
            }
            onDeleteDestination={(id) => setDestinations((prev) => prev.filter((d) => d.id !== id))}
            onAddContact={(contact) =>
              setContacts((prev) => [...prev, {...contact, id: createId('cnt')}])
            }
            onDeleteContact={(id) => setContacts((prev) => prev.filter((c) => c.id !== id))}
          />
        )}
        {activeTab === 'baglanti' && (
          <ConnectionView
            backupPayload={backupPayload}
            onImportBackup={handleImportBackup}
          />
        )}
      </main>

      {/* Mobile Bottom Thumb-Zone Navigation Bar (60px height + 56px top bar = 116px <= 15% of 844px) */}
      <nav
        aria-label="Mobil menü"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-white/[0.08] bg-[#0B0D10]/95 backdrop-blur-md pb-safe md:hidden"
      >
        <div className="grid grid-cols-5 h-[60px]">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center justify-center gap-1 min-h-[48px] transition-colors cursor-pointer ${
                  active ? 'text-[#F5C400]' : 'text-[#9AA4B2]'
                }`}
                aria-current={active ? 'page' : undefined}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span className="text-[11px] font-medium whitespace-nowrap">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <OfflineBanner />
    </div>
  );
}
