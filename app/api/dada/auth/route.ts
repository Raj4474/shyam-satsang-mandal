import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { db } from '@/lib/db';
import {
  DADA_TOKEN_VALUE,
  getDadaPin,
  getOrCreateDadaMagicToken,
  verifyAdminRequest,
  verifyDadaOrAdminRequest,
} from '@/lib/auth';

export async function GET(request: Request) {
  const authenticated = await verifyDadaOrAdminRequest(request);
  const isAdmin = await verifyAdminRequest(request);
  let magicToken: string | undefined;

  if (isAdmin) {
    magicToken = await getOrCreateDadaMagicToken();
  }

  return NextResponse.json({
    authenticated,
    isAdmin,
    ...(magicToken ? { magicToken } : {}),
  });
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const { pin, magicKey } = body as { pin?: string; magicKey?: string };

    let valid = false;

    if (magicKey && typeof magicKey === 'string') {
      const savedToken = await db.siteSetting.findUnique({ where: { key: 'dadaMagicToken' } });
      if (savedToken?.value && magicKey.trim() === savedToken.value) {
        valid = true;
      }
    }

    if (!valid && pin && typeof pin === 'string') {
      const expectedPin = await getDadaPin();
      if (pin.trim() === expectedPin) {
        valid = true;
      }
    }

    if (!valid) {
      return NextResponse.json(
        { error: 'ખોટો પિન નંબર (Invalid Dada PIN)' },
        { status: 401 }
      );
    }

    const cookieStore = await cookies();
    cookieStore.set('dada_token', DADA_TOKEN_VALUE, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 60 * 60 * 24 * 30, // 30 days on Grandpa's phone
      path: '/',
    });

    return NextResponse.json({
      success: true,
      message: 'જય શ્રી કૃષ્ણ દાદા! સ્વાગત છે.',
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message || 'Login error' }, { status: 500 });
  }
}

export async function DELETE() {
  const cookieStore = await cookies();
  cookieStore.delete('dada_token');
  return NextResponse.json({ success: true });
}
