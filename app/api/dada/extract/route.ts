import { NextResponse } from 'next/server';
import { writeFile, mkdir } from 'fs/promises';
import path from 'path';
import { verifyDadaOrAdminRequest } from '@/lib/auth';
import {
  DadaContentKind,
  extractFromMediaWithGemini,
  parseBhajanInput,
} from '@/lib/dada-service';
import { getGeminiApiKey } from '@/lib/gemini';

export async function POST(request: Request) {
  try {
    const allowed = await verifyDadaOrAdminRequest(request);
    if (!allowed) {
      return NextResponse.json({ error: 'કૃપા કરીને દાદા પિન દાખલ કરો' }, { status: 401 });
    }

    const contentType = request.headers.get('content-type') || '';

    if (contentType.includes('application/json')) {
      const body = await request.json();
      const rawText = String(body.rawText || '');
      const defaultKind = (body.kind as DadaContentKind) || 'bhajan';
      const parsed = await parseBhajanInput(rawText, { defaultKind });
      return NextResponse.json({
        success: true,
        parsed,
        usedAi: Boolean(await getGeminiApiKey()),
      });
    }

    const formData = await request.formData();
    const file = formData.get('file') as File | null;
    const hintText = String(formData.get('hintText') || '');
    const defaultKind = (String(formData.get('kind') || 'bhajan') as DadaContentKind);

    if (!file) {
      return NextResponse.json({ error: 'ફોટો કે ઓડિયો ફાઈલ જરૂરી છે' }, { status: 400 });
    }

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);
    const mimeType = file.type || 'image/jpeg';
    const base64 = buffer.toString('base64');
    const isAudio = mimeType.startsWith('audio/');
    let publicUrl = `data:${mimeType};base64,${base64}`;

    try {
      const uploadDir = path.join(process.cwd(), 'public', 'uploads');
      await mkdir(uploadDir, { recursive: true });
      const ext = path.extname(file.name) || (isAudio ? '.webm' : '.jpg');
      const fileName = `dada_${isAudio ? 'audio' : 'photo'}_${Date.now()}${ext}`;
      await writeFile(path.join(uploadDir, fileName), buffer);
      publicUrl = `/uploads/${fileName}`;
    } catch (err) {
      console.warn('Upload disk fallback to dataUrl:', err);
    }

    const aiExtracted = await extractFromMediaWithGemini({
      base64Data: base64,
      mimeType,
      mediaKind: isAudio ? 'audio' : 'image',
      hintText,
    });

    if (aiExtracted) {
      return NextResponse.json({
        success: true,
        url: publicUrl,
        mediaKind: isAudio ? 'audio' : 'image',
        parsed: aiExtracted,
        usedAi: true,
      });
    }

    const fallbackParsed = hintText
      ? await parseBhajanInput(hintText, { defaultKind })
      : {
          kind: defaultKind,
          title: isAudio
            ? `દાદાના સ્વરમાં ${defaultKind === 'dhun' ? 'ધૂન' : 'ભજન'}`
            : 'ચોપડીનું ભજન (ફોટો)',
          lyrics: '',
          status: 'DRAFT' as const,
          explicitCommand: null,
        };

    return NextResponse.json({
      success: true,
      url: publicUrl,
      mediaKind: isAudio ? 'audio' : 'image',
      parsed: fallbackParsed,
      usedAi: false,
      note: isAudio
        ? 'ઓડિયો અપલોડ થઈ ગયો છે. તમે બોલીને કે લખીને શીર્ષક ઉમેરી શકો છો.'
        : 'ફોટો અપલોડ થઈ ગયો છે. ઓટો-રીડ (OCR) માટે એડમિન સેટિંગ્સમાં Gemini API Key ઉમેરો અથવા બોલીને શબ્દો લખો.',
    });
  } catch (error: any) {
    console.error('Dada extract error:', error);
    return NextResponse.json({ error: error?.message || 'Extract failed' }, { status: 500 });
  }
}
