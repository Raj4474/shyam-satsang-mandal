'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Edit, Send, Sparkles, Music, Flame, Clock } from 'lucide-react';

export interface DraftReviewItem {
  id: string;
  kind: 'bhajan' | 'dhun' | 'aarti';
  title: string;
  lyrics: string;
  authorName?: string;
  audioUrl?: string | null;
  createdAt: string;
}

export function DraftReviewQueue({ initialDrafts }: { initialDrafts: DraftReviewItem[] }) {
  const [drafts, setDrafts] = useState<DraftReviewItem[]>(initialDrafts);
  const [publishingId, setPublishingId] = useState<string | null>(null);

  const handlePublish = async (item: DraftReviewItem) => {
    setPublishingId(item.id);
    try {
      const res = await fetch('/api/dada/entries', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: item.kind, id: item.id, status: 'PUBLISHED' }),
      });
      if (res.ok) {
        setDrafts((prev) => prev.filter((d) => !(d.id === item.id && d.kind === item.kind)));
      } else {
        alert('પ્રકાશિત કરવામાં ભૂલ આવી.');
      }
    } catch {
      alert('સર્વર કનેક્શન ભૂલ.');
    } finally {
      setPublishingId(null);
    }
  };

  const getEditHref = (item: DraftReviewItem) => {
    if (item.kind === 'dhun') return `/admin/dhuns?edit=${item.id}`;
    if (item.kind === 'aarti') return `/admin/aartis?edit=${item.id}`;
    return `/admin/bhajans?edit=${item.id}`;
  };

  const getKindBadge = (kind: DraftReviewItem['kind']) => {
    if (kind === 'dhun') return { label: 'ધૂન', icon: Music };
    if (kind === 'aarti') return { label: 'આરતી', icon: Flame };
    return { label: 'ભજન', icon: Sparkles };
  };

  return (
    <div className="bg-amber-50/80 backdrop-blur-md rounded-3xl p-6 border border-amber-200 shadow-sm space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-amber-200/80 pb-4">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-2xl bg-amber-500 text-white flex items-center justify-center shadow-sm">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-ink-900">
              સમીક્ષા માટે ડ્રાફ્ટ્સ (Family Review Queue)
            </h2>
            <p className="text-xs text-ink-600">
              દાદા અથવા WhatsApp દ્વારા આવેલા ડ્રાફ્ટ ભજનો અહીંથી તપાસીને પ્રકાશિત કરો.
            </p>
          </div>
        </div>
        <span className="text-xs font-extrabold px-3 py-1.5 rounded-full bg-amber-200 text-amber-950 self-start sm:self-center">
          {drafts.length} ડ્રાફ્ટ બાકી
        </span>
      </div>

      {drafts.length === 0 ? (
        <div className="py-4 flex items-center gap-2 text-sm font-semibold text-emerald-800">
          <CheckCircle2 className="w-5 h-5 text-emerald-600" />
          <span>બધા ડ્રાફ્ટ્સ પ્રકાશિત થઈ ચૂક્યા છે! કોઈ બાકી નથી.</span>
        </div>
      ) : (
        <div className="divide-y divide-amber-200/70">
          {drafts.map((item) => {
            const badge = getKindBadge(item.kind);
            const Icon = badge.icon;
            return (
              <div
                key={`${item.kind}-${item.id}`}
                className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-white text-ink-700 border border-amber-200">
                      <Icon className="w-3 h-3 text-saffron-600" />
                      {badge.label}
                    </span>
                    <span className="text-xs text-ink-500">
                      {item.authorName || 'શ્યામ સત્સંગ'}
                    </span>
                  </div>
                  <h3 className="font-bold text-ink-900 text-base">{item.title}</h3>
                  <p className="text-xs text-ink-600 line-clamp-1">{item.lyrics}</p>
                </div>

                <div className="flex items-center gap-2 flex-shrink-0">
                  <Link
                    href={getEditHref(item)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-sand-100 text-ink-800 text-xs font-bold border border-amber-200 transition"
                  >
                    <Edit className="w-3.5 h-3.5" />
                    <span>સુધારો</span>
                  </Link>
                  <button
                    type="button"
                    disabled={publishingId === item.id}
                    onClick={() => handlePublish(item)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{publishingId === item.id ? '...' : 'પ્રકાશિત કરો'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
