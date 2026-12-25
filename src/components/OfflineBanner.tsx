import {WifiOff} from 'lucide-react';
import React from 'react';
import {useOnlineStatus} from '../hooks/useOnlineStatus';

export const OfflineBanner: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-20 left-4 right-4 z-50 md:bottom-6 md:left-auto md:right-6 md:w-auto flex items-center gap-2.5 rounded-xl border border-[#F59E0B]/40 bg-[#1B160B] px-4 py-2.5 text-xs font-medium text-[#FCD34D]"
    >
      <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>Çevrimdışı mod — Kayıtlı araç verileri ve önbellek kullanılıyor.</span>
    </div>
  );
};
