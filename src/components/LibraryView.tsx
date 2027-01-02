import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Download,
  FileSpreadsheet,
  FileText,
  Lock,
  Printer,
  RefreshCw,
} from 'lucide-react';
import {
  buildKnowledgeLibrary,
  exportBudgetAsCsv,
  exportBudgetAsPrintableHtml,
  exportCompleteDossierHtml,
  exportCompleteDossierMarkdown,
  exportItemAsMarkdown,
  exportItemAsPrintableHtml,
  type BudgetSheet,
  type LibraryDocument,
  type LibrarySectionId,
} from '../lib/knowledgeLibrary';
import { TabLockGate, type LockableTabId } from './TabLockGate';

interface LibraryViewProps {
  liveUsdKes?: number;
  ownerName: string;
  lockedTabs: LockableTabId[];
  tabUnlockToken: string | null;
  tabLockNeedsSetup: boolean;
  tabLockEnvConfigured: boolean;
  onTabUnlocked: (token: string, nextLockedTabs: LockableTabId[]) => void;
  onNotify?: (msg: string) => void;
}

const SECTION_TABS: { id: LibrarySectionId; label: string }[] = [
  { id: 'articles', label: 'Essays & Guides' },
  { id: 'booklet', label: 'App Booklet' },
  { id: 'proposals', label: 'Proposals' },
  { id: 'budgets', label: 'Budgets (USD/KES)' },
];

export function LibraryView({
  liveUsdKes,
  ownerName,
  lockedTabs,
  tabUnlockToken,
  tabLockNeedsSetup,
  tabLockEnvConfigured,
  onTabUnlocked,
  onNotify,
}: LibraryViewProps) {
  const [section, setSection] = useState<LibrarySectionId>('articles');
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [heroBroken, setHeroBroken] = useState(false);

  const library = useMemo(
    () => buildKnowledgeLibrary(liveUsdKes, ownerName),
    [liveUsdKes, ownerName],
  );

  const allDocs = useMemo<LibraryDocument[]>(
    () => [...library.articles, ...library.bookletChapters, ...library.proposals],
    [library],
  );
  const activeDoc = activeDocId ? allDocs.find((d) => d.id === activeDocId) ?? null : null;

  const isProposalsLocked = lockedTabs.includes('proposals') && !tabUnlockToken;

  const handleDownloadDossierHtml = () => {
    exportCompleteDossierHtml(library);
    onNotify?.('Downloaded Complete Field Dossier (PDF-ready HTML)');
  };

  const handleDownloadDossierMd = () => {
    exportCompleteDossierMarkdown(library);
    onNotify?.('Downloaded Complete Field Dossier (.md)');
  };

  const renderDocCard = (doc: LibraryDocument, compact = false) => (
    <article
      key={doc.id}
      className="group flex flex-col justify-between border-b border-stone-200 dark:border-white/10 py-6 transition-colors"
    >
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-stone-500 dark:text-stone-400">
          <span className="font-mono uppercase tracking-wider text-amber-700 dark:text-amber-400">
            {doc.numberLabel}
          </span>
          <span aria-hidden="true">·</span>
          <span>{doc.category}</span>
          <span aria-hidden="true">·</span>
          <span>{doc.readingTime}</span>
        </div>

        <button
          type="button"
          onClick={() => setActiveDocId(doc.id)}
          className="text-left focus:outline-none group-hover:text-emerald-700 dark:group-hover:text-emerald-300 transition-colors"
        >
          <h3 className={`font-display font-semibold tracking-tight text-stone-900 dark:text-stone-50 ${compact ? 'text-xl' : 'text-2xl'}`}>
            {doc.title}
          </h3>
        </button>

        <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed max-w-prose">
          {doc.subtitle}
        </p>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={() => setActiveDocId(doc.id)}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md bg-emerald-700 hover:bg-emerald-600 text-white transition-colors whitespace-nowrap"
        >
          <BookOpen className="w-3.5 h-3.5" />
          <span>Read</span>
        </button>
        <button
          type="button"
          onClick={() => {
            exportItemAsPrintableHtml(doc, library.editionLabel);
            onNotify?.(`Saved ${doc.title} (PDF-ready HTML)`);
          }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-stone-300 dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/5 transition-colors whitespace-nowrap"
        >
          <Printer className="w-3.5 h-3.5" />
          <span>PDF-Ready</span>
        </button>
        <button
          type="button"
          onClick={() => {
            exportItemAsMarkdown(doc, library.editionLabel);
            onNotify?.(`Saved ${doc.title} (.md)`);
          }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-stone-300 dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/5 transition-colors whitespace-nowrap"
        >
          <FileText className="w-3.5 h-3.5" />
          <span>Markdown</span>
        </button>
      </div>
    </article>
  );

  const renderBudgetSheet = (sheet: BudgetSheet) => {
    const oneTimeLow = sheet.lines.filter((l) => l.cadence === 'One-Time').reduce((s, l) => s + l.lowUsd, 0);
    const oneTimeHigh = sheet.lines.filter((l) => l.cadence === 'One-Time').reduce((s, l) => s + l.highUsd, 0);
    const monthlyLow = sheet.lines.filter((l) => l.cadence === 'Monthly').reduce((s, l) => s + l.lowUsd, 0);
    const monthlyHigh = sheet.lines.filter((l) => l.cadence === 'Monthly').reduce((s, l) => s + l.highUsd, 0);

    return (
      <section
        key={sheet.id}
        className="rounded-xl border border-stone-200 dark:border-white/10 theme-surface overflow-hidden"
      >
        <div className="p-6 border-b border-stone-200 dark:border-white/10 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="text-xs font-mono uppercase tracking-wider text-amber-700 dark:text-amber-400">
              {sheet.numberLabel} · {sheet.currencyNote}
            </div>
            <h3 className="font-display text-2xl font-semibold text-stone-900 dark:text-stone-50 tracking-tight">
              {sheet.title}
            </h3>
            <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed">
              {sheet.summary}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                exportBudgetAsCsv(sheet, library.usdKesRate);
                onNotify?.(`Exported ${sheet.title} (.csv)`);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-emerald-700 hover:bg-emerald-600 text-white transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={() => {
                exportBudgetAsPrintableHtml(sheet, library.usdKesRate, library.editionLabel);
                onNotify?.(`Saved ${sheet.title} (PDF-ready HTML)`);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-stone-300 dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/5 transition-colors whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>PDF-Ready</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-stone-200 dark:border-white/10 bg-stone-50 dark:bg-black/20 text-[11px] font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
                <th className="text-left px-6 py-3 font-medium">Line Item</th>
                <th className="text-left px-4 py-3 font-medium whitespace-nowrap">Cadence</th>
                <th className="text-right px-4 py-3 font-medium whitespace-nowrap">Low (USD)</th>
                <th className="text-right px-4 py-3 font-medium whitespace-nowrap">High (USD)</th>
                <th className="text-right px-6 py-3 font-medium whitespace-nowrap">Est. Range (KES)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-200/80 dark:divide-white/10">
              {sheet.lines.map((line) => (
                <tr key={line.item} className="ledger-row hover:bg-stone-50 dark:hover:bg-white/5">
                  <td className="px-6 py-3.5">
                    <div className="font-medium text-stone-900 dark:text-stone-100">{line.item}</div>
                    <div className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">{line.notes}</div>
                  </td>
                  <td className="px-4 py-3.5 text-xs text-stone-600 dark:text-stone-300 whitespace-nowrap">
                    {line.cadence}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono tabular-nums text-stone-800 dark:text-stone-200 whitespace-nowrap">
                    ${line.lowUsd.toLocaleString()}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono tabular-nums text-stone-800 dark:text-stone-200 whitespace-nowrap">
                    ${line.highUsd.toLocaleString()}
                  </td>
                  <td className="px-6 py-3.5 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-300 whitespace-nowrap">
                    KSh {Math.round(line.lowUsd * library.usdKesRate).toLocaleString()} –{' '}
                    {Math.round(line.highUsd * library.usdKesRate).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="px-6 py-4 border-t border-stone-200 dark:border-white/10 bg-stone-50/70 dark:bg-black/20 flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 font-mono tabular-nums text-stone-700 dark:text-stone-300">
            {(oneTimeLow > 0 || oneTimeHigh > 0) && (
              <span>
                One-time: <strong>${oneTimeLow.toLocaleString()}–${oneTimeHigh.toLocaleString()}</strong>
              </span>
            )}
            {(monthlyLow > 0 || monthlyHigh > 0) && (
              <span>
                Monthly: <strong>${monthlyLow.toLocaleString()}–${monthlyHigh.toLocaleString()}</strong>
              </span>
            )}
          </div>
          <p className="text-stone-500 dark:text-stone-400 max-w-xl leading-relaxed">{sheet.caveat}</p>
        </div>
      </section>
    );
  };

  if (activeDoc) {
    return (
      <div className="max-w-3xl mx-auto space-y-6 pb-10">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-stone-200 dark:border-white/10">
          <button
            type="button"
            onClick={() => setActiveDocId(null)}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-stone-700 dark:text-stone-300 hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Field Library</span>
          </button>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                exportItemAsPrintableHtml(activeDoc, library.editionLabel);
                onNotify?.(`Saved ${activeDoc.title} (PDF-ready HTML)`);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-emerald-700 hover:bg-emerald-600 text-white whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Save PDF-Ready</span>
            </button>
            <button
              type="button"
              onClick={() => {
                exportItemAsMarkdown(activeDoc, library.editionLabel);
                onNotify?.(`Saved ${activeDoc.title} (.md)`);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-stone-300 dark:border-white/15 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/5 whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Markdown</span>
            </button>
          </div>
        </div>

        <article className="rounded-xl border border-stone-200 dark:border-white/10 theme-surface px-6 sm:px-10 py-8 sm:py-10 space-y-7">
          <header className="space-y-3">
            <div className="flex flex-wrap items-center gap-x-2 text-xs text-stone-500 dark:text-stone-400">
              <span className="font-mono uppercase tracking-wider text-amber-700 dark:text-amber-400">
                {activeDoc.numberLabel}
              </span>
              <span aria-hidden="true">·</span>
              <span>{activeDoc.category}</span>
              <span aria-hidden="true">·</span>
              <span>{activeDoc.readingTime}</span>
            </div>

            <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-stone-900 dark:text-stone-50 leading-tight">
              {activeDoc.title}
            </h1>
            <p className="font-display italic text-lg text-stone-600 dark:text-stone-300 leading-relaxed">
              {activeDoc.subtitle}
            </p>
            <div className="text-xs text-stone-500 dark:text-stone-400 pt-2 border-t border-stone-200 dark:border-white/10">
              {activeDoc.authorNote} · {library.editionLabel}
            </div>
          </header>

          {activeDoc.pullQuote && (
            <blockquote className="py-3 px-5 border-y border-amber-500/30 bg-amber-500/5 font-display italic text-lg text-stone-800 dark:text-stone-100 leading-relaxed">
              “{activeDoc.pullQuote}”
            </blockquote>
          )}

          <div className="rounded-lg border border-stone-200 dark:border-white/10 bg-stone-50/80 dark:bg-black/20 p-5 space-y-2">
            <div className="text-xs font-mono uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              Key Takeaways
            </div>
            <ul className="space-y-2 text-sm text-stone-700 dark:text-stone-200 list-disc pl-5 leading-relaxed">
              {activeDoc.takeaways.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>

          <div className="space-y-7 max-w-prose">
            {activeDoc.subsections.map((sub) => (
              <section key={sub.heading} className="space-y-3">
                <h2 className="font-display text-2xl font-semibold text-stone-900 dark:text-stone-50 tracking-tight">
                  {sub.heading}
                </h2>
                {sub.body.map((para, i) => (
                  <p
                    key={i}
                    className="text-[15px] text-stone-700 dark:text-stone-200 leading-[1.75]"
                  >
                    {para}
                  </p>
                ))}
                {sub.callout && (
                  <div className="mt-2 rounded-lg border border-emerald-600/30 bg-emerald-600/10 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-100 leading-relaxed">
                    <strong className="font-semibold">Desk Note:</strong> {sub.callout}
                  </div>
                )}
              </section>
            ))}
          </div>
        </article>
      </div>
    );
  }

  return (
    <div className="space-y-8 pb-8">
      {/* Editorial Hero Banner */}
      <section className="relative overflow-hidden rounded-xl border border-stone-200 dark:border-white/10 bg-stone-900 text-stone-100 min-h-[250px] flex items-end">
        {!heroBroken && (
          <img
            src="/src/assets/images/library_hero_desk_1798877296790.jpg"
            alt="Aitken Trade Field Library desk"
            referrerPolicy="no-referrer"
            onError={() => setHeroBroken(true)}
            className="absolute inset-0 h-full w-full object-cover opacity-55"
          />
        )}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#0b0f0d]/95 via-[#0b0f0d]/65 to-[#0b0f0d]/35"
        />
        <div className="relative z-10 w-full p-6 sm:p-9 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="space-y-2.5 max-w-2xl">
            <div className="flex flex-wrap items-center gap-x-2 text-xs text-amber-300 font-mono uppercase tracking-wider">
              <span>The Field Library</span>
              <span aria-hidden="true">·</span>
              <span>{library.editionLabel}</span>
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-white">
              Essays, App Booklet, Proposals &amp; Budgets
            </h1>
            <p className="text-sm text-stone-200/90 leading-relaxed max-w-xl">
              Plain-English market craft written without fluff. Automatically synced with{' '}
              {library.liveCounts.categories} market categories, {library.liveCounts.instruments} live
              instruments, and {library.liveCounts.styles} trading styles.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleDownloadDossierHtml}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-md bg-amber-400 hover:bg-amber-300 text-stone-950 transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              <span>Download Full Dossier</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadDossierMd}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium rounded-md border border-white/25 bg-black/35 hover:bg-black/50 text-white transition-colors whitespace-nowrap"
            >
              <FileText className="w-4 h-4" />
              <span>All as Markdown</span>
            </button>
          </div>
        </div>
      </section>

      {/* Auto-Sync Fact Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-stone-200 dark:border-white/10 pb-4 text-xs text-stone-600 dark:text-stone-400">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono tabular-nums">
          <span>{library.liveCounts.articles} Essays</span>
          <span aria-hidden="true">·</span>
          <span>{library.liveCounts.chapters} Booklet Chapters</span>
          <span aria-hidden="true">·</span>
          <span>{library.liveCounts.proposals} Proposals</span>
          <span aria-hidden="true">·</span>
          <span>{library.liveCounts.budgets} Budgets</span>
          <span aria-hidden="true">·</span>
          <span>1 USD ≈ KSh {library.usdKesRate.toFixed(2)}</span>
        </div>
        <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Updates automatically with app changes</span>
        </span>
      </div>

      {/* Section Switcher */}
      <div className="flex items-center gap-1 border-b border-stone-200 dark:border-white/10 overflow-x-auto">
        {SECTION_TABS.map((tab) => {
          const active = section === tab.id;
          const showLock =
            (tab.id === 'proposals' || tab.id === 'budgets') && isProposalsLocked;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'border-emerald-600 text-emerald-700 dark:border-emerald-400 dark:text-emerald-300'
                  : 'border-transparent text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100'
              }`}
            >
              <span>{tab.label}</span>
              {showLock && <Lock className="w-3 h-3 text-amber-600 dark:text-amber-400" />}
            </button>
          );
        })}
      </div>

      {/* Section Bodies */}
      {section === 'articles' && (
        <div className="max-w-4xl">
          {library.articles.map((doc) => renderDocCard(doc))}
        </div>
      )}

      {section === 'booklet' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-4 lg:sticky lg:top-6 rounded-xl border border-stone-200 dark:border-white/10 theme-surface overflow-hidden">
            <img
              src="/src/assets/images/booklet_cover_guide_1798877297232.jpg"
              alt="Aitken Trade Field Handbook Cover"
              referrerPolicy="no-referrer"
              className="w-full aspect-[3/4] object-cover"
            />
            <div className="p-5 space-y-2">
              <div className="text-[11px] font-mono uppercase tracking-wider text-amber-700 dark:text-amber-400">
                Live App Booklet
              </div>
              <h2 className="font-display text-xl font-semibold text-stone-900 dark:text-stone-50">
                Aitken Trade Handbook
              </h2>
              <p className="text-xs text-stone-600 dark:text-stone-400 leading-relaxed">
                Generated straight from your active catalog ({library.liveCounts.instruments}{' '}
                instruments across {library.liveCounts.categories} categories).
              </p>
            </div>
          </div>

          <div className="lg:col-span-8">
            {library.bookletChapters.map((doc) => renderDocCard(doc, true))}
          </div>
        </div>
      )}

      {(section === 'proposals' || section === 'budgets') && isProposalsLocked && (
        <TabLockGate
          tabId="proposals"
          needsSetup={tabLockNeedsSetup}
          envConfigured={tabLockEnvConfigured}
          onUnlocked={onTabUnlocked}
        />
      )}

      {section === 'proposals' && !isProposalsLocked && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-4 rounded-xl border border-stone-200 dark:border-white/10 theme-surface overflow-hidden">
            <img
              src="/src/assets/images/proposal_cover_desk_1798877297812.jpg"
              alt="Proposals & Strategy Dossier"
              referrerPolicy="no-referrer"
              className="w-full aspect-[4/3] object-cover"
            />
            <div className="p-5 space-y-2">
              <div className="text-[11px] font-mono uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                Executive Proposals
              </div>
              <h2 className="font-display text-xl font-semibold text-stone-900 dark:text-stone-50">
                Capital &amp; Platform Plans
              </h2>
              <p className="text-xs text-stone-600 dark:text-stone-400 leading-relaxed">
                Grounded proposals for solo capital discipline and a legal, staged brokerage roadmap.
              </p>
            </div>
          </div>
          <div className="lg:col-span-8">
            {library.proposals.map((doc) => renderDocCard(doc, true))}
          </div>
        </div>
      )}

      {section === 'budgets' && !isProposalsLocked && (
        <div className="space-y-6">
          {library.budgets.map((sheet) => renderBudgetSheet(sheet))}
        </div>
      )}
    </div>
  );
}
