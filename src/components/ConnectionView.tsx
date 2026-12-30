import {Activity, Bluetooth, Check, Copy, Download, Settings, Smartphone, Upload} from 'lucide-react';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {ANDROID_AUTO_STARTER_SNIPPET} from '../data/defaults';
import {DeviceTelemetry} from '../hooks/useDeviceTelemetry';
import {GpsSnapshot, headingToTurkish} from '../hooks/useGpsTelemetry';
import {MokkaBackupPayload} from '../types';
import {PWAInstallButton} from './PWAInstallButton';

interface ConnectionViewProps {
  backupPayload: MokkaBackupPayload;
  onImportBackup: (payload: MokkaBackupPayload) => void;
  deviceTelemetry: DeviceTelemetry;
  gps: GpsSnapshot;
  uiScale: 'auto' | '75' | '85' | '100';
  onChangeUiScale: (scale: 'auto' | '75' | '85' | '100') => void;
}

interface PairedDevice {
  name: string;
  address: string;
  type: number;
}

interface AndroidBridgeLike {
  isNativeAndroid: () => boolean;
  getAppVersion?: () => string;
  openReleasesPage?: () => void;
  checkForUpdate?: () => void;
  downloadAndInstallUpdate?: (url: string) => void;
  hasBluetoothPermission: () => boolean;
  requestBluetoothPermission: () => void;
  isBluetoothEnabled: () => boolean;
  getPairedDevicesJson: () => string;
  openBluetoothSettings: () => void;
  openAndroidAutoSettings: () => void;
}

interface UpdateStatusDetail {
  state: 'idle' | 'checking' | 'available' | 'uptodate' | 'downloading' | 'installing' | 'permission_required' | 'error';
  currentVersion?: string;
  latestVersion?: string;
  releaseName?: string;
  notes?: string;
  downloadUrl?: string;
  progress?: number;
  message?: string;
}

interface BluetoothNavigatorLike {
  bluetooth?: {
    requestDevice: (options: {
      acceptAllDevices?: boolean;
      optionalServices?: string[];
    }) => Promise<{name?: string; id: string}>;
  };
}

function getAndroidBridge(): AndroidBridgeLike | null {
  if (typeof window === 'undefined') return null;
  const candidate = (window as unknown as {AndroidBridge?: AndroidBridgeLike}).AndroidBridge;
  return candidate && typeof candidate.isNativeAndroid === 'function' ? candidate : null;
}

export const ConnectionView: React.FC<ConnectionViewProps> = ({
  backupPayload,
  onImportBackup,
  deviceTelemetry,
  gps,
  uiScale,
  onChangeUiScale,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [nativeBridge] = useState<AndroidBridgeLike | null>(() => getAndroidBridge());
  const [btSupported] = useState(
    () => typeof navigator !== 'undefined' && 'bluetooth' in navigator,
  );
  const [pairedDevices, setPairedDevices] = useState<PairedDevice[]>([]);
  const [btDeviceName, setBtDeviceName] = useState<string | null>(null);
  const [btError, setBtError] = useState<string | null>(null);
  const [btLoading, setBtLoading] = useState(false);

  const [copied, setCopied] = useState(false);
  const [backupMsg, setBackupMsg] = useState<string | null>(null);
  const [zipDownloading, setZipDownloading] = useState(false);
  const [zipStatus, setZipStatus] = useState<{type: 'ok' | 'err'; text: string} | null>(null);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatusDetail>({state: 'idle'});

  const loadNativePairedDevices = useCallback(() => {
    if (!nativeBridge) return;
    setBtError(null);
    if (!nativeBridge.hasBluetoothPermission()) {
      nativeBridge.requestBluetoothPermission();
      return;
    }
    try {
      const raw = nativeBridge.getPairedDevicesJson();
      const parsed = JSON.parse(raw) as {devices?: PairedDevice[]; error?: string};
      if (parsed.error === 'PERMISSION_REQUIRED') {
        nativeBridge.requestBluetoothPermission();
        return;
      }
      if (parsed.error === 'BLUETOOTH_OFF') {
        setPairedDevices([]);
        setBtError('Telefonunuzun Bluetooth bağlantısı kapalı. Açıp tekrar deneyin.');
        return;
      }
      if (parsed.error) {
        setPairedDevices([]);
        setBtError('Eşleşmiş cihazlar okunamadı. Telefon Bluetooth ayarlarından kontrol edin.');
        return;
      }
      const list = parsed.devices ?? [];
      setPairedDevices(list);
      if (list.length === 0) {
        setBtError('Telefonunuzda henüz eşleşmiş Bluetooth cihazı görünmüyor.');
      }
    } catch {
      setBtError('Bluetooth cihaz listesi okunurken bir hata oluştu.');
    }
  }, [nativeBridge]);

  useEffect(() => {
    if (!nativeBridge) return;
    const onPermUpdated = () => {
      if (nativeBridge.hasBluetoothPermission()) {
        loadNativePairedDevices();
      } else {
        setBtError('Yakındaki cihazlar / Bluetooth izni verilmedi. Uygulama ayarlarından izin verin.');
      }
    };
    window.addEventListener('mokka-bt-permission-updated', onPermUpdated);
    const onUpdateStatus = (ev: Event) => {
      const detail = (ev as CustomEvent<UpdateStatusDetail>).detail;
      if (detail && typeof detail.state === 'string') {
        setUpdateStatus(detail);
      }
    };
    window.addEventListener('mokka-update-status', onUpdateStatus);
    const onSystemState = (ev: Event) => {
      const detail = (ev as CustomEvent<{bluetoothEnabled?: boolean}>).detail;
      if (detail?.bluetoothEnabled) {
        if (nativeBridge.hasBluetoothPermission()) {
          loadNativePairedDevices();
        }
      } else if (detail && detail.bluetoothEnabled === false) {
        setPairedDevices([]);
        setBtError('Telefonunuzun Bluetooth bağlantısı kapalı. Açıp tekrar deneyin.');
      }
    };
    window.addEventListener('mokka-system-state-updated', onSystemState);
    return () => {
      window.removeEventListener('mokka-bt-permission-updated', onPermUpdated);
      window.removeEventListener('mokka-update-status', onUpdateStatus);
      window.removeEventListener('mokka-system-state-updated', onSystemState);
    };
  }, [loadNativePairedDevices, nativeBridge]);

  const handleCheckUpdate = () => {
    if (nativeBridge?.checkForUpdate) {
      setUpdateStatus({state: 'checking'});
      nativeBridge.checkForUpdate();
      return;
    }
    nativeBridge?.openReleasesPage?.();
  };

  const handleDownloadUpdate = () => {
    if (updateStatus.downloadUrl && nativeBridge?.downloadAndInstallUpdate) {
      nativeBridge.downloadAndInstallUpdate(updateStatus.downloadUrl);
    } else {
      nativeBridge?.openReleasesPage?.();
    }
  };

  const handleDownloadZip = async () => {
    setZipStatus(null);
    setZipDownloading(true);
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}mokka-android-auto-project.zip?v=${Date.now()}`, {
        cache: 'no-store',
        headers: {Accept: 'application/zip, application/octet-stream'},
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const buffer = await res.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      if (bytes.length < 1000 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
        throw new Error('INVALID_ZIP');
      }
      const blob = new Blob([buffer], {type: 'application/zip'});
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'MokkaKokpit-AndroidAuto.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
      const mb = (buffer.byteLength / (1024 * 1024)).toFixed(1);
      setZipStatus({
        type: 'ok',
        text: `Doğrulandı ve indirildi (${mb} MB). Klasöre çıkartıp MokkaKokpit klasörünü Android Studio ile açın.`,
      });
    } catch {
      setZipStatus({
        type: 'err',
        text: 'ZIP dosyası alınamadı. Sayfayı yenileyip (Ctrl+Shift+R) tekrar deneyin.',
      });
    } finally {
      setZipDownloading(false);
    }
  };

  const handleScanBluetooth = async () => {
    setBtError(null);

    // 1. Inside Android APK -> use native Android BluetoothManager
    if (nativeBridge) {
      loadNativePairedDevices();
      return;
    }

    // 2. Inside Chrome -> use Web Bluetooth API
    if (!btSupported) {
      setBtError('Bu tarayıcı Web Bluetooth desteklemiyor. Android APK v1.1+ sürümünü veya Android Chrome kullanın.');
      return;
    }
    try {
      setBtLoading(true);
      const nav = navigator as unknown as BluetoothNavigatorLike;
      const device = await nav.bluetooth!.requestDevice({
        acceptAllDevices: true,
        optionalServices: [
          '0000fff0-0000-1000-8000-00805f9b34fb',
          '0000ffe0-0000-1000-8000-00805f9b34fb',
          '0000180f-0000-1000-8000-00805f9b34fb',
        ],
      });
      setBtDeviceName(device.name || `Cihaz (${device.id.slice(0, 8)})`);
    } catch (err) {
      if (err instanceof Error && err.name === 'NotFoundError') {
        setBtError('Bluetooth cihaz seçimi iptal edildi.');
      } else {
        setBtError('Bluetooth taraması başlatılamadı. Cihazda Bluetooth ve konum izinlerinin açık olduğundan emin olun.');
      }
    } finally {
      setBtLoading(false);
    }
  };

  const handleCopySnippet = async () => {
    try {
      await navigator.clipboard.writeText(ANDROID_AUTO_STARTER_SNIPPET);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleExport = () => {
    const json = JSON.stringify(backupPayload, null, 2);
    const blob = new Blob([json], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mokka-kokpit-yedek-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBackupMsg('Yedek dosyası indirildi.');
    window.setTimeout(() => setBackupMsg(null), 3000);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setBackupMsg('Yedek dosyası çok büyük (en fazla 2 MB).');
      e.target.value = '';
      return;
    }
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<MokkaBackupPayload>;
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        !parsed.profile ||
        typeof parsed.profile !== 'object' ||
        !Array.isArray(parsed.maintenance) ||
        !Array.isArray(parsed.fuelLogs)
      ) {
        setBackupMsg('Geçersiz yedek dosyası formatı.');
        return;
      }
      const cleanStr = (v: unknown, max = 120) => (typeof v === 'string' ? v.slice(0, max) : '');
      const cleanNum = (v: unknown, min: number, max: number, fallback: number) =>
        typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;

      const safePayload: MokkaBackupPayload = {
        version: 1,
        exportedAt: new Date().toISOString(),
        profile: {
          model: cleanStr(parsed.profile.model, 80) || '2024 Opel Mokka',
          trim: cleanStr(parsed.profile.trim, 80),
          powertrain: parsed.profile.powertrain === 'elektrik' ? 'elektrik' : 'benzin',
          plate: cleanStr(parsed.profile.plate, 24),
          color: cleanStr(parsed.profile.color, 60),
          odometerKm: Math.round(cleanNum(parsed.profile.odometerKm, 0, 2_000_000, 0)),
          frontTireBar: cleanStr(parsed.profile.frontTireBar, 10) || '2.4',
          rearTireBar: cleanStr(parsed.profile.rearTireBar, 10) || '2.2',
          servicePhone: cleanStr(parsed.profile.servicePhone, 30),
          insuranceNote: cleanStr(parsed.profile.insuranceNote, 160),
          speedLimitAlertKmh: Math.round(cleanNum(parsed.profile.speedLimitAlertKmh, 30, 240, 130)),
          customHeroImage:
            typeof parsed.profile.customHeroImage === 'string' &&
            parsed.profile.customHeroImage.startsWith('data:image/jpeg;base64,') &&
            parsed.profile.customHeroImage.length < 750_000
              ? parsed.profile.customHeroImage
              : undefined,
        },
        parkedSpot:
          parsed.parkedSpot && typeof parsed.parkedSpot === 'object'
            ? {
                lat: typeof parsed.parkedSpot.lat === 'number' ? parsed.parkedSpot.lat : null,
                lng: typeof parsed.parkedSpot.lng === 'number' ? parsed.parkedSpot.lng : null,
                note: cleanStr(parsed.parkedSpot.note, 120),
                savedAt: cleanStr(parsed.parkedSpot.savedAt, 40) || new Date().toISOString(),
                accuracyM:
                  typeof parsed.parkedSpot.accuracyM === 'number' ? parsed.parkedSpot.accuracyM : null,
              }
            : null,
        fuelLogs: parsed.fuelLogs
          .filter((item) => item && typeof item === 'object')
          .slice(0, 1000)
          .map((item, idx) => ({
            id: cleanStr(item.id, 40) || `fuel-${idx}`,
            date: cleanStr(item.date, 20),
            odometerKm: Math.round(cleanNum(item.odometerKm, 0, 2_000_000, 0)),
            amount: cleanNum(item.amount, 0, 500, 0),
            totalCost: cleanNum(item.totalCost, 0, 1_000_000, 0),
            station: cleanStr(item.station, 80),
            fullTank: Boolean(item.fullTank),
          })),
        maintenance: parsed.maintenance
          .filter((item) => item && typeof item === 'object')
          .slice(0, 200)
          .map((item, idx) => ({
            id: cleanStr(item.id, 40) || `mnt-${idx}`,
            title: cleanStr(item.title, 100),
            category:
              item.category === 'lastik' || item.category === 'guvenlik' || item.category === 'evrak'
                ? item.category
                : 'periyodik',
            intervalKm:
              typeof item.intervalKm === 'number' && Number.isFinite(item.intervalKm)
                ? Math.round(item.intervalKm)
                : undefined,
            lastDoneKm:
              typeof item.lastDoneKm === 'number' && Number.isFinite(item.lastDoneKm)
                ? Math.round(item.lastDoneKm)
                : undefined,
            dueDate: item.dueDate ? cleanStr(item.dueDate, 20) : undefined,
            lastDoneDate: item.lastDoneDate ? cleanStr(item.lastDoneDate, 20) : undefined,
            notes: cleanStr(item.notes, 240),
            completed: Boolean(item.completed),
          })),
        destinations: Array.isArray(parsed.destinations)
          ? parsed.destinations
              .filter((d) => d && typeof d === 'object')
              .slice(0, 100)
              .map((d, idx) => ({
                id: cleanStr(d.id, 40) || `dest-${idx}`,
                name: cleanStr(d.name, 80),
                address: cleanStr(d.address, 200),
                category:
                  d.category === 'ev' || d.category === 'is' || d.category === 'servis'
                    ? d.category
                    : 'favori',
              }))
          : [],
        contacts: Array.isArray(parsed.contacts)
          ? parsed.contacts
              .filter((c) => c && typeof c === 'object')
              .slice(0, 100)
              .map((c, idx) => ({
                id: cleanStr(c.id, 40) || `cnt-${idx}`,
                name: cleanStr(c.name, 80),
                role: cleanStr(c.role, 80),
                phone: cleanStr(c.phone, 30).replace(/[^\d+\-*#\s]/g, ''),
              }))
          : [],
      };
      onImportBackup(safePayload);
      setBackupMsg('Araç verileri güvenli şekilde geri yüklendi.');
    } catch {
      setBackupMsg('Yedek dosyası okunamadı.');
    } finally {
      e.target.value = '';
      window.setTimeout(() => setBackupMsg(null), 3500);
    }
  };

  const bluetoothStatusLabel = nativeBridge
    ? 'Yerel Android Bluetooth aktif'
    : btSupported
      ? 'Web Bluetooth destekleniyor'
      : 'Desteklenmiyor (APK v1.1+ veya Android Chrome gerekir)';

  const bluetoothStatusClass = nativeBridge || btSupported ? 'text-[#22C55E]' : 'text-[#F59E0B]';

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#F1F3F5]">
          Bağlantı, Bluetooth ve Android Auto
        </h1>
        <p className="mt-1 text-sm text-[#9AA4B2]">
          2024 Opel Mokka Pure Panel ekranınız ve telefonunuz için kurulum, çevrimdışı kullanım ve Bluetooth ayarları.
        </p>
      </div>

      {/* Real Live Vehicle & Device Sensors */}
      <section className="rounded-2xl border border-white/[0.08] bg-[#121419] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 text-[#E11D2E]">
            <Activity className="h-5 w-5" aria-hidden="true" />
            <h2 className="font-display text-lg font-semibold text-white">
              Canlı Araç ve Cihaz Verileri
            </h2>
          </div>
          <span className="text-xs text-[#9CA3AF]">{deviceTelemetry.sourceLabel}</span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-xl border border-white/[0.06] bg-[#181B22] p-3.5">
            <span className="text-xs text-[#9CA3AF]">Telefon Pili</span>
            <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-white">
              {deviceTelemetry.batteryPct !== null ? `%${deviceTelemetry.batteryPct}` : '—'}
            </p>
            <span className="text-[11px] text-[#9CA3AF]">
              {deviceTelemetry.isCharging === true
                ? 'Şarjda'
                : deviceTelemetry.isCharging === false
                  ? 'Pilde'
                  : 'Okunamıyor'}
            </span>
          </div>

          <div className="rounded-xl border border-white/[0.06] bg-[#181B22] p-3.5">
            <span className="text-xs text-[#9CA3AF]">Anlık İvme (G)</span>
            <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-white">
              {deviceTelemetry.accelG !== null ? `${deviceTelemetry.accelG.toFixed(2)} G` : '—'}
            </p>
            <span className="text-[11px] text-[#9CA3AF]">Hareket sensörü</span>
          </div>

          <div className="rounded-xl border border-white/[0.06] bg-[#181B22] p-3.5">
            <span className="text-xs text-[#9CA3AF]">Eşleşmiş Bluetooth</span>
            <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-white">
              {deviceTelemetry.pairedBluetoothCount !== null
                ? deviceTelemetry.pairedBluetoothCount
                : pairedDevices.length > 0
                  ? pairedDevices.length
                  : '—'}
            </p>
            <span className="text-[11px] text-[#9CA3AF]">Kayıtlı cihaz</span>
          </div>

          <div className="rounded-xl border border-white/[0.06] bg-[#181B22] p-3.5">
            <span className="text-xs text-[#9CA3AF]">GPS Konum / Yön</span>
            <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-white">
              {gps.altitudeM !== null ? `${gps.altitudeM} m` : '—'}
            </p>
            <span className="text-[11px] text-[#9CA3AF]">
              {gps.headingDeg !== null
                ? `${headingToTurkish(gps.headingDeg)} ${gps.headingDeg}°`
                : 'GPS bekleniyor'}
              {gps.accuracyM !== null ? ` · ±${gps.accuracyM} m` : ''}
            </span>
          </div>
        </div>

        <p className="text-xs leading-relaxed text-[#9CA3AF]">
          Not: Motor devri (RPM), soğutma suyu sıcaklığı ve gerçek yakıt deposu yüzdesi standart Android Auto üzerinden araçtan alınamaz; bu veriler için araca takılan bir <strong>ELM327 Bluetooth OBD-II adaptörü</strong> gerekir.
        </p>
      </section>

      {/* Car Screen Scale Control (Fermata Auto / Screen2Auto / Phone) */}
      <section className="rounded-2xl border border-white/[0.08] bg-[#121419] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-white">
            Araç Ekranı Ölçeği
          </h2>
          <p className="mt-0.5 text-xs text-[#9AA4B2]">
            Fermata Auto veya Screen2Auto ekranında butonlar büyük görünüyorsa buradan küçültebilirsiniz.
          </p>
        </div>
        <div className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-[#090A0D] p-1 shrink-0" role="group" aria-label="Ekran ölçeği seçimi">
          {([
            {id: 'auto', label: 'Otomatik'},
            {id: '75', label: '%75'},
            {id: '85', label: '%85'},
            {id: '100', label: '%100'},
          ] as const).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChangeUiScale(opt.id)}
              aria-pressed={uiScale === opt.id}
              className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                uiScale === opt.id
                  ? 'bg-[#E11D2E] text-white'
                  : 'text-[#9CA3AF] hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </section>

      {/* PWA Install + Bluetooth */}
      <section className="grid grid-cols-1 gap-5 md:grid-cols-2 items-stretch">
        <div className="flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#121419] p-6">
          <div>
            <div className="flex items-center gap-2.5 text-[#E11D2E]">
              <Smartphone className="h-5 w-5" aria-hidden="true" />
              <h2 className="font-display text-lg font-semibold text-[#F1F3F5]">
                {nativeBridge ? 'Android Uygulaması Kurulu' : 'Telefona Uygulama Olarak Kur (PWA)'}
              </h2>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-[#CBD2DC]">
              {nativeBridge
                ? `Mokka Kokpit cihazınızda yerel Android uygulaması (APK${nativeBridge.getAppVersion ? ` v${nativeBridge.getAppVersion()}` : ''}) olarak çalışıyor. Tüm araç verileriniz yalnızca bu cihazda saklanır.`
                : 'Bu kokpiti ana ekranınıza kurduğunuzda tarayıcı çubuğu gizlenir, tam ekran yatay/dikey sürüş modunda açılır ve otopark/tünel gibi internet olmayan yerlerde çalışmaya devam eder.'}
            </p>

            {nativeBridge && updateStatus.state !== 'idle' && (
              <div className="mt-4 rounded-xl border border-white/10 bg-[#181B22] p-3.5 text-xs space-y-2">
                {updateStatus.state === 'checking' && (
                  <p className="text-[#CBD2DC]">GitHub Releases üzerinden yeni sürüm kontrol ediliyor...</p>
                )}
                {updateStatus.state === 'uptodate' && (
                  <p className="text-[#22C55E]">
                    Uygulamanız güncel (v{updateStatus.currentVersion || nativeBridge.getAppVersion?.() || '1.7.0'}).
                  </p>
                )}
                {updateStatus.state === 'available' && (
                  <div className="space-y-2">
                    <p className="font-semibold text-white">
                      Yeni sürüm hazır: {updateStatus.latestVersion}
                    </p>
                    <p className="text-[#9CA3AF]">
                      Mevcut sürüm: v{updateStatus.currentVersion}. İndirip doğrudan üzerine kurabilirsiniz.
                    </p>
                    <button
                      type="button"
                      onClick={handleDownloadUpdate}
                      className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-[#E11D2E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#F43F4E] cursor-pointer"
                    >
                      <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>İndir ve Güncelle</span>
                    </button>
                  </div>
                )}
                {updateStatus.state === 'downloading' && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[#E5E7EB]">
                      <span>APK indiriliyor...</span>
                      <span className="font-mono tabular-nums">%{updateStatus.progress ?? 0}</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full bg-[#E11D2E] transition-all"
                        style={{width: `${Math.min(100, Math.max(0, updateStatus.progress ?? 0))}%`}}
                      />
                    </div>
                  </div>
                )}
                {updateStatus.state === 'installing' && (
                  <p className="text-[#22C55E]">
                    APK doğrulandı, Android yükleyicisi açılıyor...
                  </p>
                )}
                {(updateStatus.state === 'permission_required' || updateStatus.state === 'error') && (
                  <p className="text-[#FCA5A5]">{updateStatus.message || 'Güncelleme tamamlanamadı.'}</p>
                )}
              </div>
            )}
          </div>
          <div className="mt-6 flex flex-wrap gap-3">
            {nativeBridge ? (
              <>
                <button
                  type="button"
                  onClick={() => nativeBridge.openAndroidAutoSettings()}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#E11D2E] px-5 py-3 text-sm font-semibold text-white hover:bg-[#F43F4E] transition-colors cursor-pointer"
                >
                  <Settings className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Android Auto Ayarları</span>
                </button>
                <button
                  type="button"
                  onClick={handleCheckUpdate}
                  disabled={updateStatus.state === 'checking' || updateStatus.state === 'downloading'}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.05] px-4 py-3 text-sm font-medium text-white hover:bg-white/[0.1] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    {updateStatus.state === 'checking'
                      ? 'Kontrol Ediliyor...'
                      : updateStatus.state === 'downloading'
                        ? 'İndiriliyor...'
                        : 'Güncellemeyi Kontrol Et'}
                  </span>
                </button>
              </>
            ) : (
              <PWAInstallButton variant="panel" />
            )}
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#121419] p-6">
          <div>
            <div className="flex items-center gap-2.5 text-[#E11D2E]">
              <Bluetooth className="h-5 w-5" aria-hidden="true" />
              <h2 className="font-display text-lg font-semibold text-[#F1F3F5]">
                Bluetooth / Eşleşmiş Cihazlar
              </h2>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-[#CBD2DC]">
              {nativeBridge
                ? 'Telefonunuzla eşleşmiş Bluetooth cihazlarını (Opel Mokka, OBD-II adaptörü vb.) doğrudan buradan görebilirsiniz.'
                : 'Standart ses Bluetooth bağlantısı telefon ayarlarından yapılır. Aracınızın motor/hata verilerine erişmek için uyumlu bir BLE ELM327 OBD-II adaptörü tarayabilirsiniz.'}
            </p>
            <p className="mt-2 text-xs text-[#9AA4B2]">
              Bağlantı modu: <span className={bluetoothStatusClass}>{bluetoothStatusLabel}</span>
            </p>

            {pairedDevices.length > 0 && (
              <ul className="mt-3 divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-[#090A0D] px-4">
                {pairedDevices.map((dev) => (
                  <li key={`${dev.address}-${dev.name}`} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#F1F3F5] truncate">{dev.name}</p>
                      <p className="font-mono text-[11px] text-[#9AA4B2]">{dev.address}</p>
                    </div>
                    <span className="text-xs text-[#22C55E] whitespace-nowrap">Eşleşmiş</span>
                  </li>
                ))}
              </ul>
            )}

            {btDeviceName && (
              <p className="mt-3 rounded-xl border border-[#22C55E]/30 bg-[#22C55E]/10 px-4 py-2.5 text-xs text-[#86EFAC]">
                Seçilen cihaz: <strong>{btDeviceName}</strong>
              </p>
            )}
            {btError && (
              <p className="mt-3 rounded-xl border border-[#F59E0B]/30 bg-[#F59E0B]/10 px-4 py-2.5 text-xs text-[#FCD34D]">
                {btError}
              </p>
            )}
          </div>
          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => void handleScanBluetooth()}
              disabled={btLoading}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.05] px-5 py-3 text-sm font-medium text-white hover:bg-white/[0.1] disabled:opacity-50 transition-colors cursor-pointer"
            >
              <Bluetooth className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {nativeBridge
                  ? 'Eşleşmiş Cihazları Göster'
                  : btLoading
                    ? 'Taranıyor...'
                    : 'Bluetooth Cihaz Ara'}
              </span>
            </button>
            {nativeBridge && (
              <button
                type="button"
                onClick={() => nativeBridge.openBluetoothSettings()}
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-white/10 px-4 py-3 text-sm font-medium text-[#CBD2DC] hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer"
              >
                <Settings className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Sistem Bluetooth</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Honest Android Auto Technical Guide & Troubleshooting */}
      <section className="rounded-2xl border border-white/[0.08] bg-[#121419] p-6 space-y-6">
        <div>
          <h2 className="font-display text-xl font-semibold text-[#F1F3F5]">
            Android Auto Ekranında Görünmüyorsa Ne Yapmalı?
          </h2>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-[#CBD2DC]">
            Güncel Android Auto sürümlerinde, <strong>Bilinmeyen kaynaklar</strong> açık olsa bile dosya yöneticisinden kurulan <em>şablon (TEMPLATE)</em> tabanlı uygulamalar Google doğrulayıcısı tarafından gizlenebilir. Sırayla şu kontrolleri yapın:
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-3 border-t border-white/[0.06] pt-6">
          <div className="space-y-2">
            <p className="font-mono text-xs text-[#FF6B78]">01</p>
            <h3 className="font-display text-base font-semibold text-[#F1F3F5]">
              Başlatıcıyı Özelleştir
            </h3>
            <p className="text-sm leading-relaxed text-[#9AA4B2]">
              Telefonda <strong>Ayarlar → Bağlı Cihazlar → Android Auto → Başlatıcıyı özelleştir</strong> ekranında <strong>Mokka Kokpit</strong> kutusunun işaretli olduğundan emin olun.
            </p>
          </div>

          <div className="space-y-2">
            <p className="font-mono text-xs text-[#FF6B78]">02</p>
            <h3 className="font-display text-base font-semibold text-[#F1F3F5]">
              Önbelleği Temizle & Yeniden Bağlan
            </h3>
            <p className="text-sm leading-relaxed text-[#9AA4B2]">
              <strong>Ayarlar → Uygulamalar → Android Auto → Durdurmaya zorla</strong> ve <strong>Önbelleği temizle</strong> yapın. Önce Google Play Store&apos;u açıp ardından Mokka&apos;ya bağlanın.
            </p>
          </div>

          <div className="space-y-2">
            <p className="font-mono text-xs text-[#FF6B78]">03</p>
            <h3 className="font-display text-base font-semibold text-[#F1F3F5]">
              Kesin Çözüm (İmza Kaynağı)
            </h3>
            <p className="text-sm leading-relaxed text-[#9AA4B2]">
              Android Auto yine gizliyorsa APK&apos;yı <strong>KingInstaller (Shizuku)</strong> üzerinden Play Store kaynaklı gibi kurun veya Google Play Console <strong>Dahili Test</strong> kanalından yükleyin.
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-[#E11D2E]/35 bg-[#181B22] p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h3 className="font-display text-base font-semibold text-[#F1F3F5]">
                Android Auto APK Projesini İndir (.zip)
              </h3>
              <p className="text-xs leading-relaxed text-[#9AA4B2] max-w-2xl">
                v1.8.3 paketi; Fermata Auto / Screen2Auto için otomatik araç ekranı ölçeği, yatay çok sütunlu yerleşim, Android Auto yüksek çözünürlüklü ızgara ikonları, araç Bluetooth uyumlu Telsiz ve sabit APK imzasını içerir.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleDownloadZip()}
              disabled={zipDownloading}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#E11D2E] px-5 py-3 text-sm font-semibold text-white hover:bg-[#F43F4E] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{zipDownloading ? 'Doğrulanıyor...' : 'APK Projesini İndir'}</span>
            </button>
          </div>
          {zipStatus && (
            <p className={`text-xs font-medium ${zipStatus.type === 'ok' ? 'text-[#22C55E]' : 'text-[#F87171]'}`}>
              {zipStatus.text}
            </p>
          )}
        </div>

        <div className="rounded-xl border border-white/[0.08] bg-[#090A0D] overflow-hidden">
          <div className="flex items-center justify-between gap-4 border-b border-white/[0.06] px-4 py-2.5">
            <span className="font-mono text-xs text-[#9AA4B2]">AndroidManifest.xml (Başlangıç Şablonu)</span>
            <button
              type="button"
              onClick={() => void handleCopySnippet()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium text-[#CBD2DC] hover:bg-white/[0.08] hover:text-white cursor-pointer"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-[#22C55E]" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? 'Kopyalandı' : 'Kopyala'}</span>
            </button>
          </div>
          <pre className="overflow-x-auto p-4 font-mono text-xs leading-relaxed text-[#CBD2DC]">
            <code>{ANDROID_AUTO_STARTER_SNIPPET}</code>
          </pre>
        </div>
      </section>

      {/* Backup & Restore */}
      <section className="rounded-2xl border border-white/[0.08] bg-[#121419] p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#F1F3F5]">Veri Yedekleme (JSON)</h2>
            <p className="mt-1 text-sm text-[#9AA4B2]">
              Tüm kayıtlarınız yalnızca bu cihazda saklanır. Telefon değiştirirken dışa aktarıp geri yükleyebilirsiniz.
            </p>
            {backupMsg && <p className="mt-2 text-xs font-medium text-[#FF6B78]">{backupMsg}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-white/[0.08] px-4 py-2 text-sm font-medium text-white hover:bg-white/[0.14] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Yedeği İndir</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/15 px-4 py-2 text-sm font-medium text-[#CBD2DC] hover:bg-white/[0.05] hover:text-white transition-colors whitespace-nowrap cursor-pointer"
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              <span>Yedek Yükle</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json"
              onChange={(e) => void handleImportFile(e)}
              className="hidden"
            />
          </div>
        </div>
      </section>
    </div>
  );
};
