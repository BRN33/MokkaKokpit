import {Download, Share, X} from 'lucide-react';
import React, {useState} from 'react';
import {usePWAInstall} from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'panel';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({variant = 'header'}) => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    if (variant === 'panel') {
      return (
        <p className="text-sm text-[#22C55E]">
          Uygulama cihazınıza kurulu ve tam ekran uygulama modunda çalışıyor.
        </p>
      );
    }
    return null;
  }

  const buttonClasses =
    variant === 'header'
      ? 'inline-flex items-center gap-2 rounded-lg bg-[#F5C400] px-4 py-2 text-xs font-semibold text-[#0B0D10] hover:bg-[#FFD329] transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[40px]'
      : 'inline-flex items-center justify-center gap-2 rounded-xl bg-[#F5C400] px-5 py-3 text-sm font-semibold text-[#0B0D10] hover:bg-[#FFD329] transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[48px]';

  if (isInstallable) {
    return (
      <button type="button" onClick={() => void install()} className={buttonClasses}>
        <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>Uygulamayı Yükle</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button type="button" onClick={() => setShowIOSGuide(true)} className={buttonClasses}>
          <Share className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{variant === 'header' ? 'Yükle' : 'iPhone Ana Ekrana Ekle'}</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
          >
            <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#13171D] p-6 text-[#F1F3F5]">
              <div className="flex items-start justify-between gap-4">
                <h3 id="ios-install-title" className="font-display text-lg font-semibold">
                  iPhone / iPad Kurulumu
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Kapat"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[#9AA4B2] hover:bg-white/5 hover:text-white cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <ol className="mt-4 space-y-3 text-sm text-[#CBD2DC]">
                <li>1. Safari alt çubuğundaki <strong>Paylaş</strong> simgesine dokunun.</li>
                <li>2. Açılan menüde aşağı kaydırıp <strong>Ana Ekrana Ekle</strong> seçeneğine basın.</li>
                <li>3. Sağ üstteki <strong>Ekle</strong> ile Mokka Kokpit simgesini oluşturun.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-6 w-full min-h-[44px] rounded-xl bg-white/10 py-2.5 text-sm font-medium text-white hover:bg-white/15 transition-colors cursor-pointer"
              >
                Anladım
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  if (variant === 'panel') {
    return (
      <p className="text-sm leading-relaxed text-[#9AA4B2]">
        Android Chrome tarayıcısında menüden (üç nokta) <strong>Ana ekrana ekle</strong> veya <strong>Uygulamayı yükle</strong> seçeneğini kullanarak çevrimdışı tam ekran kokpit olarak kurabilirsiniz.
      </p>
    );
  }

  return null;
};
