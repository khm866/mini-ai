import React, { useMemo, useState } from 'react';
import { ExternalLink, Globe, Plus, Search, Trash2, X } from 'lucide-react';
import { KnowledgeEntry, KnowledgeSource } from '../types/ai';
import { tokenize, hasBengali } from '../services/localAiEngine';

interface KnowledgeVaultProps {
  entries: KnowledgeEntry[];
  highlightedId: string | null;
  isOnline: boolean;
  isLearningOnline: boolean;
  onAddOrUpdateEntry: (entry: KnowledgeEntry) => Promise<void>;
  onDeleteEntry: (id: string) => Promise<void>;
  onLearnNewTopicOnline: (topic: string) => Promise<void>;
  onClearHighlight: () => void;
}

const SOURCE_LABELS: Record<KnowledgeSource, string> = {
  starter: 'বেসিক প্যাক',
  user: 'আপনার শেখানো',
  online: 'অনলাইন থেকে শেখা',
  document: 'ডকুমেন্ট',
};

export const KnowledgeVault: React.FC<KnowledgeVaultProps> = ({
  entries,
  highlightedId,
  isOnline,
  isLearningOnline,
  onAddOrUpdateEntry,
  onDeleteEntry,
  onLearnNewTopicOnline,
  onClearHighlight,
}) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | KnowledgeSource>('all');
  const [onlineTopic, setOnlineTopic] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);

  const [formTitle, setFormTitle] = useState('');
  const [formCategory, setFormCategory] = useState('Personal');
  const [formKeywords, setFormKeywords] = useState('');
  const [formContent, setFormContent] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((e) => {
      if (filter !== 'all' && e.source !== filter) return false;
      if (!q) return true;
      return (
        e.title.toLowerCase().includes(q) ||
        e.content.toLowerCase().includes(q) ||
        e.category.toLowerCase().includes(q) ||
        e.keywords.some((k) => k.toLowerCase().includes(q))
      );
    });
  }, [entries, filter, search]);

  const handleOpenNew = () => {
    setEditingId(null);
    setFormTitle('');
    setFormCategory('Personal');
    setFormKeywords('');
    setFormContent('');
    setShowAddForm(true);
  };

  const handleOpenEdit = (entry: KnowledgeEntry) => {
    setEditingId(entry.id);
    setFormTitle(entry.title);
    setFormCategory(entry.category);
    setFormKeywords(entry.keywords.join(', '));
    setFormContent(entry.content);
    setShowAddForm(true);
  };

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim() || !formContent.trim()) return;
    const now = Date.now();
    const existing = editingId ? entries.find((x) => x.id === editingId) : undefined;
    const manualKeywords = formKeywords
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean);
    const autoKeywords = tokenize(`${formTitle} ${formContent}`);
    const combinedKeywords = Array.from(new Set([...manualKeywords, ...autoKeywords])).slice(0, 16);

    const entry: KnowledgeEntry = {
      id: existing?.id ?? `user-${now}-${Math.random().toString(36).slice(2, 6)}`,
      title: formTitle.trim(),
      summary: formContent.trim().slice(0, 180),
      content: formContent.trim(),
      keywords: combinedKeywords,
      category: formCategory.trim() || 'Personal',
      source: existing?.source ?? 'user',
      citations: existing?.citations,
      language: hasBengali(formContent) ? 'bn' : 'en',
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    await onAddOrUpdateEntry(entry);
    setShowAddForm(false);
  };

  const handleLearnOnlineSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const topic = onlineTopic.trim();
    if (!topic || !isOnline || isLearningOnline) return;
    await onLearnNewTopicOnline(topic);
    setOnlineTopic('');
  };

  return (
    <div className="h-full overflow-y-auto bg-slate-50 px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-5xl space-y-6">
        {/* Header & manual add */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              লোকাল জ্ঞান ভাণ্ডার (Local Knowledge Vault)
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              এই সব তথ্য আপনার ডিভাইসের IndexedDB-তে সংরক্ষিত আছে এবং ইন্টারনেট ছাড়াই AI এখান থেকে উত্তর দেয়।
            </p>
          </div>

          <button
            type="button"
            onClick={handleOpenNew}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            নতুন তথ্য যোগ করুন
          </button>
        </div>

        {/* Online Topic Trainer */}
        <form
          onSubmit={handleLearnOnlineSubmit}
          className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="flex-1">
              <label
                htmlFor="online-topic-input"
                className="block text-xs font-semibold text-slate-700"
              >
                অনলাইন থেকে নতুন বিষয় শিখিয়ে ডিভাইসে সেভ করুন
              </label>
              <input
                id="online-topic-input"
                type="text"
                value={onlineTopic}
                onChange={(e) => setOnlineTopic(e.target.value)}
                placeholder="যেমন: কৃত্রিম উপগ্রহ কীভাবে কাজ করে, বা React Server Components"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={!isOnline || isLearningOnline || !onlineTopic.trim()}
              className="sm:mt-5 inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Globe className="w-4 h-4" />
              {isLearningOnline
                ? 'শিখছে ও সেভ হচ্ছে...'
                : isOnline
                  ? 'শিখে সেভ করুন'
                  : 'ইন্টারনেট নেই'}
            </button>
          </div>
        </form>

        {/* Manual Add / Edit Modal */}
        {showAddForm && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
            <form
              onSubmit={handleSaveManual}
              className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6"
            >
              <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                <h2 className="text-base font-bold text-slate-900">
                  {editingId ? 'তথ্য সম্পাদনা করুন' : 'লোকাল মেমোরিতে নতুন তথ্য শেখান'}
                </h2>
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="mt-4 space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">শিরোনাম</label>
                  <input
                    type="text"
                    required
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    placeholder="যেমন: আমার দৈনিক রুটিন বা গুরুত্বপূর্ণ ফর্মুলা"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">ক্যাটাগরি</label>
                    <input
                      type="text"
                      value={formCategory}
                      onChange={(e) => setFormCategory(e.target.value)}
                      placeholder="Personal / Work / Science"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      কীওয়ার্ড (কমা দিয়ে আলাদা)
                    </label>
                    <input
                      type="text"
                      value={formKeywords}
                      onChange={(e) => setFormKeywords(e.target.value)}
                      placeholder="রুটিন, অফিস, সময়"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    বিস্তারিত তথ্য (AI এখান থেকে উত্তর দেবে)
                  </label>
                  <textarea
                    rows={5}
                    required
                    value={formContent}
                    onChange={(e) => setFormContent(e.target.value)}
                    placeholder="আপনার তথ্য বা নোট এখানে লিখুন..."
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm leading-relaxed focus:border-slate-900 focus:outline-none"
                  />
                </div>
              </div>

              <div className="mt-5 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
                >
                  ডিভাইসে সেভ করুন
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Filter & search controls */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 p-1">
            {(
              [
                ['all', `সব (${entries.length})`],
                ['user', 'আপনার শেখানো'],
                ['online', 'অনলাইন'],
                ['document', 'ডকুমেন্ট'],
                ['starter', 'বেসিক'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filter === key
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="লোকাল মেমোরিতে খুঁজুন..."
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
            />
          </div>
        </div>

        {highlightedId && (
          <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs text-emerald-900">
            <span>চ্যাট থেকে নির্বাচিত জ্ঞান এন্ট্রি দেখানো হচ্ছে।</span>
            <button
              type="button"
              onClick={onClearHighlight}
              className="font-semibold underline cursor-pointer"
            >
              বন্ধ করুন
            </button>
          </div>
        )}

        {/* Entries list */}
        {filtered.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
            <p className="text-sm font-medium text-slate-700">
              এই ফিল্টার বা অনুসন্ধানে কোনো তথ্য পাওয়া যায়নি।
            </p>
            <button
              type="button"
              onClick={handleOpenNew}
              className="mt-4 inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              প্রথম তথ্য যোগ করুন
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
            {filtered.map((entry) => {
              const isHighlighted = highlightedId === entry.id;
              return (
                <div
                  key={entry.id}
                  className={`p-5 transition-colors ${
                    isHighlighted ? 'bg-emerald-50/60' : 'hover:bg-slate-50/60'
                  }`}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm font-bold text-slate-900">{entry.title}</h3>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span>{SOURCE_LABELS[entry.source]}</span>
                        <span aria-hidden="true">·</span>
                        <span>{entry.category}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {new Date(entry.updatedAt).toLocaleDateString('bn-BD')}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(entry)}
                        className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        সম্পাদনা
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteEntry(entry.id)}
                        aria-label="Delete entry"
                        className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <p className="mt-3 text-sm leading-relaxed text-slate-700 whitespace-pre-line">
                    {entry.content}
                  </p>

                  {entry.keywords.length > 0 && (
                    <p className="mt-3 text-xs text-slate-500">
                      কীওয়ার্ড: {entry.keywords.slice(0, 8).join(' · ')}
                    </p>
                  )}

                  {entry.citations && entry.citations.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1">
                      {entry.citations.map((c) => (
                        <a
                          key={c.url}
                          href={c.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs text-emerald-700 hover:underline"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>{c.title || c.url}</span>
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
