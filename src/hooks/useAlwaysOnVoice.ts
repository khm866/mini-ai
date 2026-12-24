import { useCallback, useEffect, useRef, useState } from 'react';
import { VoiceTriggerMode } from '../types/ai';
import { stripWakeWord } from '../services/voiceCommands';

export type VoiceEngineState =
  | 'starting'
  | 'listening'
  | 'waiting-wake'
  | 'speaking'
  | 'paused'
  | 'needs-gesture'
  | 'permission-denied'
  | 'unsupported';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
}

interface UseAlwaysOnVoiceOptions {
  enabled: boolean;
  lang: 'bn-BD' | 'en-US';
  triggerMode: VoiceTriggerMode;
  autoSpeak: boolean;
  keepScreenAwake: boolean;
  soundCues: boolean;
  busy: boolean;
  onCommandText: (text: string) => void;
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionInstance) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function playCue(kind: 'wake' | 'ack' | 'stop') {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    const now = ctx.currentTime;
    if (kind === 'wake') {
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(780, now + 0.11);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    } else if (kind === 'ack') {
      osc.frequency.setValueAtTime(660, now);
      gain.gain.setValueAtTime(0.045, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    } else {
      osc.frequency.setValueAtTime(420, now);
      osc.frequency.exponentialRampToValueAtTime(280, now + 0.12);
      gain.gain.setValueAtTime(0.05, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    }
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.2);
    setTimeout(() => ctx.close().catch(() => {}), 300);
  } catch {
    // ignore audio cue failures
  }
}

export function useAlwaysOnVoice({
  enabled,
  lang,
  triggerMode,
  autoSpeak,
  keepScreenAwake,
  soundCues,
  busy,
  onCommandText,
}: UseAlwaysOnVoiceOptions) {
  const isSupported = Boolean(getSpeechRecognitionCtor());
  const [engineState, setEngineState] = useState<VoiceEngineState>(
    isSupported ? (enabled ? 'starting' : 'paused') : 'unsupported'
  );
  const [interimText, setInterimText] = useState('');
  const [lastHeardText, setLastHeardText] = useState('');
  const [audioLevel, setAudioLevel] = useState(0);
  const [wakeAwakeUntil, setWakeAwakeUntil] = useState<number>(0);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [wakeLockActive, setWakeLockActive] = useState(false);

  const enabledRef = useRef(enabled);
  const langRef = useRef(lang);
  const triggerModeRef = useRef(triggerMode);
  const soundCuesRef = useRef(soundCues);
  const busyRef = useRef(busy);
  const onCommandTextRef = useRef(onCommandText);
  const wakeAwakeUntilRef = useRef(wakeAwakeUntil);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const isSpeakingRef = useRef(false);
  const isRunningRef = useRef(false);
  const restartTimerRef = useRef<number | null>(null);
  const errorStreakRef = useRef(0);
  const manuallyStoppedRef = useRef(false);
  const lastDispatchedRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });
  const mountedRef = useRef(true);

  const micStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRafRef = useRef<number | null>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);

  useEffect(() => {
    enabledRef.current = enabled;
  }, [enabled]);
  useEffect(() => {
    langRef.current = lang;
  }, [lang]);
  useEffect(() => {
    triggerModeRef.current = triggerMode;
  }, [triggerMode]);
  useEffect(() => {
    soundCuesRef.current = soundCues;
  }, [soundCues]);
  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);
  useEffect(() => {
    onCommandTextRef.current = onCommandText;
  }, [onCommandText]);
  useEffect(() => {
    wakeAwakeUntilRef.current = wakeAwakeUntil;
  }, [wakeAwakeUntil]);

  // Clear wake-window timer when it expires
  useEffect(() => {
    if (wakeAwakeUntil <= Date.now()) return;
    const ms = wakeAwakeUntil - Date.now();
    const timer = window.setTimeout(() => {
      if (!mountedRef.current) return;
      setWakeAwakeUntil(0);
      if (enabledRef.current && !isSpeakingRef.current && triggerModeRef.current === 'wake-word') {
        setEngineState('waiting-wake');
      }
    }, ms + 50);
    return () => window.clearTimeout(timer);
  }, [wakeAwakeUntil]);

  const stopMicMeter = useCallback(() => {
    if (analyserRafRef.current !== null) {
      cancelAnimationFrame(analyserRafRef.current);
      analyserRafRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  const startMicMeter = useCallback(async () => {
    if (micStreamRef.current || !navigator.mediaDevices?.getUserMedia) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current || !enabledRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      micStreamRef.current = stream;
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);

      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        if (!mountedRef.current || !micStreamRef.current) return;
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / data.length / 128;
        setAudioLevel(Math.min(1, avg));
        analyserRafRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      // Meter is optional visual feedback; SpeechRecognition handles actual command capture
    }
  }, []);

  const clearRestartTimer = () => {
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  };

  const stopRecognitionInternal = useCallback(() => {
    clearRestartTimer();
    manuallyStoppedRef.current = true;
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    isRunningRef.current = false;
    if (rec) {
      rec.onstart = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.abort();
      } catch {
        // ignore
      }
    }
  }, []);

  const startRecognitionRef = useRef<() => void>(() => {});

  const scheduleRestart = useCallback((delayMs = 280) => {
    clearRestartTimer();
    if (!mountedRef.current || !enabledRef.current || isSpeakingRef.current) return;
    restartTimerRef.current = window.setTimeout(() => {
      if (!mountedRef.current || !enabledRef.current || isSpeakingRef.current) return;
      startRecognitionRef.current();
    }, delayMs);
  }, []);

  const startRecognition = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setEngineState('unsupported');
      return;
    }
    if (!enabledRef.current || isSpeakingRef.current) return;
    if (isRunningRef.current && recognitionRef.current) return;

    manuallyStoppedRef.current = false;
    const rec = new Ctor();
    rec.lang = langRef.current;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      if (!mountedRef.current) return;
      isRunningRef.current = true;
      errorStreakRef.current = 0;
      const inWakeWait =
        triggerModeRef.current === 'wake-word' && wakeAwakeUntilRef.current <= Date.now();
      setEngineState(inWakeWait ? 'waiting-wake' : 'listening');
    };

    rec.onresult = (event) => {
      if (!mountedRef.current || isSpeakingRef.current) return;
      let interim = '';
      let finalChunk = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const text = res[0]?.transcript ?? '';
        if (res.isFinal) {
          finalChunk += text + ' ';
        } else {
          interim += text;
        }
      }

      setInterimText(interim.trim());

      const finalTrimmed = finalChunk.trim();
      if (!finalTrimmed || finalTrimmed.length < 2) return;

      setInterimText('');
      setLastHeardText(finalTrimmed);

      // Deduplicate rapid repeated triggers from browser speech engines
      const now = Date.now();
      if (
        lastDispatchedRef.current.text === finalTrimmed.toLowerCase() &&
        now - lastDispatchedRef.current.at < 1500
      ) {
        return;
      }

      // Check wake word mode if not currently awake
      if (triggerModeRef.current === 'wake-word') {
        const { matched, remainder } = stripWakeWord(finalTrimmed);
        const alreadyAwake = wakeAwakeUntilRef.current > now;
        if (!matched && !alreadyAwake) {
          return;
        }
        if (matched) {
          if (soundCuesRef.current) playCue('wake');
          const nextUntil = now + 15000;
          setWakeAwakeUntil(nextUntil);
          wakeAwakeUntilRef.current = nextUntil;
          setEngineState('listening');
          if (!remainder) {
            return;
          }
          lastDispatchedRef.current = { text: finalTrimmed.toLowerCase(), at: now };
          onCommandTextRef.current(remainder);
          return;
        }
        // Already inside wake window -> treat entire phrase as command and extend window
        const extended = now + 12000;
        setWakeAwakeUntil(extended);
        wakeAwakeUntilRef.current = extended;
        if (soundCuesRef.current) playCue('ack');
        lastDispatchedRef.current = { text: finalTrimmed.toLowerCase(), at: now };
        onCommandTextRef.current(finalTrimmed);
        return;
      }

      // Direct always-active hands-free mode
      if (soundCuesRef.current) playCue('ack');
      lastDispatchedRef.current = { text: finalTrimmed.toLowerCase(), at: now };
      onCommandTextRef.current(finalTrimmed);
    };

    rec.onerror = (e) => {
      if (!mountedRef.current) return;
      const err = e.error;
      if (err === 'not-allowed' || err === 'service-not-allowed') {
        isRunningRef.current = false;
        recognitionRef.current = null;
        setEngineState('permission-denied');
        stopMicMeter();
        return;
      }
      if (err === 'no-speech' || err === 'aborted') {
        // Completely normal in continuous listening — onend will restart smoothly
        return;
      }
      errorStreakRef.current += 1;
      if (err === 'audio-capture') {
        setEngineState('needs-gesture');
      }
    };

    rec.onend = () => {
      isRunningRef.current = false;
      recognitionRef.current = null;
      if (!mountedRef.current) return;
      setInterimText('');
      if (manuallyStoppedRef.current || !enabledRef.current || isSpeakingRef.current) {
        return;
      }
      // Smooth auto-restart so the voice engine stays always active
      const backoff = Math.min(2500, 260 + errorStreakRef.current * 350);
      scheduleRestart(backoff);
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      isRunningRef.current = false;
      recognitionRef.current = null;
      setEngineState('needs-gesture');
    }
  }, [scheduleRestart, stopMicMeter]);

  useEffect(() => {
    startRecognitionRef.current = startRecognition;
  }, [startRecognition]);

  const activateVoiceNow = useCallback(() => {
    if (!isSupported) {
      setEngineState('unsupported');
      return;
    }
    enabledRef.current = true;
    errorStreakRef.current = 0;
    setEngineState('starting');
    startMicMeter();
    stopRecognitionInternal();
    window.setTimeout(() => {
      if (mountedRef.current && enabledRef.current && !isSpeakingRef.current) {
        startRecognitionRef.current();
      }
    }, 80);
  }, [isSupported, startMicMeter, stopRecognitionInternal]);

  // React to enabled / lang / triggerMode changes
  useEffect(() => {
    if (!isSupported) {
      setEngineState('unsupported');
      return;
    }
    if (!enabled) {
      stopRecognitionInternal();
      stopMicMeter();
      setInterimText('');
      setEngineState('paused');
      return;
    }

    // Attempt auto-start immediately
    setEngineState('starting');
    startMicMeter();
    stopRecognitionInternal();
    const t = window.setTimeout(() => {
      if (mountedRef.current && enabledRef.current && !isSpeakingRef.current) {
        startRecognitionRef.current();
      }
    }, 150);

    // If browser blocked mic auto-start without a user gesture, auto-arm on first tap/click
    const handleFirstGesture = () => {
      if (!enabledRef.current || isSpeakingRef.current) return;
      if (!isRunningRef.current) {
        startMicMeter();
        startRecognitionRef.current();
      }
    };
    window.addEventListener('pointerdown', handleFirstGesture, { once: true });
    window.addEventListener('keydown', handleFirstGesture, { once: true });

    return () => {
      window.clearTimeout(t);
      window.removeEventListener('pointerdown', handleFirstGesture);
      window.removeEventListener('keydown', handleFirstGesture);
    };
  }, [enabled, lang, isSupported, startMicMeter, stopMicMeter, stopRecognitionInternal]);

  // Update visible state when triggerMode switches while already running
  useEffect(() => {
    if (!enabled || isSpeakingRef.current || !isRunningRef.current) return;
    if (triggerMode === 'wake-word' && wakeAwakeUntil <= Date.now()) {
      setEngineState('waiting-wake');
    } else {
      setEngineState('listening');
    }
  }, [triggerMode, enabled, wakeAwakeUntil]);

  // Screen Wake Lock so device stays active during hands-free voice control
  useEffect(() => {
    if (!keepScreenAwake || !enabled) {
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
      setWakeLockActive(false);
      return;
    }

    let cancelled = false;
    const requestWakeLock = async () => {
      try {
        const nav = navigator as Navigator & {
          wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
        };
        if (!nav.wakeLock) return;
        const sentinel = await nav.wakeLock.request('screen');
        if (cancelled) {
          sentinel.release().catch(() => {});
          return;
        }
        wakeLockRef.current = sentinel;
        setWakeLockActive(true);
      } catch {
        setWakeLockActive(false);
      }
    };

    requestWakeLock();
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && keepScreenAwake && enabledRef.current) {
        requestWakeLock();
        if (!isRunningRef.current && !isSpeakingRef.current) {
          startRecognitionRef.current();
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
      setWakeLockActive(false);
    };
  }, [keepScreenAwake, enabled]);

  const stopSpeaking = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (soundCuesRef.current && isSpeakingRef.current) {
      playCue('stop');
    }
    isSpeakingRef.current = false;
    setSpeakingMessageId(null);
    if (enabledRef.current && mountedRef.current) {
      scheduleRestart(240);
      const inWakeWait =
        triggerModeRef.current === 'wake-word' && wakeAwakeUntilRef.current <= Date.now();
      setEngineState(inWakeWait ? 'waiting-wake' : 'listening');
    }
  }, [scheduleRestart]);

  const speakText = useCallback(
    (text: string, messageId?: string, force = false) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      if (!force && !autoSpeak) return;

      const clean = text
        .replace(/\*\*/g, '')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/[•]/g, '')
        .replace(/\n+/g, '. ')
        .trim();
      if (!clean) return;

      // Pause recognition so AI does not hear its own speaker output
      window.speechSynthesis.cancel();
      isSpeakingRef.current = true;
      stopRecognitionInternal();
      setEngineState('speaking');
      setSpeakingMessageId(messageId ?? '__system__');

      const utterance = new SpeechSynthesisUtterance(clean);
      const hasBn = /[\u0980-\u09FF]/.test(clean);
      utterance.lang = hasBn ? 'bn-BD' : 'en-US';
      utterance.rate = 1.0;

      // Select best matching local voice if available
      const voices = window.speechSynthesis.getVoices();
      const targetPrefix = hasBn ? 'bn' : 'en';
      const preferredVoice =
        voices.find((v) => v.lang.toLowerCase().startsWith(targetPrefix) && v.localService) ||
        voices.find((v) => v.lang.toLowerCase().startsWith(targetPrefix));
      if (preferredVoice) {
        utterance.voice = preferredVoice;
      }

      const finishSpeech = () => {
        if (!mountedRef.current) return;
        isSpeakingRef.current = false;
        setSpeakingMessageId(null);
        if (enabledRef.current) {
          const inWakeWait =
            triggerModeRef.current === 'wake-word' && wakeAwakeUntilRef.current <= Date.now();
          setEngineState(inWakeWait ? 'waiting-wake' : 'listening');
          scheduleRestart(680);
        } else {
          setEngineState('paused');
        }
      };

      utterance.onend = finishSpeech;
      utterance.onerror = finishSpeech;
      window.speechSynthesis.speak(utterance);
    },
    [autoSpeak, scheduleRestart, stopRecognitionInternal]
  );

  // Cleanup on unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopRecognitionInternal();
      stopMicMeter();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [stopMicMeter, stopRecognitionInternal]);

  return {
    isSupported,
    engineState,
    interimText,
    lastHeardText,
    audioLevel,
    speakingMessageId,
    wakeLockActive,
    busy,
    activateVoiceNow,
    speakText,
    stopSpeaking,
  };
}
