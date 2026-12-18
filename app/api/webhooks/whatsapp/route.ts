import { NextResponse } from 'next/server';
import { writeFile, mkdir } from 'fs/promises';
import path from 'path';
import { db } from '@/lib/db';
import { verifyDadaOrAdminRequest } from '@/lib/auth';
import {
  DadaContentKind,
  DadaSaveStatus,
  detectVoiceOrTextCommand,
  extractFromMediaWithGemini,
  parseBhajanInput,
  revalidateAllContent,
  saveDadaEntry,
} from '@/lib/dada-service';

interface WhatsAppSettings {
  verifyToken: string;
  accessToken: string;
  phoneNumberId: string;
  allowedNumbers: string[];
  defaultStatus: DadaSaveStatus;
}

async function getWhatsAppSettings(): Promise<WhatsAppSettings> {
  const keys = [
    'whatsappVerifyToken',
    'whatsappAccessToken',
    'whatsappPhoneNumberId',
    'whatsappAllowedNumbers',
    'whatsappDefaultStatus',
  ];
  const rows = await db.siteSetting.findMany({ where: { key: { in: keys } } });
  const map: Record<string, string> = {};
  rows.forEach((r) => (map[r.key] = r.value));

  const rawAllowed = (process.env.WHATSAPP_ALLOWED_NUMBERS || map.whatsappAllowedNumbers || '').trim();
  const allowedNumbers = rawAllowed
    ? rawAllowed
        .split(',')
        .map((n) => n.replace(/\D/g, ''))
        .filter(Boolean)
    : [];

  return {
    verifyToken: process.env.WHATSAPP_VERIFY_TOKEN || map.whatsappVerifyToken || 'shyam-satsang-whatsapp',
    accessToken: process.env.WHATSAPP_ACCESS_TOKEN || map.whatsappAccessToken || '',
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || map.whatsappPhoneNumberId || '',
    allowedNumbers,
    defaultStatus: map.whatsappDefaultStatus === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT',
  };
}

function isSenderAllowed(from: string, allowedNumbers: string[]): boolean {
  if (allowedNumbers.length === 0) return true;
  const digits = from.replace(/\D/g, '');
  return allowedNumbers.some((allowed) => digits.endsWith(allowed) || allowed.endsWith(digits));
}

async function appendWhatsAppLog(entry: {
  from: string;
  title: string;
  kind: string;
  status: string;
  summary: string;
}) {
  try {
    const existing = await db.siteSetting.findUnique({ where: { key: 'whatsappRecentLogs' } });
    const list = existing?.value ? JSON.parse(existing.value) : [];
    const next = [{ ...entry, at: new Date().toISOString() }, ...(Array.isArray(list) ? list : [])].slice(0, 12);
    await db.siteSetting.upsert({
      where: { key: 'whatsappRecentLogs' },
      update: { value: JSON.stringify(next) },
      create: { key: 'whatsappRecentLogs', value: JSON.stringify(next) },
    });
  } catch {
    // Non-fatal
  }
}

async function saveDownloadedMedia(buffer: Buffer, mimeType: string, prefix: string): Promise<string> {
  const base64 = buffer.toString('base64');
  const dataUrl = `data:${mimeType};base64,${base64}`;
  try {
    const uploadDir = path.join(process.cwd(), 'public', 'uploads');
    await mkdir(uploadDir, { recursive: true });
    const ext = mimeType.includes('ogg')
      ? '.ogg'
      : mimeType.includes('mpeg') || mimeType.includes('mp3')
      ? '.mp3'
      : mimeType.includes('audio')
      ? '.m4a'
      : mimeType.includes('png')
      ? '.png'
      : '.jpg';
    const fileName = `${prefix}_${Date.now()}${ext}`;
    await writeFile(path.join(uploadDir, fileName), buffer);
    return `/uploads/${fileName}`;
  } catch {
    return dataUrl;
  }
}

async function fetchMetaMedia(mediaId: string, accessToken: string): Promise<{ buffer: Buffer; mimeType: string } | null> {
  if (!accessToken) return null;
  try {
    const metaRes = await fetch(`https://graph.facebook.com/v20.0/${mediaId}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!metaRes.ok) return null;
    const metaJson = await metaRes.json();
    if (!metaJson.url) return null;

    const fileRes = await fetch(metaJson.url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!fileRes.ok) return null;
    const arrayBuffer = await fileRes.arrayBuffer();
    return {
      buffer: Buffer.from(arrayBuffer),
      mimeType: metaJson.mime_type || fileRes.headers.get('content-type') || 'application/octet-stream',
    };
  } catch (err) {
    console.warn('Meta media download error:', err);
    return null;
  }
}

async function sendMetaWhatsAppReply(to: string, message: string, cfg: WhatsAppSettings) {
  if (!cfg.accessToken || !cfg.phoneNumberId || !to) return;
  try {
    await fetch(`https://graph.facebook.com/v20.0/${cfg.phoneNumberId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to,
        type: 'text',
        text: { body: message },
      }),
    });
  } catch (err) {
    console.warn('Meta reply send error:', err);
  }
}

async function handleIncomingWhatsAppMessage(params: {
  from: string;
  text: string;
  mediaBuffer?: Buffer | null;
  mediaMimeType?: string;
  cfg: WhatsAppSettings;
}): Promise<{ replyText: string; createdOrUpdated?: any }> {
  const { from, text, mediaBuffer, mediaMimeType, cfg } = params;

  if (!isSenderAllowed(from, cfg.allowedNumbers)) {
    return {
      replyText: 'માફ કરશો, આ નંબરને ભજન ઉમેરવાની પરવાનગી નથી.',
    };
  }

  const trimmed = text.trim();
  const cmdOnly = detectVoiceOrTextCommand(trimmed);

  // Short command like "publish" / "પ્રકાશિત કરો" / "save" updates the latest WhatsApp entry!
  if (!mediaBuffer && cmdOnly.command && cmdOnly.cleanedText.length < 3) {
    const lastSetting = await db.siteSetting.findUnique({ where: { key: 'whatsappLastEntry' } });
    if (lastSetting?.value) {
      try {
        const last = JSON.parse(lastSetting.value) as { kind: DadaContentKind; id: string; title: string };
        if (last.kind === 'bhajan') {
          await db.bhajan.update({ where: { id: last.id }, data: { status: cmdOnly.command } });
        } else if (last.kind === 'dhun') {
          await db.dhun.update({ where: { id: last.id }, data: { status: cmdOnly.command } });
        } else if (last.kind === 'aarti') {
          await db.aarti.update({ where: { id: last.id }, data: { status: cmdOnly.command } });
        }
        revalidateAllContent();

        const statusGu = cmdOnly.command === 'PUBLISHED' ? 'વેબસાઈટ પર પ્રકાશિત' : 'ડ્રાફ્ટમાં સેવ';
        const reply = `જય શ્રી કૃષ્ણ દાદા! "${last.title}" હવે ${statusGu} થઈ ગયું છે.`;
        await appendWhatsAppLog({
          from,
          title: last.title,
          kind: last.kind,
          status: cmdOnly.command,
          summary: reply,
        });
        return { replyText: reply, createdOrUpdated: last };
      } catch {
        // Fall through if stale
      }
    }
  }

  let audioUrl: string | null = null;
  let coverImage: string | null = null;
  let parsed = await parseBhajanInput(trimmed, {
    defaultKind: 'bhajan',
    defaultStatus: cfg.defaultStatus,
  });

  if (mediaBuffer && mediaMimeType) {
    const isAudio = mediaMimeType.startsWith('audio/');
    const savedUrl = await saveDownloadedMedia(mediaBuffer, mediaMimeType, 'wa');
    if (isAudio) {
      audioUrl = savedUrl;
    } else if (mediaMimeType.startsWith('image/')) {
      coverImage = savedUrl;
    }

    const aiExtracted = await extractFromMediaWithGemini({
      base64Data: mediaBuffer.toString('base64'),
      mimeType: mediaMimeType,
      mediaKind: isAudio ? 'audio' : 'image',
      hintText: trimmed,
    });

    if (aiExtracted) {
      parsed = {
        ...aiExtracted,
        status: aiExtracted.explicitCommand || cmdOnly.command || cfg.defaultStatus,
      };
    } else if (!trimmed) {
      parsed = {
        kind: isAudio ? 'dhun' : 'bhajan',
        title: isAudio ? 'WhatsApp પરથી દાદાની ધૂન' : 'WhatsApp ચોપડીનું ભજન',
        lyrics: isAudio ? 'દાદાના સ્વરમાં રેકોર્ડિંગ' : 'ફોટો દ્વારા મોકલેલ ભજન',
        status: cfg.defaultStatus,
      };
    }
  }

  const saved = await saveDadaEntry({
    kind: parsed.kind,
    title: parsed.title,
    lyrics: parsed.lyrics,
    authorName: parsed.authorName,
    category: parsed.category,
    tek: parsed.tek,
    audioUrl,
    coverImage,
    status: parsed.status,
    description: 'WhatsApp દ્વારા દાદાએ મોકલેલ',
  });

  await db.siteSetting.upsert({
    where: { key: 'whatsappLastEntry' },
    update: {
      value: JSON.stringify({
        kind: saved.kind,
        id: saved.record.id,
        title: saved.record.title,
      }),
    },
    create: {
      key: 'whatsappLastEntry',
      value: JSON.stringify({
        kind: saved.kind,
        id: saved.record.id,
        title: saved.record.title,
      }),
    },
  });

  const actionLabel = saved.record.status === 'PUBLISHED' ? 'વેબસાઈટ પર પ્રકાશિત' : 'ડ્રાફ્ટમાં સેવ';
  const replyText =
    `જય શ્રી કૃષ્ણ દાદા! તમારું ${saved.kind === 'dhun' ? 'ધૂન' : saved.kind === 'aarti' ? 'આરતી' : 'ભજન'} ` +
    `"${saved.record.title}" ${actionLabel} થઈ ગયું છે.` +
    (saved.record.status === 'DRAFT' ? ' (પ્રકાશિત કરવા "publish" અથવા "પ્રકાશિત કરો" લખીને મોકલો)' : '');

  await appendWhatsAppLog({
    from,
    title: saved.record.title,
    kind: saved.kind,
    status: saved.record.status,
    summary: replyText,
  });

  return { replyText, createdOrUpdated: saved.record };
}

// Meta Cloud API Webhook Verification
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const mode = searchParams.get('hub.mode');
  const token = searchParams.get('hub.verify_token');
  const challenge = searchParams.get('hub.challenge');

  const cfg = await getWhatsAppSettings();

  if (mode === 'subscribe' && token === cfg.verifyToken && challenge) {
    return new NextResponse(challenge, { status: 200 });
  }

  return NextResponse.json({
    ok: true,
    service: 'Shyam Satsang Mandal WhatsApp Bot Webhook',
  });
}

// Incoming messages (Meta WhatsApp Cloud API, Twilio WhatsApp, or Admin Test Simulator)
export async function POST(request: Request) {
  try {
    const cfg = await getWhatsAppSettings();
    const contentType = request.headers.get('content-type') || '';

    // 1. Twilio WhatsApp Form URL-encoded Webhook
    if (contentType.includes('application/x-www-form-urlencoded')) {
      const formData = await request.formData();
      const from = String(formData.get('From') || 'whatsapp-twilio');
      const bodyText = String(formData.get('Body') || '');
      const mediaUrl = formData.get('MediaUrl0') ? String(formData.get('MediaUrl0')) : null;
      const mediaType = formData.get('MediaContentType0') ? String(formData.get('MediaContentType0')) : undefined;

      let mediaBuffer: Buffer | null = null;
      if (mediaUrl) {
        try {
          const headers: Record<string, string> = {};
          if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) {
            const auth = Buffer.from(
              `${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_AUTH_TOKEN}`
            ).toString('base64');
            headers.Authorization = `Basic ${auth}`;
          }
          const mediaRes = await fetch(mediaUrl, { headers });
          if (mediaRes.ok) {
            mediaBuffer = Buffer.from(await mediaRes.arrayBuffer());
          }
        } catch (err) {
          console.warn('Twilio media download failed:', err);
        }
      }

      const result = await handleIncomingWhatsAppMessage({
        from,
        text: bodyText,
        mediaBuffer,
        mediaMimeType: mediaType,
        cfg,
      });

      const escapedReply = result.replyText
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      const twiml = `<?xml version="1.0" encoding="UTF-8"?><Response><Message>${escapedReply}</Message></Response>`;
      return new NextResponse(twiml, {
        status: 200,
        headers: { 'Content-Type': 'text/xml; charset=utf-8' },
      });
    }

    const json = await request.json();

    // 2. Admin/Dada Test Simulator Mode
    if (json?.simulate === true) {
      const allowed = await verifyDadaOrAdminRequest(request);
      if (!allowed) {
        return NextResponse.json({ error: 'Unauthorized simulator request' }, { status: 401 });
      }
      const result = await handleIncomingWhatsAppMessage({
        from: String(json.from || 'Dada Simulator'),
        text: String(json.text || ''),
        cfg,
      });
      return NextResponse.json({ success: true, ...result });
    }

    // 3. Meta WhatsApp Cloud API JSON Payload
    const messages = json?.entry?.[0]?.changes?.[0]?.value?.messages;
    if (Array.isArray(messages) && messages.length > 0) {
      for (const msg of messages) {
        const from = String(msg.from || '');
        let text = '';
        let mediaBuffer: Buffer | null = null;
        let mediaMimeType: string | undefined;

        if (msg.type === 'text') {
          text = msg.text?.body || '';
        } else if (msg.type === 'audio' && msg.audio?.id) {
          const downloaded = await fetchMetaMedia(msg.audio.id, cfg.accessToken);
          if (downloaded) {
            mediaBuffer = downloaded.buffer;
            mediaMimeType = downloaded.mimeType || 'audio/ogg';
          }
        } else if (msg.type === 'image' && msg.image?.id) {
          text = msg.image?.caption || '';
          const downloaded = await fetchMetaMedia(msg.image.id, cfg.accessToken);
          if (downloaded) {
            mediaBuffer = downloaded.buffer;
            mediaMimeType = downloaded.mimeType || 'image/jpeg';
          }
        } else if (msg.type === 'document' && msg.document?.caption) {
          text = msg.document.caption;
        }

        if (text || mediaBuffer) {
          const result = await handleIncomingWhatsAppMessage({
            from,
            text,
            mediaBuffer,
            mediaMimeType,
            cfg,
          });
          await sendMetaWhatsAppReply(from, result.replyText, cfg);
        }
      }
    }

    return NextResponse.json({ status: 'ok' });
  } catch (error: any) {
    console.error('WhatsApp webhook error:', error);
    return NextResponse.json({ error: error.message || 'Webhook failed' }, { status: 500 });
  }
}
