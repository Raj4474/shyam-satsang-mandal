import { db } from '@/lib/db';
import { callGeminiJson } from '@/lib/gemini';
import { getSearchQueries } from '@/lib/transliterate';
import {
  applyVoiceCorrection,
  DadaContentKind,
  DadaSaveStatus,
  detectVoiceOrTextCommand,
  parseBhajanInput,
  revalidateAllContent,
  saveDadaEntry,
} from '@/lib/dada-service';

export interface AssistantActiveItem {
  kind: DadaContentKind;
  id: string;
  title: string;
}

export interface AssistantHistoryMessage {
  role: 'user' | 'assistant';
  text: string;
}

export interface AssistantResultItem {
  id: string;
  kind: DadaContentKind;
  title: string;
  lyrics: string;
  status: string;
  authorName?: string;
  audioUrl?: string | null;
}

export interface AssistantResponse {
  replyGu: string;
  speakText: string;
  actionTaken: string;
  items?: AssistantResultItem[];
  activeItem?: AssistantActiveItem | null;
  refreshEntries?: boolean;
}

async function getLibrarySnapshot() {
  const [bhajanCount, dhunCount, aartiCount, authorCount, draftBhajans, draftDhuns, draftAartis, authors] =
    await Promise.all([
      db.bhajan.count(),
      db.dhun.count(),
      db.aarti.count(),
      db.author.count(),
      db.bhajan.count({ where: { status: { not: 'PUBLISHED' } } }),
      db.dhun.count({ where: { status: { not: 'PUBLISHED' } } }),
      db.aarti.count({ where: { status: { not: 'PUBLISHED' } } }),
      db.author.findMany({ select: { id: true, name: true, gujaratiName: true }, take: 25 }),
    ]);

  return {
    bhajanCount,
    dhunCount,
    aartiCount,
    authorCount,
    draftTotal: draftBhajans + draftDhuns + draftAartis,
    authors,
  };
}

async function searchLibraryItems(query: string, onlyDrafts = false): Promise<AssistantResultItem[]> {
  const terms = query.trim() ? getSearchQueries(query.trim()) : [];

  const bhajanWhere: any = onlyDrafts ? { status: { not: 'PUBLISHED' } } : {};
  const dhunWhere: any = onlyDrafts ? { status: { not: 'PUBLISHED' } } : {};
  const aartiWhere: any = onlyDrafts ? { status: { not: 'PUBLISHED' } } : {};

  if (terms.length > 0) {
    bhajanWhere.OR = terms.flatMap((t) => [
      { title: { contains: t, mode: 'insensitive' } },
      { lyrics: { contains: t, mode: 'insensitive' } },
      { author: { gujaratiName: { contains: t, mode: 'insensitive' } } },
      { author: { name: { contains: t, mode: 'insensitive' } } },
    ]);
    dhunWhere.OR = terms.flatMap((t) => [
      { title: { contains: t, mode: 'insensitive' } },
      { lyrics: { contains: t, mode: 'insensitive' } },
      { author: { gujaratiName: { contains: t, mode: 'insensitive' } } },
      { author: { name: { contains: t, mode: 'insensitive' } } },
    ]);
    aartiWhere.OR = terms.flatMap((t) => [
      { title: { contains: t, mode: 'insensitive' } },
      { lyrics: { contains: t, mode: 'insensitive' } },
    ]);
  }

  const [bhajans, dhuns, aartis] = await Promise.all([
    db.bhajan.findMany({
      where: bhajanWhere,
      include: { author: true },
      orderBy: { createdAt: 'desc' },
      take: 5,
    }),
    db.dhun.findMany({
      where: dhunWhere,
      include: { author: true },
      orderBy: { createdAt: 'desc' },
      take: 3,
    }),
    db.aarti.findMany({
      where: aartiWhere,
      orderBy: { createdAt: 'desc' },
      take: 3,
    }),
  ]);

  return [
    ...bhajans.map((b) => ({
      id: b.id,
      kind: 'bhajan' as const,
      title: b.title,
      lyrics: b.lyrics,
      status: b.status,
      authorName: b.author?.gujaratiName || b.author?.name || '',
      audioUrl: b.audioUrl,
    })),
    ...dhuns.map((d) => ({
      id: d.id,
      kind: 'dhun' as const,
      title: d.title,
      lyrics: d.lyrics || '',
      status: d.status,
      authorName: d.author?.gujaratiName || d.author?.name || '',
      audioUrl: d.audioUrl,
    })),
    ...aartis.map((a) => ({
      id: a.id,
      kind: 'aarti' as const,
      title: a.title,
      lyrics: a.lyrics,
      status: a.status,
      authorName: '',
      audioUrl: null,
    })),
  ].slice(0, 6);
}

async function getLatestEntry(): Promise<AssistantResultItem | null> {
  const [b, d, a] = await Promise.all([
    db.bhajan.findFirst({ include: { author: true }, orderBy: { createdAt: 'desc' } }),
    db.dhun.findFirst({ include: { author: true }, orderBy: { createdAt: 'desc' } }),
    db.aarti.findFirst({ orderBy: { createdAt: 'desc' } }),
  ]);

  const candidates: Array<{ item: AssistantResultItem; createdAt: Date }> = [];
  if (b) {
    candidates.push({
      createdAt: b.createdAt,
      item: {
        id: b.id,
        kind: 'bhajan',
        title: b.title,
        lyrics: b.lyrics,
        status: b.status,
        authorName: b.author?.gujaratiName || '',
        audioUrl: b.audioUrl,
      },
    });
  }
  if (d) {
    candidates.push({
      createdAt: d.createdAt,
      item: {
        id: d.id,
        kind: 'dhun',
        title: d.title,
        lyrics: d.lyrics || '',
        status: d.status,
        authorName: d.author?.gujaratiName || '',
        audioUrl: d.audioUrl,
      },
    });
  }
  if (a) {
    candidates.push({
      createdAt: a.createdAt,
      item: {
        id: a.id,
        kind: 'aarti',
        title: a.title,
        lyrics: a.lyrics,
        status: a.status,
        authorName: '',
        audioUrl: null,
      },
    });
  }

  candidates.sort((x, y) => y.createdAt.getTime() - x.createdAt.getTime());
  return candidates[0]?.item || null;
}

async function publishEntryById(kind: DadaContentKind, id: string): Promise<AssistantResultItem | null> {
  if (kind === 'bhajan') {
    const u = await db.bhajan.update({ where: { id }, data: { status: 'PUBLISHED' }, include: { author: true } });
    revalidateAllContent();
    return {
      id: u.id,
      kind: 'bhajan',
      title: u.title,
      lyrics: u.lyrics,
      status: u.status,
      authorName: u.author?.gujaratiName || '',
      audioUrl: u.audioUrl,
    };
  }
  if (kind === 'dhun') {
    const u = await db.dhun.update({ where: { id }, data: { status: 'PUBLISHED' }, include: { author: true } });
    revalidateAllContent();
    return {
      id: u.id,
      kind: 'dhun',
      title: u.title,
      lyrics: u.lyrics || '',
      status: u.status,
      authorName: u.author?.gujaratiName || '',
      audioUrl: u.audioUrl,
    };
  }
  const u = await db.aarti.update({ where: { id }, data: { status: 'PUBLISHED' } });
  revalidateAllContent();
  return {
    id: u.id,
    kind: 'aarti',
    title: u.title,
    lyrics: u.lyrics,
    status: u.status,
    authorName: '',
    audioUrl: null,
  };
}

export async function runDadaAssistantTurn(params: {
  message: string;
  history?: AssistantHistoryMessage[];
  activeItem?: AssistantActiveItem | null;
}): Promise<AssistantResponse> {
  const message = (params.message || '').trim();
  const history = (params.history || []).slice(-6);
  const activeItem = params.activeItem || null;

  if (!message) {
    return {
      replyGu: 'જય શ્રી કૃષ્ણ દાદા! બોલો, આજે કયું ભજન ઉમેરવું કે સાંભળવું છે?',
      speakText: 'જય શ્રી કૃષ્ણ દાદા! બોલો, આજે કયું ભજન ઉમેરવું કે સાંભળવું છે?',
      actionTaken: 'greet',
    };
  }

  const snapshot = await getLibrarySnapshot();

  // 1. Try Gemini AI Assistant Planner when configured
  const aiDecision = await callGeminiJson<{
    intent: 'create' | 'search' | 'read_aloud' | 'publish_active' | 'edit_active' | 'list_drafts' | 'stats' | 'answer';
    searchQuery?: string;
    createKind?: DadaContentKind;
    createTitle?: string;
    createLyrics?: string;
    createAuthor?: string;
    createStatus?: DadaSaveStatus;
    editInstruction?: string;
    replyGu: string;
    speakText?: string;
  }>([
    {
      text: `You are "રમેશનો દાસ", a warm, deeply respectful Gujarati personal AI assistant for an elderly grandfather (દાદા) who knows all about Gujarati bhajans, dhuns, aartis, and santvani, and manages "Shyam Satsang Mandal" without knowing technology.
Always address him warmly as "દાદા" in simple, clear Gujarati.

Library snapshot:
- Bhajans: ${snapshot.bhajanCount}, Dhuns: ${snapshot.dhunCount}, Aartis: ${snapshot.aartiCount}, Saints/Authors: ${snapshot.authorCount}, Drafts pending: ${snapshot.draftTotal}
- Known Authors: ${snapshot.authors.map((a) => a.gujaratiName).join(', ')}
- Currently focused entry in conversation: ${activeItem ? `${activeItem.kind} "${activeItem.title}" (id: ${activeItem.id})` : 'None'}

Recent chat:
${history.map((h) => `${h.role}: ${h.text}`).join('\n')}

Dada just said:
"${message}"

Choose the single best intent:
- "create": Dada is dictating/sharing a new bhajan, dhun, or aarti to add. Set createKind ("bhajan"|"dhun"|"aarti"), createTitle, createLyrics, createAuthor (if mentioned), and createStatus ("PUBLISHED" if he said publish/પ્રકાશિત/પબ્લિશ, else "DRAFT" if he said save/સેવ/ડ્રાફ્ટ or default "DRAFT").
- "publish_active": Dada wants to publish the currently focused or latest draft item (e.g. "પ્રકાશિત કરો", "publish this", "છેલ્લું ભજન પબ્લિશ કરો").
- "edit_active": Dada wants to change/correct the currently focused item (e.g. change author, replace a word, add a line). Set editInstruction.
- "list_drafts": Dada wants to see/hear pending drafts.
- "read_aloud": Dada wants to hear/read a specific bhajan, dhun, or aarti (e.g. "નરસિંહ મહેતાનું ભજન સંભળાવો", "આરતી વાંચો"). Set searchQuery to the author/title keywords.
- "search": Dada is looking for bhajans/dhuns/aartis by topic, saint, or title. Set searchQuery.
- "stats": Dada asks how many bhajans/dhuns/aartis/drafts are in the website.
- "answer": Dada is greeting, asking about a saint/bhajan meaning, or asking how to use the site. Give a warm, helpful Gujarati answer in replyGu.

Return ONLY JSON.`,
    },
  ]);

  if (aiDecision?.intent) {
    if (aiDecision.intent === 'create' && (aiDecision.createTitle || aiDecision.createLyrics)) {
      const saved = await saveDadaEntry({
        kind: aiDecision.createKind || 'bhajan',
        title: aiDecision.createTitle || aiDecision.createLyrics?.slice(0, 60) || 'દાદાનું ભજન',
        lyrics: aiDecision.createLyrics || aiDecision.createTitle || '',
        authorName: aiDecision.createAuthor,
        status: aiDecision.createStatus === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT',
      });
      const statusLabel = saved.record.status === 'PUBLISHED' ? 'પ્રકાશિત' : 'ડ્રાફ્ટમાં સેવ';
      const reply = `વાહ દાદા! "${saved.record.title}" ${statusLabel} થઈ ગયું છે.`;
      return {
        replyGu: reply,
        speakText: reply,
        actionTaken: 'created',
        refreshEntries: true,
        activeItem: { kind: saved.kind, id: saved.record.id, title: saved.record.title },
        items: [
          {
            id: saved.record.id,
            kind: saved.kind,
            title: saved.record.title,
            lyrics: saved.record.lyrics || '',
            status: saved.record.status,
            authorName: saved.record.author?.gujaratiName || '',
            audioUrl: saved.record.audioUrl || null,
          },
        ],
      };
    }

    if (aiDecision.intent === 'publish_active') {
      const target = activeItem || (await getLatestEntry());
      if (!target) {
        return {
          replyGu: 'દાદા, હાલમાં કોઈ ભજન કે ડ્રાફ્ટ મળ્યું નથી.',
          speakText: 'દાદા, હાલમાં કોઈ ભજન કે ડ્રાફ્ટ મળ્યું નથી.',
          actionTaken: 'none',
        };
      }
      const published = await publishEntryById(target.kind, target.id);
      const reply = `જય શ્રી કૃષ્ણ દાદા! "${target.title}" હવે વેબસાઈટ પર પ્રકાશિત થઈ ગયું છે.`;
      return {
        replyGu: reply,
        speakText: reply,
        actionTaken: 'published',
        refreshEntries: true,
        activeItem: { kind: target.kind, id: target.id, title: target.title },
        items: published ? [published] : undefined,
      };
    }

    if (aiDecision.intent === 'edit_active' && activeItem) {
      const res = await applyVoiceCorrection({
        kind: activeItem.kind,
        id: activeItem.id,
        instruction: aiDecision.editInstruction || message,
      });
      const reply = `દાદા, "${res.updated.title}" માં સુધારો થઈ ગયો: ${res.summary}`;
      return {
        replyGu: reply,
        speakText: reply,
        actionTaken: 'edited',
        refreshEntries: true,
        activeItem: { kind: activeItem.kind, id: res.updated.id, title: res.updated.title },
        items: [
          {
            id: res.updated.id,
            kind: activeItem.kind,
            title: res.updated.title,
            lyrics: res.updated.lyrics || '',
            status: res.updated.status,
            authorName: res.updated.author?.gujaratiName || '',
            audioUrl: res.updated.audioUrl || null,
          },
        ],
      };
    }

    if (aiDecision.intent === 'list_drafts') {
      const drafts = await searchLibraryItems('', true);
      const reply =
        drafts.length > 0
          ? `દાદા, કુલ ${snapshot.draftTotal} ડ્રાફ્ટ બાકી છે. સૌથી નવા અહીં બતાવ્યા છે:`
          : 'વાહ દાદા! બધા ભજનો પ્રકાશિત થઈ ચૂક્યા છે, કોઈ ડ્રાફ્ટ બાકી નથી.';
      return {
        replyGu: reply,
        speakText: reply,
        actionTaken: 'list_drafts',
        items: drafts,
        activeItem: drafts[0] ? { kind: drafts[0].kind, id: drafts[0].id, title: drafts[0].title } : activeItem,
      };
    }

    if (aiDecision.intent === 'read_aloud' || aiDecision.intent === 'search') {
      const q = aiDecision.searchQuery || message;
      const found = await searchLibraryItems(q, false);
      if (found.length === 0) {
        const reply = `દાદા, "${q}" માટે કોઈ ભજન મળ્યું નથી. તમે બોલીને નવું ઉમેરી શકો છો!`;
        return { replyGu: reply, speakText: reply, actionTaken: 'search_empty' };
      }
      const first = found[0];
      const isRead = aiDecision.intent === 'read_aloud';
      const reply = isRead
        ? `દાદા, આ રહ્યું "${first.title}"`
        : `દાદા, "${q}" માટે ${found.length} રચના મળી છે:`;
      const speakText = isRead ? `${first.title}. ${first.lyrics}` : `${reply} ${first.title}`;
      return {
        replyGu: reply,
        speakText,
        actionTaken: isRead ? 'read_aloud' : 'search',
        items: found,
        activeItem: { kind: first.kind, id: first.id, title: first.title },
      };
    }

    if (aiDecision.intent === 'stats') {
      const reply = `દાદા, આપણા સંગ્રહમાં કુલ ${snapshot.bhajanCount} ભજનો, ${snapshot.dhunCount} ધૂનો, ${snapshot.aartiCount} આરતીઓ અને ${snapshot.authorCount} મહાન સંતો છે. હાલમાં ${snapshot.draftTotal} ડ્રાફ્ટ બાકી છે.`;
      return {
        replyGu: reply,
        speakText: reply,
        actionTaken: 'stats',
      };
    }

    return {
      replyGu: aiDecision.replyGu,
      speakText: aiDecision.speakText || aiDecision.replyGu,
      actionTaken: 'answer',
    };
  }

  // 2. Smart Rule-Based Gujarati + English Fallback (Works with zero API keys!)
  const lower = message.toLowerCase();
  const cmdCheck = detectVoiceOrTextCommand(message);

  // Greeting / help
  if (/^(જય\s*શ્રી\s*કૃષ્ણ|જય\s*સ્વામિનારાયણ|નમસ્તે|hello|hi|help|મદદ)$/i.test(message)) {
    const reply =
      'જય શ્રી કૃષ્ણ દાદા! હું "રમેશનો દાસ" છું — તમારો સેવક અને સહાયક. તમે મને કોઈ ભજન સંભળાવવા, નવું ભજન સેવ કે પ્રકાશિત કરવા, અથવા ડ્રાફ્ટ જોવા કહી શકો છો.';
    return { replyGu: reply, speakText: reply, actionTaken: 'greet' };
  }

  // Stats query
  if (/કેટલા|કુલ|હિસાબ|count|how many|stats/i.test(lower)) {
    const reply = `દાદા, આપણા મંડળમાં કુલ ${snapshot.bhajanCount} ભજનો, ${snapshot.dhunCount} ધૂનો, ${snapshot.aartiCount} આરતીઓ અને ${snapshot.authorCount} સંતો છે. હાલમાં ${snapshot.draftTotal} ડ્રાફ્ટ બાકી છે.`;
    return { replyGu: reply, speakText: reply, actionTaken: 'stats' };
  }

  // Drafts list
  if (/ડ્રાફ્ટ|draft|બાકી/i.test(lower) && !/નવું|ઉમેરો|લખો/i.test(lower)) {
    const drafts = await searchLibraryItems('', true);
    const reply =
      drafts.length > 0
        ? `દાદા, કુલ ${snapshot.draftTotal} ડ્રાફ્ટ બાકી છે. પ્રકાશિત કરવા નીચેના બટન દબાવો અથવા બોલો "પ્રકાશિત કરો".`
        : 'વાહ દાદા! બધા ભજનો પ્રકાશિત થઈ ચૂક્યા છે, કોઈ ડ્રાફ્ટ બાકી નથી.';
    return {
      replyGu: reply,
      speakText: reply,
      actionTaken: 'list_drafts',
      items: drafts,
      activeItem: drafts[0] ? { kind: drafts[0].kind, id: drafts[0].id, title: drafts[0].title } : activeItem,
    };
  }

  // Short publish command ("પ્રકાશિત કરો" / "publish" / "છેલ્લું પ્રકાશિત કરો")
  if (cmdCheck.command === 'PUBLISHED' && cmdCheck.cleanedText.length < 22) {
    const target = activeItem || (await getLatestEntry());
    if (!target) {
      const reply = 'દાદા, પ્રકાશિત કરવા માટે કોઈ ભજન મળ્યું નથી.';
      return { replyGu: reply, speakText: reply, actionTaken: 'none' };
    }
    const published = await publishEntryById(target.kind, target.id);
    const reply = `જય શ્રી કૃષ્ણ દાદા! "${target.title}" વેબસાઈટ પર પ્રકાશિત થઈ ગયું છે.`;
    return {
      replyGu: reply,
      speakText: reply,
      actionTaken: 'published',
      refreshEntries: true,
      activeItem: { kind: target.kind, id: target.id, title: target.title },
      items: published ? [published] : undefined,
    };
  }

  // Voice edit on active item ("ની જગ્યાએ", "નું છે", "ઉમેરો")
  if (activeItem && (/ની\s*જગ્યાએ|replace|નું\s*છે|શીર્ષક/i.test(lower))) {
    const res = await applyVoiceCorrection({
      kind: activeItem.kind,
      id: activeItem.id,
      instruction: message,
    });
    const reply = `દાદા, "${res.updated.title}" માં સુધારો થઈ ગયો: ${res.summary}`;
    return {
      replyGu: reply,
      speakText: reply,
      actionTaken: 'edited',
      refreshEntries: true,
      activeItem: { kind: activeItem.kind, id: res.updated.id, title: res.updated.title },
      items: [
        {
          id: res.updated.id,
          kind: activeItem.kind,
          title: res.updated.title,
          lyrics: res.updated.lyrics || '',
          status: res.updated.status,
          authorName: res.updated.author?.gujaratiName || '',
          audioUrl: res.updated.audioUrl || null,
        },
      ],
    };
  }

  // Explicit create / dictate new bhajan, dhun, aarti
  if (/નવું|ઉમેરો|લખો|create|add/i.test(lower) || (cmdCheck.command && cmdCheck.cleanedText.length >= 15)) {
    const bodyText = message.replace(/^(નવું\s*(?:ભજન|ધૂન|આરતી)\s*(?:ઉમેરો|લખો)?\s*[:：-]?)\s*/i, '');
    const parsed = await parseBhajanInput(bodyText, { defaultStatus: cmdCheck.command || 'DRAFT' });
    const saved = await saveDadaEntry({
      kind: parsed.kind,
      title: parsed.title,
      lyrics: parsed.lyrics,
      authorName: parsed.authorName,
      category: parsed.category,
      tek: parsed.tek,
      status: parsed.status,
    });
    const statusLabel = saved.record.status === 'PUBLISHED' ? 'પ્રકાશિત' : 'ડ્રાફ્ટમાં સેવ';
    const reply = `વાહ દાદા! "${saved.record.title}" ${statusLabel} થઈ ગયું છે.`;
    return {
      replyGu: reply,
      speakText: reply,
      actionTaken: 'created',
      refreshEntries: true,
      activeItem: { kind: saved.kind, id: saved.record.id, title: saved.record.title },
      items: [
        {
          id: saved.record.id,
          kind: saved.kind,
          title: saved.record.title,
          lyrics: saved.record.lyrics || '',
          status: saved.record.status,
          authorName: saved.record.author?.gujaratiName || '',
          audioUrl: saved.record.audioUrl || null,
        },
      ],
    };
  }

  // Search / Read Aloud
  const isReadAloud = /સંભળાવો|વાંચો|સાંભળો|read|play|ગાવ/i.test(lower);
  const cleanedSearch = message
    .replace(/(સંભળાવો|વાંચો|સાંભળો|બતાવો|શોધો|ના\s*ભજનો|નું\s*ભજન|ની\s*ધૂન|ની\s*આરતી|ભજન|ધૂન|આરતી|show|find|read|play)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const found = await searchLibraryItems(cleanedSearch || message, false);
  if (found.length > 0) {
    const first = found[0];
    const reply = isReadAloud
      ? `દાદા, આ રહ્યું "${first.title}"`
      : `દાદા, મને ${found.length} રચના મળી છે:`;
    const speakText = isReadAloud ? `${first.title}. ${first.lyrics}` : `${reply} ${first.title}`;
    return {
      replyGu: reply,
      speakText,
      actionTaken: isReadAloud ? 'read_aloud' : 'search',
      items: found,
      activeItem: { kind: first.kind, id: first.id, title: first.title },
    };
  }

  const fallbackReply =
    'દાદા, હું તમને સમજી શક્યો નહીં અથવા તે ભજન મળ્યું નથી. તમે આમ બોલી શકો છો: "ડ્રાફ્ટ બતાવો", "કુલ કેટલા ભજન છે", અથવા ભજન બોલીને છેલ્લે "સેવ કરો" કે "પ્રકાશિત કરો".';
  return {
    replyGu: fallbackReply,
    speakText: fallbackReply,
    actionTaken: 'fallback',
  };
}
