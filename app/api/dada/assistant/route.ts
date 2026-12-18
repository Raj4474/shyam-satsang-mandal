import { NextResponse } from 'next/server';
import { verifyDadaOrAdminRequest } from '@/lib/auth';
import {
  AssistantActiveItem,
  AssistantHistoryMessage,
  runDadaAssistantTurn,
} from '@/lib/dada-assistant';

export async function POST(request: Request) {
  try {
    const allowed = await verifyDadaOrAdminRequest(request);
    if (!allowed) {
      return NextResponse.json({ error: 'કૃપા કરીને દાદા પિન દાખલ કરો' }, { status: 401 });
    }

    const body = await request.json();
    const { message, history, activeItem } = body as {
      message?: string;
      history?: AssistantHistoryMessage[];
      activeItem?: AssistantActiveItem | null;
    };

    const result = await runDadaAssistantTurn({
      message: String(message || ''),
      history: Array.isArray(history) ? history : [],
      activeItem: activeItem || null,
    });

    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    console.error('Dada assistant API error:', error);
    return NextResponse.json(
      { error: error?.message || 'સહાયક સાથે જોડાણમાં ભૂલ આવી' },
      { status: 500 }
    );
  }
}
