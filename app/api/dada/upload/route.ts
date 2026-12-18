import { NextResponse } from 'next/server';
import { writeFile, mkdir } from 'fs/promises';
import path from 'path';
import { verifyDadaOrAdminRequest } from '@/lib/auth';

export async function POST(request: Request) {
  try {
    const allowed = await verifyDadaOrAdminRequest(request);
    if (!allowed) {
      return NextResponse.json({ error: 'કૃપા કરીને દાદા પિન દાખલ કરો' }, { status: 401 });
    }

    const formData = await request.formData();
    const file = formData.get('file') as File | null;

    if (!file) {
      return NextResponse.json({ error: 'કોઈ ફાઈલ મળી નથી' }, { status: 400 });
    }

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);
    const mimeType = file.type || 'application/octet-stream';
    const base64 = buffer.toString('base64');
    const dataUrl = `data:${mimeType};base64,${base64}`;

    let publicUrl = dataUrl;

    try {
      const uploadDir = path.join(process.cwd(), 'public', 'uploads');
      await mkdir(uploadDir, { recursive: true });

      const fallbackExt = mimeType.startsWith('audio/')
        ? '.webm'
        : mimeType.startsWith('image/')
        ? '.jpg'
        : '.bin';
      const ext = path.extname(file.name) || fallbackExt;
      const cleanBaseName = path.basename(file.name || 'dada_upload', ext).replace(/[^a-zA-Z0-9_-]/g, '_');
      const fileName = `dada_${cleanBaseName}_${Date.now()}${ext}`;
      const filePath = path.join(uploadDir, fileName);

      await writeFile(filePath, buffer);
      publicUrl = `/uploads/${fileName}`;
    } catch (fsError) {
      console.warn('Filesystem write unavailable, using Data URL fallback:', fsError);
    }

    return NextResponse.json({
      success: true,
      url: publicUrl,
      mimeType,
      fileName: file.name,
    });
  } catch (error: any) {
    console.error('Dada upload error:', error);
    return NextResponse.json({ error: error?.message || 'Upload failed' }, { status: 500 });
  }
}
