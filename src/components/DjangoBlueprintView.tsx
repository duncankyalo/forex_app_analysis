import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  FolderTree,
  Lock,
  ShieldCheck,
  Terminal,
  Unlock,
} from 'lucide-react';

interface BlueprintFile {
  path: string;
  language: string;
  summary: string;
  content: string;
}

interface VaultPayload {
  tree: string;
  setup: string;
  files: BlueprintFile[];
  syncedAt?: string;
  syncedFeatures?: string[];
}

export function DjangoBlueprintView() {
  // Vault token kept strictly in React memory (never persisted in localStorage)
  const [vaultToken, setVaultToken] = useState<string | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [fileCount, setFileCount] = useState(0);

  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [blockNotice, setBlockNotice] = useState('');

  const [payload, setPayload] = useState<VaultPayload | null>(null);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [selectedPath, setSelectedPath] = useState<string>('manage.py');
  const [copiedId, setCopiedId] = useState<string>('');
  const [showTreeTab, setShowTreeTab] = useState<'structure' | 'files' | 'setup'>('files');

  const flashNotice = useCallback((msg: string) => {
    setBlockNotice(msg);
    window.setTimeout(() => setBlockNotice(''), 2400);
  }, []);

  const blockClipboard = (label: string) => (e: React.SyntheticEvent) => {
    e.preventDefault();
    flashNotice(`${label} is disabled on the lock screen — type manually.`);
  };

  useEffect(() => {
    let active = true;
    fetch('/api/django-vault/status', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d: { needsSetup?: boolean; fileCount?: number }) => {
        if (!active) return;
        setNeedsSetup(Boolean(d.needsSetup));
        setFileCount(Number(d.fileCount || 0));
      })
      .catch(() => {
        if (active) setErrorMsg('Could not check vault status.');
      })
      .finally(() => {
        if (active) setStatusLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const loadFiles = useCallback(async (token: string) => {
    setLoadingFiles(true);
    setErrorMsg('');
    try {
      const resp = await fetch('/api/django-vault/files', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (!resp.ok) {
        const d = (await resp.json().catch(() => ({}))) as { error?: string };
        setVaultToken(null);
        setPayload(null);
        setErrorMsg(d.error || 'Vault session expired. Please unlock again.');
        return;
      }
      const data = (await resp.json()) as VaultPayload;
      setPayload(data);
      if (data.files.length > 0) {
        setSelectedPath(data.files[0].path);
      }
    } catch {
      setErrorMsg('Failed to load Django project files.');
    } finally {
      setLoadingFiles(false);
    }
  }, []);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const trimmed = pin.trim();
    if (!trimmed) {
      setErrorMsg(needsSetup ? 'Choose a lock code (4+ characters).' : 'Enter your unlock code.');
      return;
    }
    if (needsSetup) {
      if (trimmed.length < 4) {
        setErrorMsg('Lock code must be at least 4 characters.');
        return;
      }
      if (trimmed !== confirmPin.trim()) {
        setErrorMsg('Lock codes do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const endpoint = needsSetup ? '/api/django-vault/setup' : '/api/django-vault/verify';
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
        setErrorMsg(data.error || 'Incorrect code.');
        return;
      }
      setPin('');
      setConfirmPin('');
      setVaultToken(data.token);
      void loadFiles(data.token);
    } catch {
      setErrorMsg('Could not reach verification server.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLock = () => {
    setVaultToken(null);
    setPayload(null);
    setPin('');
    setConfirmPin('');
    setErrorMsg('');
  };

  const activeFile = useMemo(
    () => payload?.files.find((f) => f.path === selectedPath) ?? payload?.files[0] ?? null,
    [payload, selectedPath],
  );

  const groupedFolders = useMemo(() => {
    if (!payload) return [] as { folder: string; items: BlueprintFile[] }[];
    const map = new Map<string, BlueprintFile[]>();
    for (const file of payload.files) {
      const idx = file.path.lastIndexOf('/');
      const folder = idx === -1 ? 'Root (aitken_trade_django/)' : file.path.slice(0, idx + 1);
      const arr = map.get(folder) ?? [];
      arr.push(file);
      map.set(folder, arr);
    }
    return Array.from(map.entries()).map(([folder, items]) => ({ folder, items }));
  }, [payload]);

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(''), 1800);
    } catch {
      // ignore clipboard refusal
    }
  };

  const downloadBlob = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownloadFullBundle = () => {
    if (!payload) return;
    const parts = [
      '# Aitken Trade — Complete Pure Django 5 Project Blueprint',
      '',
      '## Project Folder Structure',
      payload.tree,
      '',
      '## Setup Instructions',
      payload.setup,
      '',
      '==================================================================',
      ...payload.files.flatMap((f) => [
        '',
        `### FILE: ${f.path}`,
        `# ${f.summary}`,
        '------------------------------------------------------------------',
        f.content,
      ]),
    ];
    downloadBlob('aitken_trade_django_full_project.txt', parts.join('\n'));
  };

  if (!vaultToken || !payload) {
    return (
      <div className="max-w-xl mx-auto py-8 sm:py-12">
        <div
          className="rounded-xl border border-amber-500/30 theme-surface p-6 sm:p-8 shadow-xl space-y-6 select-none"
          onCopy={blockClipboard('Copying')}
          onCut={blockClipboard('Cutting')}
          onPaste={blockClipboard('Pasting')}
          onContextMenu={(e) => {
            e.preventDefault();
            flashNotice('Right-click is disabled on the code lock screen.');
          }}
        >
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-amber-600 dark:text-amber-400">
                Protected Source Vault · Django 5
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-semibold text-stone-900 dark:text-stone-50">
                {statusLoading
                  ? 'Checking Vault...'
                  : needsSetup
                    ? 'Set Django Code Lock'
                    : 'Django Project Code'}
              </h1>
              <p className="text-sm text-stone-600 dark:text-stone-400 leading-relaxed">
                {needsSetup
                  ? 'First-time setup: set your private numeric or text code to lock the complete pure-Django website blueprint.'
                  : `Enter your private unlock code to reveal the full folder structure and all ${fileCount || 'project'} pure-Django source files.`}
              </p>
            </div>
            <span className="h-11 w-11 rounded-lg border border-amber-500/35 bg-amber-500/15 text-amber-500 inline-flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5" />
            </span>
          </div>

          <form onSubmit={(e) => void handleUnlock(e)} className="space-y-4" autoComplete="off">
            <div className="space-y-1.5">
              <label htmlFor="django-vault-pin" className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                {needsSetup ? 'Create Vault Unlock Code' : 'Unlock Code'}
              </label>
              <div className="relative">
                <input
                  id="django-vault-pin"
                  type={showPin ? 'text' : 'password'}
                  inputMode="text"
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  onCopy={blockClipboard('Copying')}
                  onCut={blockClipboard('Cutting')}
                  onPaste={blockClipboard('Pasting')}
                  placeholder={needsSetup ? 'Choose your lock code (min 4 chars)' : 'Enter lock code'}
                  className="w-full pr-10 px-4 py-3 text-base font-mono tracking-[0.2em] rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/35 text-stone-900 dark:text-stone-100 placeholder:tracking-normal focus:outline-none focus:border-amber-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPin((s) => !s)}
                  aria-label={showPin ? 'Hide code' : 'Show code'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-stone-400 hover:text-stone-900 dark:hover:text-stone-100"
                >
                  {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {needsSetup && (
              <div className="space-y-1.5">
                <label htmlFor="django-vault-pin-confirm" className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                  Confirm Unlock Code
                </label>
                <input
                  id="django-vault-pin-confirm"
                  type={showPin ? 'text' : 'password'}
                  value={confirmPin}
                  onChange={(e) => setConfirmPin(e.target.value)}
                  onCopy={blockClipboard('Copying')}
                  onCut={blockClipboard('Cutting')}
                  onPaste={blockClipboard('Pasting')}
                  placeholder="Re-enter lock code"
                  className="w-full px-4 py-3 text-base font-mono tracking-[0.2em] rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/35 text-stone-900 dark:text-stone-100 placeholder:tracking-normal focus:outline-none focus:border-amber-500"
                />
              </div>
            )}

            {blockNotice && (
              <div className="rounded-md border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                {blockNotice}
              </div>
            )}

            {errorMsg && (
              <div className="rounded-md border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || loadingFiles || statusLoading}
              className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-md bg-amber-500 hover:bg-amber-400 text-stone-950 text-sm font-semibold transition-colors disabled:opacity-50"
            >
              <Unlock className="w-4 h-4" />
              <span>
                {loadingFiles
                  ? 'Loading Django Code...'
                  : submitting
                    ? 'Verifying...'
                    : needsSetup
                      ? 'Set Code & Open Vault'
                      : 'Unlock Django Code'}
              </span>
            </button>
          </form>

          <div className="pt-4 border-t border-stone-200 dark:border-white/10 flex items-center gap-2 text-xs text-stone-500 dark:text-stone-400">
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>
              Blueprint files stay strictly on the server until unlocked. The code is never stored in browser source.
            </span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-stone-200 dark:border-white/10 pb-5">
        <div>
          <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
            Unlocked · Auto-Synced Django 5 Blueprint ({payload.files.length} files
            {payload.syncedAt ? ` · synced ${payload.syncedAt.slice(0, 16).replace('T', ' ')} UTC` : ''})
          </p>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-stone-900 dark:text-stone-50 mt-1">
            Aitken Trade — Django Code
          </h1>
          <p className="text-sm text-stone-600 dark:text-stone-400 mt-1 max-w-2xl">
            Generated automatically from the live app rules — all 9 pairs, 4 trading styles, 1–2% risk cap, live-only news calendar, traded pair persistence, and candle countdown timer.
          </p>
          {payload.syncedFeatures && payload.syncedFeatures.length > 0 && (
            <ul className="mt-2.5 flex flex-wrap gap-1.5 text-[11px] font-mono text-emerald-700 dark:text-emerald-300">
              {payload.syncedFeatures.map((feat) => (
                <li
                  key={feat}
                  className="px-2 py-0.5 rounded border border-emerald-500/30 bg-emerald-500/10"
                >
                  {feat}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleDownloadFullBundle}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-amber-500 hover:bg-amber-400 text-stone-950 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download Full Project</span>
          </button>
          <button
            type="button"
            onClick={handleLock}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md border border-stone-300 dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10 transition-colors whitespace-nowrap"
          >
            <Lock className="w-3.5 h-3.5 text-amber-500" />
            <span>Lock Vault</span>
          </button>
        </div>
      </div>

      {/* Mode Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-stone-200/70 dark:bg-black/30 w-fit">
        <button
          type="button"
          onClick={() => setShowTreeTab('files')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors ${
            showTreeTab === 'files'
              ? 'bg-white dark:bg-[#10261E] text-stone-900 dark:text-amber-300 shadow-sm'
              : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
          }`}
        >
          <Code2 className="w-3.5 h-3.5" />
          <span>Code &amp; Explorer</span>
        </button>
        <button
          type="button"
          onClick={() => setShowTreeTab('structure')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors ${
            showTreeTab === 'structure'
              ? 'bg-white dark:bg-[#10261E] text-stone-900 dark:text-amber-300 shadow-sm'
              : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
          }`}
        >
          <FolderTree className="w-3.5 h-3.5" />
          <span>Folder Structure</span>
        </button>
        <button
          type="button"
          onClick={() => setShowTreeTab('setup')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors ${
            showTreeTab === 'setup'
              ? 'bg-white dark:bg-[#10261E] text-stone-900 dark:text-amber-300 shadow-sm'
              : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
          }`}
        >
          <Terminal className="w-3.5 h-3.5" />
          <span>How to Run</span>
        </button>
      </div>

      {/* Folder Structure Tab */}
      {showTreeTab === 'structure' && (
        <section className="rounded-xl border theme-surface p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-stone-900 dark:text-stone-50">
                Complete Project Folder Structure
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Every file needed to run Aitken Trade with pure Django 5.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void copyText('tree', payload.tree)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-stone-300 dark:border-white/15 hover:bg-stone-100 dark:hover:bg-white/10"
            >
              {copiedId === 'tree' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedId === 'tree' ? 'Copied' : 'Copy Tree'}</span>
            </button>
          </div>
          <pre className="rounded-lg border border-stone-200 dark:border-white/10 bg-stone-950 text-amber-200 p-5 text-xs font-mono leading-relaxed overflow-x-auto">
            <code>{payload.tree}</code>
          </pre>
        </section>
      )}

      {/* Setup Guide Tab */}
      {showTreeTab === 'setup' && (
        <section className="rounded-xl border theme-surface p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-lg font-semibold text-stone-900 dark:text-stone-50">
              Setup &amp; Launch Commands
            </h2>
            <button
              type="button"
              onClick={() => void copyText('setup', payload.setup)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-stone-300 dark:border-white/15 hover:bg-stone-100 dark:hover:bg-white/10"
            >
              {copiedId === 'setup' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedId === 'setup' ? 'Copied' : 'Copy Steps'}</span>
            </button>
          </div>
          <pre className="rounded-lg border border-stone-200 dark:border-white/10 bg-stone-950 text-emerald-300 p-5 text-xs font-mono leading-relaxed overflow-x-auto">
            <code>{payload.setup}</code>
          </pre>
        </section>
      )}

      {/* Interactive Explorer & Code Viewer */}
      {showTreeTab === 'files' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Sidebar File Structure Tree */}
          <aside className="lg:col-span-4 rounded-xl border theme-surface p-4 space-y-4 max-h-[70vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-stone-200 dark:border-white/10">
              <span className="inline-flex items-center gap-2 text-xs font-semibold text-stone-900 dark:text-stone-100">
                <FolderTree className="w-4 h-4 text-amber-500" />
                Project Structure
              </span>
              <span className="text-[11px] font-mono text-stone-500 dark:text-stone-400">
                {payload.files.length} files
              </span>
            </div>

            {groupedFolders.map(({ folder, items }) => (
              <div key={folder} className="space-y-1">
                <div className="text-[11px] font-mono font-semibold text-amber-700 dark:text-amber-400 px-2">
                  {folder}
                </div>
                <ul className="space-y-0.5 pl-2">
                  {items.map((f) => {
                    const name = f.path.includes('/') ? f.path.slice(f.path.lastIndexOf('/') + 1) : f.path;
                    const active = activeFile?.path === f.path;
                    return (
                      <li key={f.path}>
                        <button
                          type="button"
                          onClick={() => setSelectedPath(f.path)}
                          className={`w-full flex items-center gap-2 px-2.5 py-2 text-xs font-mono rounded-md text-left transition-colors ${
                            active
                              ? 'bg-emerald-600/15 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 font-semibold'
                              : 'text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-white/5'
                          }`}
                        >
                          <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-75" />
                          <span className="truncate">{name}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </aside>

          {/* Code Viewer */}
          <section className="lg:col-span-8 rounded-xl border theme-surface overflow-hidden">
            {activeFile && (
              <>
                <div className="px-5 py-4 border-b border-stone-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-mono font-semibold text-stone-900 dark:text-stone-100 truncate">
                      aitken_trade_django/{activeFile.path}
                    </div>
                    <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                      {activeFile.summary}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void copyText(activeFile.path, activeFile.content)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-stone-300 dark:border-white/15 hover:bg-stone-100 dark:hover:bg-white/10"
                    >
                      {copiedId === activeFile.path ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedId === activeFile.path ? 'Copied' : 'Copy File'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const baseName = activeFile.path.includes('/')
                          ? activeFile.path.slice(activeFile.path.lastIndexOf('/') + 1)
                          : activeFile.path;
                        downloadBlob(baseName, activeFile.content);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-amber-500/40 text-amber-700 dark:text-amber-300 hover:bg-amber-500/10"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Save</span>
                    </button>
                  </div>
                </div>

                <pre className="bg-[#060E0B] text-stone-100 p-5 text-xs font-mono leading-relaxed overflow-auto max-h-[65vh] tabular-nums">
                  <code>{activeFile.content}</code>
                </pre>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
