import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Cpu,
  Menu,
  MessageSquare,
  Plus,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { ChatWorkspace } from './components/ChatWorkspace';
import { DocsAndBackup } from './components/DocsAndBackup';
import { KnowledgeVault } from './components/KnowledgeVault';
import { PWAInstallButton } from './components/PWAInstallButton';
import { VoiceControlBar } from './components/VoiceControlBar';
import { useAlwaysOnVoice } from './hooks/useAlwaysOnVoice';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import {
  buildUpdatedSampleQuestions,
  detectChromeBuiltInAI,
  detectDeepLearnTopic,
  findBestEmbeddingMatch,
  getRelevantLocalContext,
  getSmartHybridContext,
  getUserMemoryProfile,
  isTimeSensitiveQuery,
  processLocalQuery,
  resolveContextualQuery,
  tokenize,
} from './services/localAiEngine';
import {
  deleteKnowledgeEntry,
  deletePendingItem,
  deleteThread,
  exportBrainJSON,
  getAllKnowledge,
  getAllThreads,
  getAppSettings,
  getPendingQueue,
  getStorageEstimateKB,
  initializeLocalBrain,
  resetKnowledgeToStarter,
  saveAppSettings,
  saveKnowledgeBatch,
  saveKnowledgeEntry,
  savePendingItem,
  saveThread,
} from './services/localDB';
import { parseVoiceCommand } from './services/voiceCommands';
import {
  AppSettings,
  ChatMessage,
  ChatThread,
  Citation,
  KnowledgeEntry,
  LocalRuntimeMode,
  PendingLearnItem,
} from './types/ai';

type ActiveTab = 'chat' | 'vault' | 'docs';

function createEmptyThread(): ChatThread {
  return {
    id: `thread-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: 'নতুন কথোপকথন',
    messages: [],
    updatedAt: Date.now(),
  };
}

export default function App() {
  const isOnline = useOnlineStatus();
  const [activeTab, setActiveTab] = useState<ActiveTab>('chat');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [knowledge, setKnowledge] = useState<KnowledgeEntry[]>([]);
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string>('');
  const [pendingQueue, setPendingQueue] = useState<PendingLearnItem[]>([]);
  const [settings, setSettings] = useState<AppSettings>({
    runtimeMode: 'auto',
    autoLearnWhenOnline: true,
    lastOnlineSyncAt: null,
    preferChromeBuiltInAI: true,
    alwaysOnVoice: true,
    autoSpeakReplies: true,
    voiceTriggerMode: 'direct',
    voiceLang: 'bn-BD',
    keepScreenAwake: true,
    soundCues: true,
  });

  const [storageKB, setStorageKB] = useState<number>(0);
  const [chromeBuiltInAvailable, setChromeBuiltInAvailable] = useState(false);
  const [swActive, setSwActive] = useState(false);
  const [isReady, setIsReady] = useState(false);

  const [isThinking, setIsThinking] = useState(false);
  const [isLearningOnline, setIsLearningOnline] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [highlightedKnowledgeId, setHighlightedKnowledgeId] = useState<string | null>(null);
  const [lastCommandFeedback, setLastCommandFeedback] = useState<string | null>(null);
  const [showCommandsModal, setShowCommandsModal] = useState(false);

  const feedbackTimerRef = useRef<number | null>(null);
  const speakRef = useRef<(text: string, messageId?: string, force?: boolean) => void>(() => {});
  const stopSpeakRef = useRef<() => void>(() => {});
  const streamAbortRef = useRef<AbortController | null>(null);
  const isStreamingRef = useRef(false);

  const showFeedback = useCallback((msg: string, speakConfirmation = false) => {
    setLastCommandFeedback(msg);
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setLastCommandFeedback(null);
    }, 6000);
    if (speakConfirmation) {
      speakRef.current(msg);
    }
  }, []);

  const refreshMetrics = useCallback(async () => {
    const [kList, qList, kb] = await Promise.all([
      getAllKnowledge(),
      getPendingQueue(),
      getStorageEstimateKB(),
    ]);
    setKnowledge(kList);
    setPendingQueue(qList);
    setStorageKB(kb);
  }, []);

  useEffect(() => {
    let mounted = true;
    (async () => {
      await initializeLocalBrain();
      const [kList, tList, qList, appSettings, kb, hasNano] = await Promise.all([
        getAllKnowledge(),
        getAllThreads(),
        getPendingQueue(),
        getAppSettings(),
        getStorageEstimateKB(),
        detectChromeBuiltInAI(),
      ]);

      if (!mounted) return;
      setKnowledge(kList);
      setPendingQueue(qList);
      setSettings({ ...appSettings, autoLearnWhenOnline: true });
      setStorageKB(kb);
      setChromeBuiltInAvailable(hasNano);

      if (tList.length > 0) {
        setThreads(tList);
        setActiveThreadId(tList[0].id);
      } else {
        const initial = createEmptyThread();
        await saveThread(initial);
        if (!mounted) return;
        setThreads([initial]);
        setActiveThreadId(initial.id);
      }

      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.ready
          .then(() => {
            if (mounted) setSwActive(true);
          })
          .catch(() => {});
      }

      setIsReady(true);
    })();
    return () => {
      mounted = false;
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  const activeThread = useMemo(() => {
    return threads.find((t) => t.id === activeThreadId) ?? threads[0] ?? null;
  }, [threads, activeThreadId]);

  const updateSettings = useCallback(async (patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveAppSettings(next).catch(() => {});
      return next;
    });
  }, []);

  const updateThreadState = useCallback(async (updated: ChatThread) => {
    await saveThread(updated);
    setThreads((prev) => {
      const others = prev.filter((t) => t.id !== updated.id);
      return [updated, ...others].sort((a, b) => b.updatedAt - a.updatedAt);
    });
  }, []);

  const handleNewChat = useCallback(async () => {
    const fresh = createEmptyThread();
    await saveThread(fresh);
    setThreads((prev) => [fresh, ...prev]);
    setActiveThreadId(fresh.id);
    setActiveTab('chat');
    setSidebarOpen(false);
  }, []);

  const handleDeleteThread = async (id: string) => {
    await deleteThread(id);
    const remaining = threads.filter((t) => t.id !== id);
    if (remaining.length === 0) {
      const fresh = createEmptyThread();
      await saveThread(fresh);
      setThreads([fresh]);
      setActiveThreadId(fresh.id);
    } else {
      setThreads(remaining);
      if (activeThreadId === id) {
        setActiveThreadId(remaining[0].id);
      }
    }
  };

  const handleModeChange = useCallback(
    async (mode: LocalRuntimeMode) => {
      await updateSettings({ runtimeMode: mode });
    },
    [updateSettings]
  );

  const callOnlineLearnAPI = useCallback(
    async (
      query: string,
      history: Array<{ role: 'user' | 'assistant'; text: string }> = [],
      localContext: Array<{ title: string; content: string; source: string }> = []
    ): Promise<{
      answer: string;
      entry: KnowledgeEntry;
      citations: Citation[];
      webSources: string[];
      rememberedFact?: string;
    }> => {
      const res = await fetch('/api/learn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, history, localContext }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'অনলাইন থেকে শেখা সম্ভব হয়নি।');
      }

      const now = Date.now();
      const queryWords = query
        .normalize('NFC')
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}\s]+/gu, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 2);
      const apiKeywords = Array.isArray(data.knowledge?.keywords)
        ? data.knowledge.keywords.map(String)
        : [];
      const mergedKeywords = Array.from(new Set([...apiKeywords, ...queryWords])).slice(0, 18);

      const apiSampleQuestions = Array.isArray(data.knowledge?.sampleQuestions)
        ? data.knowledge.sampleQuestions.map(String).filter((s: string) => s.trim().length >= 3)
        : [];
      const mergedSamples = Array.from(new Set([query.trim(), ...apiSampleQuestions])).slice(0, 12);
      const entryEmbedding =
        Array.isArray(data.knowledge?.embedding) && data.knowledge.embedding.length > 0
          ? data.knowledge.embedding.map(Number)
          : undefined;

      const entry: KnowledgeEntry = {
        id: `online-${now}-${Math.random().toString(36).slice(2, 6)}`,
        title: data.knowledge?.title || query.slice(0, 80),
        summary: data.knowledge?.summary || String(data.answer).slice(0, 180),
        content: data.knowledge?.content || String(data.answer),
        keywords: mergedKeywords,
        sampleQuestions: mergedSamples,
        embedding: entryEmbedding,
        category: data.knowledge?.category || 'Online Learned',
        source: 'online',
        citations: Array.isArray(data.citations) ? data.citations : [],
        language: data.knowledge?.language === 'en' ? 'en' : 'bn',
        createdAt: now,
        updatedAt: now,
      };

      await saveKnowledgeEntry(entry);

      // Automatically save any personal fact detected naturally in conversation!
      const rememberedFact =
        typeof data.rememberedFact === 'string' && data.rememberedFact.trim().length >= 4
          ? data.rememberedFact.trim()
          : undefined;
      if (rememberedFact) {
        const rememberedEmbedding =
          Array.isArray(data.rememberedEmbedding) && data.rememberedEmbedding.length > 0
            ? data.rememberedEmbedding.map(Number)
            : undefined;
        const factEntry: KnowledgeEntry = {
          id: `user-${now + 1}-${Math.random().toString(36).slice(2, 6)}`,
          title: `ব্যক্তিগত নোট: ${rememberedFact.slice(0, 48)}`,
          summary: rememberedFact,
          content: rememberedFact,
          keywords: Array.from(new Set(tokenize(rememberedFact))).slice(0, 12),
          sampleQuestions: [rememberedFact],
          embedding: rememberedEmbedding,
          category: 'User Memory',
          source: 'user',
          language: /[\u0980-\u09FF]/.test(rememberedFact) ? 'bn' : 'en',
          createdAt: now + 1,
          updatedAt: now + 1,
        };
        await saveKnowledgeEntry(factEntry);
      }

      await updateSettings({ lastOnlineSyncAt: now });
      await refreshMetrics();

      return {
        answer: String(data.answer),
        entry,
        citations: entry.citations ?? [],
        webSources: Array.isArray(data.webSources) ? data.webSources.map(String) : [],
        rememberedFact,
      };
    },
    [refreshMetrics, updateSettings]
  );

  const recordLearnedPhrasing = useCallback(
    async (entry: KnowledgeEntry, phrase: string) => {
      const updatedSamples = buildUpdatedSampleQuestions(entry.sampleQuestions, phrase, 12);
      if (!updatedSamples) return;
      try {
        await saveKnowledgeEntry({
          ...entry,
          sampleQuestions: updatedSamples,
          updatedAt: Date.now(),
        });
        await refreshMetrics();
      } catch {
        // Non-fatal background phrasing update
      }
    },
    [refreshMetrics]
  );

  const handleLearnOnlineForChat = useCallback(
    async (
      query: string,
      replaceMessageId?: string,
      targetThread?: ChatThread
    ) => {
      const thread = targetThread ?? activeThread;
      if (!thread) return;
      setErrorBanner(null);
      setIsLearningOnline(true);
      const t0 = performance.now();

      try {
        const freshKnowledge = await getAllKnowledge();
        const localCtx = getRelevantLocalContext(query, freshKnowledge, 5);
        const recentHistory = thread.messages
          .filter((m) => m.origin !== 'unknown-offline')
          .slice(-10)
          .map((m) => ({ role: m.role, text: m.text }));
        const { answer, entry, citations, webSources, rememberedFact } = await callOnlineLearnAPI(
          query,
          recentHistory,
          localCtx
        );
        const latencyMs = Math.round(performance.now() - t0);

        const learnedMsg: ChatMessage = {
          id: replaceMessageId ?? `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: 'assistant',
          text: answer,
          timestamp: Date.now(),
          origin: 'online-learned',
          matchedEntries: [
            { id: entry.id, title: entry.title, score: 10, source: 'online' },
          ],
          citations,
          webSources,
          learnedTopicId: entry.id,
          latencyMs,
        };

        const nextMessages = replaceMessageId
          ? thread.messages.map((m) => (m.id === replaceMessageId ? learnedMsg : m))
          : [...thread.messages, learnedMsg];

        await updateThreadState({
          ...thread,
          messages: nextMessages,
          updatedAt: Date.now(),
        });

        if (rememberedFact) {
          showFeedback(`মনে রাখা হয়েছে: “${rememberedFact.slice(0, 40)}”`, false);
        }
        speakRef.current(answer, learnedMsg.id);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'অনলাইন সংযোগে সমস্যা হয়েছে।';
        setErrorBanner(message);
        speakRef.current(message);
      } finally {
        setIsLearningOnline(false);
      }
    },
    [activeThread, callOnlineLearnAPI, showFeedback, updateThreadState]
  );

  const handleStopStreaming = useCallback(() => {
    if (streamAbortRef.current) {
      streamAbortRef.current.abort();
      streamAbortRef.current = null;
    }
    isStreamingRef.current = false;
    setIsLearningOnline(false);
    setIsThinking(false);
  }, []);

  const runBackgroundMemoryExtraction = useCallback(
    async (
      threadId: string,
      messageId: string,
      query: string,
      answer: string,
      citations: Citation[],
      usedWebSearch: boolean
    ) => {
      try {
        const res = await fetch('/api/memory/extract', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query, answer, usedWebSearch }),
        });
        if (!res.ok) return;
        const data = await res.json();
        const fresh = await getAllKnowledge();
        const now = Date.now();
        const notices: string[] = [];

        // 1. Save or UPDATE evolving personal fact (e.g., city, job, name, schedule) by topicKey
        if (data?.userMemory?.shouldSave && data.userMemory.fact) {
          const factText = String(data.userMemory.fact).trim();
          const topicKey =
            typeof data.userMemory.topicKey === 'string' && data.userMemory.topicKey.trim()
              ? data.userMemory.topicKey.trim().toLowerCase()
              : undefined;
          const factEmbedding = Array.isArray(data.userMemory.embedding)
            ? data.userMemory.embedding.map(Number)
            : undefined;

          const existingUserMatch = topicKey
            ? fresh.find((e) => e.source === 'user' && e.topicKey === topicKey)
            : fresh.find((e) => e.source === 'user' && e.content.trim() === factText);

          if (existingUserMatch) {
            await saveKnowledgeEntry({
              ...existingUserMatch,
              title: `ব্যক্তিগত নোট: ${factText.slice(0, 48)}`,
              summary: factText,
              content: factText,
              keywords: Array.from(new Set(tokenize(factText))).slice(0, 12),
              sampleQuestions: [factText],
              embedding: factEmbedding ?? existingUserMatch.embedding,
              topicKey: topicKey ?? existingUserMatch.topicKey,
              updatedAt: now,
            });
          } else {
            await saveKnowledgeEntry({
              id: `user-${now}-${Math.random().toString(36).slice(2, 6)}`,
              title: `ব্যক্তিগত নোট: ${factText.slice(0, 48)}`,
              summary: factText,
              content: factText,
              keywords: Array.from(new Set(tokenize(factText))).slice(0, 12),
              sampleQuestions: [factText],
              embedding: factEmbedding,
              topicKey,
              category: 'User Memory',
              source: 'user',
              language: /[\u0980-\u09FF]/.test(factText) ? 'bn' : 'en',
              createdAt: now,
              updatedAt: now,
            });
          }
          notices.push(`মনে রাখলাম: ${factText}`);
        }

        // 2. Save or MERGE genuinely reusable knowledge (deduping paraphrased topics via embedding!)
        let learnedTopicId: string | undefined;
        if (data?.shouldSaveKnowledge && data?.knowledge?.title) {
          const k = data.knowledge;
          const kEmbedding = Array.isArray(k.embedding) ? k.embedding.map(Number) : undefined;
          const onlineCandidates = fresh.filter(
            (e) => e.source === 'online' && Array.isArray(e.embedding) && e.embedding.length > 0
          );
          const dupMatch = kEmbedding
            ? findBestEmbeddingMatch(kEmbedding, onlineCandidates, 0.85)
            : null;

          if (dupMatch) {
            const existing = dupMatch.entry;
            const mergedSamples = Array.from(
              new Set([
                ...(Array.isArray(existing.sampleQuestions) ? existing.sampleQuestions : []),
                query.trim(),
                ...(Array.isArray(k.sampleQuestions) ? k.sampleQuestions.map(String) : []),
              ])
            ).slice(0, 12);
            await saveKnowledgeEntry({
              ...existing,
              sampleQuestions: mergedSamples,
              updatedAt: now,
            });
            learnedTopicId = existing.id;
          } else {
            const newId = `online-${now}-${Math.random().toString(36).slice(2, 6)}`;
            await saveKnowledgeEntry({
              id: newId,
              title: String(k.title),
              summary: String(k.summary || answer.slice(0, 180)),
              content: String(k.content || answer),
              keywords: Array.isArray(k.keywords) ? k.keywords.map(String).slice(0, 16) : [],
              sampleQuestions: Array.isArray(k.sampleQuestions)
                ? k.sampleQuestions.map(String).slice(0, 12)
                : [query.trim()],
              embedding: kEmbedding,
              category: String(k.category || 'Learned Fact'),
              source: 'online',
              citations,
              language: k.language === 'en' ? 'en' : 'bn',
              createdAt: now,
              updatedAt: now,
            });
            learnedTopicId = newId;
            if (!notices.length) {
              notices.push('ভবিষ্যতের জন্য শিখে রেখেছি');
            }
          }
        }

        if (notices.length > 0 || learnedTopicId) {
          await refreshMetrics();
          const noticeText = notices.join(' · ');
          setThreads((prev) =>
            prev.map((t) => {
              if (t.id !== threadId) return t;
              const nextMsgs = t.messages.map((m) =>
                m.id === messageId
                  ? {
                      ...m,
                      memoryNotice: noticeText || m.memoryNotice,
                      learnedTopicId: learnedTopicId ?? m.learnedTopicId,
                    }
                  : m
              );
              const updated = { ...t, messages: nextMsgs };
              saveThread(updated).catch(() => {});
              return updated;
            })
          );
        }
      } catch {
        // Non-fatal background distillation
      }
    },
    [refreshMetrics]
  );

  const streamAiReplyForThread = useCallback(
    async (
      threadWithUser: ChatThread,
      query: string,
      priorHistory: Array<{ role: 'user' | 'assistant'; text: string }>,
      freshKnowledge: KnowledgeEntry[]
    ): Promise<boolean> => {
      const controller = new AbortController();
      streamAbortRef.current = controller;
      isStreamingRef.current = true;
      setIsThinking(false);
      setIsLearningOnline(true);

      const t0 = performance.now();
      const assistantId = `msg-${Date.now()}-a`;
      let accumulated = '';
      let citations: Citation[] = [];
      let webSources: string[] = [];
      let usedWebSearch = false;

      const { resolvedQuery, activeTopic } = resolveContextualQuery(
        query,
        priorHistory,
        freshKnowledge
      );
      const userMemories = getUserMemoryProfile(freshKnowledge, 10);

      // Use real 3072-dim semantic embeddings when learned chapters exist so twisted/indirect
      // questions always find the right chapters even without matching exact keywords!
      let queryEmbedding: number[] | undefined;
      const hasChapterEmbeddings = freshKnowledge.some(
        (e) => e.source !== 'user' && e.source !== 'starter' && Array.isArray(e.embedding) && e.embedding.length > 0
      );
      if (hasChapterEmbeddings) {
        try {
          const embRes = await fetch('/api/embed', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: resolvedQuery.slice(0, 600) }),
            signal: AbortSignal.timeout(1800),
          });
          if (embRes.ok) {
            const embData = (await embRes.json()) as { embedding?: number[] };
            if (Array.isArray(embData.embedding) && embData.embedding.length > 0) {
              queryEmbedding = embData.embedding;
            }
          }
        } catch {
          // Proceed seamlessly with lexical + topic-pack retrieval if embed times out
        }
      }

      const hybridCtx = getSmartHybridContext(
        resolvedQuery,
        freshKnowledge,
        queryEmbedding,
        8,
        activeTopic
      );
      const localContext =
        hybridCtx.items.length > 0
          ? hybridCtx.items
          : getRelevantLocalContext(resolvedQuery, freshKnowledge, 6);

      const initialAiMsg: ChatMessage = {
        id: assistantId,
        role: 'assistant',
        text: '',
        timestamp: Date.now(),
        origin: 'online-learned',
        matchedEntries: hybridCtx.refs,
        isStreaming: true,
        streamStatus: 'চিন্তা করছে...',
      };

      const updateStreamBubble = (patch: Partial<ChatMessage>) => {
        setThreads((prev) =>
          prev.map((t) => {
            if (t.id !== threadWithUser.id) return t;
            const exists = t.messages.some((m) => m.id === assistantId);
            const nextMessages = exists
              ? t.messages.map((m) => (m.id === assistantId ? { ...m, ...patch } : m))
              : [...t.messages, { ...initialAiMsg, ...patch }];
            return { ...t, messages: nextMessages, updatedAt: Date.now() };
          })
        );
      };

      // Insert placeholder streaming bubble immediately so response feels instant
      setThreads((prev) => {
        const others = prev.filter((t) => t.id !== threadWithUser.id);
        return [
          {
            ...threadWithUser,
            messages: [...threadWithUser.messages, initialAiMsg],
            updatedAt: Date.now(),
          },
          ...others,
        ].sort((a, b) => b.updatedAt - a.updatedAt);
      });

      try {
        const res = await fetch('/api/chat/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            query,
            history: priorHistory,
            userMemories,
            localContext,
          }),
          signal: controller.signal,
        });

        if (!res.ok || !res.body) {
          throw new Error('স্ট্রিমিং সংযোগে সমস্যা হয়েছে।');
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          let sepIdx = buffer.indexOf('\n\n');
          while (sepIdx !== -1) {
            const rawEvent = buffer.slice(0, sepIdx);
            buffer = buffer.slice(sepIdx + 2);
            sepIdx = buffer.indexOf('\n\n');

            let eventType = 'message';
            let dataLine = '';
            for (const line of rawEvent.split('\n')) {
              if (line.startsWith('event:')) eventType = line.slice(6).trim();
              else if (line.startsWith('data:')) dataLine += line.slice(5).trim();
            }
            if (!dataLine) continue;

            try {
              const payload = JSON.parse(dataLine);
              if (eventType === 'status' && typeof payload?.message === 'string') {
                updateStreamBubble({ streamStatus: payload.message });
              } else if (eventType === 'sources') {
                citations = Array.isArray(payload?.citations) ? payload.citations : [];
                webSources = Array.isArray(payload?.webSources) ? payload.webSources : [];
                updateStreamBubble({ citations, webSources });
              } else if (eventType === 'delta' && typeof payload?.text === 'string') {
                accumulated += payload.text;
                updateStreamBubble({ text: accumulated, streamStatus: undefined });
              } else if (eventType === 'done') {
                if (typeof payload?.answer === 'string' && payload.answer.length > 0) {
                  accumulated = payload.answer;
                }
                citations = Array.isArray(payload?.citations) ? payload.citations : citations;
                webSources = Array.isArray(payload?.webSources) ? payload.webSources : webSources;
                usedWebSearch = Boolean(payload?.usedWebSearch);
              } else if (eventType === 'error') {
                throw new Error(payload?.error || 'উত্তর তৈরি করতে সমস্যা হয়েছে।');
              }
            } catch (parseErr) {
              if (eventType === 'error') throw parseErr;
            }
          }
        }

        const finalText = accumulated.trim();
        if (!finalText) {
          throw new Error('কোনো উত্তর পাওয়া যায়নি।');
        }

        const finalMsg: ChatMessage = {
          id: assistantId,
          role: 'assistant',
          text: finalText,
          timestamp: Date.now(),
          origin: 'online-learned',
          matchedEntries: hybridCtx.refs,
          citations,
          webSources,
          isStreaming: false,
          streamStatus: undefined,
          latencyMs: Math.round(performance.now() - t0),
        };

        await updateThreadState({
          ...threadWithUser,
          messages: [...threadWithUser.messages, finalMsg],
          updatedAt: Date.now(),
        });
        await updateSettings({ lastOnlineSyncAt: Date.now() });

        speakRef.current(finalText, assistantId);

        // Silently distill reusable facts & evolving user memories in the background
        void runBackgroundMemoryExtraction(
          threadWithUser.id,
          assistantId,
          query,
          finalText,
          citations,
          usedWebSearch
        );
        return true;
      } catch (err) {
        if (controller.signal.aborted) {
          // User pressed Stop — preserve whatever streamed so far cleanly
          const partialText = accumulated.trim();
          if (partialText) {
            const stoppedMsg: ChatMessage = {
              id: assistantId,
              role: 'assistant',
              text: partialText,
              timestamp: Date.now(),
              origin: 'online-learned',
              matchedEntries: hybridCtx.refs,
              citations,
              webSources,
              isStreaming: false,
              streamStatus: undefined,
            };
            await updateThreadState({
              ...threadWithUser,
              messages: [...threadWithUser.messages, stoppedMsg],
              updatedAt: Date.now(),
            });
          } else {
            await updateThreadState(threadWithUser);
          }
          return true;
        }
        // Failed before producing answer — remove empty placeholder and let caller fall back
        await updateThreadState(threadWithUser);
        setErrorBanner(
          err instanceof Error
            ? err.message
            : 'অনলাইন সংযোগে সমস্যা হয়েছে; লোকাল মেমোরি থেকে চেষ্টা করা হচ্ছে।'
        );
        return false;
      } finally {
        streamAbortRef.current = null;
        isStreamingRef.current = false;
        setIsLearningOnline(false);
      }
    },
    [runBackgroundMemoryExtraction, updateSettings, updateThreadState]
  );

  const learnDeepTopicPack = useCallback(
    async (threadWithUser: ChatThread, topic: string, originalQuery: string): Promise<boolean> => {
      const assistantId = `msg-${Date.now()}-a`;
      const t0 = performance.now();
      isStreamingRef.current = true;
      setIsThinking(false);
      setIsLearningOnline(true);

      const placeholder: ChatMessage = {
        id: assistantId,
        role: 'assistant',
        text: '',
        timestamp: Date.now(),
        origin: 'online-learned',
        isStreaming: true,
        streamStatus: `“${topic}” বিষয়ের পূর্ণাঙ্গ জ্ঞান অধ্যায়গুলো তৈরি ও অফলাইনে সেভ করা হচ্ছে...`,
      };

      setThreads((prev) => {
        const others = prev.filter((t) => t.id !== threadWithUser.id);
        return [
          {
            ...threadWithUser,
            messages: [...threadWithUser.messages, placeholder],
            updatedAt: Date.now(),
          },
          ...others,
        ].sort((a, b) => b.updatedAt - a.updatedAt);
      });

      try {
        const res = await fetch('/api/learn-topic', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ topic, query: originalQuery }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'বিষয়টি শেখা সম্ভব হয়নি।');
        }

        const now = Date.now();
        const topicKey = typeof data.topicKey === 'string' ? data.topicKey : undefined;
        const topicName = String(data.topicName || topic);
        const citations: Citation[] = Array.isArray(data.citations) ? data.citations : [];

        // Remove any stale pack for the same topicKey so updated deep-learn stays clean
        if (topicKey) {
          const existing = await getAllKnowledge();
          const stale = existing.filter((e) => e.topicKey === topicKey && e.source === 'online');
          await Promise.all(stale.map((e) => deleteKnowledgeEntry(e.id)));
        }

        const rawEntries = Array.isArray(data.entries) ? data.entries : [];
        const newEntries: KnowledgeEntry[] = rawEntries.map(
          (
            item: {
              title: string;
              summary?: string;
              content: string;
              keywords?: string[];
              sampleQuestions?: string[];
              embedding?: number[];
              category?: string;
              language?: 'bn' | 'en';
            },
            idx: number
          ) => ({
            id: `topic-${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
            title: String(item.title),
            summary: String(item.summary || item.content.slice(0, 160)),
            content: String(item.content),
            keywords: Array.isArray(item.keywords) ? item.keywords.map(String) : [topicName],
            sampleQuestions: Array.isArray(item.sampleQuestions)
              ? item.sampleQuestions.map(String)
              : [String(item.title)],
            embedding: Array.isArray(item.embedding) ? item.embedding.map(Number) : undefined,
            topicKey,
            category: String(item.category || topicName),
            source: 'online',
            citations,
            language: item.language === 'en' ? 'en' : 'bn',
            createdAt: now + idx,
            updatedAt: now + idx,
          })
        );

        await saveKnowledgeBatch(newEntries);
        await updateSettings({ lastOnlineSyncAt: now });
        await refreshMetrics();

        const modulesCount = Number(data.modulesCount || newEntries.length);
        const overviewText = String(data.overviewReply || '');
        const moduleTitles = newEntries
          .slice(0, 10)
          .map((e) => `- ${e.title}`)
          .join('\n');

        const fullReplyText = moduleTitles
          ? `${overviewText}\n\n### যে জ্ঞান অধ্যায়গুলো শেখা হয়েছে\n${moduleTitles}`
          : overviewText;

        const finalMsg: ChatMessage = {
          id: assistantId,
          role: 'assistant',
          text: fullReplyText,
          timestamp: Date.now(),
          origin: 'online-learned',
          citations,
          webSources: citations.length > 0 ? ['উইকিপিডিয়া'] : undefined,
          learnedTopicId: newEntries[0]?.id,
          memoryNotice: `${topicName}: ${modulesCount}টি পূর্ণাঙ্গ জ্ঞান অধ্যায় অফলাইনে সেভ হয়েছে`,
          isStreaming: false,
          latencyMs: Math.round(performance.now() - t0),
        };

        await updateThreadState({
          ...threadWithUser,
          messages: [...threadWithUser.messages, finalMsg],
          updatedAt: Date.now(),
        });

        speakRef.current(overviewText, assistantId);
        return true;
      } catch (err) {
        await updateThreadState(threadWithUser);
        setErrorBanner(
          err instanceof Error ? err.message : 'বিষয়টি অফলাইনে শেখার সময় সমস্যা হয়েছে।'
        );
        return false;
      } finally {
        isStreamingRef.current = false;
        setIsLearningOnline(false);
      }
    },
    [refreshMetrics, updateSettings, updateThreadState]
  );

  const handleSendMessage = useCallback(
    async (text: string) => {
      if (!activeThread || isStreamingRef.current) return;
      setErrorBanner(null);
      setActiveTab('chat');

      const priorHistory = activeThread.messages
        .filter((m) => m.origin !== 'unknown-offline' && m.text.trim().length > 0)
        .slice(-12)
        .map((m) => ({ role: m.role, text: m.text }));

      const userMsg: ChatMessage = {
        id: `msg-${Date.now()}-u`,
        role: 'user',
        text,
        timestamp: Date.now(),
      };

      const isFirstMessage = activeThread.messages.length === 0;
      const threadWithUser: ChatThread = {
        ...activeThread,
        title: isFirstMessage ? text.slice(0, 38) : activeThread.title,
        messages: [...activeThread.messages, userMsg],
        updatedAt: Date.now(),
      };
      await updateThreadState(threadWithUser);

      setIsThinking(true);
      try {
        const freshKnowledge = await getAllKnowledge();
        const isOnlineHybrid = settings.runtimeMode === 'auto' && isOnline;

        // 1. Check for deep topic learning request (e.g. "esp32 বিষয়ে সব শিখে রাখো")
        const deepTopic = detectDeepLearnTopic(text);
        if (deepTopic && isOnlineHybrid && settings.autoLearnWhenOnline) {
          const learnedOk = await learnDeepTopicPack(threadWithUser, deepTopic, text);
          if (learnedOk) return;
        }

        const reply = await processLocalQuery(text, freshKnowledge, {
          preferChromeBuiltInAI: settings.preferChromeBuiltInAI,
          isOnlineHybrid,
          recentHistory: priorHistory,
        });

        if (reply.learnedEntry) {
          await refreshMetrics();
        }

        const isLocalClockQuery =
          /(কয়টা বাজে|কয়টা বাজে|সময় কত|সময় কত|এখন সময়|আজকের তারিখ|আজ কি বার|আজ কী বার|what time|current time|today'?s date)/i.test(
            text
          );
        const isInstantLocalAction =
          reply.origin === 'local-math' ||
          (reply.origin === 'local-memory' && Boolean(reply.learnedEntry)) ||
          (reply.origin === 'local-system' && isLocalClockQuery);

        // In Online Hybrid mode, ALWAYS generate a fresh, intelligent, context-aware streamed AI answer
        // using saved personal facts + relevant local knowledge + live web info + conversation history!
        if (isOnlineHybrid && settings.autoLearnWhenOnline && !isInstantLocalAction) {
          const ok = await streamAiReplyForThread(
            threadWithUser,
            text,
            priorHistory,
            freshKnowledge
          );
          if (ok) return;
          // If online streaming failed AND local memory has no real match, don't show misleading offline copy
          if (reply.origin === 'unknown-offline') {
            return;
          }
        }

        // Offline mode (or fallback if streaming failed with a real local match):
        if (
          (reply.origin === 'local-brain' || reply.origin === 'local-nano') &&
          reply.matchedEntry &&
          !isTimeSensitiveQuery(text)
        ) {
          recordLearnedPhrasing(reply.matchedEntry, text);
        }

        // Auto-queue unknown factual questions when offline in Hybrid mode
        if (
          reply.origin === 'unknown-offline' &&
          !isOnline &&
          settings.runtimeMode === 'auto' &&
          reply.suggestedLearnQuery
        ) {
          const existingQueue = await getPendingQueue();
          const alreadyQueued = existingQueue.some(
            (q) => q.query.trim().toLowerCase() === reply.suggestedLearnQuery!.trim().toLowerCase()
          );
          if (!alreadyQueued) {
            const item: PendingLearnItem = {
              id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              query: reply.suggestedLearnQuery,
              createdAt: Date.now(),
              status: 'pending',
            };
            await savePendingItem(item);
            await refreshMetrics();
          }
        }

        const aiMsg: ChatMessage = {
          id: `msg-${Date.now()}-a`,
          role: 'assistant',
          text: reply.text,
          timestamp: Date.now(),
          origin: reply.origin,
          matchedEntries: reply.matchedEntries,
          citations: reply.matchedEntry?.citations,
          suggestedLearnQuery: reply.suggestedLearnQuery,
          latencyMs: reply.latencyMs,
        };

        await updateThreadState({
          ...threadWithUser,
          messages: [...threadWithUser.messages, aiMsg],
          updatedAt: Date.now(),
        });

        speakRef.current(reply.text, aiMsg.id);
      } finally {
        setIsThinking(false);
      }
    },
    [
      activeThread,
      isOnline,
      learnDeepTopicPack,
      recordLearnedPhrasing,
      refreshMetrics,
      settings.autoLearnWhenOnline,
      settings.preferChromeBuiltInAI,
      settings.runtimeMode,
      streamAiReplyForThread,
      updateThreadState,
    ]
  );

  const handleRegenerateMessage = useCallback(
    async (assistantMessageId: string) => {
      if (!activeThread || isStreamingRef.current || !isOnline || settings.runtimeMode !== 'auto') {
        return;
      }
      const idx = activeThread.messages.findIndex((m) => m.id === assistantMessageId);
      if (idx <= 0) return;
      const userMsg = activeThread.messages
        .slice(0, idx)
        .reverse()
        .find((m) => m.role === 'user');
      if (!userMsg) return;

      const userIdx = activeThread.messages.findIndex((m) => m.id === userMsg.id);
      const trimmedMessages = activeThread.messages.slice(0, userIdx + 1);
      const priorHistory = trimmedMessages
        .slice(0, -1)
        .filter((m) => m.origin !== 'unknown-offline' && m.text.trim().length > 0)
        .slice(-12)
        .map((m) => ({ role: m.role, text: m.text }));

      const baseThread: ChatThread = {
        ...activeThread,
        messages: trimmedMessages,
        updatedAt: Date.now(),
      };
      setErrorBanner(null);
      await updateThreadState(baseThread);
      const freshKnowledge = await getAllKnowledge();
      await streamAiReplyForThread(baseThread, userMsg.text, priorHistory, freshKnowledge);
    },
    [activeThread, isOnline, settings.runtimeMode, streamAiReplyForThread, updateThreadState]
  );

  const handleLearnQueuedItem = async (item: PendingLearnItem) => {
    if (!isOnline) return;
    setErrorBanner(null);
    setIsLearningOnline(true);
    try {
      await callOnlineLearnAPI(item.query);
      await deletePendingItem(item.id);
      await refreshMetrics();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'অনলাইন থেকে শেখা যায়নি।');
    } finally {
      setIsLearningOnline(false);
    }
  };

  const handleLearnAllQueued = useCallback(async () => {
    if (!isOnline || pendingQueue.length === 0) return;
    setErrorBanner(null);
    setIsLearningOnline(true);
    try {
      for (const item of pendingQueue) {
        await callOnlineLearnAPI(item.query);
        await deletePendingItem(item.id);
      }
      await refreshMetrics();
      showFeedback('জমা রাখা সব প্রশ্ন শেখা সম্পন্ন হয়েছে।', true);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'কিছু বিষয় শেখা যায়নি।');
    } finally {
      setIsLearningOnline(false);
    }
  }, [callOnlineLearnAPI, isOnline, pendingQueue, refreshMetrics, showFeedback]);

  // Automatically sync & learn any queued offline questions the moment internet returns
  const autoSyncInProgressRef = useRef(false);
  const autoSyncCooldownUntilRef = useRef(0);
  useEffect(() => {
    if (
      !isReady ||
      !isOnline ||
      settings.runtimeMode !== 'auto' ||
      isLearningOnline ||
      isThinking ||
      pendingQueue.length === 0 ||
      autoSyncInProgressRef.current ||
      Date.now() < autoSyncCooldownUntilRef.current
    ) {
      return;
    }

    autoSyncInProgressRef.current = true;
    const countToSync = pendingQueue.length;
    (async () => {
      try {
        for (const item of pendingQueue) {
          await callOnlineLearnAPI(item.query);
          await deletePendingItem(item.id);
        }
        autoSyncCooldownUntilRef.current = 0;
        await refreshMetrics();
        showFeedback(
          `ইন্টারনেট সংযোগ পেয়ে ${countToSync}টি জমা প্রশ্ন স্বয়ংক্রিয়ভাবে শিখে সেভ করা হয়েছে।`,
          false
        );
      } catch {
        // Wait 60s before retrying automatically so we never spam the API
        autoSyncCooldownUntilRef.current = Date.now() + 60000;
      } finally {
        autoSyncInProgressRef.current = false;
      }
    })();
  }, [
    callOnlineLearnAPI,
    isLearningOnline,
    isOnline,
    isReady,
    isThinking,
    pendingQueue,
    refreshMetrics,
    settings.runtimeMode,
    showFeedback,
  ]);

  const handleLearnTopicInVault = async (topic: string) => {
    setErrorBanner(null);
    setIsLearningOnline(true);
    try {
      await callOnlineLearnAPI(topic);
      showFeedback(`“${topic}” অনলাইন থেকে শিখে ডিভাইসে সেভ করা হয়েছে।`, true);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'অনলাইন থেকে শেখা যায়নি।');
    } finally {
      setIsLearningOnline(false);
    }
  };

  const handleExportBackupQuick = useCallback(async () => {
    const json = await exportBrainJSON();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bornolocal-brain-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, []);

  const handleOpenKnowledgeItem = (id: string) => {
    setHighlightedKnowledgeId(id);
    setActiveTab('vault');
  };

  // Unified full-app voice command handler
  const handleVoiceCommandText = useCallback(
    (spokenText: string) => {
      const action = parseVoiceCommand(spokenText);
      switch (action.type) {
        case 'navigate':
          setActiveTab(action.tab);
          setSidebarOpen(false);
          setShowCommandsModal(false);
          showFeedback(action.feedback, true);
          break;
        case 'new-chat':
          handleNewChat();
          showFeedback(action.feedback, true);
          break;
        case 'stop-speaking':
          stopSpeakRef.current();
          showFeedback(action.feedback, false);
          break;
        case 'repeat-last': {
          const lastAi = activeThread?.messages
            .slice()
            .reverse()
            .find((m) => m.role === 'assistant');
          if (lastAi) {
            showFeedback(action.feedback, false);
            speakRef.current(lastAi.text, lastAi.id, true);
          } else {
            showFeedback('আবার বলার মতো কোনো উত্তর এখনো নেই।', true);
          }
          break;
        }
        case 'set-runtime-mode':
          handleModeChange(action.mode);
          showFeedback(action.feedback, true);
          break;
        case 'set-trigger-mode':
          updateSettings({ voiceTriggerMode: action.mode });
          showFeedback(action.feedback, true);
          break;
        case 'set-voice-lang':
          updateSettings({ voiceLang: action.lang });
          showFeedback(action.feedback, true);
          break;
        case 'toggle-auto-speak':
          updateSettings({ autoSpeakReplies: action.enabled });
          showFeedback(action.feedback, action.enabled);
          break;
        case 'pause-voice':
          updateSettings({ alwaysOnVoice: false });
          showFeedback(action.feedback, false);
          break;
        case 'toggle-sidebar':
          setSidebarOpen(action.open);
          showFeedback(action.feedback, false);
          break;
        case 'show-commands':
          setShowCommandsModal(true);
          showFeedback(action.feedback, true);
          break;
        case 'export-backup':
          handleExportBackupQuick();
          showFeedback(action.feedback, true);
          break;
        case 'learn-all-queued':
          if (!isOnline) {
            showFeedback('ইন্টারনেট সংযোগ নেই। অনলাইনে এসে আবার বলুন।', true);
          } else if (pendingQueue.length === 0) {
            showFeedback('পেন্ডিং তালিকায় কোনো প্রশ্ন নেই।', true);
          } else {
            showFeedback(action.feedback, true);
            handleLearnAllQueued();
          }
          break;
        case 'learn-online': {
          if (!isOnline) {
            showFeedback('ইন্টারনেট সংযোগ নেই, তাই অনলাইন থেকে শেখা সম্ভব হচ্ছে না।', true);
            break;
          }
          if (action.topic) {
            setActiveTab('chat');
            showFeedback(action.feedback, false);
            handleLearnOnlineForChat(action.topic);
          } else {
            const lastUnknown = activeThread?.messages
              .slice()
              .reverse()
              .find((m) => m.origin === 'unknown-offline' && m.suggestedLearnQuery);
            if (lastUnknown?.suggestedLearnQuery) {
              setActiveTab('chat');
              showFeedback(action.feedback, false);
              handleLearnOnlineForChat(lastUnknown.suggestedLearnQuery, lastUnknown.id);
            } else {
              showFeedback('অনলাইন থেকে কী শিখতে চান তার নাম বলুন।', true);
            }
          }
          break;
        }
        case 'query':
          if (action.text) {
            setShowCommandsModal(false);
            showFeedback(`শোনা হয়েছে: “${action.text}”`, false);
            handleSendMessage(action.text);
          }
          break;
      }
    },
    [
      activeThread,
      handleExportBackupQuick,
      handleLearnAllQueued,
      handleLearnOnlineForChat,
      handleModeChange,
      handleNewChat,
      handleSendMessage,
      isOnline,
      pendingQueue.length,
      showFeedback,
      updateSettings,
    ]
  );

  const voice = useAlwaysOnVoice({
    enabled: isReady && settings.alwaysOnVoice,
    lang: settings.voiceLang,
    triggerMode: settings.voiceTriggerMode,
    autoSpeak: settings.autoSpeakReplies,
    keepScreenAwake: settings.keepScreenAwake,
    soundCues: settings.soundCues,
    busy: isThinking || isLearningOnline,
    onCommandText: handleVoiceCommandText,
  });

  useEffect(() => {
    speakRef.current = voice.speakText;
    stopSpeakRef.current = voice.stopSpeaking;
  }, [voice.speakText, voice.stopSpeaking]);

  const sidebarContent = (
    <div className="flex h-full flex-col bg-slate-50 border-r border-slate-200">
      {/* Runtime Mode Switcher */}
      <div className="p-4 border-b border-slate-200">
        <p className="text-xs font-semibold text-slate-500">কাজের মোড (Runtime Mode)</p>
        <div className="mt-2 grid grid-cols-2 gap-1 rounded-lg bg-slate-200/80 p-1">
          <button
            type="button"
            onClick={() => handleModeChange('auto')}
            className={`rounded-md px-2 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              settings.runtimeMode === 'auto'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            হাইব্রিড (Auto)
          </button>
          <button
            type="button"
            onClick={() => handleModeChange('offline-only')}
            className={`rounded-md px-2 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              settings.runtimeMode === 'offline-only'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            অফলাইন অনলি
          </button>
        </div>

        <div className="mt-3 flex items-center gap-2 text-xs text-slate-600">
          {isOnline ? (
            <>
              <Wifi className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>ইন্টারনেট সংযুক্ত</span>
            </>
          ) : (
            <>
              <WifiOff className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span>অফলাইন ডিভাইস মোড</span>
            </>
          )}
        </div>
      </div>

      {/* Local Brain Telemetry (real device numbers) */}
      <div className="px-4 py-3 border-b border-slate-200 grid grid-cols-2 gap-3 text-xs">
        <div>
          <span className="text-slate-500 block">মেমোরি</span>
          <span className="font-mono font-semibold text-slate-900 tabular-nums">
            {knowledge.length} এন্ট্রি
          </span>
        </div>
        <div>
          <span className="text-slate-500 block">স্টোরেজ</span>
          <span className="font-mono font-semibold text-slate-900 tabular-nums">
            {storageKB} KB
          </span>
        </div>
      </div>

      {/* Always-On Voice Preferences */}
      <div className="px-4 py-3 border-b border-slate-200 space-y-2 text-xs">
        <p className="font-semibold text-slate-500">ভয়েস সেটিংস</p>
        <label className="flex items-center justify-between gap-2 cursor-pointer text-slate-700">
          <span>সবসময় ভয়েস চালু</span>
          <input
            type="checkbox"
            checked={settings.alwaysOnVoice}
            onChange={(e) => updateSettings({ alwaysOnVoice: e.target.checked })}
            className="h-3.5 w-3.5 accent-emerald-600"
          />
        </label>
        <label className="flex items-center justify-between gap-2 cursor-pointer text-slate-700">
          <span>উত্তর পড়ে শোনানো</span>
          <input
            type="checkbox"
            checked={settings.autoSpeakReplies}
            onChange={(e) => updateSettings({ autoSpeakReplies: e.target.checked })}
            className="h-3.5 w-3.5 accent-emerald-600"
          />
        </label>
        <label className="flex items-center justify-between gap-2 cursor-pointer text-slate-700">
          <span>স্ক্রিন চালু রাখা</span>
          <input
            type="checkbox"
            checked={settings.keepScreenAwake}
            onChange={(e) => updateSettings({ keepScreenAwake: e.target.checked })}
            className="h-3.5 w-3.5 accent-emerald-600"
          />
        </label>
      </div>

      {/* Thread History */}
      <div className="flex-1 overflow-y-auto px-3 py-3">
        <div className="flex items-center justify-between px-1 mb-2">
          <span className="text-xs font-semibold text-slate-500">কথোপকথন</span>
          <button
            type="button"
            onClick={handleNewChat}
            className="text-xs font-semibold text-emerald-700 hover:underline cursor-pointer"
          >
            + নতুন
          </button>
        </div>

        <div className="space-y-1">
          {threads.map((t) => {
            const isActive = activeThread?.id === t.id && activeTab === 'chat';
            return (
              <div
                key={t.id}
                className={`group flex items-center justify-between gap-1 rounded-lg px-2.5 py-2 text-xs transition-colors ${
                  isActive
                    ? 'bg-white text-slate-900 font-semibold border border-slate-200'
                    : 'text-slate-600 hover:bg-slate-200/50 hover:text-slate-900'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setActiveThreadId(t.id);
                    setActiveTab('chat');
                    setSidebarOpen(false);
                  }}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                  <span className="truncate">{t.title}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteThread(t.id)}
                  aria-label="Delete conversation"
                  className="opacity-0 group-hover:opacity-100 rounded p-1 text-slate-400 hover:text-red-600 transition-opacity cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Bottom Install & Device Note */}
      <div className="p-4 border-t border-slate-200 space-y-2.5">
        <PWAInstallButton />
        <div className="flex items-center gap-2 text-[11px] text-slate-500">
          <Cpu className="w-3.5 h-3.5 shrink-0" />
          <span>
            {chromeBuiltInAvailable
              ? 'অন-ডিভাইস Chrome AI সক্রিয়'
              : 'লোকাল IndexedDB RAG ইঞ্জিন'}
          </span>
        </div>
      </div>
    </div>
  );

  if (!isReady) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50 text-sm text-slate-600">
        লোকাল AI মেমোরি ও ভয়েস ইঞ্জিন লোড হচ্ছে...
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-white text-slate-900">
      {/* Strict 3-Zone Top Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-8 border-b border-slate-200 bg-white px-4 sm:px-6">
        {/* Zone 1: Brand Wordmark */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            aria-label="Toggle sidebar"
            className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden cursor-pointer"
          >
            {sidebarOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('chat');
            }}
            className="text-base sm:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            BornoLocal AI
          </a>
        </div>

        {/* Zone 2: Clean Single-Line Nav Links */}
        <nav className="flex items-center gap-5 sm:gap-7 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('chat')}
            className={`py-1 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 border-b-2 cursor-pointer ${
              activeTab === 'chat'
                ? 'border-slate-900 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
          >
            চ্যাট ও শিক্ষা
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('vault')}
            className={`py-1 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 border-b-2 cursor-pointer ${
              activeTab === 'vault'
                ? 'border-slate-900 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
          >
            জ্ঞান ভাণ্ডার
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('docs')}
            className={`py-1 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 border-b-2 cursor-pointer ${
              activeTab === 'docs'
                ? 'border-slate-900 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
          >
            ডকুমেন্ট ও ব্যাকআপ
          </button>
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="shrink-0 hidden sm:block">
          <button
            type="button"
            onClick={handleNewChat}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            নতুন চ্যাট
          </button>
        </div>
      </header>

      {/* Error banner if online request fails */}
      {errorBanner && (
        <div className="flex items-center justify-between gap-4 border-b border-red-200 bg-red-50 px-6 py-2 text-xs font-medium text-red-800">
          <span>{errorBanner}</span>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            className="underline shrink-0 cursor-pointer"
          >
            বন্ধ করুন
          </button>
        </div>
      )}

      {/* Workspace Body */}
      <div className="relative flex flex-1 overflow-hidden">
        {/* Desktop Sidebar */}
        <aside className="hidden w-64 shrink-0 lg:block">{sidebarContent}</aside>

        {/* Mobile Drawer */}
        {sidebarOpen && (
          <div className="fixed inset-0 z-40 flex lg:hidden">
            <div
              className="fixed inset-0 bg-slate-950/40"
              onClick={() => setSidebarOpen(false)}
            />
            <aside className="relative z-50 w-72 max-w-[85vw] h-full bg-slate-50">
              {sidebarContent}
            </aside>
          </div>
        )}

        {/* Active Viewport */}
        <main className="flex-1 overflow-hidden">
          {activeTab === 'chat' && activeThread && (
            <ChatWorkspace
              messages={activeThread.messages}
              isThinking={isThinking}
              isLearningOnline={isLearningOnline}
              isOnline={isOnline}
              runtimeMode={settings.runtimeMode}
              knowledgeCount={knowledge.length}
              alwaysOnVoice={settings.alwaysOnVoice}
              speakingMessageId={voice.speakingMessageId}
              onSendMessage={handleSendMessage}
              onStopStreaming={handleStopStreaming}
              onRegenerateMessage={handleRegenerateMessage}
              onOpenKnowledgeItem={handleOpenKnowledgeItem}
              onSpeakMessage={(text, id) => voice.speakText(text, id, true)}
              onStopSpeaking={voice.stopSpeaking}
            />
          )}

          {activeTab === 'vault' && (
            <KnowledgeVault
              entries={knowledge}
              highlightedId={highlightedKnowledgeId}
              isOnline={isOnline}
              isLearningOnline={isLearningOnline}
              onAddOrUpdateEntry={async (entry) => {
                await saveKnowledgeEntry(entry);
                await refreshMetrics();
              }}
              onDeleteEntry={async (id) => {
                await deleteKnowledgeEntry(id);
                await refreshMetrics();
              }}
              onLearnNewTopicOnline={handleLearnTopicInVault}
              onClearHighlight={() => setHighlightedKnowledgeId(null)}
            />
          )}

          {activeTab === 'docs' && (
            <DocsAndBackup
              knowledgeCount={knowledge.length}
              storageKB={storageKB}
              pendingQueue={pendingQueue}
              isOnline={isOnline}
              isLearningOnline={isLearningOnline}
              chromeBuiltInAvailable={chromeBuiltInAvailable}
              swActive={swActive}
              onImportEntries={async (entries) => {
                await saveKnowledgeBatch(entries);
                await refreshMetrics();
              }}
              onReloadAll={refreshMetrics}
              onResetStarter={async () => {
                await resetKnowledgeToStarter();
                await refreshMetrics();
              }}
              onLearnQueuedItem={handleLearnQueuedItem}
              onLearnAllQueued={handleLearnAllQueued}
              onDeleteQueuedItem={async (id) => {
                await deletePendingItem(id);
                await refreshMetrics();
              }}
            />
          )}
        </main>
      </div>

      {/* Persistent Always-Active Voice Control Dock (visible across all tabs) */}
      <VoiceControlBar
        engineState={voice.engineState}
        alwaysOnVoice={settings.alwaysOnVoice}
        triggerMode={settings.voiceTriggerMode}
        voiceLang={settings.voiceLang}
        autoSpeak={settings.autoSpeakReplies}
        audioLevel={voice.audioLevel}
        interimText={voice.interimText}
        lastCommandFeedback={lastCommandFeedback}
        isBusy={isThinking || isLearningOnline}
        showCommandsModal={showCommandsModal}
        onToggleAlwaysOn={() => {
          const next = !settings.alwaysOnVoice;
          updateSettings({ alwaysOnVoice: next });
          showFeedback(next ? 'ভয়েস কন্ট্রোল চালু করা হয়েছে।' : 'ভয়েস কন্ট্রোল বিরত রাখা হয়েছে।');
        }}
        onActivateNow={() => {
          updateSettings({ alwaysOnVoice: true });
          voice.activateVoiceNow();
        }}
        onStopSpeaking={voice.stopSpeaking}
        onToggleTriggerMode={() => {
          const next = settings.voiceTriggerMode === 'direct' ? 'wake-word' : 'direct';
          updateSettings({ voiceTriggerMode: next });
          showFeedback(
            next === 'wake-word'
              ? 'ওয়েক ওয়ার্ড মোড চালু: “হ্যালো বর্ণ” বলে কথা বলুন।'
              : 'সরাসরি ভয়েস কন্ট্রোল মোড চালু।'
          );
        }}
        onToggleLang={() => {
          const next = settings.voiceLang === 'bn-BD' ? 'en-US' : 'bn-BD';
          updateSettings({ voiceLang: next });
          showFeedback(next === 'bn-BD' ? 'ভয়েস ভাষা: বাংলা' : 'Voice language: English');
        }}
        onToggleAutoSpeak={() => {
          const next = !settings.autoSpeakReplies;
          updateSettings({ autoSpeakReplies: next });
          showFeedback(
            next ? 'স্বয়ংক্রিয় উত্তর পড়া চালু।' : 'স্বয়ংক্রিয় উত্তর পড়া বন্ধ।'
          );
        }}
        onSetShowCommandsModal={setShowCommandsModal}
      />
    </div>
  );
}
