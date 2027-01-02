import React, { useEffect, useRef, useState } from 'react';
import { MessageCircle, Send, X } from 'lucide-react';
import { MarkdownView } from '../../lib/markdown';
import { landingContent, whatsappLink } from '../../content/landing';
import { supabaseDataService } from '../../services/supabaseDataService';

/**
 * Asisten AI mengambang (admin & dewan hakim). Menjawab hanya dari Panduan aplikasi lewat Edge Function
 * `ai-assistant`; tidak membaca data acara. Percakapan tidak disimpan (hilang saat halaman dimuat ulang).
 */

interface Msg {
  role: 'user' | 'assistant';
  text: string;
}

const GREETING: Msg = {
  role: 'assistant',
  text: 'Assalamu’alaikum. Ada yang bisa saya bantu tentang penggunaan aplikasi?'
};
const MAX_QUESTION = 500;

export const AssistantPanel: React.FC<{
  open: boolean;
  showLauncher: boolean;
  onOpenChange: (open: boolean) => void;
  pageTitle: string;
}> = ({ open, showLauncher, onOpenChange, pageTitle }) => {
  const [messages, setMessages] = useState<Msg[]>([GREETING]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages, sending]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onOpenChange(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onOpenChange]);

  const send = async () => {
    const question = input.trim().slice(0, MAX_QUESTION);
    if (!question || sending) return;
    const history = messages.filter((m) => m !== GREETING).slice(-6);
    setMessages((prev) => [...prev, { role: 'user', text: question }]);
    setInput('');
    setSending(true);
    const res = await supabaseDataService.askAiAssistant({ question, page: pageTitle, history });
    setSending(false);
    setMessages((prev) => [...prev, { role: 'assistant', text: res.success && res.data ? res.data.answer : res.message }]);
  };

  return (
    <>
      {open && (
        <div
          role="dialog"
          aria-label="Asisten MTQ"
          data-testid="assistant-panel"
          className="fixed inset-x-3 bottom-3 top-16 z-40 flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_12px_32px_rgba(0,0,0,0.12)] sm:inset-x-auto sm:bottom-[80px] sm:right-6 sm:top-auto sm:h-[560px] sm:max-h-[calc(100vh-120px)] sm:w-[380px]"
        >
          <div className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 text-slate-900">
            <div>
              <p className="m-0 text-sm font-semibold">Asisten MTQ</p>
              <p className="m-0 text-xs text-slate-500">Menjawab dari Panduan aplikasi</p>
            </div>
            <button type="button" onClick={() => onOpenChange(false)} aria-label="Tutup asisten" className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer">
              <X className="h-[18px] w-[18px]" />
            </button>
          </div>
          <div ref={listRef} className="flex flex-1 flex-col gap-2.5 overflow-y-auto p-3.5" aria-live="polite">
            {messages.map((m, i) =>
              m.role === 'user' ? (
                <div key={i} className="max-w-[82%] self-end whitespace-pre-wrap rounded-[14px_14px_4px_14px] bg-emerald-800 px-3 py-2 text-[13px] leading-normal text-white">
                  {m.text}
                </div>
              ) : (
                <div key={i} className="assistant-answer max-w-[88%] self-start rounded-[14px_14px_14px_4px] bg-slate-100 px-3 py-2.5 text-[13px] leading-relaxed text-slate-900 [&_p]:my-1 [&_ol]:my-1 [&_ul]:my-1 [&_li]:my-0.5 [&_h2]:text-sm [&_h3]:text-sm">
                  <MarkdownView source={m.text} />
                </div>
              )
            )}
            {sending && (
              <div className="self-start rounded-[14px_14px_14px_4px] bg-slate-100 px-3 py-2.5 text-[13px] text-slate-500" role="status">
                Menyiapkan jawaban…
              </div>
            )}
          </div>
          <div className="border-t border-slate-200 px-3 py-2.5">
            <form
              className="flex items-end gap-2 rounded-xl border border-slate-300 py-1.5 pl-3 pr-1.5 focus-within:border-emerald-600"
              onSubmit={(e) => {
                e.preventDefault();
                void send();
              }}
            >
              <label htmlFor="asisten-tanya" className="sr-only">
                Tulis pertanyaan
              </label>
              <textarea
                id="asisten-tanya"
                ref={inputRef}
                rows={1}
                value={input}
                maxLength={MAX_QUESTION}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void send();
                  }
                }}
                placeholder="Tulis pertanyaan…"
                className="max-h-28 min-h-[34px] flex-1 resize-none border-0 bg-transparent py-1.5 text-[13px] outline-none"
              />
              <button
                type="submit"
                disabled={!input.trim() || sending}
                aria-label="Kirim pertanyaan"
                className="inline-flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[10px] bg-emerald-800 text-white hover:bg-emerald-900 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
            <p className="m-0 mt-1.5 text-[11px] leading-snug text-slate-500">
              Jangan mengetik data pribadi peserta. Jawaban bisa keliru; bila ragu, buka Panduan atau{' '}
              <a href={whatsappLink(landingContent.contact)} target="_blank" rel="noopener noreferrer" className="font-semibold text-emerald-800">
                hubungi WhatsApp
              </a>
              .
            </p>
          </div>
        </div>
      )}
      {showLauncher && (
        <button
          type="button"
          onClick={() => onOpenChange(!open)}
          aria-label={open ? 'Tutup asisten' : 'Buka Asisten MTQ'}
          aria-expanded={open}
          data-testid="assistant-launcher"
          className={`fixed bottom-5 right-5 z-40 h-11 w-11 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 shadow-[0_4px_12px_rgba(0,0,0,0.10)] hover:bg-slate-50 hover:text-slate-900 cursor-pointer ${open ? 'hidden sm:flex' : 'flex'}`}
        >
          {open ? <X className="h-5 w-5" /> : <MessageCircle className="h-5 w-5" />}
        </button>
      )}
    </>
  );
};
