import React, { useRef, useState } from 'react';
import {
  Download,
  FileText,
  Globe,
  HardDrive,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import { KnowledgeEntry, PendingLearnItem } from '../types/ai';
import { chunkDocumentToEntries } from '../services/localAiEngine';
import { exportBrainJSON, importBrainJSON } from '../services/localDB';

interface DocsAndBackupProps {
  knowledgeCount: number;
  storageKB: number;
  pendingQueue: PendingLearnItem[];
  isOnline: boolean;
  isLearningOnline: boolean;
  chromeBuiltInAvailable: boolean;
  swActive: boolean;
  onImportEntries: (entries: KnowledgeEntry[]) => Promise<void>;
  onReloadAll: () => Promise<void>;
  onResetStarter: () => Promise<void>;
  onLearnQueuedItem: (item: PendingLearnItem) => Promise<void>;
  onLearnAllQueued: () => Promise<void>;
  onDeleteQueuedItem: (id: string) => Promise<void>;
}

export const DocsAndBackup: React.FC<DocsAndBackupProps> = ({
  knowledgeCount,
  storageKB,
  pendingQueue,
  isOnline,
  isLearningOnline,
  chromeBuiltInAvailable,
  swActive,
  onImportEntries,
  onReloadAll,
  onResetStarter,
  onLearnQueuedItem,
  onLearnAllQueued,
  onDeleteQueuedItem,
}) => {
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const handleDocUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const entries = chunkDocumentToEntries(file.name, text);
      if (entries.length === 0) {
        setStatusMessage('ফাইলটি খালি বা পড়া যায়নি।');
      } else {
        await onImportEntries(entries);
        setStatusMessage(
          `“${file.name}” সম্পূর্ণ অফলাইনে প্রক্রিয়াজাত হয়ে ${entries.length}টি অংশে ডিভাইসে সেভ হয়েছে।`
        );
      }
    } catch {
      setStatusMessage('ফাইল পড়তে সমস্যা হয়েছে।');
    } finally {
      if (docInputRef.current) docInputRef.current.value = '';
    }
  };

  const handleExportBrain = async () => {
    const json = await exportBrainJSON();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bornolocal-brain-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMessage('লোকাল মেমোরির সম্পূর্ণ ব্যাকআপ JSON ফাইল ডাউনলোড হয়েছে।');
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const raw = await file.text();
      const count = await importBrainJSON(raw);
      await onReloadAll();
      setStatusMessage(`${count}টি জ্ঞান এন্ট্রি ব্যাকআপ থেকে সফলভাবে ইমপোর্ট হয়েছে।`);
    } catch {
      setStatusMessage('সঠিক JSON ব্যাকআপ ফাইল নির্বাচন করুন।');
    } finally {
      if (backupInputRef.current) backupInputRef.current.value = '';
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-slate-50 px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            লোকাল ডকুমেন্ট, পেন্ডিং কিউ ও ডিভাইস ব্যাকআপ
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            আপনার ব্যক্তিগত নোট বা টেক্সট ফাইল কোনো সার্ভারে না পাঠিয়েই সরাসরি ডিভাইসে ইনডেক্স করুন এবং ব্যাকআপ নিন।
          </p>
        </div>

        {statusMessage && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900">
            {statusMessage}
          </div>
        )}

        {/* Local Device Runtime Summary */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-4 rounded-xl border border-slate-200 bg-white p-5">
          <div>
            <p className="text-xs text-slate-500">লোকাল জ্ঞান এন্ট্রি</p>
            <p className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
              {knowledgeCount}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">ডিভাইস স্টোরেজ</p>
            <p className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
              {storageKB} KB
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">অফলাইন ক্যাশ (PWA)</p>
            <p className="mt-1 text-sm font-semibold text-slate-900">
              {swActive ? 'সক্রিয় ও প্রস্তুত' : 'রেজিস্টার হচ্ছে'}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">ব্রাউজার অন-ডিভাইস AI</p>
            <p className="mt-1 text-sm font-semibold text-slate-900">
              {chromeBuiltInAvailable ? 'Chrome Nano সক্রিয়' : 'লোকাল RAG ইঞ্জিন'}
            </p>
          </div>
        </div>

        {/* Offline Document Ingestion */}
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <FileText className="w-4 h-4 text-slate-600" />
                অফলাইন ডকুমেন্ট থেকে শেখান (.txt, .md, .csv)
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                আপনার কম্পিউটার বা ফোনের ফাইল সরাসরি ব্রাউজারে ভাগ করে মেমোরিতে সেভ করা হয়—ইন্টারনেট বা সার্ভার আপলোডের প্রয়োজন নেই।
              </p>
            </div>
            <div>
              <input
                ref={docInputRef}
                type="file"
                accept=".txt,.md,.csv,.log"
                onChange={handleDocUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => docInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                ডকুমেন্ট নির্বাচন করুন
              </button>
            </div>
          </div>
        </section>

        {/* Pending Online Queue */}
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                অনলাইনের জন্য জমা রাখা প্রশ্ন ({pendingQueue.length})
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                অফলাইনে থাকাকালীন যে বিষয়গুলো অজানা ছিল, সেগুলো এখানে অটো জমা থাকে এবং ইন্টারনেট এলেই কোনো ক্লিক ছাড়াই নিজে থেকে শিখে মেমোরিতে সেভ হয়ে যায়।
              </p>
            </div>
            {pendingQueue.length > 0 && (
              <button
                type="button"
                disabled={!isOnline || isLearningOnline}
                onClick={onLearnAllQueued}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Globe className="w-3.5 h-3.5" />
                {isLearningOnline ? 'শেখা চলছে...' : 'সবগুলো এখন শিখে নিন'}
              </button>
            )}
          </div>

          {pendingQueue.length === 0 ? (
            <p className="mt-4 text-xs text-slate-500">
              বর্তমানে কোনো পেন্ডিং বিষয় জমা নেই।
            </p>
          ) : (
            <div className="mt-4 divide-y divide-slate-200 border-t border-slate-200">
              {pendingQueue.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 py-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">
                      {item.query}
                    </p>
                    <p className="text-xs text-slate-500 font-mono tabular-nums">
                      {new Date(item.createdAt).toLocaleString('bn-BD')}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={!isOnline || isLearningOnline}
                      onClick={() => onLearnQueuedItem(item)}
                      className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                    >
                      শিখুন
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteQueuedItem(item.id)}
                      aria-label="Remove queued topic"
                      className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Export / Import / Reset */}
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-slate-600" />
            লোকাল মেমোরি ব্যাকআপ ও রিসেট
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            আপনার সমস্ত শেখানো তথ্য ও অনলাইন থেকে সংগৃহীত জ্ঞান JSON ফাইল হিসেবে সংরক্ষণ বা অন্য ডিভাইসে স্থানান্তর করুন।
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleExportBrain}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              ব্যাকআপ ডাউনলোড (.json)
            </button>

            <input
              ref={backupInputRef}
              type="file"
              accept=".json"
              onChange={handleImportBackup}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => backupInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              ব্যাকআপ ইমপোর্ট (.json)
            </button>

            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-white px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                বেসিক মেমোরিতে রিসেট
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await onResetStarter();
                    setConfirmReset(false);
                    setStatusMessage('লোকাল জ্ঞান ভাণ্ডার বেসিক অবস্থায় রিসেট হয়েছে।');
                  }}
                  className="rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer"
                >
                  নিশ্চিত রিসেট করুন
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  বাতিল
                </button>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
