import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Brain,
  Check,
  Copy,
  ExternalLink,
  PenLine,
  RotateCcw,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ChatMessage, LocalRuntimeMode } from '../types/ai';

interface ChatWorkspaceProps {
  messages: ChatMessage[];
  isThinking: boolean;
  isLearningOnline: boolean;
  isOnline: boolean;
  runtimeMode: LocalRuntimeMode;
  knowledgeCount: number;
  alwaysOnVoice: boolean;
  speakingMessageId: string | null;
  onSendMessage: (text: string) => void;
  onStopStreaming?: () => void;
  onRegenerateMessage?: (assistantMessageId: string) => void;
  onOpenKnowledgeItem: (id: string) => void;
  onSpeakMessage: (text: string, messageId: string) => void;
  onStopSpeaking: () => void;
}

const STARTER_PROMPTS = [
  {
    label: 'সহজ করে বুঝিয়ে দাও',
    query: 'কোয়ান্টাম কম্পিউটিং কী? একদম সহজ উদাহরণ দিয়ে বুঝিয়ে দাও।',
  },
  {
    label: 'ইমেইল বা আবেদন লেখো',
    query: 'এক দিনের জরুরি ছুটির জন্য একটি সুন্দর ও পেশাদার আবেদন লিখে দাও।',
  },
  {
    label: 'আজকের খবর ও আবহাওয়া',
    query: 'আজকের ঢাকার আবহাওয়া এবং বাংলাদেশের সর্বশেষ গুরুত্বপূর্ণ খবর বলো।',
  },
  {
    label: 'নিজের সম্পর্কে শেখাও',
    query: 'আমার নাম রাহাত, আমি ঢাকায় থাকি আর চা খেতে খুব পছন্দ করি।',
  },
  {
    label: 'কোড তৈরি করো',
    query: 'পাইথনে একটি সহজ ও পরিষ্কার ক্যালকুলেটর কোড লিখে ব্যাখ্যা করো।',
  },
  {
    label: 'তাৎক্ষণিক হিসাব',
    query: '২৫ * ৪৮ + ১২০ কত?',
  },
];

function renderInline(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={i} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={i}
          className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[13px] text-slate-800"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={i} className="italic text-slate-800">
          {part.slice(1, -1)}
        </em>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

const CodeBlock: React.FC<{ language?: string; code: string }> = ({ language, code }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-slate-800 bg-slate-950">
      <div className="flex items-center justify-between border-b border-slate-800 px-3.5 py-1.5 text-[11px] text-slate-400">
        <span className="font-mono uppercase">{language || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 hover:text-white transition-colors cursor-pointer"
        >
          {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
          <span>{copied ? 'কপি হয়েছে' : 'কপি'}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 text-[13px] leading-relaxed text-slate-100 font-mono">
        <code>{code}</code>
      </pre>
    </div>
  );
};

function renderMarkdown(text: string): React.ReactNode {
  const segments: React.ReactNode[] = [];
  const codeFenceRegex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyCounter = 0;

  const renderTextBlocks = (chunk: string) => {
    const lines = chunk.split('\n');
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i += 1;
        continue;
      }

      // Headings
      const hMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
      if (hMatch) {
        const level = hMatch[1].length;
        const cls =
          level === 1
            ? 'mt-4 mb-2 text-lg font-bold text-slate-900'
            : level === 2
              ? 'mt-4 mb-1.5 text-base font-bold text-slate-900'
              : 'mt-3 mb-1 text-[15px] font-semibold text-slate-900';
        segments.push(
          <h3 key={`k-${keyCounter++}`} className={cls}>
            {renderInline(hMatch[2])}
          </h3>
        );
        i += 1;
        continue;
      }

      // Blockquote
      if (trimmed.startsWith('> ')) {
        const quoteLines: string[] = [];
        while (i < lines.length && lines[i].trim().startsWith('> ')) {
          quoteLines.push(lines[i].trim().slice(2));
          i += 1;
        }
        segments.push(
          <blockquote
            key={`k-${keyCounter++}`}
            className="my-2.5 border-l-2 border-emerald-500 pl-3.5 text-slate-700 italic"
          >
            {quoteLines.map((ql, idx) => (
              <p key={idx} className={idx > 0 ? 'mt-1' : ''}>
                {renderInline(ql)}
              </p>
            ))}
          </blockquote>
        );
        continue;
      }

      // Bullet list
      if (/^[-*•]\s+/.test(trimmed)) {
        const items: string[] = [];
        while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
          items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
          i += 1;
        }
        segments.push(
          <ul key={`k-${keyCounter++}`} className="my-2 list-disc space-y-1 pl-5 text-slate-800">
            {items.map((item, idx) => (
              <li key={idx} className="leading-7">
                {renderInline(item)}
              </li>
            ))}
          </ul>
        );
        continue;
      }

      // Numbered list
      if (/^\d+[.)]\s+/.test(trimmed)) {
        const items: string[] = [];
        while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
          items.push(lines[i].trim().replace(/^\d+[.)]\s+/, ''));
          i += 1;
        }
        segments.push(
          <ol key={`k-${keyCounter++}`} className="my-2 list-decimal space-y-1 pl-5 text-slate-800">
            {items.map((item, idx) => (
              <li key={idx} className="leading-7">
                {renderInline(item)}
              </li>
            ))}
          </ol>
        );
        continue;
      }

      // Regular paragraph
      segments.push(
        <p key={`k-${keyCounter++}`} className="my-1.5 leading-7 text-slate-800">
          {renderInline(line)}
        </p>
      );
      i += 1;
    }
  };

  while ((match = codeFenceRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      renderTextBlocks(text.slice(lastIndex, match.index));
    }
    segments.push(
      <CodeBlock
        key={`cb-${keyCounter++}`}
        language={match[1] || undefined}
        code={match[2].replace(/\n$/, '')}
      />
    );
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    renderTextBlocks(text.slice(lastIndex));
  }

  return segments;
}

function getOriginShortLabel(msg: ChatMessage): string | null {
  if (msg.origin === 'online-learned' && msg.webSources && msg.webSources.length > 0) {
    return msg.webSources.join(' · ');
  }
  switch (msg.origin) {
    case 'local-math':
      return 'তাৎক্ষণিক হিসাব';
    case 'local-system':
      return 'ডিভাইস সময়';
    case 'local-memory':
      return 'ব্যক্তিগত মেমোরি';
    case 'local-nano':
      return 'অন-ডিভাইস AI';
    case 'local-brain':
      return 'অফলাইন মেমোরি';
    case 'unknown-offline':
      return 'অফলাইনে তথ্য নেই';
    default:
      return null;
  }
}

export const ChatWorkspace: React.FC<ChatWorkspaceProps> = ({
  messages,
  isThinking,
  isLearningOnline,
  isOnline,
  runtimeMode,
  knowledgeCount,
  alwaysOnVoice,
  speakingMessageId,
  onSendMessage,
  onStopStreaming,
  onRegenerateMessage,
  onOpenKnowledgeItem,
  onSpeakMessage,
  onStopSpeaking,
}) => {
  const [input, setInput] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const hasStreamingMessage = messages.some((m) => m.isStreaming);
  const isBusy = isThinking || isLearningOnline || hasStreamingMessage;

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: hasStreamingMessage ? 'auto' : 'smooth',
    });
  }, [messages, isThinking, isLearningOnline, hasStreamingMessage]);

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isBusy) return;
    onSendMessage(trimmed);
    setInput('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleCopyMessage = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="flex h-full flex-col bg-white">
      {/* Scrollable conversation stream */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
        {messages.length === 0 ? (
          <div className="mx-auto max-w-3xl pt-6 pb-8">
            <p className="text-xs font-medium text-emerald-700">
              {isOnline && runtimeMode === 'auto'
                ? 'লাইভ AI ও মেমোরি সক্রিয়'
                : 'অফলাইন ডিভাইস মোড'}{' '}
              · {knowledgeCount.toLocaleString('en-US')}টি মেমোরি ·{' '}
              {alwaysOnVoice ? 'ভয়েস চালু' : 'ভয়েস বিরত'}
            </p>
            <h1 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance">
              কী নিয়ে চিন্তা করব বা সাহায্য করব আজ?
            </h1>
            <p className="mt-3 max-w-2xl text-sm sm:text-base leading-relaxed text-slate-600">
              স্বাভাবিকভাবে বাংলা, বাংলিশ বা ইংরেজিতে কথা বলুন বা লিখুন। আমি আপনার কথা বুঝে নতুন করে চিন্তা করে উত্তর তৈরি করি, প্রয়োজনে সর্বশেষ তথ্য দেখি, আর আপনার গুরুত্বপূর্ণ তথ্য নিজে থেকেই মনে রাখি।
            </p>

            <div className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {STARTER_PROMPTS.map((item) => (
                <button
                  key={item.query}
                  type="button"
                  onClick={() => onSendMessage(item.query)}
                  className="group flex flex-col items-start rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-left hover:border-slate-300 hover:bg-white transition-colors cursor-pointer"
                >
                  <span className="text-sm font-semibold text-slate-900 group-hover:text-emerald-700 transition-colors">
                    {item.label}
                  </span>
                  <span className="mt-1 text-xs text-slate-500 line-clamp-1">
                    “{item.query}”
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="mx-auto max-w-3xl space-y-6 pb-6">
            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              const isSpeakingThis = speakingMessageId === msg.id;
              const isCopied = copiedId === msg.id;
              const originShort = getOriginShortLabel(msg);

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  {isUser ? (
                    <div className="max-w-[85%] rounded-2xl bg-slate-900 px-4 py-2.5 text-[15px] leading-relaxed text-white whitespace-pre-wrap">
                      {msg.text}
                    </div>
                  ) : (
                    <div className="w-full max-w-[96%] py-1">
                      {/* Streaming waiting phase before first token */}
                      {msg.isStreaming && !msg.text ? (
                        <div className="flex items-center gap-2.5 py-2 text-sm text-slate-500">
                          <span className="inline-block h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                          <span>{msg.streamStatus || 'চিন্তা করছে...'}</span>
                        </div>
                      ) : (
                        <div className="text-[15px] text-slate-800">
                          {renderMarkdown(msg.text)}
                          {msg.isStreaming && (
                            <span
                              className="ml-0.5 inline-block h-4 w-1.5 align-middle bg-slate-900 animate-pulse"
                              aria-hidden="true"
                            />
                          )}
                        </div>
                      )}

                      {/* Subtle learned/remembered feedback */}
                      {!msg.isStreaming && msg.memoryNotice && (
                        <div className="mt-2.5 flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                          <Brain className="w-3.5 h-3.5 shrink-0" />
                          <span>{msg.memoryNotice}</span>
                          {msg.learnedTopicId && (
                            <button
                              type="button"
                              onClick={() => onOpenKnowledgeItem(msg.learnedTopicId!)}
                              className="ml-1 underline hover:text-emerald-900 cursor-pointer"
                            >
                              দেখুন
                            </button>
                          )}
                        </div>
                      )}

                      {/* Online citations when live web info was used */}
                      {!msg.isStreaming && msg.citations && msg.citations.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {msg.citations.slice(0, 4).map((c) => (
                            <a
                              key={c.url}
                              href={c.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-600 hover:border-emerald-300 hover:text-emerald-700 transition-colors"
                            >
                              <ExternalLink className="w-3 h-3 shrink-0" />
                              <span className="truncate max-w-[240px]">{c.title || c.url}</span>
                            </a>
                          ))}
                        </div>
                      )}

                      {/* Clean compact action bar (no noisy telemetry headers) */}
                      {!msg.isStreaming && msg.text && (
                        <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs text-slate-400">
                          {typeof window !== 'undefined' && 'speechSynthesis' in window && (
                            <button
                              type="button"
                              onClick={() =>
                                isSpeakingThis
                                  ? onStopSpeaking()
                                  : onSpeakMessage(msg.text, msg.id)
                              }
                              className="inline-flex items-center gap-1 hover:text-slate-800 transition-colors cursor-pointer"
                              title={isSpeakingThis ? 'থামান' : 'শুনুন'}
                            >
                              {isSpeakingThis ? (
                                <>
                                  <VolumeX className="w-3.5 h-3.5 text-emerald-600" />
                                  <span className="text-emerald-700">থামান</span>
                                </>
                              ) : (
                                <>
                                  <Volume2 className="w-3.5 h-3.5" />
                                  <span>শুনুন</span>
                                </>
                              )}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleCopyMessage(msg.id, msg.text)}
                            className="inline-flex items-center gap-1 hover:text-slate-800 transition-colors cursor-pointer"
                            title="কপি করুন"
                          >
                            {isCopied ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                                <span className="text-emerald-700">কপি</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>কপি</span>
                              </>
                            )}
                          </button>

                          {onRegenerateMessage && isOnline && runtimeMode === 'auto' && (
                            <button
                              type="button"
                              onClick={() => onRegenerateMessage(msg.id)}
                              disabled={isBusy}
                              className="inline-flex items-center gap-1 hover:text-slate-800 disabled:opacity-40 transition-colors cursor-pointer"
                              title="নতুন করে তৈরি করুন"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>নতুন উত্তর</span>
                            </button>
                          )}

                          {originShort && (
                            <span className="ml-auto text-[11px] text-slate-400">
                              {originShort}
                            </span>
                          )}
                        </div>
                      )}

                      {/* Offline teach shortcut only when offline and unknown */}
                      {msg.origin === 'unknown-offline' && msg.suggestedLearnQuery && (
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/60 px-3.5 py-2.5">
                          <span className="text-xs text-amber-900">
                            {runtimeMode === 'offline-only'
                              ? 'অফলাইন অনলি মোড চালু থাকায় অনলাইনে খোঁজা হয়নি।'
                              : 'ইন্টারনেট সংযোগ পেলেই নিজে থেকে শিখে উত্তর দেবে।'}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setInput(`মনে রাখো ${msg.suggestedLearnQuery} হলো `);
                              inputRef.current?.focus();
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <PenLine className="w-3.5 h-3.5" />
                            নিজে শেখান
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {isThinking && !hasStreamingMessage && (
              <div className="flex items-center gap-2.5 py-2 text-sm text-slate-500">
                <span className="inline-block h-2 w-2 rounded-full bg-slate-400 animate-pulse" />
                <span>চিন্তা করছে...</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Composer bar */}
      <div className="border-t border-slate-200 bg-white px-4 py-2.5 sm:px-8">
        <form onSubmit={handleSubmit} className="mx-auto max-w-3xl">
          <div className="flex items-end gap-2 rounded-xl border border-slate-300 bg-white p-1.5 focus-within:border-slate-900 transition-colors">
            <textarea
              ref={inputRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                alwaysOnVoice
                  ? 'যেকোনো কিছু বলুন বা লিখুন...'
                  : 'বাংলা বা ইংরেজিতে যেকোনো প্রশ্ন লিখুন...'
              }
              className="max-h-32 min-h-[36px] flex-1 resize-none bg-transparent py-1.5 px-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />

            {hasStreamingMessage && onStopStreaming ? (
              <button
                type="button"
                onClick={onStopStreaming}
                aria-label="Stop generating"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white hover:bg-slate-700 transition-colors cursor-pointer"
                title="থামান"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim() || isBusy}
                aria-label="Send message"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40 transition-colors cursor-pointer"
              >
                <ArrowUp className="w-4 h-4" />
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
