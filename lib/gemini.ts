/**
 * Optional Gemini API helper (uses native fetch, no extra SDK required).
 * Reads GEMINI_API_KEY from environment or SiteSetting (`geminiApiKey`).
 */

import { db } from '@/lib/db';

const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

export async function getGeminiApiKey(): Promise<string | null> {
  if (process.env.GEMINI_API_KEY?.trim()) {
    return process.env.GEMINI_API_KEY.trim();
  }
  try {
    const setting = await db.siteSetting.findUnique({ where: { key: 'geminiApiKey' } });
    return setting?.value?.trim() || null;
  } catch {
    return null;
  }
}

interface GeminiPart {
  text?: string;
  inline_data?: {
    mime_type: string;
    data: string;
  };
}

export async function callGeminiJson<T>(parts: GeminiPart[]): Promise<T | null> {
  const apiKey = await getGeminiApiKey();
  if (!apiKey) return null;

  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.2,
        },
      }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      console.warn('Gemini API returned non-OK:', response.status, errText.slice(0, 300));
      return null;
    }

    const payload = await response.json();
    const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) return null;

    const cleaned = rawText
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    return JSON.parse(cleaned) as T;
  } catch (error) {
    console.warn('Gemini JSON helper error:', error);
    return null;
  }
}
