import {useEffect, useState} from 'react';

export interface DeviceTelemetry {
  batteryPct: number | null;
  isCharging: boolean | null;
  pairedBluetoothCount: number | null;
  accelG: number | null;
  sourceLabel: string;
}

interface AndroidBridgeTelemetry {
  isNativeAndroid?: () => boolean;
  getDeviceTelemetryJson?: () => string;
}

interface BatteryManagerLike {
  level: number;
  charging: boolean;
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener: (type: string, listener: () => void) => void;
}

export function useDeviceTelemetry(): DeviceTelemetry {
  const [state, setState] = useState<DeviceTelemetry>({
    batteryPct: null,
    isCharging: null,
    pairedBluetoothCount: null,
    accelG: null,
    sourceLabel: 'Cihaz sensörleri',
  });

  useEffect(() => {
    const bridge = (window as unknown as {AndroidBridge?: AndroidBridgeTelemetry}).AndroidBridge;
    let intervalId: number | null = null;

    if (bridge && typeof bridge.getDeviceTelemetryJson === 'function') {
      const readNative = () => {
        try {
          const data = JSON.parse(bridge.getDeviceTelemetryJson!()) as {
            batteryPct?: number;
            isCharging?: boolean;
            pairedBtCount?: number;
            accelG?: number;
          };
          setState({
            batteryPct: typeof data.batteryPct === 'number' && data.batteryPct >= 0 ? data.batteryPct : null,
            isCharging: typeof data.isCharging === 'boolean' ? data.isCharging : null,
            pairedBluetoothCount: typeof data.pairedBtCount === 'number' && data.pairedBtCount >= 0 ? data.pairedBtCount : null,
            accelG: typeof data.accelG === 'number' ? data.accelG : null,
            sourceLabel: 'Android cihaz sensörleri',
          });
        } catch {
          // Ignore malformed bridge read
        }
      };
      readNative();
      intervalId = window.setInterval(readNative, 2000);
      return () => {
        if (intervalId !== null) window.clearInterval(intervalId);
      };
    }

    // Browser Battery API fallback (Chromium)
    let batteryRef: BatteryManagerLike | null = null;
    const updateBattery = () => {
      if (!batteryRef) return;
      setState((prev) => ({
        ...prev,
        batteryPct: Math.round(batteryRef!.level * 100),
        isCharging: batteryRef!.charging,
        sourceLabel: 'Tarayıcı sensörleri',
      }));
    };

    const nav = navigator as unknown as {getBattery?: () => Promise<BatteryManagerLike>};
    if (typeof nav.getBattery === 'function') {
      nav.getBattery()
        .then((bm) => {
          batteryRef = bm;
          updateBattery();
          bm.addEventListener('levelchange', updateBattery);
          bm.addEventListener('chargingchange', updateBattery);
        })
        .catch(() => {});
    }

    const onMotion = (e: DeviceMotionEvent) => {
      const acc = e.acceleration;
      if (acc && (acc.x !== null || acc.y !== null || acc.z !== null)) {
        const mag = Math.hypot(acc.x ?? 0, acc.y ?? 0, acc.z ?? 0) / 9.81;
        setState((prev) => ({...prev, accelG: Number(mag.toFixed(2))}));
      }
    };
    window.addEventListener('devicemotion', onMotion);

    return () => {
      if (intervalId !== null) window.clearInterval(intervalId);
      if (batteryRef) {
        batteryRef.removeEventListener('levelchange', updateBattery);
        batteryRef.removeEventListener('chargingchange', updateBattery);
      }
      window.removeEventListener('devicemotion', onMotion);
    };
  }, []);

  return state;
}
