import React, { useEffect, useRef, useState } from 'react';

// POS Core RC: local speech generation is deferred until the bundled runtime passes quality and packaging validation.
const SPEECH_GENERATION_ENABLED = false;
import { Megaphone, Plus, Play, Trash2, Volume2, RefreshCw, AlertCircle, XCircle, ArrowUp, ArrowDown } from 'lucide-react';

export const AnnouncerManager: React.FC = () => {
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [items, setItems] = useState<AnnouncementItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [activeItemId, setActiveItemId] = useState<string | null>(null);
  const [queuePlayback, setQueuePlayback] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const desktopApi = window.kashirAnnouncer;

  const loadItems = async () => {
    if (!desktopApi) return;
    try { setItems(await desktopApi.list()); }
    catch (e: any) { setError(e?.message || 'تعذر تحميل قائمة التشغيل.'); }
  };
  useEffect(() => { void loadItems(); }, []);

  const cancelGeneration = async () => {
    if (!desktopApi?.cancel) return;
    try {
      const cancelled = await desktopApi.cancel();
      if (cancelled) setError('تم طلب إيقاف توليد الإعلان.');
    } catch (e: any) { setError(e?.message || 'تعذر إيقاف التوليد.'); }
  };

  const createAnnouncement = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!SPEECH_GENERATION_ENABLED) { setError('توليد الإعلانات الصوتية مؤجل في هذا الإصدار. ستظل الملفات الصوتية المحفوظة قابلة للتشغيل.'); return; }
    if (!desktopApi) { setError('ميزة توليد الصوت متاحة في نسخة Electron على Windows فقط.'); return; }
    if (!text.trim()) { setError('اكتب نص العرض قبل إنشاء الصوت.'); return; }
    setBusy(true);
    try {
      await desktopApi.create({ title: title.trim(), text: text.trim() });
      setTitle(''); setText(''); await loadItems();
    } catch (e: any) {
      setError(e?.message || 'تعذر توليد الإعلان باستخدام محرك KemeTone.');
    } finally { setBusy(false); }
  };
  const playItem = async (item: AnnouncementItem, continueQueue = false) => {
    if (!desktopApi) return;
    setError(null);
    setQueuePlayback(continueQueue);
    try {
      setActiveItemId(item.id);
      setAudioUrl(await desktopApi.audioUrl(item.id));
    } catch (e: any) { setError(e?.message || 'تعذر تشغيل الملف الصوتي.'); }
  };
  useEffect(() => {
    if (!audioUrl || !audioRef.current) return;
    void audioRef.current.play().catch((e: any) => setError(e?.message || 'تعذر بدء تشغيل الإعلان.'));
  }, [audioUrl]);
  const moveItem = async (item: AnnouncementItem, offset: -1 | 1) => {
    if (!desktopApi) return;
    const index = items.findIndex(entry => entry.id === item.id);
    const target = index + offset;
    if (index < 0 || target < 0 || target >= items.length) return;
    const ordered = [...items];
    [ordered[index], ordered[target]] = [ordered[target], ordered[index]];
    try { setItems(await desktopApi.reorder(ordered.map(entry => entry.id))); }
    catch (e: any) { setError(e?.message || 'تعذر تغيير ترتيب الإعلان.'); }
  };
  const playNext = () => {
    if (!queuePlayback || !activeItemId) { setActiveItemId(null); setQueuePlayback(false); return; }
    const index = items.findIndex(entry => entry.id === activeItemId);
    if (index >= 0 && index + 1 < items.length) void playItem(items[index + 1], true);
    else { setActiveItemId(null); setQueuePlayback(false); }
  };
  const removeItem = async (item: AnnouncementItem) => {
    if (!desktopApi || !window.confirm('حذف الإعلان "' + item.title + '" نهائياً؟')) return;
    try {
      await desktopApi.remove(item.id);
      if (activeItemId === item.id) {
        audioRef.current?.pause();
        setAudioUrl(null);
        setActiveItemId(null);
        setQueuePlayback(false);
      }
      setItems(current => current.filter(entry => entry.id !== item.id));
    } catch (e: any) { setError(e?.message || 'تعذر حذف الإعلان.'); }
  };

  return (
    <div className="space-y-5" dir="rtl">
      <div className="rounded-2xl bg-gradient-to-l from-emerald-800 to-slate-900 text-white p-5 shadow-lg">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-xl bg-white/10 flex items-center justify-center"><Megaphone className="w-6 h-6" /></div>
          <div><h2 className="text-xl font-black">المذيع الصوتي</h2><p className="text-sm text-emerald-100 mt-1">اكتب عروض المحل وحوّلها إلى إعلانات صوتية محفوظة على هذا الجهاز</p></div>
        </div>
      </div>
      {!SPEECH_GENERATION_ENABLED && <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm font-bold text-amber-800">توليد الإعلانات الصوتية مؤجل في هذا الإصدار لحين اكتمال اختبار الجودة والتثبيت. يمكنك تشغيل الإعلانات المحفوظة سابقًا.</div>}
      {!desktopApi && <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm font-bold text-amber-800">تشغيل الملفات المحفوظة متاح من نسخة Electron على Windows فقط.</div>}
      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 flex gap-2 items-start"><AlertCircle className="w-4 h-4 shrink-0 mt-0.5" /><span>{error}</span></div>}
      <form onSubmit={createAnnouncement} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        <div><label className="block text-sm font-bold mb-1 text-slate-700 dark:text-slate-200">اسم الإعلان (اختياري)</label><input value={title} onChange={e => setTitle(e.target.value)} maxLength={80} placeholder="مثال: عرض آخر الأسبوع" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 text-sm" /></div>
        <div><div className="flex justify-between items-center mb-1"><label className="text-sm font-bold text-slate-700 dark:text-slate-200">نص العرض</label><span className="text-xs text-slate-500">{text.length}/700</span></div><textarea value={text} onChange={e => setText(e.target.value.slice(0,700))} rows={5} placeholder="أهلاً وسهلاً بحضراتكم... عرض خاص على منتجاتنا اليوم..." className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 text-sm leading-7 resize-y" /></div>
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={!SPEECH_GENERATION_ENABLED || busy || !text.trim() || !desktopApi} className="rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white px-5 py-3 font-black flex items-center gap-2">{busy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}{busy ? 'جاري توليد الصوت...' : 'توليد الصوت (مؤجل في هذا الإصدار)'}</button>
          {busy && <button type="button" onClick={() => void cancelGeneration()} className="rounded-xl bg-rose-600 hover:bg-rose-500 text-white px-5 py-3 font-bold flex items-center gap-2"><XCircle className="w-4 h-4" /> إلغاء التوليد</button>}
        </div>
        <p className="text-xs text-slate-500">تشغيل ملفات WAV المحفوظة محليًا متاح دون تحميل محرك التوليد.</p>
      </form>
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap justify-between items-center gap-2"><h3 className="font-black flex items-center gap-2"><Volume2 className="w-5 h-5 text-emerald-600" /> قائمة التشغيل ({items.length})</h3><div className="flex items-center gap-3"><button type="button" disabled={!items.length} onClick={() => void playItem(items[0], true)} className="text-xs font-bold text-emerald-700 disabled:opacity-40 flex items-center gap-1"><Play className="w-3.5 h-3.5" /> تشغيل الكل</button><button type="button" onClick={() => void loadItems()} className="text-xs font-bold text-slate-500 flex items-center gap-1"><RefreshCw className="w-3.5 h-3.5" /> تحديث</button></div></div>
        {items.length === 0 ? <div className="p-8 text-center text-sm text-slate-500">لا توجد إعلانات صوتية محفوظة حتى الآن.</div> : <div className="divide-y divide-slate-100 dark:divide-slate-800">{items.map((item, index) => <div key={item.id} className={`p-4 flex items-center gap-3 ${activeItemId === item.id ? 'bg-emerald-50/70 dark:bg-emerald-950/20' : ''}`}><button type="button" onClick={() => void playItem(item)} className="w-10 h-10 shrink-0 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center" aria-label="تشغيل الإعلان"><Play className="w-4 h-4" /></button><div className="min-w-0 flex-1"><div className="font-bold text-sm truncate">{item.title}</div><p className="text-xs text-slate-500 line-clamp-2 mt-1">{item.text}</p><span className="text-[10px] text-slate-400">{new Date(item.createdAt).toLocaleString('ar-EG')}</span>{activeItemId === item.id && <span className="text-[10px] text-emerald-700 block font-bold mt-1">يتم التشغيل</span>}</div><div className="flex items-center gap-1"><button type="button" disabled={index === 0} onClick={() => void moveItem(item, -1)} className="p-2 text-slate-500 disabled:opacity-25 hover:bg-slate-100 rounded-lg" aria-label="تحريك الإعلان لأعلى"><ArrowUp className="w-4 h-4" /></button><button type="button" disabled={index === items.length - 1} onClick={() => void moveItem(item, 1)} className="p-2 text-slate-500 disabled:opacity-25 hover:bg-slate-100 rounded-lg" aria-label="تحريك الإعلان لأسفل"><ArrowDown className="w-4 h-4" /></button><button type="button" onClick={() => void removeItem(item)} className="p-2 text-rose-500 hover:bg-rose-50 rounded-lg" aria-label="حذف الإعلان"><Trash2 className="w-4 h-4" /></button></div></div>)}</div>}
      </section>
      <audio ref={audioRef} src={audioUrl || undefined} controls onEnded={playNext} className={audioUrl ? 'w-full' : 'hidden'} />
    </div>
  );
};
