import React from 'react';
import {
  HelpCircle,
  Mic,
  MicOff,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { VoiceEngineState } from '../hooks/useAlwaysOnVoice';
import { VoiceTriggerMode } from '../types/ai';
import { VOICE_COMMAND_GUIDE } from '../services/voiceCommands';

interface VoiceControlBarProps {
  engineState: VoiceEngineState;
  alwaysOnVoice: boolean;
  triggerMode: VoiceTriggerMode;
  voiceLang: 'bn-BD' | 'en-US';
  autoSpeak: boolean;
  audioLevel: number;
  interimText: string;
  lastCommandFeedback: string | null;
  isBusy: boolean;
  showCommandsModal: boolean;
  onToggleAlwaysOn: () => void;
  onActivateNow: () => void;
  onStopSpeaking: () => void;
  onToggleTriggerMode: () => void;
  onToggleLang: () => void;
  onToggleAutoSpeak: () => void;
  onSetShowCommandsModal: (show: boolean) => void;
}

export const VoiceControlBar: React.FC<VoiceControlBarProps> = ({
  engineState,
  alwaysOnVoice,
  triggerMode,
  voiceLang,
  autoSpeak,
  audioLevel,
  interimText,
  lastCommandFeedback,
  isBusy,
  showCommandsModal,
  onToggleAlwaysOn,
  onActivateNow,
  onStopSpeaking,
  onToggleTriggerMode,
  onToggleLang,
  onToggleAutoSpeak,
  onSetShowCommandsModal,
}) => {
  const isListening = engineState === 'listening';
  const isWaitingWake = engineState === 'waiting-wake';
  const isSpeaking = engineState === 'speaking';
  const needsTap =
    engineState === 'needs-gesture' || engineState === 'permission-denied';

  const stateLabel = (() => {
    if (engineState === 'unsupported') return 'এই ব্রাউজারে ভয়েস কন্ট্রোল সমর্থিত নয়';
    if (engineState === 'permission-denied') return 'মাইক্রোফোন অনুমতি দিন';
    if (engineState === 'needs-gesture') return 'ভয়েস চালু করতে ট্যাপ করুন';
    if (isSpeaking) return 'উত্তর বলছে';
    if (isBusy) return 'উত্তর প্রস্তুত হচ্ছে';
    if (engineState === 'starting') return 'মাইক চালু হচ্ছে';
    if (isWaitingWake) return '“হ্যালো বর্ণ” বলুন';
    if (isListening) return 'সবসময় শুনছে';
    return 'ভয়েস বিরত আছে';
  })();

  // Real-time audio bar heights driven strictly by microphone amplitude
  const barMultipliers = [0.55, 0.9, 1.0, 0.8, 0.5];

  return (
    <>
      <div className="shrink-0 border-t border-slate-200 bg-slate-50 px-3 py-2 sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 sm:gap-4">
          {/* Left: Primary live mic control + real amplitude meter + state */}
          <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
            {isSpeaking ? (
              <button
                type="button"
                onClick={onStopSpeaking}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-red-600 px-3 text-xs font-semibold text-white hover:bg-red-700 transition-colors whitespace-nowrap cursor-pointer"
                title="কথা বলা থামান"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                থামান
              </button>
            ) : needsTap ? (
              <button
                type="button"
                onClick={onActivateNow}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-amber-600 px-3 text-xs font-semibold text-white hover:bg-amber-700 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Mic className="w-3.5 h-3.5" />
                মাইক চালু করুন
              </button>
            ) : (
              <button
                type="button"
                onClick={onToggleAlwaysOn}
                disabled={engineState === 'unsupported'}
                aria-label={alwaysOnVoice ? 'Pause always-on voice' : 'Enable always-on voice'}
                className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 ${
                  alwaysOnVoice
                    ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                    : 'bg-slate-900 text-white hover:bg-slate-800'
                }`}
              >
                {alwaysOnVoice ? (
                  <Mic className="w-3.5 h-3.5" />
                ) : (
                  <MicOff className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">
                  {alwaysOnVoice ? 'সক্রিয়' : 'চালু করুন'}
                </span>
              </button>
            )}

            {/* Live microphone audio visualizer (only active when mic is actually live) */}
            {(isListening || isWaitingWake) && (
              <div
                className="hidden sm:flex items-center gap-0.5 h-5 shrink-0"
                aria-hidden="true"
              >
                {barMultipliers.map((mult, idx) => {
                  const pct = Math.max(0.18, Math.min(1, audioLevel * 2.2 * mult));
                  return (
                    <span
                      key={idx}
                      className="w-1 rounded-full bg-emerald-600 transition-transform duration-75 origin-center"
                      style={{
                        height: '18px',
                        transform: `scaleY(${pct.toFixed(2)})`,
                      }}
                    />
                  );
                })}
              </div>
            )}

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-xs">
                <span
                  className={`font-semibold whitespace-nowrap ${
                    isSpeaking
                      ? 'text-slate-900'
                      : isListening || isWaitingWake
                        ? 'text-emerald-700'
                        : needsTap
                          ? 'text-amber-700'
                          : 'text-slate-600'
                  }`}
                >
                  {stateLabel}
                </span>
                {(interimText || lastCommandFeedback) && (
                  <span className="hidden sm:inline text-slate-300" aria-hidden="true">
                    ·
                  </span>
                )}
                {interimText ? (
                  <span className="truncate text-slate-700">“{interimText}”</span>
                ) : lastCommandFeedback ? (
                  <span className="truncate text-slate-500">{lastCommandFeedback}</span>
                ) : (
                  <span className="hidden md:inline truncate text-slate-400">
                    “জ্ঞান ভাণ্ডার খোলো”, “নতুন চ্যাট”, বা যেকোনো প্রশ্ন বলুন
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Right: Compact voice configuration controls */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onToggleTriggerMode}
              title="ডিরেক্ট বা ওয়েক ওয়ার্ড মোড পরিবর্তন করুন"
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {triggerMode === 'direct' ? 'সরাসরি' : '“হ্যালো বর্ণ”'}
            </button>

            <button
              type="button"
              onClick={onToggleLang}
              title="ভয়েস ভাষা পরিবর্তন করুন"
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] font-semibold text-slate-700 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {voiceLang === 'bn-BD' ? 'BN' : 'EN'}
            </button>

            <button
              type="button"
              onClick={onToggleAutoSpeak}
              aria-label={autoSpeak ? 'Mute auto reply speech' : 'Enable auto reply speech'}
              title={autoSpeak ? 'স্বয়ংক্রিয় উত্তর পড়া চালু' : 'স্বয়ংক্রিয় উত্তর পড়া বন্ধ'}
              className={`rounded-md border px-2 py-1.5 transition-colors cursor-pointer ${
                autoSpeak
                  ? 'border-slate-200 bg-white text-slate-800 hover:bg-slate-100'
                  : 'border-slate-200 bg-slate-100 text-slate-400 hover:text-slate-700'
              }`}
            >
              {autoSpeak ? (
                <Volume2 className="w-3.5 h-3.5" />
              ) : (
                <VolumeX className="w-3.5 h-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => onSetShowCommandsModal(true)}
              aria-label="Open voice command guide"
              title="সব ভয়েস কমান্ড দেখুন"
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">কমান্ড</span>
            </button>
          </div>
        </div>
      </div>

      {/* Full Voice Command Guide Modal */}
      {showCommandsModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          onClick={() => onSetShowCommandsModal(false)}
        >
          <div
            className="w-full max-w-xl max-h-[82vh] overflow-hidden rounded-xl border border-slate-200 bg-white flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  সম্পূর্ণ ভয়েস কন্ট্রোল কমান্ড তালিকা
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  বাংলা বা ইংরেজিতে যেকোনো সময় বলুন — হাত না দিয়েই পুরো অ্যাপ নিয়ন্ত্রণ করা যাবে।
                </p>
              </div>
              <button
                type="button"
                onClick={() => onSetShowCommandsModal(false)}
                aria-label="Close"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 divide-y divide-slate-200">
              {(['নেভিগেশন', 'AI ও শেখা', 'মোড ও কন্ট্রোল'] as const).map((cat) => (
                <div key={cat} className="py-3 first:pt-0 last:pb-0">
                  <h3 className="text-xs font-bold text-slate-500 mb-2">{cat}</h3>
                  <div className="space-y-2">
                    {VOICE_COMMAND_GUIDE.filter((item) => item.category === cat).map((item) => (
                      <div
                        key={item.phrase}
                        className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-4 text-xs"
                      >
                        <span className="font-semibold text-slate-900">{item.phrase}</span>
                        <span className="text-slate-600">{item.description}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <div className="border-t border-slate-200 px-5 py-3 flex justify-end">
              <button
                type="button"
                onClick={() => onSetShowCommandsModal(false)}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
              >
                বন্ধ করুন
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
