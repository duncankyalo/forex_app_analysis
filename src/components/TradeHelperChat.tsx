import { useEffect, useRef, useState } from 'react';
import { X, Send, Loader2, RotateCcw, Zap } from 'lucide-react';

interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
}

interface TradeHelperChatProps {
  context: Record<string, unknown>;
}

const DUNCAN_ICON_SRC = '/src/assets/images/duncan_helper_icon_1797754223532.jpg';

const QUICK_PROMPTS = [
  'Should I buy or sell right now?',
  'Best time today for this pair?',
  'Global macro & news bias?',
  'Explain my risk & lot size',
  'Any high-impact news soon?',
];

function DuncanAvatar({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  const [imgFailed, setImgFailed] = useState(false);
  const dim =
    size === 'sm' ? 'w-6 h-6 text-[10px]' : size === 'lg' ? 'w-10 h-10 text-sm' : 'w-8 h-8 text-xs';

  if (imgFailed) {
    return (
      <span
        className={`${dim} rounded-full bg-gradient-to-br from-amber-400 to-emerald-600 text-stone-950 font-display font-bold inline-flex items-center justify-center shrink-0 ring-1 ring-amber-300/60`}
      >
        D
      </span>
    );
  }
  return (
    <img
      src={DUNCAN_ICON_SRC}
      alt="Duncan"
      draggable={false}
      onError={() => setImgFailed(true)}
      className={`${dim} rounded-full object-cover shrink-0 ring-1 ring-amber-400/70 shadow-sm`}
    />
  );
}

export function TradeHelperChat({ context }: TradeHelperChatProps) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [lastLatencyMs, setLastLatencyMs] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: 'assistant',
      text: "Hi! I'm Duncan — upgraded for instant streaming answers. Ask about signals, global macro/news bias, the best EAT time to trade your pair today, or risk sizing.",
    },
  ]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, open, loading]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const sendMessage = async (textOverride?: string) => {
    const trimmed = (textOverride ?? input).trim();
    if (!trimmed || loading) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setErrorMsg('');
    setLastLatencyMs(null);
    const t0 = performance.now();
    const priorHistory = messages.slice(-4);
    setMessages((prev) => [...prev, { role: 'user', text: trimmed }]);
    setInput('');
    setLoading(true);

    try {
      const res = await fetch('/api/assistant', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream, application/json',
        },
        body: JSON.stringify({
          message: trimmed,
          history: priorHistory,
          context,
          stream: true,
        }),
        signal: controller.signal,
      });

      const contentType = res.headers.get('content-type') || '';

      if (!res.ok) {
        const errData = (await res.json().catch(() => null)) as { error?: string } | null;
        setErrorMsg(errData?.error || 'Could not reach Duncan right now.');
        return;
      }

      if (contentType.includes('text/event-stream') && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let accumulated = '';
        let firstTokenRecorded = false;

        setMessages((prev) => [...prev, { role: 'assistant', text: '' }]);

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';

          for (const frame of frames) {
            const line = frame
              .split('\n')
              .find((l) => l.startsWith('data:'));
            if (!line) continue;
            const rawJson = line.slice(5).trim();
            if (!rawJson) continue;
            try {
              const evt = JSON.parse(rawJson) as { delta?: string; error?: string; done?: boolean };
              if (evt.error) {
                setErrorMsg(evt.error);
              } else if (evt.delta) {
                if (!firstTokenRecorded) {
                  firstTokenRecorded = true;
                  setLastLatencyMs(Math.round(performance.now() - t0));
                }
                accumulated += evt.delta;
                const snapshot = accumulated;
                setMessages((prev) => {
                  const next = [...prev];
                  const lastIdx = next.length - 1;
                  if (lastIdx >= 0 && next[lastIdx].role === 'assistant') {
                    next[lastIdx] = { role: 'assistant', text: snapshot };
                  }
                  return next;
                });
              }
            } catch {
              // ignore malformed keep-alive chunk
            }
          }
        }

        if (!accumulated.trim()) {
          setMessages((prev) => prev.filter((m, idx) => !(idx === prev.length - 1 && m.role === 'assistant' && !m.text)));
          setErrorMsg((prev) => prev || 'Assistant returned an empty response. Please try again.');
        }
        return;
      }

      // Standard JSON fallback
      const data = (await res.json()) as { reply?: string; error?: string };
      setLastLatencyMs(Math.round(performance.now() - t0));
      if (!data.reply) {
        setErrorMsg(data.error || 'Could not reach Duncan right now.');
      } else {
        setMessages((prev) => [...prev, { role: 'assistant', text: data.reply! }]);
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setErrorMsg('Network error reaching Duncan. Check your connection and try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  const resetChat = () => {
    abortRef.current?.abort();
    setErrorMsg('');
    setLastLatencyMs(null);
    setMessages([
      {
        role: 'assistant',
        text: 'Chat cleared. Ask Duncan anything about your current setup, global news bias, or best trading hours today.',
      },
    ]);
  };

  return (
    <>
      {/* Floating Duncan Trigger */}
      {!open && (
        <button
          onClick={() => setOpen(true)}
          aria-label="Ask Duncan"
          className="fixed bottom-20 lg:bottom-6 right-4 lg:right-6 z-40 group inline-flex items-center gap-2.5 pl-1.5 pr-4 py-1.5 rounded-full bg-[#0A1A14]/95 hover:bg-[#10261E] border border-amber-400/50 text-stone-100 shadow-xl shadow-black/40 backdrop-blur-md transition-transform active:scale-95"
        >
          <DuncanAvatar size="md" />
          <span className="flex flex-col items-start leading-tight text-left">
            <span className="text-xs font-semibold text-amber-300 group-hover:text-amber-200 inline-flex items-center gap-1">
              Duncan
              <Zap className="w-3 h-3 text-emerald-400" />
            </span>
            <span className="hidden sm:inline text-[10px] text-stone-300/80">
              Fast live guide
            </span>
          </span>
        </button>
      )}

      {/* Drawer */}
      {open && (
        <div className="fixed inset-x-3 bottom-20 sm:left-auto sm:right-6 sm:bottom-6 z-50 sm:w-96 max-h-[75vh] sm:max-h-[580px] flex flex-col rounded-xl border border-amber-500/30 theme-surface shadow-2xl overflow-hidden backdrop-blur-xl">
          <div className="px-4 py-3 border-b border-stone-200 dark:border-white/10 flex items-center justify-between gap-2 shrink-0 bg-stone-50/70 dark:bg-black/20">
            <div className="flex items-center gap-2.5 min-w-0">
              <DuncanAvatar size="lg" />
              <div className="min-w-0">
                <div className="font-display text-sm font-semibold text-stone-900 dark:text-stone-50 truncate flex items-center gap-1.5">
                  <span>Duncan</span>
                  {lastLatencyMs !== null && (
                    <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                      {(lastLatencyMs / 1000).toFixed(1)}s
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-stone-500 dark:text-stone-400 truncate">
                  Aitken Trade · Streaming Live Guide
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                onClick={resetChat}
                className="p-1.5 text-stone-400 hover:text-stone-900 dark:hover:text-stone-100"
                aria-label="Reset chat"
                title="Reset chat"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setOpen(false)}
                className="p-1.5 text-stone-400 hover:text-stone-900 dark:hover:text-stone-100"
                aria-label="Close Duncan chat"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div
            ref={scrollRef}
            className="flex-1 overflow-y-auto p-4 space-y-3 text-xs"
          >
            {messages.map((m, i) => (
              <div
                key={i}
                className={`flex items-end gap-2 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                {m.role === 'assistant' && <DuncanAvatar size="sm" />}
                <div
                  className={`max-w-[82%] rounded-lg px-3 py-2 leading-relaxed whitespace-pre-wrap ${
                    m.role === 'user'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-stone-100 dark:bg-black/30 text-stone-800 dark:text-stone-200 border border-stone-200/70 dark:border-white/10'
                  }`}
                >
                  {m.text || (
                    <span className="inline-flex items-center gap-1.5 text-stone-400">
                      <Loader2 className="w-3 h-3 animate-spin text-amber-500" />
                      Streaming...
                    </span>
                  )}
                </div>
              </div>
            ))}

            {errorMsg && (
              <div className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-rose-600 dark:text-rose-400">
                {errorMsg}
              </div>
            )}
          </div>

          {/* Quick-response buttons */}
          <div className="px-3 py-2 border-t border-stone-200 dark:border-white/10 flex gap-1.5 overflow-x-auto shrink-0">
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q}
                disabled={loading}
                onClick={() => void sendMessage(q)}
                className="px-2.5 py-1.5 rounded-md text-[11px] font-medium whitespace-nowrap shrink-0 bg-amber-500/12 text-amber-800 dark:text-amber-300 border border-amber-500/30 hover:bg-amber-500/20 disabled:opacity-50 transition-colors"
              >
                {q}
              </button>
            ))}
          </div>

          {/* Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage();
            }}
            className="p-3 border-t border-stone-200 dark:border-white/10 flex items-center gap-2 shrink-0"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask Duncan about your trade setup..."
              maxLength={1500}
              className="flex-1 px-3 py-2 text-xs rounded-md border border-stone-300 dark:border-white/15 bg-white dark:bg-black/30 text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              aria-label="Send message to Duncan"
              className="p-2 rounded-md bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-stone-950 transition-colors shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}
    </>
  );
}
