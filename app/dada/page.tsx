'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Mic,
  MicOff,
  Camera,
  Radio,
  Square,
  Volume2,
  VolumeX,
  CheckCircle2,
  Sparkles,
  Music,
  Flame,
  Save,
  Send,
  BookOpen,
  Delete,
  Loader2,
  Home,
  Edit3,
  LogOut,
  Wand2,
  Bot,
  MessageCircleHeart,
} from 'lucide-react';

type ContentKind = 'bhajan' | 'dhun' | 'aarti';
type SaveStatus = 'DRAFT' | 'PUBLISHED';
type DadaTab = 'assistant' | 'speak' | 'record' | 'photo' | 'list';

interface AssistantChatItem {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  items?: Array<{
    id: string;
    kind: ContentKind;
    title: string;
    lyrics: string;
    status: string;
    authorName?: string;
    audioUrl?: string | null;
  }>;
}

interface AuthorItem {
  id: string;
  name: string;
  gujaratiName: string;
}

interface DadaEntry {
  id: string;
  kind: ContentKind;
  title: string;
  slug: string;
  lyrics: string;
  audioUrl?: string | null;
  coverImage?: string | null;
  status: string;
  authorId?: string | null;
  authorName?: string;
  createdAt: string;
}

const PUBLISH_TAIL_RE =
  /(?:^|[\s,।.])(પ્રકાશિત\s*કરો|પબ્લિશ\s*કરો|પબ્લિશ|પ્રકાશિત|લાઈવ\s*કરો|મૂકી\s*દો|publish\s*now|publish\s*it|publish|go\s*live)\s*[.।!?]*$/i;
const SAVE_TAIL_RE =
  /(?:^|[\s,।.])(સેવ\s*કરો|સેવ|ડ્રાફ્ટ\s*કરો|ડ્રાફ્ટમાં\s*રાખો|ડ્રાફ્ટ|સાચવો|રાખી\s*મૂકો|save\s*draft|save\s*it|save|draft)\s*[.।!?]*$/i;

function extractVoiceCommand(text: string): {
  command: SaveStatus | null;
  cleaned: string;
} {
  const trimmed = text.trim();
  if (PUBLISH_TAIL_RE.test(trimmed)) {
    return {
      command: 'PUBLISHED',
      cleaned: trimmed.replace(PUBLISH_TAIL_RE, '').trim(),
    };
  }
  if (SAVE_TAIL_RE.test(trimmed)) {
    return {
      command: 'DRAFT',
      cleaned: trimmed.replace(SAVE_TAIL_RE, '').trim(),
    };
  }
  return { command: null, cleaned: trimmed };
}

function speakGujarati(text: string) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices();
    const guVoice = voices.find((v) => v.lang.toLowerCase().startsWith('gu'));
    const hiVoice = voices.find((v) => v.lang.toLowerCase().startsWith('hi'));
    if (guVoice) utterance.voice = guVoice;
    else if (hiVoice) utterance.voice = hiVoice;
    utterance.lang = guVoice?.lang || 'gu-IN';
    utterance.rate = 0.92;
    window.speechSynthesis.speak(utterance);
  } catch {
    // Ignore TTS failures on unsupported devices
  }
}

export default function DadaStudioPage() {
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [pin, setPin] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  const [activeTab, setActiveTab] = useState<DadaTab>('assistant');
  const [kind, setKind] = useState<ContentKind>('bhajan');
  const [title, setTitle] = useState('');
  const [lyrics, setLyrics] = useState('');
  const titleRef = useRef('');
  const lyricsRef = useRef('');
  const [authorId, setAuthorId] = useState('');
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [coverImage, setCoverImage] = useState<string | null>(null);

  const [authors, setAuthors] = useState<AuthorItem[]>([]);
  const [entries, setEntries] = useState<DadaEntry[]>([]);
  const [draftCount, setDraftCount] = useState(0);
  const [listFilter, setListFilter] = useState<'ALL' | 'DRAFT' | 'PUBLISHED'>('ALL');

  const [saving, setSaving] = useState(false);
  const [bannerMsg, setBannerMsg] = useState<{ type: 'success' | 'info' | 'error'; text: string } | null>(null);

  // Voice Dictation state
  const [isListening, setIsListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const recognitionRef = useRef<any>(null);
  const isListeningRef = useRef(false);

  // Audio Recorder state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [extractingMedia, setExtractingMedia] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Voice Edit & TTS state
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [voiceEditTarget, setVoiceEditTarget] = useState<DadaEntry | null>(null);
  const [voiceEditListening, setVoiceEditListening] = useState(false);
  const [voiceEditText, setVoiceEditText] = useState('');
  const [applyingVoiceEdit, setApplyingVoiceEdit] = useState(false);
  const editRecognitionRef = useRef<any>(null);

  // Personal AI Assistant state
  const [assistantMessages, setAssistantMessages] = useState<AssistantChatItem[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'જય શ્રી કૃષ્ણ દાદા! 🙏 હું "રમેશનો દાસ" છું — તમારો પર્સનલ સહાયક. તમે મને કોઈ ભજન સંભળાવવા, નવું ભજન સેવ કે પ્રકાશિત કરવા, અથવા ડ્રાફ્ટ બતાવવા કહી શકો છો.',
    },
  ]);
  const [assistantInput, setAssistantInput] = useState('');
  const [assistantLoading, setAssistantLoading] = useState(false);
  const [assistantListening, setAssistantListening] = useState(false);
  const [assistantAutoSpeak, setAssistantAutoSpeak] = useState(true);
  const [assistantActiveItem, setAssistantActiveItem] = useState<{
    kind: ContentKind;
    id: string;
    title: string;
  } | null>(null);
  const assistantRecRef = useRef<any>(null);

  useEffect(() => {
    titleRef.current = title;
  }, [title]);

  useEffect(() => {
    lyricsRef.current = lyrics;
  }, [lyrics]);

  // Load auth + magic key check
  useEffect(() => {
    const init = async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const magicKey = params.get('key');
        if (magicKey) {
          const loginRes = await fetch('/api/dada/auth', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ magicKey }),
          });
          if (loginRes.ok) {
            window.history.replaceState({}, '', '/dada');
            setAuthenticated(true);
            return;
          }
        }
        const res = await fetch('/api/dada/auth');
        const data = await res.json();
        setAuthenticated(Boolean(data.authenticated));
      } catch {
        setAuthenticated(false);
      }
    };
    init();
  }, []);

  const loadEntries = async () => {
    try {
      const res = await fetch('/api/dada/entries');
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.items)) setEntries(data.items);
      if (Array.isArray(data.authors)) setAuthors(data.authors);
      setDraftCount(data.draftCount || 0);
    } catch (err) {
      console.error('Failed loading Dada entries:', err);
    }
  };

  useEffect(() => {
    if (authenticated) {
      loadEntries();
    }
  }, [authenticated]);

  const showToast = (type: 'success' | 'info' | 'error', text: string, speakOut = false) => {
    setBannerMsg({ type, text });
    if (speakOut) speakGujarati(text);
    setTimeout(() => {
      setBannerMsg((prev) => (prev?.text === text ? null : prev));
    }, 6000);
  };

  // PIN keypad handlers
  const submitPin = async (enteredPin: string) => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const res = await fetch('/api/dada/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: enteredPin }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setAuthenticated(true);
        setPin('');
        speakGujarati('જય શ્રી કૃષ્ણ દાદા! સ્વાગત છે.');
      } else {
        setAuthError(data.error || 'ખોટો પિન નંબર');
        setPin('');
      }
    } catch {
      setAuthError('કનેક્શન ભૂલ આવી');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleDigit = (digit: string) => {
    if (authLoading || pin.length >= 4) return;
    const next = pin + digit;
    setPin(next);
    if (next.length === 4) {
      submitPin(next);
    }
  };

  const handleSaveOrPublish = async (
    targetStatus: SaveStatus,
    overrideTitle?: string,
    overrideLyrics?: string
  ) => {
    const finalLyrics = (overrideLyrics !== undefined ? overrideLyrics : lyrics).trim();
    const firstLineTitle = finalLyrics.split(/\r?\n/)[0]?.slice(0, 65) || '';
    const finalTitle =
      (overrideTitle !== undefined ? overrideTitle : title).trim() ||
      firstLineTitle ||
      (audioUrl ? `દાદાના સ્વરમાં ${kind === 'dhun' ? 'ધૂન' : 'ભજન'}` : '');

    if (!finalTitle && !finalLyrics && !audioUrl && !coverImage) {
      showToast('error', 'કૃપા કરીને પહેલા બોલો, લખો, રેકોર્ડ કરો અથવા ફોટો પાડો.', true);
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/dada/entries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind,
          title: finalTitle || 'દાદાની રચના',
          lyrics: finalLyrics || finalTitle,
          rawText: !overrideTitle && !title ? finalLyrics : undefined,
          authorId: authorId || null,
          audioUrl,
          coverImage,
          status: targetStatus,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        showToast('success', data.messageGu, true);
        setTitle('');
        setLyrics('');
        setAudioUrl(null);
        setCoverImage(null);
        setAuthorId('');
        await loadEntries();
        setActiveTab('list');
      } else {
        showToast('error', data.error || 'સેવ કરવામાં ભૂલ આવી', true);
      }
    } catch {
      showToast('error', 'સર્વર સાથે જોડાણ થઈ શક્યું નહીં', true);
    } finally {
      setSaving(false);
    }
  };

  // Live Gujarati Voice Dictation + Direct "Save" / "Publish" Voice Command
  const stopListening = () => {
    isListeningRef.current = false;
    setIsListening(false);
    setInterimText('');
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
    }
  };

  const startListening = () => {
    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      showToast(
        'error',
        'આ બ્રાઉઝરમાં બોલીને લખવાની સુવિધા નથી. કૃપા કરીને Chrome વાપરો અથવા અવાજ રેકોર્ડ કરો.',
        true
      );
      return;
    }

    const recognition = new SpeechRec();
    recognition.lang = 'gu-IN';
    recognition.continuous = true;
    recognition.interimResults = true;
    recognitionRef.current = recognition;
    isListeningRef.current = true;
    setIsListening(true);

    recognition.onresult = (event: any) => {
      let finalChunk = '';
      let interimChunk = '';

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          finalChunk += ' ' + transcript;
        } else {
          interimChunk += transcript;
        }
      }

      setInterimText(interimChunk);

      if (finalChunk.trim()) {
        const { command, cleaned } = extractVoiceCommand(finalChunk);
        const updatedLyrics = [lyricsRef.current.trim(), cleaned].filter(Boolean).join('\n');
        lyricsRef.current = updatedLyrics;
        setLyrics(updatedLyrics);

        let resolvedTitle = titleRef.current.trim();
        if (!resolvedTitle && updatedLyrics) {
          resolvedTitle = updatedLyrics.split(/\r?\n/)[0]?.slice(0, 65) || '';
          if (resolvedTitle) {
            titleRef.current = resolvedTitle;
            setTitle(resolvedTitle);
          }
        }

        if (command) {
          stopListening();
          handleSaveOrPublish(command, resolvedTitle, updatedLyrics);
        }
      }
    };

    recognition.onerror = (e: any) => {
      if (e.error === 'not-allowed') {
        showToast('error', 'માઈક્રોફોનની પરવાનગી આપો (Allow Microphone).', true);
      }
      stopListening();
    };

    recognition.onend = () => {
      if (isListeningRef.current) {
        try {
          recognition.start();
        } catch {
          stopListening();
        }
      }
    };

    try {
      recognition.start();
    } catch {
      stopListening();
    }
  };

  // Audio Recorder
  const startAudioRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (timerRef.current) clearInterval(timerRef.current);
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const file = new File([blob], `dada_voice_${Date.now()}.webm`, { type: blob.type });

        setExtractingMedia(true);
        try {
          const fd = new FormData();
          fd.append('file', file);
          fd.append('kind', kind);
          const res = await fetch('/api/dada/extract', { method: 'POST', body: fd });
          const data = await res.json();
          if (res.ok && data.url) {
            setAudioUrl(data.url);
            if (data.parsed?.title && !title.trim()) setTitle(data.parsed.title);
            if (data.parsed?.lyrics && !lyrics.trim()) setLyrics(data.parsed.lyrics);
            if (data.parsed?.explicitCommand) {
              await handleSaveOrPublish(
                data.parsed.explicitCommand,
                data.parsed.title,
                data.parsed.lyrics
              );
            } else {
              showToast('success', 'અવાજ રેકોર્ડ થઈ ગયો! હવે સેવ કે પ્રકાશિત કરો.', true);
            }
          } else {
            showToast('error', data.error || 'ઓડિયો અપલોડમાં ભૂલ આવી');
          }
        } catch {
          showToast('error', 'ઓડિયો અપલોડ થઈ શક્યો નહીં');
        } finally {
          setExtractingMedia(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setRecordingSeconds(0);
      timerRef.current = setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch {
      showToast('error', 'માઈક્રોફોન ચાલુ થઈ શક્યો નહીં. કૃપા કરીને પરવાનગી આપો.', true);
    }
  };

  const stopAudioRecording = () => {
    setIsRecording(false);
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  // Diary / Book Photo Capture & OCR
  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setExtractingMedia(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('kind', kind);
      const res = await fetch('/api/dada/extract', { method: 'POST', body: fd });
      const data = await res.json();
      if (res.ok && data.url) {
        setCoverImage(data.url);
        if (data.parsed?.title) setTitle(data.parsed.title);
        if (data.parsed?.lyrics) setLyrics(data.parsed.lyrics);
        showToast(
          data.usedAi ? 'success' : 'info',
          data.usedAi
            ? 'ફોટોમાંથી ભજન વાંચી લીધું છે! તપાસીને સેવ કે પ્રકાશિત કરો.'
            : data.note || 'ફોટો અપલોડ થઈ ગયો છે.',
          true
        );
      } else {
        showToast('error', data.error || 'ફોટો અપલોડમાં ભૂલ આવી');
      }
    } catch {
      showToast('error', 'ફોટો અપલોડ થઈ શક્યો નહીં');
    } finally {
      setExtractingMedia(false);
      e.target.value = '';
    }
  };

  // Listen / TTS Read-aloud for entries
  const handleToggleSpeakEntry = (entry: DadaEntry) => {
    if (speakingId === entry.id) {
      window.speechSynthesis?.cancel();
      setSpeakingId(null);
      return;
    }
    setSpeakingId(entry.id);
    speakGujarati(`${entry.title}. ${entry.lyrics || ''}`);
  };

  // Quick One-Tap Publish
  const handleQuickPublish = async (entry: DadaEntry) => {
    try {
      const res = await fetch('/api/dada/entries', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: entry.kind, id: entry.id, status: 'PUBLISHED' }),
      });
      const data = await res.json();
      if (res.ok) {
        showToast('success', data.messageGu || 'પ્રકાશિત થઈ ગયું!', true);
        loadEntries();
      }
    } catch {
      showToast('error', 'પ્રકાશિત કરવામાં ભૂલ આવી');
    }
  };

  // Voice Edit / Correction
  const startVoiceEditListening = () => {
    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      showToast('error', 'બોલીને સુધારવા માટે Chrome વાપરો અથવા નીચે લખો.');
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'gu-IN';
    rec.continuous = false;
    rec.interimResults = true;
    editRecognitionRef.current = rec;
    setVoiceEditListening(true);

    rec.onresult = (event: any) => {
      let text = '';
      for (let i = 0; i < event.results.length; i++) {
        text += event.results[i][0].transcript;
      }
      setVoiceEditText(text.trim());
    };
    rec.onend = () => setVoiceEditListening(false);
    rec.onerror = () => setVoiceEditListening(false);
    rec.start();
  };

  const submitVoiceEdit = async () => {
    if (!voiceEditTarget || !voiceEditText.trim()) return;
    setApplyingVoiceEdit(true);
    try {
      const res = await fetch('/api/dada/voice-edit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: voiceEditTarget.kind,
          id: voiceEditTarget.id,
          instruction: voiceEditText.trim(),
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        showToast('success', data.summary || 'સુધારો સેવ થઈ ગયો!', true);
        setVoiceEditTarget(null);
        setVoiceEditText('');
        loadEntries();
      } else {
        showToast('error', data.error || 'સુધારો થઈ શક્યો નહીં', true);
      }
    } catch {
      showToast('error', 'કનેક્શન ભૂલ આવી');
    } finally {
      setApplyingVoiceEdit(false);
    }
  };

  const handleLogout = async () => {
    await fetch('/api/dada/auth', { method: 'DELETE' });
    setAuthenticated(false);
  };

  // Personal AI Assistant handlers
  const sendToAssistant = async (textOverride?: string) => {
    const query = (textOverride !== undefined ? textOverride : assistantInput).trim();
    if (!query || assistantLoading) return;

    const userMsg: AssistantChatItem = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: query,
    };
    const nextHistory = [...assistantMessages, userMsg];
    setAssistantMessages(nextHistory);
    if (textOverride === undefined) setAssistantInput('');
    setAssistantLoading(true);

    try {
      const res = await fetch('/api/dada/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: query,
          history: nextHistory.slice(-6).map((m) => ({ role: m.role, text: m.text })),
          activeItem: assistantActiveItem,
        }),
      });
      const data = await res.json();
      const replyText = data.replyGu || data.error || 'જવાબ મળી શક્યો નહીં.';
      const botMsg: AssistantChatItem = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: replyText,
        items: Array.isArray(data.items) ? data.items : undefined,
      };
      setAssistantMessages((prev) => [...prev, botMsg]);
      if (data.activeItem !== undefined) setAssistantActiveItem(data.activeItem);
      if (data.refreshEntries) await loadEntries();
      if (assistantAutoSpeak) {
        speakGujarati(data.speakText || replyText);
      }
    } catch {
      const errText = 'માફ કરશો દાદા, સર્વર સાથે જોડાણ થઈ શક્યું નહીં.';
      setAssistantMessages((prev) => [
        ...prev,
        { id: `e-${Date.now()}`, role: 'assistant', text: errText },
      ]);
    } finally {
      setAssistantLoading(false);
    }
  };

  const startAssistantVoice = () => {
    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      showToast('error', 'બોલીને વાત કરવા Chrome વાપરો અથવા નીચે ટાઈપ કરો.');
      return;
    }
    if (assistantListening && assistantRecRef.current) {
      assistantRecRef.current.stop();
      return;
    }

    const rec = new SpeechRec();
    rec.lang = 'gu-IN';
    rec.continuous = false;
    rec.interimResults = true;
    assistantRecRef.current = rec;
    setAssistantListening(true);

    let captured = '';
    rec.onresult = (event: any) => {
      let txt = '';
      for (let i = 0; i < event.results.length; i++) {
        txt += event.results[i][0].transcript;
      }
      captured = txt.trim();
      setAssistantInput(captured);
    };
    rec.onend = () => {
      setAssistantListening(false);
      if (captured) {
        setAssistantInput('');
        sendToAssistant(captured);
      }
    };
    rec.onerror = () => setAssistantListening(false);
    rec.start();
  };

  // Loading state
  if (authenticated === null) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6 text-center space-y-4">
        <Loader2 className="w-12 h-12 text-saffron-600 animate-spin" />
        <p className="text-xl font-bold text-ink-800">દાદા સ્ટુડિયો ખૂલી રહ્યો છે...</p>
      </div>
    );
  }

  // 4-Digit Elder-Friendly PIN Lock Screen
  if (!authenticated) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-gradient-to-b from-sand-100 to-cream-50">
        <div className="w-full max-w-sm bg-white rounded-[2.5rem] p-6 sm:p-8 shadow-xl border-2 border-saffron-200 space-y-6 text-center">
          <div className="w-20 h-20 rounded-full mx-auto overflow-hidden border-4 border-saffron-500 shadow-md">
            <img src="/logo.jpg" alt="શ્યામ સત્સંગ" className="w-full h-full object-cover" />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold text-maroon-950">જય શ્રી કૃષ્ણ દાદા 🙏</h1>
            <p className="text-base text-ink-600 mt-1 font-semibold">
              તમારો ૪ અંકનો પિન દાખલ કરો
            </p>
          </div>

          {/* PIN Dots */}
          <div className="flex items-center justify-center gap-4 py-2">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className={`w-6 h-6 rounded-full border-2 transition-all ${
                  pin.length > idx
                    ? 'bg-saffron-600 border-saffron-600 scale-110'
                    : 'bg-sand-100 border-sand-300'
                }`}
              />
            ))}
          </div>

          {authError && (
            <p className="text-sm font-bold text-red-700 bg-red-50 py-2 px-3 rounded-xl border border-red-200">
              {authError}
            </p>
          )}

          {/* Big Tactile Keypad */}
          <div className="grid grid-cols-3 gap-3">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
              <button
                key={digit}
                type="button"
                disabled={authLoading}
                onClick={() => handleDigit(digit)}
                className="h-16 rounded-2xl bg-sand-100 hover:bg-saffron-100 active:scale-95 text-2xl font-extrabold text-ink-900 border border-sand-200 shadow-sm transition"
              >
                {digit}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setPin('')}
              className="h-16 rounded-2xl bg-sand-100 text-sm font-bold text-ink-600 border border-sand-200"
            >
              સાફ કરો
            </button>
            <button
              type="button"
              disabled={authLoading}
              onClick={() => handleDigit('0')}
              className="h-16 rounded-2xl bg-sand-100 hover:bg-saffron-100 active:scale-95 text-2xl font-extrabold text-ink-900 border border-sand-200 shadow-sm transition"
            >
              0
            </button>
            <button
              type="button"
              onClick={() => setPin((p) => p.slice(0, -1))}
              className="h-16 rounded-2xl bg-sand-100 flex items-center justify-center text-ink-700 border border-sand-200"
              aria-label="Backspace"
            >
              <Delete className="w-6 h-6" />
            </button>
          </div>

          <p className="text-xs text-ink-500">
            (પરિવાર માટે નોંધ: એડમિન સેટિંગ્સમાંથી પિન બદલી કે મેજિક લિંક કોપી કરી શકાય છે)
          </p>
        </div>
      </div>
    );
  }

  const filteredEntries = entries.filter((item) => {
    if (listFilter === 'DRAFT') return item.status !== 'PUBLISHED';
    if (listFilter === 'PUBLISHED') return item.status === 'PUBLISHED';
    return true;
  });

  return (
    <div className="max-w-xl mx-auto px-4 py-5 pb-28 space-y-5">
      {/* Top Bar */}
      <header className="bg-white rounded-3xl p-4 shadow-sm border border-saffron-200 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <img src="/logo.jpg" alt="Logo" className="w-12 h-12 rounded-full object-cover border-2 border-saffron-500" />
          <div>
            <h1 className="text-xl font-extrabold text-maroon-950">દાદા સ્ટુડિયો 🙏</h1>
            <p className="text-xs font-semibold text-ink-500">બોલો, રેકોર્ડ કરો અથવા ફોટો પાડો</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/"
            className="p-3 rounded-2xl bg-sand-100 text-ink-700 hover:bg-sand-200 transition"
            title="મુખ્ય વેબસાઈટ"
          >
            <Home className="w-5 h-5" />
          </Link>
          <button
            onClick={handleLogout}
            className="p-3 rounded-2xl bg-sand-100 text-ink-700 hover:bg-red-50 hover:text-red-700 transition"
            title="લૉગ આઉટ"
          >
            <LogOut className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Live Toast / Spoken Confirmation */}
      {bannerMsg && (
        <div
          className={`rounded-2xl p-4 text-base font-bold border-2 shadow-sm flex items-center gap-3 ${
            bannerMsg.type === 'success'
              ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
              : bannerMsg.type === 'error'
              ? 'bg-red-50 border-red-300 text-red-900'
              : 'bg-amber-50 border-amber-300 text-amber-900'
          }`}
        >
          <CheckCircle2 className="w-6 h-6 flex-shrink-0" />
          <span>{bannerMsg.text}</span>
        </div>
      )}

      {/* Big Personal AI Assistant Banner Button */}
      <button
        type="button"
        onClick={() => setActiveTab('assistant')}
        className={`w-full p-4 rounded-3xl border-2 text-left transition flex items-center justify-between gap-3 shadow-sm ${
          activeTab === 'assistant'
            ? 'bg-gradient-to-r from-indigo-700 to-purple-700 text-white border-indigo-800'
            : 'bg-gradient-to-r from-indigo-50 to-purple-50 text-indigo-950 border-indigo-200 hover:border-indigo-400'
        }`}
      >
        <div className="flex items-center gap-3">
          <div
            className={`w-12 h-12 rounded-2xl flex items-center justify-center flex-shrink-0 ${
              activeTab === 'assistant' ? 'bg-white/20 text-white' : 'bg-indigo-600 text-white'
            }`}
          >
            <Bot className="w-7 h-7" />
          </div>
          <div>
            <div className="text-lg font-extrabold">રમેશનો દાસ (દાદાનો AI સહાયક) 🙏</div>
            <div className={`text-xs font-semibold ${activeTab === 'assistant' ? 'text-white/85' : 'text-indigo-700'}`}>
              વાત કરીને ભજન શોધો, સાંભળો, સેવ કે પ્રકાશિત કરો
            </div>
          </div>
        </div>
        <MessageCircleHeart className="w-6 h-6 flex-shrink-0 opacity-80" />
      </button>

      {/* 4 Big Mode Tabs */}
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => setActiveTab('speak')}
          className={`p-4 rounded-3xl border-2 text-left transition flex items-center gap-3 shadow-sm ${
            activeTab === 'speak'
              ? 'bg-saffron-600 text-white border-saffron-700'
              : 'bg-white text-ink-900 border-sand-200'
          }`}
        >
          <Mic className="w-7 h-7 flex-shrink-0" />
          <div>
            <div className="text-base font-extrabold">બોલીને લખો</div>
            <div className={`text-xs ${activeTab === 'speak' ? 'text-white/85' : 'text-ink-500'}`}>
              Voice + સેવ/પબ્લિશ
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('record')}
          className={`p-4 rounded-3xl border-2 text-left transition flex items-center gap-3 shadow-sm ${
            activeTab === 'record'
              ? 'bg-maroon-800 text-white border-maroon-900'
              : 'bg-white text-ink-900 border-sand-200'
          }`}
        >
          <Radio className="w-7 h-7 flex-shrink-0" />
          <div>
            <div className="text-base font-extrabold">અવાજ રેકોર્ડ</div>
            <div className={`text-xs ${activeTab === 'record' ? 'text-white/85' : 'text-ink-500'}`}>
              ગાઈને ધૂન/ભજન
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('photo')}
          className={`p-4 rounded-3xl border-2 text-left transition flex items-center gap-3 shadow-sm ${
            activeTab === 'photo'
              ? 'bg-amber-600 text-white border-amber-700'
              : 'bg-white text-ink-900 border-sand-200'
          }`}
        >
          <Camera className="w-7 h-7 flex-shrink-0" />
          <div>
            <div className="text-base font-extrabold">ચોપડીનો ફોટો</div>
            <div className={`text-xs ${activeTab === 'photo' ? 'text-white/85' : 'text-ink-500'}`}>
              ફોટો પાડીને ઉમેરો
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('list')}
          className={`p-4 rounded-3xl border-2 text-left transition flex items-center gap-3 shadow-sm ${
            activeTab === 'list'
              ? 'bg-teal-700 text-white border-teal-800'
              : 'bg-white text-ink-900 border-sand-200'
          }`}
        >
          <BookOpen className="w-7 h-7 flex-shrink-0" />
          <div>
            <div className="text-base font-extrabold">મારા ભજનો</div>
            <div className={`text-xs ${activeTab === 'list' ? 'text-white/85' : 'text-ink-500'}`}>
              {draftCount > 0 ? `${draftCount} ડ્રાફ્ટ બાકી` : `${entries.length} રચના`}
            </div>
          </div>
        </button>
      </div>

      {/* TAB 0: PERSONAL AI ASSISTANT */}
      {activeTab === 'assistant' && (
        <div className="bg-white rounded-3xl p-4 sm:p-5 border-2 border-indigo-200 shadow-sm space-y-4">
          <div className="flex items-center justify-between border-b border-indigo-100 pb-3">
            <div className="flex items-center gap-2">
              <Bot className="w-6 h-6 text-indigo-600" />
              <h2 className="text-lg font-extrabold text-indigo-950">રમેશનો દાસ</h2>
            </div>
            <button
              type="button"
              onClick={() => {
                if (assistantAutoSpeak) window.speechSynthesis?.cancel();
                setAssistantAutoSpeak((v) => !v);
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border ${
                assistantAutoSpeak
                  ? 'bg-indigo-50 border-indigo-200 text-indigo-800'
                  : 'bg-sand-100 border-sand-200 text-ink-600'
              }`}
            >
              {assistantAutoSpeak ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              <span>{assistantAutoSpeak ? 'અવાજ ચાલુ' : 'અવાજ બંધ'}</span>
            </button>
          </div>

          {/* Quick Tap Suggestions */}
          <div className="flex flex-wrap gap-2">
            {[
              'આજના ડ્રાફ્ટ બતાવો',
              'કુલ કેટલા ભજન છે?',
              'શામજીબાપાનું ભજન સંભળાવો',
              'છેલ્લું ભજન પ્રકાશિત કરો',
            ].map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => sendToAssistant(chip)}
                className="px-3 py-2 rounded-2xl bg-indigo-50 hover:bg-indigo-100 text-indigo-900 text-xs sm:text-sm font-bold border border-indigo-200 transition"
              >
                {chip}
              </button>
            ))}
          </div>

          {/* Conversation Bubbles */}
          <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
            {assistantMessages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[90%] rounded-2xl px-4 py-3 text-base leading-relaxed font-semibold ${
                    msg.role === 'user'
                      ? 'bg-saffron-600 text-white rounded-br-sm'
                      : 'bg-indigo-50 text-ink-900 border border-indigo-100 rounded-bl-sm'
                  }`}
                >
                  {msg.text}
                </div>

                {msg.items && msg.items.length > 0 && (
                  <div className="w-full space-y-2 mt-2">
                    {msg.items.map((item) => (
                      <div
                        key={`${item.kind}-${item.id}`}
                        className="p-3.5 rounded-2xl bg-sand-50 border border-sand-200 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-white border border-sand-200 mr-2">
                              {item.kind === 'dhun' ? 'ધૂન' : item.kind === 'aarti' ? 'આરતી' : 'ભજન'}
                            </span>
                            <span
                              className={`text-[11px] font-extrabold px-2 py-0.5 rounded-full ${
                                item.status === 'PUBLISHED'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-amber-100 text-amber-900'
                              }`}
                            >
                              {item.status === 'PUBLISHED' ? 'પ્રકાશિત' : 'ડ્રાફ્ટ'}
                            </span>
                            <h4 className="font-extrabold text-base text-maroon-950 mt-1">
                              {item.title}
                            </h4>
                          </div>
                        </div>

                        {item.audioUrl && (
                          <audio controls src={item.audioUrl} className="w-full" />
                        )}

                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => speakGujarati(`${item.title}. ${item.lyrics}`)}
                            className="px-3 py-2 rounded-xl bg-white border border-sand-300 text-ink-900 text-xs font-bold flex items-center gap-1.5"
                          >
                            <Volume2 className="w-4 h-4 text-indigo-600" />
                            <span>પૂરું સાંભળો</span>
                          </button>

                          {item.status !== 'PUBLISHED' && (
                            <button
                              type="button"
                              onClick={() => {
                                setAssistantActiveItem({
                                  kind: item.kind,
                                  id: item.id,
                                  title: item.title,
                                });
                                sendToAssistant('આને પ્રકાશિત કરો');
                              }}
                              className="px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5"
                            >
                              <Send className="w-4 h-4" />
                              <span>પ્રકાશિત કરો</span>
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}

            {assistantLoading && (
              <div className="flex items-center gap-2 text-indigo-700 text-sm font-bold py-2">
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>રમેશનો દાસ વિચારી રહ્યો છે...</span>
              </div>
            )}
          </div>

          {/* Voice + Text Input Bar */}
          <div className="space-y-2.5 pt-2 border-t border-indigo-100">
            <button
              type="button"
              disabled={assistantLoading}
              onClick={startAssistantVoice}
              className={`w-full py-4 rounded-2xl font-extrabold text-lg flex items-center justify-center gap-2 shadow-sm transition ${
                assistantListening
                  ? 'bg-red-600 text-white animate-pulse'
                  : 'bg-indigo-600 hover:bg-indigo-700 text-white'
              }`}
            >
              {assistantListening ? <MicOff className="w-6 h-6" /> : <Mic className="w-6 h-6" />}
              <span>
                {assistantListening
                  ? 'સાંભળી રહ્યું છે... (બોલો)'
                  : 'અહીં દબાવીને "રમેશનો દાસ" સાથે વાત કરો'}
              </span>
            </button>

            <div className="flex gap-2">
              <input
                type="text"
                value={assistantInput}
                onChange={(e) => setAssistantInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    sendToAssistant();
                  }
                }}
                placeholder="અથવા અહીં લખીને પૂછો..."
                className="flex-1 px-4 py-3 rounded-2xl border-2 border-sand-200 bg-sand-50 text-base outline-none focus:border-indigo-500"
              />
              <button
                type="button"
                disabled={assistantLoading || !assistantInput.trim()}
                onClick={() => sendToAssistant()}
                className="px-5 py-3 rounded-2xl bg-saffron-600 disabled:opacity-50 text-white font-extrabold flex items-center gap-1.5"
              >
                <Send className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Type Selector for Speak / Record / Photo */}
      {(activeTab === 'speak' || activeTab === 'record' || activeTab === 'photo') && (
        <div className="bg-white rounded-3xl p-4 border border-sand-200 shadow-sm space-y-4">
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'bhajan', label: 'ભજન', icon: Sparkles },
                { id: 'dhun', label: 'ધૂન', icon: Music },
                { id: 'aarti', label: 'આરતી', icon: Flame },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              const selected = kind === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setKind(opt.id)}
                  className={`py-3 px-2 rounded-2xl font-extrabold text-base flex items-center justify-center gap-2 border-2 transition ${
                    selected
                      ? 'bg-saffron-50 border-saffron-600 text-saffron-800'
                      : 'bg-sand-50 border-transparent text-ink-600'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>

          {/* TAB 1: SPEAK TO ADD */}
          {activeTab === 'speak' && (
            <div className="space-y-4 pt-2">
              <button
                type="button"
                onClick={isListening ? stopListening : startListening}
                className={`w-full py-6 rounded-3xl font-extrabold text-xl flex flex-col items-center justify-center gap-2 shadow-md transition active:scale-[0.98] ${
                  isListening
                    ? 'bg-red-600 text-white animate-pulse'
                    : 'bg-gradient-to-r from-saffron-600 to-amber-600 text-white'
                }`}
              >
                {isListening ? <MicOff className="w-10 h-10" /> : <Mic className="w-10 h-10" />}
                <span>{isListening ? 'સાંભળવાનું બંધ કરો (Stop)' : 'અહીં દબાવીને બોલો (Speak)'}</span>
              </button>

              <p className="text-sm text-center font-semibold text-ink-600 bg-saffron-50 rounded-2xl p-3 border border-saffron-200">
                💡 <strong>ખાસ સુવિધા:</strong> બોલ્યા પછી છેલ્લે <strong>&ldquo;સેવ કરો&rdquo;</strong> અથવા{' '}
                <strong>&ldquo;પ્રકાશિત કરો&rdquo; (Publish)</strong> બોલશો તો સીધું જ સેવ/પ્રકાશિત થઈ જશે!
              </p>

              {interimText && (
                <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-base text-amber-900">
                  સાંભળી રહ્યું છે: {interimText}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: RECORD SINGING / AUDIO */}
          {activeTab === 'record' && (
            <div className="space-y-4 pt-2">
              <button
                type="button"
                disabled={extractingMedia}
                onClick={isRecording ? stopAudioRecording : startAudioRecording}
                className={`w-full py-6 rounded-3xl font-extrabold text-xl flex flex-col items-center justify-center gap-2 shadow-md transition ${
                  isRecording
                    ? 'bg-red-600 text-white animate-pulse'
                    : 'bg-maroon-800 text-white'
                }`}
              >
                {isRecording ? <Square className="w-10 h-10" /> : <Radio className="w-10 h-10" />}
                <span>
                  {isRecording
                    ? `રેકોર્ડિંગ ચાલુ (${recordingSeconds} સે.) - બંધ કરો`
                    : 'ગાવાનું રેકોર્ડ કરો (Record Voice)'}
                </span>
              </button>

              {extractingMedia && (
                <div className="flex items-center justify-center gap-2 text-saffron-700 font-bold py-2">
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>અવાજ તૈયાર થઈ રહ્યો છે...</span>
                </div>
              )}

              {audioUrl && (
                <div className="p-3 bg-sand-100 rounded-2xl space-y-2">
                  <p className="text-sm font-bold text-ink-700">તમારો રેકોર્ડ કરેલો અવાજ:</p>
                  <audio controls src={audioUrl} className="w-full" />
                </div>
              )}
            </div>
          )}

          {/* TAB 3: PHOTO OF BHAJAN BOOK */}
          {activeTab === 'photo' && (
            <div className="space-y-4 pt-2">
              <label className="w-full py-6 px-4 rounded-3xl bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-xl flex flex-col items-center justify-center gap-2 shadow-md cursor-pointer text-center">
                <Camera className="w-10 h-10" />
                <span>ચોપડી કે ડાયરીનો ફોટો પાડો</span>
                <span className="text-xs font-medium text-white/90">
                  (કેમેરા ખૂલશે અથવા ગેલેરીમાંથી પસંદ કરો)
                </span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handlePhotoUpload}
                  className="hidden"
                />
              </label>

              {extractingMedia && (
                <div className="flex items-center justify-center gap-2 text-amber-800 font-bold py-2">
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>ફોટો અપલોડ અને વાંચવાનું કામ ચાલુ છે...</span>
                </div>
              )}

              {coverImage && (
                <div className="rounded-2xl overflow-hidden border border-sand-200 max-h-60">
                  <img src={coverImage} alt="Uploaded Bhajan Page" className="w-full h-full object-contain bg-sand-100" />
                </div>
              )}
            </div>
          )}

          {/* Common Simplified Fields (Title, Author, Lyrics) */}
          <div className="space-y-3 pt-2 border-t border-sand-200">
            <div>
              <label className="block text-sm font-bold text-ink-700 mb-1">
                ભજન / ધૂનનું નામ (શીર્ષક)
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="દા.ત. વૈષ્ણવ જન તો તેને રે કહીએ..."
                className="w-full px-4 py-3.5 rounded-2xl border-2 border-sand-200 focus:border-saffron-500 outline-none text-lg font-bold bg-sand-50"
              />
            </div>

            {kind !== 'aarti' && authors.length > 0 && (
              <div>
                <label className="block text-sm font-bold text-ink-700 mb-1.5">
                  સંત / કવિ પસંદ કરો (વૈકલ્પિક)
                </label>
                <div className="flex flex-wrap gap-2">
                  {authors.slice(0, 8).map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => setAuthorId(authorId === a.id ? '' : a.id)}
                      className={`px-3.5 py-2 rounded-xl text-sm font-bold border transition ${
                        authorId === a.id
                          ? 'bg-saffron-600 text-white border-saffron-700'
                          : 'bg-sand-100 text-ink-700 border-sand-200'
                      }`}
                    >
                      {a.gujaratiName}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <label className="block text-sm font-bold text-ink-700 mb-1">
                ભજનના શબ્દો (Lyrics)
              </label>
              <textarea
                rows={6}
                value={lyrics}
                onChange={(e) => setLyrics(e.target.value)}
                placeholder="અહીં બોલેલા કે લખેલા શબ્દો દેખાશે..."
                className="w-full px-4 py-3.5 rounded-2xl border-2 border-sand-200 focus:border-saffron-500 outline-none text-lg leading-relaxed bg-sand-50"
              />
            </div>
          </div>

          {/* Two Huge Action Buttons: Save Draft & Publish Live */}
          <div className="grid grid-cols-2 gap-3 pt-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSaveOrPublish('DRAFT')}
              className="py-4 px-3 rounded-2xl bg-amber-100 hover:bg-amber-200 text-amber-950 border-2 border-amber-400 font-extrabold text-lg flex items-center justify-center gap-2 shadow-sm active:scale-95 transition"
            >
              <Save className="w-6 h-6" />
              <span>{saving ? '...' : 'સેવ કરો (Save)'}</span>
            </button>

            <button
              type="button"
              disabled={saving}
              onClick={() => handleSaveOrPublish('PUBLISHED')}
              className="py-4 px-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-lg flex items-center justify-center gap-2 shadow-md active:scale-95 transition"
            >
              <Send className="w-6 h-6" />
              <span>{saving ? '...' : 'પ્રકાશિત કરો'}</span>
            </button>
          </div>
        </div>
      )}

      {/* TAB 4: MY ENTRIES + LISTEN + VOICE EDIT */}
      {activeTab === 'list' && (
        <div className="space-y-4">
          {/* Filter Pills */}
          <div className="flex gap-2 bg-white p-2 rounded-2xl border border-sand-200">
            {(
              [
                { id: 'ALL', label: `બધા (${entries.length})` },
                { id: 'DRAFT', label: `ડ્રાફ્ટ (${draftCount})` },
                { id: 'PUBLISHED', label: `પ્રકાશિત (${entries.length - draftCount})` },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setListFilter(f.id)}
                className={`flex-1 py-2.5 rounded-xl text-sm font-extrabold transition ${
                  listFilter === f.id
                    ? 'bg-saffron-600 text-white shadow-sm'
                    : 'text-ink-600 hover:bg-sand-100'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {filteredEntries.length === 0 ? (
            <div className="bg-white rounded-3xl p-8 text-center border border-sand-200 text-ink-500 font-bold">
              અહીં કોઈ રચના નથી. ઉપરથી બોલીને ઉમેરો!
            </div>
          ) : (
            filteredEntries.map((entry) => {
              const isPublished = entry.status === 'PUBLISHED';
              const isSpeaking = speakingId === entry.id;
              return (
                <div
                  key={`${entry.kind}-${entry.id}`}
                  className="bg-white rounded-3xl p-5 border-2 border-sand-200 shadow-sm space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-xs font-extrabold px-2.5 py-0.5 rounded-full bg-sand-200 text-ink-800">
                          {entry.kind === 'dhun' ? 'ધૂન' : entry.kind === 'aarti' ? 'આરતી' : 'ભજન'}
                        </span>
                        <span
                          className={`text-xs font-extrabold px-2.5 py-0.5 rounded-full ${
                            isPublished
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-900'
                          }`}
                        >
                          {isPublished ? 'પ્રકાશિત (Live)' : 'ડ્રાફ્ટ (Draft)'}
                        </span>
                      </div>
                      <h3 className="text-xl font-extrabold text-maroon-950">{entry.title}</h3>
                      {entry.authorName && (
                        <p className="text-sm font-semibold text-saffron-700">{entry.authorName}</p>
                      )}
                    </div>
                  </div>

                  {entry.audioUrl && (
                    <audio controls src={entry.audioUrl} className="w-full" />
                  )}

                  <p className="text-base text-ink-700 whitespace-pre-line line-clamp-3 leading-relaxed">
                    {entry.lyrics}
                  </p>

                  <div className="grid grid-cols-2 gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => handleToggleSpeakEntry(entry)}
                      className={`py-3 px-3 rounded-2xl font-bold text-base flex items-center justify-center gap-2 border ${
                        isSpeaking
                          ? 'bg-red-100 border-red-300 text-red-800'
                          : 'bg-sand-100 border-sand-200 text-ink-900'
                      }`}
                    >
                      {isSpeaking ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
                      <span>{isSpeaking ? 'બંધ કરો' : 'સાંભળો'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setVoiceEditTarget(entry);
                        setVoiceEditText('');
                      }}
                      className="py-3 px-3 rounded-2xl bg-saffron-100 border border-saffron-300 text-saffron-900 font-bold text-base flex items-center justify-center gap-2"
                    >
                      <Edit3 className="w-5 h-5" />
                      <span>બોલીને સુધારો</span>
                    </button>
                  </div>

                  {!isPublished && (
                    <button
                      type="button"
                      onClick={() => handleQuickPublish(entry)}
                      className="w-full py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-base flex items-center justify-center gap-2 shadow-sm"
                    >
                      <Send className="w-5 h-5" />
                      <span>હવે પ્રકાશિત કરો (Publish Now)</span>
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Voice Edit Modal ("Speak & Correct") */}
      {voiceEditTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-3xl p-6 space-y-4 shadow-2xl border-2 border-saffron-300">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-xl font-extrabold text-maroon-950 flex items-center gap-2">
                  <Wand2 className="w-6 h-6 text-saffron-600" />
                  <span>બોલીને સુધારો કરો</span>
                </h3>
                <p className="text-sm text-ink-600 font-semibold mt-0.5">{voiceEditTarget.title}</p>
              </div>
              <button
                type="button"
                onClick={() => setVoiceEditTarget(null)}
                className="px-3 py-1 rounded-xl bg-sand-100 text-ink-700 font-bold"
              >
                બંધ
              </button>
            </div>

            <div className="text-xs sm:text-sm bg-saffron-50 border border-saffron-200 rounded-2xl p-3 text-ink-700 space-y-1">
              <p className="font-bold text-saffron-900">તમે આ રીતે બોલી શકો છો:</p>
              <p>• &ldquo;આ ભજન નરસિંહ મહેતાનું છે&rdquo;</p>
              <p>• &ldquo;શબ્દ શ્યામ ની જગ્યાએ કાનો લખો&rdquo;</p>
              <p>• &ldquo;પ્રકાશિત કરો&rdquo; અથવા &ldquo;ડ્રાફ્ટમાં રાખો&rdquo;</p>
            </div>

            <button
              type="button"
              onClick={
                voiceEditListening
                  ? () => editRecognitionRef.current?.stop()
                  : startVoiceEditListening
              }
              className={`w-full py-5 rounded-2xl font-extrabold text-lg flex items-center justify-center gap-2 ${
                voiceEditListening
                  ? 'bg-red-600 text-white animate-pulse'
                  : 'bg-saffron-600 text-white'
              }`}
            >
              <Mic className="w-6 h-6" />
              <span>{voiceEditListening ? 'સાંભળી રહ્યું છે...' : 'સુધારો બોલો (Tap to Speak)'}</span>
            </button>

            <textarea
              rows={3}
              value={voiceEditText}
              onChange={(e) => setVoiceEditText(e.target.value)}
              placeholder="અથવા અહીં સુધારાની સૂચના લખો..."
              className="w-full p-3 rounded-2xl border-2 border-sand-200 text-base bg-sand-50"
            />

            <button
              type="button"
              disabled={applyingVoiceEdit || !voiceEditText.trim()}
              onClick={submitVoiceEdit}
              className="w-full py-4 rounded-2xl bg-emerald-600 disabled:opacity-50 text-white font-extrabold text-lg flex items-center justify-center gap-2"
            >
              {applyingVoiceEdit ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <CheckCircle2 className="w-5 h-5" />
              )}
              <span>સુધારો લાગુ કરો</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
