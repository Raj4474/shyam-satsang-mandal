import { cookies } from 'next/headers';
import { db } from '@/lib/db';

const ADMIN_SECRET = process.env.ADMIN_PASSWORD || 'Shyam@2005';
const TOKEN_VALUE = 'admin-authenticated-shyam-satsang';
const DADA_TOKEN_VALUE = 'dada-authenticated-shyam-satsang';
const DEFAULT_DADA_PIN = process.env.DADA_PIN || '1008';

export async function verifyAdminRequest(request: Request): Promise<boolean> {
  try {
    // 1. Check custom header
    const authHeader = request.headers.get('x-admin-key');
    if (authHeader && authHeader === ADMIN_SECRET) {
      return true;
    }

    // 2. Check HTTP cookie
    const cookieStore = await cookies();
    const token = cookieStore.get('admin_token')?.value;
    if (token === TOKEN_VALUE) {
      return true;
    }

    return false;
  } catch (error) {
    console.error('Error verifying admin request:', error);
    return false;
  }
}

export async function verifyDadaOrAdminRequest(request: Request): Promise<boolean> {
  try {
    if (await verifyAdminRequest(request)) {
      return true;
    }

    const cookieStore = await cookies();
    const dadaToken = cookieStore.get('dada_token')?.value;
    if (dadaToken === DADA_TOKEN_VALUE) {
      return true;
    }

    const magicHeader = request.headers.get('x-dada-key');
    if (magicHeader) {
      const magicSetting = await db.siteSetting.findUnique({ where: { key: 'dadaMagicToken' } });
      if (magicSetting?.value && magicHeader === magicSetting.value) {
        return true;
      }
    }

    return false;
  } catch (error) {
    console.error('Error verifying Dada request:', error);
    return false;
  }
}

export async function getDadaPin(): Promise<string> {
  try {
    const setting = await db.siteSetting.findUnique({ where: { key: 'dadaPin' } });
    return setting?.value?.trim() || DEFAULT_DADA_PIN;
  } catch {
    return DEFAULT_DADA_PIN;
  }
}

export async function getOrCreateDadaMagicToken(): Promise<string> {
  try {
    const existing = await db.siteSetting.findUnique({ where: { key: 'dadaMagicToken' } });
    if (existing?.value) return existing.value;

    const generated = `dada-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
    await db.siteSetting.upsert({
      where: { key: 'dadaMagicToken' },
      update: { value: generated },
      create: { key: 'dadaMagicToken', value: generated },
    });
    return generated;
  } catch {
    return 'shyam-dada-1008';
  }
}

export { ADMIN_SECRET, TOKEN_VALUE, DADA_TOKEN_VALUE, DEFAULT_DADA_PIN };
