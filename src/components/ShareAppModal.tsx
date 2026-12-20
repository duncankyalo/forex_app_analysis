import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  Lock,
  MessageCircle,
  QrCode,
  RefreshCw,
  Share2,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';

interface ShareAppModalProps {
  open: boolean;
  onClose: () => void;
}

interface GeneratedInvite {
  code: string;
  shareUrl: string;
  qrSvg: string;
  expiresAt: string;
  maxUses: number;
  usedCount: number;
}

export function ShareAppModal({ open, onClose }: ShareAppModalProps) {
  const [shareToken, setShareToken] = useState<string | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [activeCount, setActiveCount] = useState(0);

  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [expiresHours, setExpiresHours] = useState<number>(168); // 7 days
  const [maxUses, setMaxUses] = useState<number>(5);
  const [invite, setInvite] = useState<GeneratedInvite | null>(null);
  const [generating, setGenerating] = useState(false);
  const [copiedId, setCopiedId] = useState('');

  const fetchStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      const r = await fetch('/api/share/status', { cache: 'no-store' });
      const d = (await r.json()) as { needsSetup?: boolean; activeInvites?: number };
      setNeedsSetup(Boolean(d.needsSetup));
      setActiveCount(Number(d.activeInvites || 0));
    } catch {
      setErrorMsg('Could not check share lock status.');
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setErrorMsg('');
    void fetchStatus();
  }, [open, fetchStatus]);

  const generateInvite = useCallback(
    async (token: string, hrs = expiresHours, uses = maxUses) => {
      setGenerating(true);
      setErrorMsg('');
      try {
        const resp = await fetch('/api/share/create-invite', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            expiresHours: hrs,
            maxUses: uses,
            origin: window.location.origin,
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as GeneratedInvite & { error?: string };
        if (!resp.ok || !data.shareUrl) {
          if (resp.status === 401) {
            setShareToken(null);
            setInvite(null);
          }
          setErrorMsg(data.error || 'Could not generate invite link.');
          return;
        }
        setInvite(data);
        void fetchStatus();
      } catch {
        setErrorMsg('Network error creating invite link.');
      } finally {
        setGenerating(false);
      }
    },
    [expiresHours, maxUses, fetchStatus],
  );

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const trimmed = pin.trim();
    if (!trimmed) {
      setErrorMsg(needsSetup ? 'Choose a share lock code (4+ characters).' : 'Enter your share lock code.');
      return;
    }
    if (needsSetup) {
      if (trimmed.length < 4) {
        setErrorMsg('Share lock code must be at least 4 characters.');
        return;
      }
      if (trimmed !== confirmPin.trim()) {
        setErrorMsg('Codes do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const endpoint = needsSetup ? '/api/share/setup' : '/api/share/unlock';
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: trimmed }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        token?: string;
        error?: string;
        needsSetup?: boolean;
      };
      if (!resp.ok || !data.token) {
        if (data.needsSetup) setNeedsSetup(true);
        setErrorMsg(data.error || 'Incorrect share code.');
        return;
      }
      setPin('');
      setConfirmPin('');
      setShareToken(data.token);
      setNeedsSetup(false);
      void generateInvite(data.token, expiresHours, maxUses);
    } catch {
      setErrorMsg('Could not reach server.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevokeAll = async () => {
    if (!shareToken) return;
    setErrorMsg('');
    try {
      const resp = await fetch('/api/share/revoke-all', {
        method: 'POST',
        headers: { Authorization: `Bearer ${shareToken}` },
      });
      if (!resp.ok) {
        setErrorMsg('Could not revoke active links.');
        return;
      }
      setInvite(null);
      setActiveCount(0);
    } catch {
      setErrorMsg('Network error revoking links.');
    }
  };

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(''), 1800);
    } catch {
      // ignore clipboard refusal
    }
  };

  const handleNativeShare = async () => {
    if (!invite) return;
    const shareText = `Open Aitken Trade using my protected invite link (code ${invite.code}):`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Aitken Trade',
          text: shareText,
          url: invite.shareUrl,
        });
      } catch {
        // user dismissed share sheet
      }
    } else {
      void copyText('link', invite.shareUrl);
    }
  };

  if (!open) return null;

  const qrSrc = invite?.qrSvg
    ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(invite.qrSvg)}`
    : '';

  const whatsappHref = invite
    ? `https://wa.me/?text=${encodeURIComponent(
        `Try Aitken Trade! Open this protected link on your phone and tap "Download for Phone":\n${invite.shareUrl}\nInvite code: ${invite.code}`,
      )}`
    : '#';

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md max-h-[92vh] overflow-y-auto rounded-xl border border-amber-500/35 theme-surface shadow-2xl p-6 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
              Coded Invite Link &amp; QR
            </p>
            <h2 className="font-display text-2xl font-semibold text-stone-900 dark:text-stone-50 mt-0.5">
              Share Aitken Trade
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="p-1.5 text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 rounded-md"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {!shareToken ? (
          <form onSubmit={(e) => void handleUnlock(e)} className="space-y-4" autoComplete="off">
            <p className="text-xs text-stone-600 dark:text-stone-300 leading-relaxed">
              {statusLoading
                ? 'Checking share vault...'
                : needsSetup
                  ? 'First-time setup: choose a private Share Lock Code so only you can create coded invite links.'
                  : 'Enter your Share Lock Code to generate a protected invite link and scannable QR code.'}
            </p>

            <div className="space-y-1.5">
              <label htmlFor="share-lock-pin" className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                {needsSetup ? 'Create Share Lock Code' : 'Share Lock Code'}
              </label>
              <div className="relative">
                <input
                  id="share-lock-pin"
                  type={showPin ? 'text' : 'password'}
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  onPaste={(e) => e.preventDefault()}
                  placeholder={needsSetup ? 'Min 4 characters' : 'Enter share lock code'}
                  className="w-full pr-10 px-3.5 py-2.5 text-sm font-mono tracking-widest rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/35 text-stone-900 dark:text-stone-100 placeholder:tracking-normal focus:outline-none focus:border-amber-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPin((s) => !s)}
                  aria-label={showPin ? 'Hide code' : 'Show code'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-stone-900 dark:hover:text-stone-100"
                >
                  {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {needsSetup && (
              <div className="space-y-1.5">
                <label htmlFor="share-lock-confirm" className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                  Confirm Share Lock Code
                </label>
                <input
                  id="share-lock-confirm"
                  type={showPin ? 'text' : 'password'}
                  value={confirmPin}
                  onChange={(e) => setConfirmPin(e.target.value)}
                  onPaste={(e) => e.preventDefault()}
                  placeholder="Re-enter code"
                  className="w-full px-3.5 py-2.5 text-sm font-mono tracking-widest rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/35 text-stone-900 dark:text-stone-100 placeholder:tracking-normal focus:outline-none focus:border-amber-500"
                />
              </div>
            )}

            {errorMsg && (
              <div className="rounded-md border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || statusLoading}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-md bg-amber-500 hover:bg-amber-400 text-stone-950 text-xs font-semibold disabled:opacity-50 transition-colors"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>
                {submitting
                  ? 'Verifying...'
                  : needsSetup
                    ? 'Set Code & Create Link'
                    : 'Unlock Share Controls'}
              </span>
            </button>

            <div className="pt-3 border-t border-stone-200 dark:border-white/10 flex items-center gap-2 text-[11px] text-stone-500 dark:text-stone-400">
              <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
              <span>Friends receive their own revocable invite code — your main site passcode stays secret.</span>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            {/* Expiry & Limit Controls */}
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-stone-600 dark:text-stone-400">Expires In</span>
                <select
                  value={expiresHours}
                  onChange={(e) => setExpiresHours(Number(e.target.value))}
                  className="w-full px-2.5 py-2 text-xs rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-900 dark:text-stone-100"
                >
                  <option value={24}>24 Hours</option>
                  <option value={168}>7 Days</option>
                  <option value={720}>30 Days</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-stone-600 dark:text-stone-400">Max Uses</span>
                <select
                  value={maxUses}
                  onChange={(e) => setMaxUses(Number(e.target.value))}
                  className="w-full px-2.5 py-2 text-xs rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-900 dark:text-stone-100"
                >
                  <option value={1}>1 Person</option>
                  <option value={5}>5 People</option>
                  <option value={25}>25 People</option>
                  <option value={0}>Unlimited</option>
                </select>
              </label>
            </div>

            <button
              type="button"
              onClick={() => void generateInvite(shareToken, expiresHours, maxUses)}
              disabled={generating}
              className="w-full inline-flex items-center justify-center gap-2 py-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs font-semibold disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${generating ? 'animate-spin' : ''}`} />
              <span>{generating ? 'Generating...' : 'Generate New Coded Link'}</span>
            </button>

            {errorMsg && (
              <div className="rounded-md border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300">
                {errorMsg}
              </div>
            )}

            {invite && (
              <div className="space-y-4 pt-2 border-t border-stone-200 dark:border-white/10">
                {/* Local Server-Generated QR Code */}
                <div className="flex flex-col items-center gap-2">
                  <div className="p-3 rounded-xl bg-white border border-stone-200 shadow-sm">
                    {qrSrc ? (
                      <img
                        src={qrSrc}
                        alt={`QR code for invite ${invite.code}`}
                        className="w-40 h-40 object-contain"
                      />
                    ) : (
                      <QrCode className="w-32 h-32 text-stone-400" />
                    )}
                  </div>
                  <div className="text-center">
                    <div className="text-[11px] text-stone-500 dark:text-stone-400">Invite Code</div>
                    <div className="font-mono text-lg font-bold tracking-[0.18em] text-amber-600 dark:text-amber-400">
                      {invite.code}
                    </div>
                    <div className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                      {invite.maxUses === 0 ? 'Unlimited uses' : `Up to ${invite.maxUses} uses`} · Expires{' '}
                      {new Date(invite.expiresAt).toLocaleDateString()}
                    </div>
                  </div>
                </div>

                {/* Coded Share URL */}
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={invite.shareUrl}
                    aria-label="Coded share link"
                    className="flex-1 px-3 py-2 text-xs font-mono rounded-md border border-stone-300 dark:border-white/15 bg-stone-50 dark:bg-black/35 text-stone-800 dark:text-stone-200 truncate"
                  />
                  <button
                    type="button"
                    onClick={() => void copyText('link', invite.shareUrl)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md bg-stone-900 text-white dark:bg-white/15 hover:bg-stone-800 shrink-0"
                  >
                    {copiedId === 'link' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedId === 'link' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>

                {/* Quick Share Buttons */}
                <div className="grid grid-cols-2 gap-2.5">
                  <a
                    href={whatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>WhatsApp</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleNativeShare()}
                    className="inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-md bg-amber-500 hover:bg-amber-400 text-stone-950 text-xs font-semibold transition-colors"
                  >
                    <Share2 className="w-4 h-4" />
                    <span>Share Link</span>
                  </button>
                </div>
              </div>
            )}

            <div className="pt-3 border-t border-stone-200 dark:border-white/10 flex items-center justify-between gap-2 text-[11px] text-stone-500 dark:text-stone-400">
              <span>{activeCount} active invite link{activeCount === 1 ? '' : 's'}</span>
              <div className="flex items-center gap-3">
                {activeCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleRevokeAll()}
                    className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 hover:underline font-medium"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Revoke All</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setShareToken(null);
                    setInvite(null);
                  }}
                  className="text-amber-600 dark:text-amber-400 hover:underline font-medium"
                >
                  Lock
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
