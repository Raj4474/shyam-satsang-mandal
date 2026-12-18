import { db } from '@/lib/db';
import { generateSlug } from '@/lib/slug';
import { callGeminiJson } from '@/lib/gemini';
import { revalidatePath } from 'next/cache';

export type DadaContentKind = 'bhajan' | 'dhun' | 'aarti';
export type DadaSaveStatus = 'DRAFT' | 'PUBLISHED';

export interface ParsedDadaInput {
  kind: DadaContentKind;
  title: string;
  lyrics: string;
  authorName?: string;
  category?: string;
  tek?: string;
  status: DadaSaveStatus;
  explicitCommand?: DadaSaveStatus | null;
}

const PUBLISH_PATTERNS = [
  /(?:^|[\s,।.])(પ્રકાશિત\s*કરો|પબ્લિશ\s*કરો|પબ્લિશ|પ્રકાશિત|લાઈવ\s*કરો|મૂકી\s*દો|publish\s*now|publish\s*it|publish|go\s*live)\s*[.।!?]*$/i,
  /^(પ્રકાશિત\s*કરો|પબ્લિશ\s*કરો|પબ્લિશ|પ્રકાશિત|publish)\b/i,
];

const SAVE_PATTERNS = [
  /(?:^|[\s,।.])(સેવ\s*કરો|સેવ|ડ્રાફ્ટ\s*કરો|ડ્રાફ્ટમાં\s*રાખો|ડ્રાફ્ટ|સાચવો|રાખી\s*મૂકો|save\s*draft|save\s*it|save|draft)\s*[.।!?]*$/i,
  /^(સેવ\s*કરો|સેવ|ડ્રાફ્ટ|save|draft)\b/i,
];

/**
 * Detects whether a spoken or texted message ends/starts with a direct Save or Publish command,
 * and returns the detected action plus the cleaned text without the trailing command words.
 */
export function detectVoiceOrTextCommand(rawText: string): {
  command: DadaSaveStatus | null;
  cleanedText: string;
} {
  let cleaned = (rawText || '').trim();
  if (!cleaned) return { command: null, cleanedText: '' };

  for (const pattern of PUBLISH_PATTERNS) {
    if (pattern.test(cleaned)) {
      cleaned = cleaned.replace(pattern, '').trim();
      return { command: 'PUBLISHED', cleanedText: cleaned };
    }
  }

  for (const pattern of SAVE_PATTERNS) {
    if (pattern.test(cleaned)) {
      cleaned = cleaned.replace(pattern, '').trim();
      return { command: 'DRAFT', cleanedText: cleaned };
    }
  }

  return { command: null, cleanedText: cleaned };
}

function detectKind(text: string, fallback: DadaContentKind = 'bhajan'): DadaContentKind {
  const head = text.slice(0, 120).toLowerCase();
  if (/\b(aarti|arti)\b/.test(head) || head.includes('આરતી')) return 'aarti';
  if (/\b(dhun|dhun)\b/.test(head) || head.includes('ધૂન')) return 'dhun';
  if (/\b(bhajan)\b/.test(head) || head.includes('ભજન')) return 'bhajan';
  return fallback;
}

export async function findAuthorIdByName(authorName?: string | null): Promise<string | null> {
  if (!authorName || !authorName.trim()) return null;
  const target = authorName.trim().toLowerCase();

  try {
    const authors = await db.author.findMany({
      select: { id: true, name: true, gujaratiName: true },
    });

    const exact = authors.find(
      (a) =>
        a.gujaratiName.toLowerCase() === target ||
        a.name.toLowerCase() === target
    );
    if (exact) return exact.id;

    const partial = authors.find(
      (a) =>
        a.gujaratiName.toLowerCase().includes(target) ||
        target.includes(a.gujaratiName.toLowerCase()) ||
        a.name.toLowerCase().includes(target) ||
        target.includes(a.name.toLowerCase())
    );
    return partial?.id || null;
  } catch {
    return null;
  }
}

export async function matchAuthorInText(text: string): Promise<{ id: string; label: string } | null> {
  const lower = text.toLowerCase();
  try {
    const authors = await db.author.findMany({
      select: { id: true, name: true, gujaratiName: true },
    });

    for (const author of authors) {
      if (
        (author.gujaratiName && lower.includes(author.gujaratiName.toLowerCase())) ||
        (author.name && lower.includes(author.name.toLowerCase()))
      ) {
        return { id: author.id, label: author.gujaratiName || author.name };
      }
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Parses raw Gujarati/English text (from voice dictation, WhatsApp, or OCR) into structured bhajan/dhun/aarti fields.
 */
export async function parseBhajanInput(
  rawText: string,
  options?: { defaultKind?: DadaContentKind; defaultStatus?: DadaSaveStatus }
): Promise<ParsedDadaInput> {
  const defaultKind = options?.defaultKind || 'bhajan';
  const defaultStatus = options?.defaultStatus || 'DRAFT';

  const { command, cleanedText } = detectVoiceOrTextCommand(rawText);
  const status: DadaSaveStatus = command || defaultStatus;

  // Try Gemini structuring if API key is available and text is substantial
  if (cleanedText.length > 10) {
    const aiParsed = await callGeminiJson<{
      kind?: DadaContentKind;
      title?: string;
      lyrics?: string;
      authorName?: string;
      category?: string;
      tek?: string;
    }>([
      {
        text: `You are helping a Gujarati elder organize devotional bhajans, dhuns, and aartis for "Shyam Satsang Mandal".
Parse the following text into clean Gujarati JSON.
Rules:
- Preserve original Gujarati devotional words accurately; fix obvious speech-to-text punctuation/line breaks so verses read nicely.
- "kind": "bhajan", "dhun", or "aarti" (default "${defaultKind}").
- "title": short Gujarati title (first memorable line / mukhdo, max 60 chars, without command words).
- "lyrics": full formatted lyrics with line breaks.
- "authorName": saint/poet name if mentioned (e.g. શામજીબાપા, નરસિંહ મહેતા, મીરાંબાઈ, કબીર), else "".
- "tek": refrain line if it's an aarti, else "".
- "category": one of "સંતવાણી", "ભક્તિ ગીત", "પ્રભાતિયા", "ધૂન", "આરતી".

Input text:
"""
${cleanedText}
"""

Return ONLY JSON: {"kind":"bhajan|dhun|aarti","title":"...","lyrics":"...","authorName":"...","category":"...","tek":"..."}`,
      },
    ]);

    if (aiParsed?.title && aiParsed?.lyrics) {
      return {
        kind: aiParsed.kind === 'dhun' || aiParsed.kind === 'aarti' ? aiParsed.kind : aiParsed.kind === 'bhajan' ? 'bhajan' : defaultKind,
        title: aiParsed.title.trim(),
        lyrics: aiParsed.lyrics.trim(),
        authorName: aiParsed.authorName?.trim() || undefined,
        category: aiParsed.category?.trim() || 'સંતવાણી',
        tek: aiParsed.tek?.trim() || undefined,
        status,
        explicitCommand: command,
      };
    }
  }

  // Rule-based Gujarati fallback (works 100% offline/without AI key)
  const lines = cleanedText
    .split(/\r?\n|।/)
    .map((l) => l.trim())
    .filter(Boolean);

  let kind = detectKind(cleanedText, defaultKind);
  let title = '';
  let lyricsLines = [...lines];

  // Check explicit "શીર્ષક:" / "title:" prefix on first line
  if (lyricsLines.length > 0 && /^(શીર્ષક|નામ|title)\s*[:：-]/i.test(lyricsLines[0])) {
    title = lyricsLines[0].replace(/^(શીર્ષક|નામ|title)\s*[:：-]\s*/i, '').trim();
    lyricsLines = lyricsLines.slice(1);
  } else if (lyricsLines.length > 0 && /^(ભજન|ધૂન|આરતી|bhajan|dhun|aarti)\s*[:：-]/i.test(lyricsLines[0])) {
    const prefix = lyricsLines[0].toLowerCase();
    if (prefix.includes('ધૂન') || prefix.includes('dhun')) kind = 'dhun';
    else if (prefix.includes('આરતી') || prefix.includes('aarti')) kind = 'aarti';
    else kind = 'bhajan';
    title = lyricsLines[0].replace(/^(ભજન|ધૂન|આરતી|bhajan|dhun|aarti)\s*[:：-]\s*/i, '').trim();
    lyricsLines = lyricsLines.slice(1);
  }

  if (!title && lyricsLines.length > 0) {
    title = lyricsLines[0].slice(0, 70);
  }

  if (!title) {
    const nowLabel = new Date().toLocaleDateString('gu-IN', { day: 'numeric', month: 'short' });
    title = kind === 'dhun' ? `દાદાની ધૂન (${nowLabel})` : kind === 'aarti' ? `દાદાની આરતી (${nowLabel})` : `દાદાનું ભજન (${nowLabel})`;
  }

  const lyrics = lyricsLines.length > 0 ? lyricsLines.join('\n') : cleanedText || title;
  const matchedAuthor = await matchAuthorInText(cleanedText);

  return {
    kind,
    title,
    lyrics,
    authorName: matchedAuthor?.label,
    category: kind === 'dhun' ? 'ધૂન' : kind === 'aarti' ? 'આરતી' : 'સંતવાણી',
    status,
    explicitCommand: command,
  };
}

export async function extractFromMediaWithGemini(params: {
  base64Data: string;
  mimeType: string;
  mediaKind: 'image' | 'audio';
  hintText?: string;
}): Promise<ParsedDadaInput | null> {
  const prompt =
    params.mediaKind === 'image'
      ? `You are reading a photo of a Gujarati bhajan book or handwritten bhajan notebook for "Shyam Satsang Mandal".
Perform accurate Gujarati OCR on the image and extract the bhajan/dhun/aarti.
${params.hintText ? `User caption/note: "${params.hintText}"` : ''}
Return ONLY JSON:
{"kind":"bhajan|dhun|aarti","title":"Gujarati title (first verse/heading)","lyrics":"Complete Gujarati lyrics with proper line breaks","authorName":"Saint/author name if visible else empty string","tek":"Refrain if aarti else empty string"}`
      : `You are transcribing a Gujarati devotional voice recording (bhajan, dhun, or aarti) sung or spoken by an elderly devotee.
Listen carefully and transcribe in Gujarati script. If the speaker says "save" / "સેવ કરો" or "publish" / "પ્રકાશિત કરો" at the end, put that in "command" ("DRAFT" or "PUBLISHED") and exclude the command from lyrics.
${params.hintText ? `User note: "${params.hintText}"` : ''}
Return ONLY JSON:
{"kind":"bhajan|dhun|aarti","title":"Gujarati title","lyrics":"Full transcribed Gujarati lyrics","authorName":"Saint/author name if spoken else empty string","command":"DRAFT|PUBLISHED|"}`;

  const result = await callGeminiJson<{
    kind?: DadaContentKind;
    title?: string;
    lyrics?: string;
    authorName?: string;
    tek?: string;
    command?: string;
  }>([
    { text: prompt },
    {
      inline_data: {
        mime_type: params.mimeType,
        data: params.base64Data,
      },
    },
  ]);

  if (!result || (!result.title && !result.lyrics)) return null;

  const explicitCommand: DadaSaveStatus | null =
    result.command === 'PUBLISHED' ? 'PUBLISHED' : result.command === 'DRAFT' ? 'DRAFT' : null;

  return {
    kind: result.kind === 'dhun' || result.kind === 'aarti' ? result.kind : 'bhajan',
    title: (result.title || 'દાદાની રચના').trim(),
    lyrics: (result.lyrics || result.title || '').trim(),
    authorName: result.authorName?.trim() || undefined,
    tek: result.tek?.trim() || undefined,
    status: explicitCommand || 'DRAFT',
    explicitCommand,
  };
}

export interface SaveDadaEntryInput {
  kind: DadaContentKind;
  title: string;
  lyrics: string;
  authorId?: string | null;
  authorName?: string | null;
  category?: string;
  description?: string;
  tek?: string;
  audioUrl?: string | null;
  coverImage?: string | null;
  status?: DadaSaveStatus;
}

export async function saveDadaEntry(input: SaveDadaEntryInput) {
  const status: DadaSaveStatus = input.status === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT';
  const resolvedAuthorId =
    input.authorId || (input.authorName ? await findAuthorIdByName(input.authorName) : null);

  let record: any;

  if (input.kind === 'dhun') {
    const slug = generateSlug(input.title, 'dhun');
    record = await db.dhun.create({
      data: {
        title: input.title.trim(),
        slug,
        authorId: resolvedAuthorId,
        description: input.description || 'દાદા દ્વારા ઉમેરેલ ધૂન',
        lyrics: input.lyrics?.trim() || '',
        audioUrl: input.audioUrl || null,
        coverImage: input.coverImage || null,
        status,
      },
      include: { author: true },
    });
  } else if (input.kind === 'aarti') {
    const slug = generateSlug(input.title, 'aarti');
    const count = await db.aarti.count();
    record = await db.aarti.create({
      data: {
        title: input.title.trim(),
        subtitle: input.description || 'દાદા દ્વારા ઉમેરેલ આરતી',
        tek: input.tek || null,
        slug,
        lyrics: input.lyrics?.trim() || input.title.trim(),
        sortOrder: count + 1,
        status,
      },
    });
  } else {
    const slug = generateSlug(input.title, 'bhajan');
    const count = await db.bhajan.count();
    record = await db.bhajan.create({
      data: {
        title: input.title.trim(),
        slug,
        authorId: resolvedAuthorId,
        category: input.category || 'સંતવાણી',
        description: input.description || 'દાદા દ્વારા ઉમેરેલ ભજન',
        lyrics: input.lyrics?.trim() || input.title.trim(),
        audioUrl: input.audioUrl || null,
        coverImage: input.coverImage || null,
        sortOrder: count + 1,
        status,
      },
      include: { author: true },
    });
  }

  revalidateAllContent();

  return { kind: input.kind, record };
}

export async function applyVoiceCorrection(params: {
  kind: DadaContentKind;
  id: string;
  instruction: string;
}) {
  const { kind, id, instruction } = params;
  const trimmedInstruction = instruction.trim();
  if (!trimmedInstruction) {
    throw new Error('સુધારા માટે સૂચના ખાલી છે');
  }

  let existing: any = null;
  if (kind === 'bhajan') {
    existing = await db.bhajan.findUnique({ where: { id }, include: { author: true } });
  } else if (kind === 'dhun') {
    existing = await db.dhun.findUnique({ where: { id }, include: { author: true } });
  } else {
    existing = await db.aarti.findUnique({ where: { id } });
  }

  if (!existing) {
    throw new Error('આ રચના મળી નથી');
  }

  const authors = await db.author.findMany({ select: { id: true, name: true, gujaratiName: true } });

  let nextTitle: string = existing.title;
  let nextLyrics: string = existing.lyrics || '';
  let nextAuthorId: string | null = existing.authorId || null;
  let nextStatus: DadaSaveStatus = existing.status === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT';
  let summary = '';

  // Try Gemini intelligent edit first if configured
  const aiEdit = await callGeminiJson<{
    title?: string;
    lyrics?: string;
    authorName?: string;
    status?: DadaSaveStatus;
    summaryGu?: string;
  }>([
    {
      text: `You are helping a Gujarati elder edit a ${kind} using voice commands.
Current entry:
- Title: ${existing.title}
- Author: ${existing.author?.gujaratiName || 'None'}
- Status: ${existing.status}
- Lyrics:
${existing.lyrics || ''}

Available Authors: ${authors.map((a) => a.gujaratiName).join(', ')}

Elder's voice instruction:
"${trimmedInstruction}"

Apply ONLY the requested changes. If they say publish / પ્રકાશિત / પબ્લિશ, set status="PUBLISHED". If they say save / draft / સેવ / ડ્રાફ્ટ, set status="DRAFT".
Return ONLY JSON: {"title":"...","lyrics":"...","authorName":"matching author or empty","status":"DRAFT|PUBLISHED","summaryGu":"1-sentence friendly Gujarati confirmation"}`,
    },
  ]);

  if (aiEdit && (aiEdit.title || aiEdit.lyrics || aiEdit.status || aiEdit.authorName)) {
    if (aiEdit.title) nextTitle = aiEdit.title.trim();
    if (aiEdit.lyrics !== undefined) nextLyrics = aiEdit.lyrics.trim();
    if (aiEdit.status === 'PUBLISHED' || aiEdit.status === 'DRAFT') nextStatus = aiEdit.status;
    if (aiEdit.authorName) {
      const matched = await findAuthorIdByName(aiEdit.authorName);
      if (matched) nextAuthorId = matched;
    }
    summary = aiEdit.summaryGu || 'તમારો સુધારો સફળતાપૂર્વક સેવ થઈ ગયો છે.';
  } else {
    // Rule-based Gujarati + English voice correction fallback
    const lower = trimmedInstruction.toLowerCase();
    const changes: string[] = [];

    if (/પ્રકાશિત|પબ્લિશ|publish|live/i.test(lower)) {
      nextStatus = 'PUBLISHED';
      changes.push('વેબસાઈટ પર પ્રકાશિત કરી દીધું છે');
    } else if (/ડ્રાફ્ટ|draft|સેવ|save/i.test(lower)) {
      nextStatus = 'DRAFT';
      changes.push('ડ્રાફ્ટમાં સેવ કર્યું છે');
    }

    // Check author assignment
    const matchedAuthor = await matchAuthorInText(trimmedInstruction);
    if (matchedAuthor && kind !== 'aarti') {
      nextAuthorId = matchedAuthor.id;
      changes.push(`લેખક "${matchedAuthor.label}" સેટ કર્યા છે`);
    }

    // Check word replacement: "X ની જગ્યાએ Y" or "replace X with Y"
    const guReplace = trimmedInstruction.match(/(.+?)\s*ની\s*જગ્યાએ\s*(.+?)(?:\s*(?:લખો|કરો|રાખો|મૂકો))?$/i);
    const enReplace = trimmedInstruction.match(/replace\s+(.+?)\s+with\s+(.+)$/i);
    const replaceMatch = guReplace || enReplace;
    if (replaceMatch) {
      const fromWord = replaceMatch[1].replace(/^(શબ્દ|word)\s+/i, '').trim();
      const toWord = replaceMatch[2].trim();
      if (fromWord && toWord) {
        if (nextLyrics.includes(fromWord)) {
          nextLyrics = nextLyrics.split(fromWord).join(toWord);
          changes.push(`"${fromWord}" ની જગ્યાએ "${toWord}" બદલ્યું છે`);
        }
        if (nextTitle.includes(fromWord)) {
          nextTitle = nextTitle.split(fromWord).join(toWord);
          changes.push(`શીર્ષકમાં "${fromWord}" બદલ્યું છે`);
        }
      }
    }

    // Check title change: "શીર્ષક ... રાખો" / "નામ ... કરો" / "title ..."
    const titleMatch = trimmedInstruction.match(/(?:શીર્ષક|નામ|title)\s*[:：]?\s*(.+?)(?:\s*(?:કરો|રાખો|લખો))?$/i);
    if (titleMatch && !replaceMatch) {
      const newT = titleMatch[1].trim();
      if (newT.length > 1) {
        nextTitle = newT;
        changes.push(`શીર્ષક "${newT}" રાખ્યું છે`);
      }
    }

    // Check append line: "ઉમેરો ..." / "add ..."
    const appendMatch = trimmedInstruction.match(/(?:ઉમેરો|લખો|add)\s*[:：]?\s*(.+)$/i);
    if (appendMatch && !replaceMatch && !titleMatch) {
      const extraLine = appendMatch[1].trim();
      if (extraLine) {
        nextLyrics = nextLyrics ? `${nextLyrics}\n${extraLine}` : extraLine;
        changes.push('નવી લાઈન ઉમેરી છે');
      }
    }

    // If nothing specific matched and it wasn't just a publish/save/author command, append the spoken line safely
    if (changes.length === 0) {
      nextLyrics = nextLyrics ? `${nextLyrics}\n${trimmedInstruction}` : trimmedInstruction;
      changes.push('તમારું લખાણ ઉમેરી દીધું છે');
    }

    summary = changes.join(' અને ') + '.';
  }

  let updated: any;
  if (kind === 'bhajan') {
    updated = await db.bhajan.update({
      where: { id },
      data: {
        title: nextTitle,
        lyrics: nextLyrics,
        authorId: nextAuthorId,
        status: nextStatus,
      },
      include: { author: true },
    });
  } else if (kind === 'dhun') {
    updated = await db.dhun.update({
      where: { id },
      data: {
        title: nextTitle,
        lyrics: nextLyrics,
        authorId: nextAuthorId,
        status: nextStatus,
      },
      include: { author: true },
    });
  } else {
    updated = await db.aarti.update({
      where: { id },
      data: {
        title: nextTitle,
        lyrics: nextLyrics,
        status: nextStatus,
      },
    });
  }

  revalidateAllContent();
  return { updated, summary };
}

export function revalidateAllContent() {
  try {
    revalidatePath('/', 'layout');
    revalidatePath('/bhajans');
    revalidatePath('/dhuns');
    revalidatePath('/aarti');
    revalidatePath('/authors');
  } catch {
    // Ignore revalidate errors outside request lifecycle
  }
}
