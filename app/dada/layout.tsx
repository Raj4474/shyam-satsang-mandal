import type { Metadata } from 'next';
import React from 'react';

export const metadata: Metadata = {
  title: 'દાદા સ્ટુડિયો | શ્યામ સત્સંગ મંડળ',
  description: 'દાદા માટે બોલીને, રેકોર્ડ કરીને કે ફોટો પાડીને ભજન અને ધૂન ઉમેરવાની સરળ જગ્યા.',
  manifest: '/dada-manifest.json',
};

export default function DadaLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-sand-50 text-ink-900 font-gujarati">
      {children}
    </div>
  );
}
