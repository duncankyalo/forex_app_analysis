import { useState } from 'react';
import { Smartphone, Download, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        onClick={handleClick}
        className={`inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 ${
          compact
            ? 'px-2.5 py-1.5 text-xs border border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300 hover:bg-amber-500/25'
            : 'w-full px-3 py-2 text-xs bg-amber-500 hover:bg-amber-400 text-stone-950 font-semibold'
        }`}
      >
        {isInstallable ? <Download className="w-3.5 h-3.5" /> : <Smartphone className="w-3.5 h-3.5" />}
        <span>{compact ? 'Get App' : 'Download for Phone'}</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-sm rounded-xl border border-stone-200 dark:border-emerald-900/60 bg-white dark:bg-[#0D211B] p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                  Install Aitken Trade on Your Phone
                </h3>
                <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                  Run it full-screen like a native mobile app with offline access.
                </p>
              </div>
              <button
                onClick={() => setShowGuide(false)}
                className="p-1 text-stone-400 hover:text-stone-900 dark:hover:text-stone-100"
                aria-label="Close install instructions"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="text-xs text-stone-700 dark:text-stone-300 space-y-2 list-decimal pl-4 leading-relaxed">
                <li>Open this page in <strong>Safari</strong> on your iPhone or iPad.</li>
                <li>Tap the <strong>Share</strong> icon in the bottom toolbar.</li>
                <li>Scroll down and tap <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.</li>
              </ol>
            ) : (
              <div className="space-y-3 text-xs text-stone-700 dark:text-stone-300 leading-relaxed">
                <p>
                  <strong>Android (Chrome):</strong> Tap the three-dot menu (<strong>⋮</strong>) in the top right and select <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                </p>
                <p>
                  <strong>iPhone (Safari):</strong> Tap the <strong>Share</strong> button and choose <strong>Add to Home Screen</strong>.
                </p>
                <p>
                  <strong>Desktop (Chrome / Edge):</strong> Click the install icon in the browser address bar to pin Aitken Trade.
                </p>
              </div>
            )}

            <button
              onClick={() => setShowGuide(false)}
              className="w-full py-2 text-xs font-semibold rounded-md bg-amber-500 hover:bg-amber-400 text-stone-950 transition-colors"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </>
  );
}
