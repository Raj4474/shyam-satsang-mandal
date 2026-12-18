import { NextResponse } from 'next/server';
import { verifyDadaOrAdminRequest } from '@/lib/auth';
import { applyVoiceCorrection, DadaContentKind } from '@/lib/dada-service';

export async function POST(request: Request) {
  try {
    const allowed = await verifyDadaOrAdminRequest(request);
    if (!allowed) {
      return NextResponse.json({ error: 'કૃપા કરીને દાદા પિન દાખલ કરો' }, { status: 401 });
    }

    const body = await request.json();
    const { kind, id, instruction } = body as {
      kind: DadaContentKind;
      id: string;
      instruction: string;
    };

    if (!kind || !id || !instruction) {
      return NextResponse.json(
        { error: 'રચના અને સુધારાની સૂચના જરૂરી છે' },
        { status: 400 }
      );
    }

    const result = await applyVoiceCorrection({ kind, id, instruction });

    return NextResponse.json({
      success: true,
      updated: result.updated,
      summary: result.summary,
    });
  } catch (error: any) {
    console.error('Voice edit error:', error);
    return NextResponse.json(
      { error: error?.message || 'સુધારો કરવામાં ભૂલ આવી' },
      { status: 500 }
    );
  }
}
