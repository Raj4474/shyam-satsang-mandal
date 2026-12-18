import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { verifyDadaOrAdminRequest } from '@/lib/auth';
import {
  DadaContentKind,
  DadaSaveStatus,
  detectVoiceOrTextCommand,
  parseBhajanInput,
  revalidateAllContent,
  saveDadaEntry,
} from '@/lib/dada-service';

export async function GET(request: Request) {
  try {
    const allowed = await verifyDadaOrAdminRequest(request);
    if (!allowed) {
      return NextResponse.json({ error: 'કૃપા કરીને દાદા પિન દાખલ કરો' }, { status: 401 });
    }

    const [bhajans, dhuns, aartis, authors] = await Promise.all([
      db.bhajan.findMany({
        include: { author: true },
        orderBy: { createdAt: 'desc' },
        take: 40,
      }),
      db.dhun.findMany({
        include: { author: true },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
      db.aarti.findMany({
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
      db.author.findMany({
        orderBy: { gujaratiName: 'asc' },
      }),
    ]);

    const items = [
      ...bhajans.map((b) => ({
        id: b.id,
        kind: 'bhajan' as const,
        title: b.title,
        slug: b.slug,
        lyrics: b.lyrics,
        audioUrl: b.audioUrl,
        coverImage: b.coverImage,
        status: b.status,
        authorId: b.authorId,
        authorName: b.author?.gujaratiName || b.author?.name || '',
        createdAt: b.createdAt,
      })),
      ...dhuns.map((d) => ({
        id: d.id,
        kind: 'dhun' as const,
        title: d.title,
        slug: d.slug,
        lyrics: d.lyrics || '',
        audioUrl: d.audioUrl,
        coverImage: d.coverImage,
        status: d.status,
        authorId: d.authorId,
        authorName: d.author?.gujaratiName || d.author?.name || '',
        createdAt: d.createdAt,
      })),
      ...aartis.map((a) => ({
        id: a.id,
        kind: 'aarti' as const,
        title: a.title,
        slug: a.slug,
        lyrics: a.lyrics,
        audioUrl: null,
        coverImage: null,
        status: a.status,
        authorId: null,
        authorName: '',
        createdAt: a.createdAt,
      })),
    ].sort((x, y) => new Date(y.createdAt).getTime() - new Date(x.createdAt).getTime());

    const draftCount = items.filter((i) => i.status !== 'PUBLISHED').length;

    return NextResponse.json({
      items,
      authors,
      draftCount,
    });
  } catch (error: any) {
    console.error('Dada entries GET error:', error);
    return NextResponse.json({ error: error.message || 'Load failed' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const allowed = await verifyDadaOrAdminRequest(request);
    if (!allowed) {
      return NextResponse.json({ error: 'કૃપા કરીને દાદા પિન દાખલ કરો' }, { status: 401 });
    }

    const body = await request.json();
    const {
      rawText,
      kind,
      title,
      lyrics,
      authorId,
      authorName,
      category,
      tek,
      audioUrl,
      coverImage,
      status,
    } = body as {
      rawText?: string;
      kind?: DadaContentKind;
      title?: string;
      lyrics?: string;
      authorId?: string;
      authorName?: string;
      category?: string;
      tek?: string;
      audioUrl?: string;
      coverImage?: string;
      status?: DadaSaveStatus;
    };

    let finalKind: DadaContentKind = kind || 'bhajan';
    let finalTitle = (title || '').trim();
    let finalLyrics = (lyrics || '').trim();
    let finalAuthorName = authorName;
    let finalCategory = category;
    let finalTek = tek;
    let finalStatus: DadaSaveStatus = status === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT';

    if (rawText && rawText.trim() && (!finalTitle || !finalLyrics)) {
      const parsed = await parseBhajanInput(rawText, {
        defaultKind: finalKind,
        defaultStatus: finalStatus,
      });
      finalKind = kind || parsed.kind;
      finalTitle = finalTitle || parsed.title;
      finalLyrics = finalLyrics || parsed.lyrics;
      finalAuthorName = finalAuthorName || parsed.authorName;
      finalCategory = finalCategory || parsed.category;
      finalTek = finalTek || parsed.tek;
      if (parsed.explicitCommand && !status) {
        finalStatus = parsed.explicitCommand;
      }
    } else if (!status) {
      const cmdCheck = detectVoiceOrTextCommand(finalLyrics || finalTitle);
      if (cmdCheck.command) {
        finalStatus = cmdCheck.command;
      }
    }

    if (!finalTitle && audioUrl) {
      finalTitle = `દાદાના સ્વરમાં ${finalKind === 'dhun' ? 'ધૂન' : 'ભજન'}`;
    }

    if (!finalTitle) {
      return NextResponse.json(
        { error: 'કૃપા કરીને શીર્ષક બોલો અથવા લખો' },
        { status: 400 }
      );
    }

    if (!finalLyrics && !audioUrl && !coverImage) {
      return NextResponse.json(
        { error: 'ભજનના શબ્દો, અવાજ અથવા ફોટો ઉમેરો' },
        { status: 400 }
      );
    }

    const saved = await saveDadaEntry({
      kind: finalKind,
      title: finalTitle,
      lyrics: finalLyrics || finalTitle,
      authorId: authorId || null,
      authorName: finalAuthorName || null,
      category: finalCategory,
      tek: finalTek,
      audioUrl: audioUrl || null,
      coverImage: coverImage || null,
      status: finalStatus,
    });

    const messageGu =
      finalStatus === 'PUBLISHED'
        ? `વાહ દાદા! "${finalTitle}" વેબસાઈટ પર પ્રકાશિત થઈ ગયું છે.`
        : `વાહ દાદા! "${finalTitle}" ડ્રાફ્ટમાં સુરક્ષિત સેવ થઈ ગયું છે.`;

    return NextResponse.json(
      {
        success: true,
        kind: saved.kind,
        item: saved.record,
        status: finalStatus,
        messageGu,
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error('Dada entries POST error:', error);
    return NextResponse.json({ error: error.message || 'સેવ કરવામાં ભૂલ આવી' }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const allowed = await verifyDadaOrAdminRequest(request);
    if (!allowed) {
      return NextResponse.json({ error: 'કૃપા કરીને દાદા પિન દાખલ કરો' }, { status: 401 });
    }

    const body = await request.json();
    const { kind, id, status, title, lyrics, authorId } = body as {
      kind: DadaContentKind;
      id: string;
      status?: DadaSaveStatus;
      title?: string;
      lyrics?: string;
      authorId?: string | null;
    };

    if (!kind || !id) {
      return NextResponse.json({ error: 'kind and id are required' }, { status: 400 });
    }

    const data: any = {};
    if (status === 'PUBLISHED' || status === 'DRAFT') data.status = status;
    if (title !== undefined) data.title = title;
    if (lyrics !== undefined) data.lyrics = lyrics;
    if (authorId !== undefined && kind !== 'aarti') data.authorId = authorId || null;

    let updated: any;
    if (kind === 'bhajan') {
      updated = await db.bhajan.update({ where: { id }, data, include: { author: true } });
    } else if (kind === 'dhun') {
      updated = await db.dhun.update({ where: { id }, data, include: { author: true } });
    } else {
      updated = await db.aarti.update({ where: { id }, data });
    }

    revalidateAllContent();

    return NextResponse.json({
      success: true,
      item: updated,
      messageGu:
        data.status === 'PUBLISHED'
          ? `"${updated.title}" વેબસાઈટ પર પ્રકાશિત થઈ ગયું છે.`
          : `"${updated.title}" અપડેટ થઈ ગયું છે.`,
    });
  } catch (error: any) {
    console.error('Dada entries PATCH error:', error);
    return NextResponse.json({ error: error.message || 'Update failed' }, { status: 500 });
  }
}
