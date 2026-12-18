import React from 'react';
import { db } from '@/lib/db';
import Link from 'next/link';
import { Sparkles, Music, UserCheck, BookOpen, Image as ImageIcon, ArrowRight, Mic } from 'lucide-react';
import { DraftReviewQueue, DraftReviewItem } from '@/components/admin/DraftReviewQueue';

export const dynamic = 'force-dynamic';

async function getDashboardStats() {
  try {
    const [
      bhajansCount,
      dhunsCount,
      authorsCount,
      bioCount,
      mediaCount,
      recentBhajans,
      draftBhajans,
      draftDhuns,
      draftAartis,
    ] = await Promise.all([
      db.bhajan.count(),
      db.dhun.count(),
      db.author.count(),
      db.biographySection.count(),
      db.mediaItem.count(),
      db.bhajan.findMany({
        take: 5,
        include: { author: true },
        orderBy: { createdAt: 'desc' },
      }),
      db.bhajan.findMany({
        where: { status: { not: 'PUBLISHED' } },
        include: { author: true },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
      db.dhun.findMany({
        where: { status: { not: 'PUBLISHED' } },
        include: { author: true },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
      db.aarti.findMany({
        where: { status: { not: 'PUBLISHED' } },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
    ]);

    const initialDrafts: DraftReviewItem[] = [
      ...draftBhajans.map((b) => ({
        id: b.id,
        kind: 'bhajan' as const,
        title: b.title,
        lyrics: b.lyrics,
        authorName: b.author?.gujaratiName || b.author?.name || '',
        audioUrl: b.audioUrl,
        createdAt: b.createdAt.toISOString(),
      })),
      ...draftDhuns.map((d) => ({
        id: d.id,
        kind: 'dhun' as const,
        title: d.title,
        lyrics: d.lyrics || '',
        authorName: d.author?.gujaratiName || d.author?.name || '',
        audioUrl: d.audioUrl,
        createdAt: d.createdAt.toISOString(),
      })),
      ...draftAartis.map((a) => ({
        id: a.id,
        kind: 'aarti' as const,
        title: a.title,
        lyrics: a.lyrics,
        authorName: '',
        audioUrl: null,
        createdAt: a.createdAt.toISOString(),
      })),
    ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    return { bhajansCount, dhunsCount, authorsCount, bioCount, mediaCount, recentBhajans, initialDrafts };
  } catch (error) {
    console.error('Error loading admin stats:', error);
    return {
      bhajansCount: 0,
      dhunsCount: 0,
      authorsCount: 0,
      bioCount: 0,
      mediaCount: 0,
      recentBhajans: [],
      initialDrafts: [],
    };
  }
}

export default async function AdminDashboardPage() {
  const { bhajansCount, dhunsCount, authorsCount, bioCount, mediaCount, recentBhajans, initialDrafts } =
    await getDashboardStats();

  const stats = [
    { label: 'કુલ ભજનો (Bhajans)', count: bhajansCount, href: '/admin/bhajans', icon: Sparkles, color: 'bg-saffron-500' },
    { label: 'કુલ ધૂનો (Dhuns)', count: dhunsCount, href: '/admin/dhuns', icon: Music, color: 'bg-gold-500' },
    { label: 'સંતો / લેખકો (Authors)', count: authorsCount, href: '/admin/authors', icon: UserCheck, color: 'bg-maroon-700' },
    { label: 'જીવન ચરિત્ર સેક્શન', count: bioCount, href: '/admin/biography', icon: BookOpen, color: 'bg-saffron-700' },
    { label: 'મીડિયા ફાઇલો (Media)', count: mediaCount, href: '/admin/media', icon: ImageIcon, color: 'bg-maroon-900' },
  ];

  return (
    <div className="space-y-8 font-gujarati">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold text-ink-900 tracking-tight">એડમિન ડેશબોર્ડ (Overview)</h1>
          <p className="text-ink-500 text-sm mt-1">શ્યામ સત્સંગ મંડળની સામગ્રીનું વ્યવસ્થાપન કરો.</p>
        </div>
        <Link
          href="/dada"
          className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-saffron-600 hover:bg-saffron-700 text-white font-bold text-sm shadow-sm transition self-start"
        >
          <Mic className="w-4 h-4" />
          <span>દાદા સ્ટુડિયો ખોલો (/dada)</span>
        </Link>
      </div>

      {/* Family Review Queue for Drafts */}
      <DraftReviewQueue initialDrafts={initialDrafts} />

      {/* Metrics Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
        {stats.map((stat, idx) => {
          const Icon = stat.icon;
          return (
            <Link
              key={idx}
              href={stat.href}
              className="bg-white/60 backdrop-blur-md rounded-3xl p-6 border border-white/60 shadow-sm hover:shadow-md transition flex items-center justify-between group"
            >
              <div>
                <span className="text-xs text-ink-500 font-semibold">{stat.label}</span>
                <p className="text-4xl font-extrabold text-ink-900 mt-2">{stat.count}</p>
              </div>
              <div className={`w-14 h-14 rounded-2xl ${stat.color} text-cream-50 flex items-center justify-center shadow-md group-hover:scale-105 transition`}>
                <Icon className="w-7 h-7" />
              </div>
            </Link>
          );
        })}
      </div>

      {/* Recent Activity Table */}
      <div className="bg-white/60 backdrop-blur-md rounded-3xl p-6 border border-white/60 shadow-sm space-y-4">
        <div className="flex items-center justify-between border-b border-white/60 pb-4">
          <h2 className="text-xl font-bold text-ink-900">તાજેતરમાં ઉમેરાયેલા ભજનો</h2>
          <Link href="/admin/bhajans" className="text-xs font-bold text-saffron-600 hover:text-saffron-700 flex items-center gap-1 transition">
            <span>બધા સંચાલિત કરો</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        <div className="divide-y divide-sand-200">
          {recentBhajans.map((bhajan) => (
            <div key={bhajan.id} className="py-3 flex items-center justify-between text-sm">
              <div>
                <h3 className="font-bold text-ink-900">{bhajan.title}</h3>
                <span className="text-xs text-ink-500">{bhajan.author?.gujaratiName || 'શ્યામ સત્સંગ'}</span>
              </div>
              <span className="text-xs px-2.5 py-1 rounded-full bg-sand-200 text-ink-700 font-semibold">
                {bhajan.status}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
