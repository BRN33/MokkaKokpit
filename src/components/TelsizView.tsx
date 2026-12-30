import {Mic, MicOff, Power, Radio, ShieldCheck, Smartphone, Users, Volume2} from 'lucide-react';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {useLocalStorage} from '../hooks/useLocalStorage';

interface TelsizPeer {
  id: string;
  name: string;
}

interface TelsizState {
  active: boolean;
  talking: boolean;
  channel: string;
  nickname: string;
  permissionsGranted: boolean;
  peers: TelsizPeer[];
  incomingActive: boolean;
  incomingSpeaker: string;
  incomingLevel: number;
  selfTest?: 'idle' | 'recording' | 'playing' | 'done';
  micLevel?: number;
  message?: string;
  error?: string;
}

interface SystemRadioState {
  locationEnabled: boolean;
  locationPermission: boolean;
  bluetoothEnabled: boolean;
  wifiEnabled: boolean;
}

interface AndroidTelsizBridge {
  isNativeAndroid?: () => boolean;
  hasTelsizPermissions?: () => boolean;
  requestTelsizPermissions?: () => void;
  startTelsiz?: (channel: string, nickname: string) => void;
  stopTelsiz?: () => void;
  startTelsizTalking?: () => void;
  stopTelsizTalking?: () => void;
  getTelsizStateJson?: () => string;
  startTelsizSelfTest?: () => void;
  stopTelsizSelfTest?: () => void;
  getSystemStateJson?: () => string;
}

function getTelsizBridge(): AndroidTelsizBridge | null {
  if (typeof window === 'undefined') return null;
  const candidate = (window as unknown as {AndroidBridge?: AndroidTelsizBridge}).AndroidBridge;
  return candidate && typeof candidate.startTelsiz === 'function' ? candidate : null;
}

function sanitizeChannel(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 16);
}

const DEFAULT_NICK = `Mokka-${Math.floor(100 + Math.random() * 899)}`;

const INITIAL_STATE: TelsizState = {
  active: false,
  talking: false,
  channel: 'genel',
  nickname: DEFAULT_NICK,
  permissionsGranted: false,
  peers: [],
  incomingActive: false,
  incomingSpeaker: '',
  incomingLevel: 0,
  micLevel: 0,
};

export const TelsizView: React.FC = () => {
  const [bridge] = useState<AndroidTelsizBridge | null>(() => getTelsizBridge());
  const [channel, setChannel] = useLocalStorage<string>('mokka.telsiz.channel.v1', 'genel');
  const [nickname, setNickname] = useLocalStorage<string>('mokka.telsiz.nick.v1', DEFAULT_NICK);
  const [tapMode, setTapMode] = useLocalStorage<boolean>('mokka.telsiz.tapmode.v1', true);

  const [state, setState] = useState<TelsizState>(INITIAL_STATE);
  const [radioState, setRadioState] = useState<SystemRadioState | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const pendingStartRef = useRef<'network' | 'selftest' | null>(null);

  const safeChannel = sanitizeChannel(channel) || 'genel';
  const safeNickname = nickname.trim().slice(0, 20) || 'Mokka';

  const applyEvent = useCallback((detail: Partial<TelsizState>) => {
    setState((prev) => ({
      ...prev,
      ...detail,
      peers: Array.isArray(detail.peers) ? detail.peers : prev.peers,
      micLevel: typeof detail.micLevel === 'number' ? detail.micLevel : prev.micLevel,
    }));
    if (detail.error) {
      setErrorMsg(detail.error);
      setStatusMsg(null);
    } else {
      setErrorMsg(null);
      if (detail.message) setStatusMsg(detail.message);
    }
  }, []);

  useEffect(() => {
    if (!bridge) return;
    try {
      const raw = bridge.getTelsizStateJson?.();
      if (raw) {
        applyEvent(JSON.parse(raw) as Partial<TelsizState>);
      }
      const sysRaw = bridge.getSystemStateJson?.();
      if (sysRaw) {
        setRadioState(JSON.parse(sysRaw) as SystemRadioState);
      }
    } catch {
      // İlk durum okunamadıysa varsayılanla devam et
    }

    const onTelsizEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<Partial<TelsizState>>).detail;
      if (!detail || typeof detail !== 'object') return;
      applyEvent(detail);

      if (pendingStartRef.current === 'network' && detail.permissionsGranted && !detail.active) {
        pendingStartRef.current = null;
        bridge.startTelsiz?.(safeChannel, safeNickname);
      } else if (pendingStartRef.current === 'selftest' && detail.permissionsGranted) {
        pendingStartRef.current = null;
        bridge.startTelsizSelfTest?.();
      }
    };

    const onSystemState = (ev: Event) => {
      const detail = (ev as CustomEvent<SystemRadioState>).detail;
      if (detail && typeof detail === 'object') {
        setRadioState(detail);
      }
    };

    window.addEventListener('mokka-telsiz-event', onTelsizEvent);
    window.addEventListener('mokka-system-state-updated', onSystemState);
    return () => {
      window.removeEventListener('mokka-telsiz-event', onTelsizEvent);
      window.removeEventListener('mokka-system-state-updated', onSystemState);
    };
  }, [applyEvent, bridge, safeChannel, safeNickname]);

  const handleTogglePower = () => {
    if (!bridge) return;
    setErrorMsg(null);

    if (state.active) {
      pendingStartRef.current = null;
      bridge.stopTelsiz?.();
      return;
    }

    if (!bridge.hasTelsizPermissions?.()) {
      pendingStartRef.current = 'network';
      setStatusMsg('Mikrofon ve yakın cihaz izinleri isteniyor...');
      bridge.requestTelsizPermissions?.();
      return;
    }

    bridge.startTelsiz?.(safeChannel, safeNickname);
  };

  const handleSelfTest = () => {
    if (!bridge) return;
    setErrorMsg(null);
    if (state.selfTest === 'recording' || state.selfTest === 'playing') {
      bridge.stopTelsizSelfTest?.();
      return;
    }
    if (!bridge.hasTelsizPermissions?.()) {
      pendingStartRef.current = 'selftest';
      setStatusMsg('Yankı testi için mikrofon ve yakın cihaz izinleri isteniyor...');
      bridge.requestTelsizPermissions?.();
      return;
    }
    bridge.startTelsizSelfTest?.();
  };

  const handleStartTalk = () => {
    if (!bridge || !state.active) return;
    bridge.startTelsizTalking?.();
  };

  const handleStopTalk = () => {
    if (!bridge) return;
    bridge.stopTelsizTalking?.();
  };

  const handlePttPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!bridge || !state.active) return;
    if (tapMode) {
      e.preventDefault();
      if (state.talking) handleStopTalk();
      else handleStartTalk();
      return;
    }
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Eski WebView sürümleri desteklemeyebilir
    }
    handleStartTalk();
  };

  const handlePttPointerUp = () => {
    if (!tapMode && state.talking) {
      handleStopTalk();
    }
  };

  const selfTestActive = state.selfTest === 'recording' || state.selfTest === 'playing';
  const activeLevel =
    state.talking || selfTestActive
      ? state.micLevel ?? 0
      : state.incomingActive
        ? state.incomingLevel
        : 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2.5">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-white">
            Konvoy Telsizi
          </h1>
          <p className="mt-0.5 text-xs sm:text-sm text-[#9CA3AF]">
            İnternetsiz P2P sesli iletişim (Bluetooth LE keşif + Wi-Fi Direct mesh · ~15–50 m).
          </p>
        </div>
        {bridge && (
          <div className="flex items-center gap-2 text-xs text-[#D1D5DB]">
            <span
              className={`inline-block h-2.5 w-2.5 rounded-full ${
                state.active ? 'bg-[#22C55E]' : 'bg-[#6B7280]'
              }`}
              aria-hidden="true"
            />
            <span>{state.active ? `Kanal: #${state.channel}` : 'Telsiz kapalı'}</span>
          </div>
        )}
      </div>

      {!bridge && (
        <section className="rounded-2xl border border-[#E11D2E]/35 bg-[#121419] p-5 flex items-start gap-3">
          <Smartphone className="h-5 w-5 text-[#E11D2E] shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <h2 className="font-display text-base font-semibold text-white">
              Android APK Gerekli
            </h2>
            <p className="text-xs leading-relaxed text-[#D1D5DB]">
              İnternetsiz P2P telsiz (Google Nearby Connections) tarayıcıda çalışmaz; yalnızca telefona kurulu{' '}
              <strong>Mokka Kokpit APK v1.8.0+</strong> uygulamasında aktiftir.
            </p>
          </div>
        </section>
      )}

      <section className="grid grid-cols-1 gap-4 md:grid-cols-12 items-stretch">
        {/* Left: Channel & Power Settings */}
        <div className="md:col-span-5 flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#121419] p-4 sm:p-5 space-y-4">
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-[#E11D2E]">
              <Radio className="h-5 w-5" aria-hidden="true" />
              <h2 className="font-display text-lg font-semibold text-white">Kanal ve Kimlik</h2>
            </div>

            <div>
              <label htmlFor="telsiz-channel" className="block text-xs font-medium text-[#9CA3AF]">
                Kanal Kodu (yalnızca aynı koddaki araçlar duyar)
              </label>
              <input
                id="telsiz-channel"
                type="text"
                value={channel}
                disabled={state.active}
                onChange={(e) => setChannel(sanitizeChannel(e.target.value))}
                placeholder="Örn: mokka34"
                maxLength={16}
                className="mt-1.5 w-full min-h-[46px] rounded-xl border border-white/15 bg-[#090A0D] px-4 py-2.5 font-mono text-sm text-white placeholder:text-[#6B7280] focus:border-[#E11D2E] focus:outline-none disabled:opacity-55"
              />
            </div>

            <div>
              <label htmlFor="telsiz-nick" className="block text-xs font-medium text-[#9CA3AF]">
                Çağrı Adınız
              </label>
              <input
                id="telsiz-nick"
                type="text"
                value={nickname}
                disabled={state.active}
                onChange={(e) => setNickname(e.target.value.slice(0, 20))}
                placeholder="Örn: Siyah Mokka"
                maxLength={20}
                className="mt-1.5 w-full min-h-[46px] rounded-xl border border-white/15 bg-[#090A0D] px-4 py-2.5 text-sm text-white placeholder:text-[#6B7280] focus:border-[#E11D2E] focus:outline-none disabled:opacity-55"
              />
            </div>

            <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-[#181B22] px-4 py-3">
              <div>
                <p className="text-xs font-medium text-white">Dokun-Konuş Modu</p>
                <p className="text-[11px] text-[#9CA3AF]">
                  {tapMode
                    ? 'Tek dokunuşla açıp kapatır (sürüşte kolay).'
                    : 'Basılı tuttuğunuz sürece ses gönderir.'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={tapMode}
                onClick={() => setTapMode((v) => !v)}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  tapMode ? 'bg-[#E11D2E]' : 'bg-white/20'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${
                    tapMode ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {bridge && radioState && (
              <div className="grid grid-cols-3 gap-2 text-[11px]">
                {[
                  {label: 'Konum', ok: radioState.locationEnabled},
                  {label: 'Bluetooth', ok: radioState.bluetoothEnabled},
                  {label: 'Wi-Fi', ok: radioState.wifiEnabled},
                ].map((item) => (
                  <div
                    key={item.label}
                    className={`flex items-center justify-between rounded-lg border px-2.5 py-2 ${
                      item.ok
                        ? 'border-[#22C55E]/35 bg-[#22C55E]/10 text-[#86EFAC]'
                        : 'border-white/10 bg-[#181B22] text-[#9CA3AF]'
                    }`}
                  >
                    <span className="truncate">{item.label}</span>
                    <span className="font-mono font-semibold">{item.ok ? 'Açık' : 'Kapalı'}</span>
                  </div>
                ))}
              </div>
            )}

            <button
              type="button"
              disabled={!bridge}
              onClick={handleTogglePower}
              className={`w-full inline-flex min-h-[52px] items-center justify-center gap-2.5 rounded-xl px-5 py-3 text-sm font-semibold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                state.active
                  ? 'border border-white/15 bg-white/10 text-white hover:bg-white/15'
                  : 'bg-[#E11D2E] text-white hover:bg-[#F43F4E]'
              }`}
            >
              <Power className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{state.active ? 'Telsiz Ağını Kapat' : 'Telsiz Ağını Aç'}</span>
            </button>

            {bridge && (
              <button
                type="button"
                onClick={handleSelfTest}
                disabled={state.talking}
                className="w-full inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.04] px-4 py-2.5 text-xs font-medium text-[#E5E7EB] hover:bg-white/[0.1] disabled:opacity-45 transition-colors cursor-pointer"
              >
                <Volume2 className="h-4 w-4 shrink-0 text-[#E11D2E]" aria-hidden="true" />
                <span>
                  {state.selfTest === 'recording'
                    ? 'Kaydediliyor (3 sn)... Durdur'
                    : state.selfTest === 'playing'
                      ? 'Sesiniz Oynatılıyor... Durdur'
                      : 'Yankı Testi (Tek Telefon · 3 sn)'}
                </span>
              </button>
            )}

            {statusMsg && !errorMsg && (
              <p className="text-xs text-[#9CA3AF]">{statusMsg}</p>
            )}
            {errorMsg && (
              <p
                role="alert"
                className="rounded-xl border border-[#E11D2E]/40 bg-[#E11D2E]/10 px-3.5 py-2.5 text-xs text-[#FCA5A5]"
              >
                {errorMsg}
              </p>
            )}
          </div>
        </div>

        {/* Center/Right: Giant Driving-Safe Push-to-Talk Control */}
        <div
          data-no-swipe
          className="md:col-span-7 flex flex-col justify-between items-center rounded-2xl border border-white/[0.08] bg-[#121419] p-4 sm:p-5 text-center min-h-[240px]"
        >
          <div className="w-full flex items-center justify-between gap-2 text-xs text-[#9CA3AF]">
            <span className="inline-flex items-center gap-1.5">
              {state.incomingActive ? (
                <>
                  <Volume2 className="h-4 w-4 text-[#22C55E]" aria-hidden="true" />
                  <span className="font-semibold text-[#22C55E]">
                    Konuşuyor: {state.incomingSpeaker || 'Yakındaki Araç'}
                  </span>
                </>
              ) : state.talking ? (
                <>
                  <Mic className="h-4 w-4 text-[#E11D2E]" aria-hidden="true" />
                  <span className="font-semibold text-[#FF6B78]">Yayındasınız...</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="h-4 w-4 text-[#9CA3AF]" aria-hidden="true" />
                  <span>{state.active ? 'Konuşmaya hazır' : 'Beklemede'}</span>
                </>
              )}
            </span>
            <span className="font-mono tabular-nums text-[#E5E7EB]">
              {state.peers.length} bağlı
            </span>
          </div>

          <button
            type="button"
            disabled={!bridge || !state.active}
            onPointerDown={handlePttPointerDown}
            onPointerUp={handlePttPointerUp}
            onPointerCancel={handlePttPointerUp}
            onPointerLeave={handlePttPointerUp}
            className={`car-ptt-btn my-4 flex h-40 w-40 sm:h-44 sm:w-44 touch-none select-none flex-col items-center justify-center gap-2 rounded-full border-4 transition-all cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
              state.talking
                ? 'border-[#FF6B78] bg-[#E11D2E] text-white scale-[1.03] shadow-[0_0_48px_rgba(225,29,46,0.55)]'
                : state.incomingActive
                  ? 'border-[#22C55E] bg-[#22C55E]/15 text-[#86EFAC] shadow-[0_0_36px_rgba(34,197,94,0.3)]'
                  : 'border-[#E11D2E]/60 bg-[#181B22] text-white hover:border-[#E11D2E] hover:bg-[#1E222B]'
            }`}
            aria-label={state.talking ? 'Konuşmayı bitir' : 'Konuşmak için dokun veya basılı tut'}
          >
            {state.active ? (
              <Mic className="h-12 w-12" aria-hidden="true" />
            ) : (
              <MicOff className="h-12 w-12 text-[#6B7280]" aria-hidden="true" />
            )}
            <span className="font-display text-base font-semibold tracking-tight">
              {state.talking
                ? tapMode
                  ? 'BİTİR'
                  : 'KONUŞULUYOR'
                : tapMode
                  ? 'DOKUN-KONUŞ'
                  : 'BAS-KONUŞ'}
            </span>
          </button>

          {/* Real-time Audio Level Bar */}
          <div className="w-full max-w-sm space-y-1.5">
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
              <div
                className={`h-full transition-all duration-100 ${
                  state.incomingActive ? 'bg-[#22C55E]' : 'bg-[#E11D2E]'
                }`}
                style={{width: `${Math.min(100, Math.max(0, activeLevel))}%`}}
              />
            </div>
            <p className="text-[11px] text-[#9CA3AF]">
              {state.talking
                ? 'Sesiniz Bluetooth LE / Wi-Fi Direct üzerinden gönderiliyor.'
                : state.incomingActive
                  ? 'Gelen ses araç hoparlörlerine (Bluetooth) aktarılıyor.'
                  : 'Kablolu Android Auto ile Wi-Fi Direct daha stabil ve uzun menzilli çalışır.'}
            </p>
          </div>
        </div>
      </section>

      {/* Connected Peers List */}
      <section className="rounded-2xl border border-white/[0.08] bg-[#121419] p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[#E11D2E]">
            <Users className="h-5 w-5" aria-hidden="true" />
            <h2 className="font-display text-lg font-semibold text-white">Bağlı Araçlar</h2>
          </div>
          <span className="font-mono text-xs tabular-nums text-[#9CA3AF]">
            {state.peers.length} / 6
          </span>
        </div>

        {state.peers.length === 0 ? (
          <p className="text-sm text-[#9CA3AF]">
            {state.active
              ? `Kanal #${state.channel} üzerinde yakındaki Mokka Kokpit kullanıcıları aranıyor... Bluetooth, Wi-Fi ve Konum açık olmalıdır.`
              : 'Telsiz ağını açtığınızda aynı kanal kodunu giren yakındaki Android telefonlar eşleşme gerekmeden otomatik bağlanır.'}
          </p>
        ) : (
          <ul className="grid grid-cols-2 md:grid-cols-3 gap-3">
            {state.peers.map((peer) => {
              const isSpeaking = state.incomingActive && state.incomingSpeaker === peer.name;
              return (
                <li
                  key={peer.id}
                  className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 ${
                    isSpeaking
                      ? 'border-[#22C55E]/60 bg-[#22C55E]/10'
                      : 'border-white/[0.07] bg-[#181B22]'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white truncate">{peer.name}</p>
                    <p className="text-[11px] text-[#9CA3AF]">
                      {isSpeaking ? 'Konuşuyor...' : 'Bağlı'}
                    </p>
                  </div>
                  <span
                    className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                      isSpeaking ? 'bg-[#22C55E]' : 'bg-[#E11D2E]'
                    }`}
                    aria-hidden="true"
                  />
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
};
