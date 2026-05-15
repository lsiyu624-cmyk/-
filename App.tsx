
import React, { useState, useEffect, useRef } from 'react';
import { HashRouter, Routes, Route, Link, useNavigate, useLocation } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { 
  Search, 
  BookOpen, 
  Settings, 
  Volume2, 
  Plus, 
  MessageCircle, 
  X, 
  ArrowLeft,
  GraduationCap,
  Sparkles,
  ChevronRight,
  ChevronLeft,
  Trash2,
  Heart,
  Star,
  RotateCcw
} from 'lucide-react';
import { LANGUAGES, DictionaryEntry, ChatMessage } from './types';
import { geminiService } from './geminiService';

// --- Sub-components ---

const LanguageSelector: React.FC<{ onComplete: (native: string, target: string) => void }> = ({ onComplete }) => {
  const [native, setNative] = useState(LANGUAGES[0].name);
  const [target, setTarget] = useState(LANGUAGES[1].name);

  return (
    <div className="h-screen bg-[#FFF5F7] p-4 flex flex-col justify-center items-center overflow-hidden">
      <div className="w-full max-w-sm bg-white rounded-[2.5rem] p-8 shadow-[0_20px_50px_rgba(255,182,193,0.3)] text-gray-800 border-4 border-[#FFD1DC]">
        <div className="flex justify-center mb-4">
           <div className="bg-[#FFD1DC] p-3 rounded-full">
             <Heart className="w-6 h-6 text-[#FF69B4] fill-current" />
           </div>
        </div>
        <h1 className="text-3xl font-black mb-1 text-center text-[#FF69B4] tracking-tight">LingoVibe</h1>
        <p className="text-gray-400 mb-8 font-bold text-center text-sm">Let's start your cute journey! ✨</p>
        
        <div className="space-y-4">
          <div className="bg-[#FFF5F7] p-5 rounded-[2rem] border-2 border-[#FFD1DC]">
            <label className="block text-[8px] font-black uppercase tracking-widest text-[#FF69B4] mb-2 px-1 text-center">My Native Tongue</label>
            <select 
              value={native}
              onChange={(e) => {
                setNative(e.target.value);
              }}
              className="w-full p-3 rounded-2xl border-2 border-white focus:border-[#FF69B4] outline-none transition-all bg-white font-bold text-sm"
            >
              {LANGUAGES.map(l => <option key={l.code} value={l.name}>{l.flag} {l.name}</option>)}
            </select>
          </div>

          <div className="bg-[#F0F7FF] p-5 rounded-[2rem] border-2 border-[#D1E9FF]">
            <label className="block text-[8px] font-black uppercase tracking-widest text-[#4A90E2] mb-2 px-1 text-center">I Want To Learn</label>
            <select 
              value={target}
              onChange={(e) => {
                setTarget(e.target.value);
              }}
              className="w-full p-4 rounded-2xl border-2 border-white focus:border-[#4A90E2] outline-none transition-all bg-white font-bold text-sm"
            >
              {LANGUAGES.map(l => <option key={l.code} value={l.name}>{l.flag} {l.name}</option>)}
            </select>
          </div>

          <button 
            onClick={() => {
              onComplete(native, target);
            }}
            className="w-full bg-[#FF69B4] text-white py-4 rounded-full font-black text-lg hover:scale-105 active:scale-95 transition-all shadow-xl shadow-[#FFD1DC] mt-2"
          >
            START! 🍓
          </button>
        </div>
      </div>
    </div>
  );
};

// --- Sub-components ---

const DefinitionView: React.FC<{ 
    entry: DictionaryEntry, 
    onSave: (entry: DictionaryEntry) => void,
    isSaved: boolean 
}> = ({ entry, onSave, isSaved }) => {
  const CHAT_STORAGE_KEY = 'lingovibe_global_chat_v1';
  const CHAT_OPEN_KEY = 'lingovibe_chat_open_state';

  const [isChatOpen, setIsChatOpen] = useState(() => {
    return localStorage.getItem(CHAT_OPEN_KEY) === 'true';
  });
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(() => {
    const saved = localStorage.getItem(CHAT_STORAGE_KEY);
    return saved ? JSON.parse(saved) : [];
  });
  const [isTyping, setIsTyping] = useState(false);
  const [apiStatus, setApiStatus] = useState<'Active' | 'Busy' | 'Error'>('Active');
  const [activeLookup, setActiveLookup] = useState<{ word: string, phonetic?: string, pos?: string, def?: string, ex?: string, x: number, y: number } | null>(null);
  const lookupCache = useRef<Record<string, any>>({});
  const lookupTimeout = useRef<NodeJS.Timeout | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const handleWordAudio = (word: string) => {
    const cleanWord = word.replace(/[.,!?;:()]/g, '').trim();
    if (cleanWord) geminiService.speak(cleanWord);
  };

  // Global click to resume audio context (standard browser practice to unblock audio)
  useEffect(() => {
    const resumeAudio = async () => {
        try {
            const { geminiService } = await import('./geminiService');
            // This just ensures the context is defined and ready
            const ctx = (window as any)._audioCtx || (window.AudioContext && new window.AudioContext());
            if (ctx && ctx.state === 'suspended') {
                await ctx.resume();
            }
        } catch (e) {
            console.log("Audio auto-resume silent fail (expected if no interaction yet)");
        }
    };
    window.addEventListener('click', resumeAudio, { once: true });
    window.addEventListener('touchstart', resumeAudio, { once: true });
    return () => {
        window.removeEventListener('click', resumeAudio);
        window.removeEventListener('touchstart', resumeAudio);
    };
  }, []);

  const handleWordLookup = async (word: string, e: React.MouseEvent) => {
    const cleanWord = word.replace(/[.,!?;:()]/g, '').trim();
    if (!cleanWord || !/[a-zA-Z]/.test(cleanWord) || cleanWord.length < 2) return;

    const rect = (e.target as HTMLElement).getBoundingClientRect();
    const chatContainer = scrollRef.current?.getBoundingClientRect();
    
    const x = rect.left - (chatContainer?.left || 0) + rect.width / 2;
    const y = rect.top - (chatContainer?.top || 0) + (scrollRef.current?.scrollTop || 0);

    // Cancel any pending lookup
    if (lookupTimeout.current) clearTimeout(lookupTimeout.current);

    // Start a 300ms delay before fetching to prevent quota issues
    lookupTimeout.current = setTimeout(async () => {
        setActiveLookup({ word: cleanWord, x, y });

        try {
            // Check cache first
            if (lookupCache.current[cleanWord]) {
                const cached = lookupCache.current[cleanWord];
                setApiStatus('Active');
                setActiveLookup(prev => prev && prev.word === cleanWord ? { 
                    ...prev, 
                    phonetic: cached.phonetic,
                    pos: cached.partOfSpeech, 
                    def: cached.nativeExplanation,
                    ex: cached.examples?.[0]?.target
                } : prev);
                return;
            }

            const info = await geminiService.defineTerm(cleanWord, 'Chinese', 'English');
            lookupCache.current[cleanWord] = info; // Save to cache
            setApiStatus('Active');
            setActiveLookup(prev => prev && prev.word === cleanWord ? { 
                ...prev, 
                phonetic: info.phonetic,
                pos: info.partOfSpeech, 
                def: info.nativeExplanation,
                ex: info.examples?.[0]?.target
            } : prev);
        } catch (err: any) {
            console.error("Lookup failed:", err);
            const is503 = err.message?.includes('503') || err.status === 503;
            setApiStatus(is503 ? 'Busy' : 'Error');
            
            setActiveLookup(prev => prev && prev.word === cleanWord ? { 
                ...prev, 
                def: is503 
                    ? "模型目前太忙啦（503），请稍后重试。 ☕" 
                    : "暂时无法获取释义，请稍后再试。 🚧" 
            } : prev);
        }
    }, 300);
  };

  const cancelLookup = () => {
    if (lookupTimeout.current) clearTimeout(lookupTimeout.current);
    setActiveLookup(null);
  };

  const RenderUserText = ({ text }: { text: string }) => {
    const words = text.split(/(\s+)/);
    return (
        <span className="leading-relaxed">
            {words.map((part, idx) => {
                if (/\s+/.test(part)) return part;
                const isEng = /[a-zA-Z]/.test(part);
                if (isEng) {
                    return (
                        <span 
                            key={idx}
                            onClick={() => handleWordAudio(part)}
                            onMouseEnter={(e) => handleWordLookup(part, e)}
                            onMouseLeave={cancelLookup}
                            className="cursor-pointer hover:text-pink-500 rounded px-0.5 transition-colors underline decoration-pink-200 underline-offset-4 hover:decoration-pink-500"
                        >
                            {part}
                        </span>
                    );
                }
                return part;
            })}
        </span>
    );
  };

  const handleSendMessage = async (text: string) => {
    if (isTyping) return; // Prevent multiple concurrent messages

    const userMsg: ChatMessage = { role: 'user', text };
    const newMessages = [...chatMessages, userMsg];
    setChatMessages(newMessages);
    setIsTyping(true);

    try {
        const response = await geminiService.chat(newMessages, text, entry);
        setChatMessages(prev => [...prev, { role: 'model', text: response }]);
    } catch (err) {
        console.error("Chat error:", err);
        // Add a friendly error message to the chat so the history stays valid and user is informed
        setChatMessages(prev => [...prev, { 
          role: 'model', 
          text: "⚠️ **Oops! I'm having a bit of trouble connecting.**\n\nCould you please try sending that again? If it keeps happening, a quick refresh might help! 💖" 
        }]);
    } finally {
        setIsTyping(false);
    }
  };

  useEffect(() => {
    try {
      localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(chatMessages));
    } catch (err) {
      console.error("Failed to save chat to localStorage:", err);
      if (err instanceof DOMException && err.name === 'QuotaExceededError') {
        const savedNotebook = localStorage.getItem('lingovibe_notebook');
        if (savedNotebook) {
          try {
            const notebookData: DictionaryEntry[] = JSON.parse(savedNotebook);
            const hasImages = notebookData.some(item => item.imageUrl);
            if (hasImages) {
              const strippedNotebook = notebookData.map(item => ({ ...item, imageUrl: undefined }));
              localStorage.setItem('lingovibe_notebook', JSON.stringify(strippedNotebook));
              localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(chatMessages));
              alert("Storage full! Removed images from your saved words to prioritize your chat history. 📝");
              return;
            }
          } catch (e) {
            console.error("Failed to free up space for chat:", e);
          }
        }
      }
    }
  }, [chatMessages]);

  useEffect(() => {
    try {
      localStorage.setItem(CHAT_OPEN_KEY, isChatOpen.toString());
    } catch (err) {
      console.error("Failed to save chat state to localStorage:", err);
    }
  }, [isChatOpen]);

  useEffect(() => {
    if (scrollRef.current) {
        scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [chatMessages, isChatOpen]);

  const getPosColor = (pos?: string) => {
    const p = pos?.toLowerCase() || '';
    if (p.includes('noun')) return 'bg-sky-100 text-sky-600 border-sky-200';
    if (p.includes('verb')) return 'bg-emerald-100 text-emerald-600 border-emerald-200';
    if (p.includes('adj')) return 'bg-purple-100 text-purple-600 border-purple-200';
    return 'bg-pink-100 text-pink-600 border-pink-200';
  };

  return (
    <div className="pb-10 bg-[#FFF9FA] min-h-full animate-in fade-in duration-700">
      {/* Top Header Section with Term & Save Button */}
      <div className="p-6 pt-16 flex items-center justify-between gap-4">
          <div className="flex-1">
              <div className="flex items-center gap-2 mb-1 flex-wrap">
                  <span className={`px-3 py-0.5 rounded-full text-[10px] font-black uppercase tracking-tight border ${getPosColor(entry.partOfSpeech)}`}>
                    {entry.partOfSpeech || 'Idea'}
                  </span>
                  {entry.wordForms && entry.wordForms.length > 0 && (
                     <span className="text-pink-300 text-[10px] font-bold">({entry.wordForms.join(', ')})</span>
                  )}
              </div>
              <div className="flex items-baseline gap-4 flex-wrap mb-2">
                <h2 className="text-5xl font-black text-slate-800 tracking-tighter leading-none break-words">{entry.term}</h2>
                {entry.phonetic && (
                  <div className="flex flex-wrap gap-2">
                    {entry.phonetic.split(/\s+/).map((p, i) => (
                      <span key={i} className="text-pink-400 font-mono text-2xl font-bold tracking-tight whitespace-nowrap">{p}</span>
                    ))}
                  </div>
                )}
              </div>
          </div>
          <button 
            onClick={() => onSave(entry)}
            className={`w-14 h-14 rounded-2xl flex items-center justify-center transition-all shadow-lg active:scale-90 ${
              isSaved ? 'bg-pink-500 text-white shadow-pink-200' : 'bg-white text-pink-500 border-2 border-pink-100'
            }`}
          >
            <Heart className={`w-7 h-7 ${isSaved ? 'fill-current' : ''}`} />
          </button>
      </div>

      {/* Pronunciation & Term Meta */}
      <div className="px-6 mb-8 flex items-center gap-4">
        <button 
          onClick={() => geminiService.speak(entry.term)}
          className="bg-[#FF69B4] text-white p-6 rounded-[2.5rem] shadow-2xl hover:scale-105 active:scale-95 transition-all flex items-center gap-3"
        >
          <Volume2 className="w-8 h-8" />
          <span className="font-black text-lg">LETS HEAR IT</span>
        </button>
        <div className="flex-1 bg-white p-5 rounded-[2.5rem] border-4 border-pink-50 shadow-sm flex items-center justify-center">
            <Sparkles className="w-6 h-6 text-pink-200 animate-pulse" />
        </div>
      </div>

      <div className="px-6 space-y-6">
        {/* Main Definition Card */}
        <section className="bg-white rounded-[2.5rem] p-8 shadow-sm border-2 border-pink-50 relative overflow-hidden">
          <div className="absolute top-0 right-0 p-4 opacity-5">
              <Star className="w-16 h-16 text-pink-500 fill-current" />
          </div>
          <h3 className="text-pink-300 font-black uppercase tracking-[0.2em] text-[10px] mb-4">The Meaning</h3>
          <p className="text-2xl font-bold text-slate-700 leading-tight">{entry.nativeExplanation}</p>
        </section>

        {/* Examples List */}
        <section className="space-y-3">
          <h3 className="text-slate-300 font-black uppercase tracking-[0.2em] text-[10px] px-4">See it in action</h3>
          {entry.examples.map((ex, i) => (
            <div key={i} className="bg-white rounded-[2rem] p-6 shadow-sm border-2 border-slate-50 flex items-center gap-4 group hover:border-pink-200 transition-all">
              <div className="flex-1">
                <p className="text-xl font-black text-slate-800 leading-tight mb-1">{ex.target}</p>
                <p className="text-sm text-slate-400 font-medium italic">{ex.native}</p>
              </div>
              <button 
                onClick={() => geminiService.speak(ex.target)}
                className="w-12 h-12 bg-pink-50 text-pink-500 rounded-2xl flex items-center justify-center group-hover:bg-pink-500 group-hover:text-white transition-all"
              >
                <Volume2 className="w-5 h-5" />
              </button>
            </div>
          ))}
        </section>

        {/* The Vibe Check (Conversational Notes) */}
        <section className="bg-gradient-to-br from-pink-400 to-rose-400 rounded-[3rem] p-8 text-white shadow-xl relative overflow-hidden group">
          <div className="absolute -bottom-6 -left-6 p-8 opacity-20 -rotate-12 transition-transform group-hover:scale-110">
            <Heart className="w-24 h-24 fill-current" />
          </div>
          <div className="flex justify-between items-start mb-4">
            <h3 className="text-pink-100 font-black uppercase tracking-[0.2em] text-[10px] flex items-center gap-2">
              <Sparkles className="w-4 h-4" /> Vibe Check
            </h3>
            <button 
              onClick={() => geminiService.speak(entry.usageNotes)}
              className="p-3 bg-white/20 hover:bg-white/30 rounded-2xl transition-all active:scale-90"
              title="Hear usage notes"
            >
              <Volume2 className="w-5 h-5 text-white" />
            </button>
          </div>
          <div className="text-lg font-bold leading-relaxed whitespace-pre-wrap relative z-10">
            {entry.usageNotes}
          </div>
        </section>

        {/* Floating Chat Button */}
        <div className="flex justify-center pt-4">
            <button 
              onClick={() => setIsChatOpen(true)}
              className="bg-white border-4 border-pink-100 px-8 py-5 rounded-full text-pink-500 font-black shadow-xl hover:scale-105 active:scale-95 transition-all flex items-center gap-3"
            >
              <MessageCircle className="w-6 h-6" />
              ASK ME ANYTHING
            </button>
        </div>
      </div>

      {/* Chat Sidebar/Overlay - Cuter Version */}
      {isChatOpen && (
        <div className="fixed inset-0 z-50 flex flex-col bg-[#FFF9FA] animate-in slide-in-from-right duration-500">
          <div className="p-6 border-b-4 border-pink-100 flex items-center justify-between bg-white rounded-b-[2.5rem] shadow-md">
            <div className="flex items-center gap-3">
                <button onClick={() => setIsChatOpen(false)} className="p-3 bg-pink-50 rounded-2xl text-pink-500"><ArrowLeft className="w-6 h-6" /></button>
                <div>
                    <h4 className="font-black text-xl text-slate-800 tracking-tighter leading-none">AI Tutor</h4>
                    <p className="text-[10px] text-pink-400 font-bold tracking-widest uppercase mt-1">Chatting about "{entry.term}"</p>
                </div>
            </div>
            <button onClick={() => setIsChatOpen(false)} className="text-slate-300 hover:text-pink-500"><X className="w-6 h-6" /></button>
          </div>
          
          <div ref={scrollRef} className="flex-1 overflow-y-auto p-6 space-y-6 relative">
            {/* Word Lookup Bubble */}
            {activeLookup && (
                <div 
                    className="absolute bg-white border-4 border-pink-100 p-4 rounded-3xl shadow-2xl z-[100] w-64 max-w-[80%] animate-in zoom-in-95 duration-200"
                    style={{ 
                        left: `${activeLookup.x}px`, 
                        top: `${activeLookup.y}px`,
                        transform: 'translate(-50%, -110%)' 
                    }}
                >
                    <button 
                        onClick={() => setActiveLookup(null)}
                        className="absolute -top-2 -right-2 bg-slate-800 text-white p-1 rounded-full shadow-lg"
                    >
                        <X className="w-3 h-3" />
                    </button>
                    <div className="flex flex-col gap-1 mb-2">
                        <div className="flex items-baseline gap-2 flex-wrap">
                            <h5 className="font-black text-pink-500 text-lg leading-none">{activeLookup.word}</h5>
                            {activeLookup.pos && <span className="text-[10px] font-black uppercase bg-pink-50 px-1.5 py-0.5 rounded-full text-pink-400 border border-pink-100">{activeLookup.pos}</span>}
                        </div>
                        {activeLookup.phonetic ? (
                          <div className="flex flex-wrap gap-1 mt-1 items-start">
                            {activeLookup.phonetic.split(/\s+/).map((p, i) => (
                              <span key={i} className="text-sm text-pink-400 font-mono font-bold bg-pink-50/50 px-2 py-0.5 rounded-lg whitespace-nowrap break-all">
                                {p}
                              </span>
                            ))}
                          </div>
                        ) : activeLookup.def === undefined ? (
                           <div className="text-[10px] text-pink-300 animate-pulse font-bold mt-1">正在查阅字典... 🔎</div>
                        ) : null}
                    </div>
                    {activeLookup.def ? (
                        <>
                            <p className="text-xs font-bold text-slate-700 mb-2 leading-tight">{activeLookup.def}</p>
                            {activeLookup.ex && <p className="text-[9px] text-slate-400 italic leading-tight">"{activeLookup.ex}"</p>}
                        </>
                    ) : (
                        <div className="flex gap-1 py-1">
                            <div className="w-1.5 h-1.5 bg-pink-100 rounded-full animate-bounce"></div>
                            <div className="w-1.5 h-1.5 bg-pink-100 rounded-full animate-bounce delay-75"></div>
                        </div>
                    )}
                </div>
            )}

            {chatMessages.length === 0 && (
                <div className="text-center py-20">
                    <div className="w-24 h-24 bg-white rounded-full flex items-center justify-center mx-auto mb-6 border-4 border-pink-50 shadow-inner">
                      <MessageCircle className="w-10 h-10 text-pink-200" />
                    </div>
                    <p className="font-black text-slate-400">Ask me anything, bubblegum!</p>
                </div>
            )}
            {chatMessages.map((msg, i) => (
              <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[85%] p-5 rounded-[2rem] font-bold ${
                  msg.role === 'user' 
                    ? 'bg-pink-500 text-white rounded-tr-none shadow-lg shadow-pink-100' 
                    : 'bg-white text-slate-700 border-2 border-pink-50 rounded-tl-none shadow-sm'
                }`}>
                  {msg.role === 'user' ? (
                    <div className="relative group/user-msg">
                      <div className="flex flex-col gap-2 absolute -left-10 top-1/2 -translate-y-1/2 opacity-0 group-hover/user-msg:opacity-100 transition-all">
                        {/[a-zA-Z]/.test(msg.text) && (
                          <button 
                            onClick={() => {
                              const englishText = msg.text.match(/[a-zA-Z0-9\s.,!?'";:-]+/g)?.join(' ').trim();
                              if (englishText) geminiService.speak(englishText);
                            }}
                            className="p-2 bg-pink-100/50 hover:bg-pink-100 rounded-full text-pink-500 flex items-center justify-center border border-pink-200"
                            title="Play English pronunciation"
                          >
                            <Volume2 className="w-4 h-4" />
                          </button>
                        )}
                        <button 
                          onClick={() => handleSendMessage(msg.text)}
                          disabled={isTyping}
                          className="p-2 bg-pink-100/50 hover:bg-pink-100 rounded-full text-pink-500 flex items-center justify-center border border-pink-200 disabled:opacity-50"
                          title="Resend message"
                        >
                          <RotateCcw className={`w-4 h-4 ${isTyping ? 'animate-spin' : ''}`} />
                        </button>
                      </div>
                      <RenderUserText text={msg.text} />
                    </div>
                  ) : (
                    <div className="relative group/msg">
                      <div className="markdown-body prose prose-sm max-w-none prose-slate">
                        <ReactMarkdown 
                          remarkPlugins={[remarkGfm]}
                          components={{
                            strong: (props: any) => (
                              <strong 
                                className="cursor-pointer text-pink-600 hover:bg-pink-50 rounded px-0.5 transition-colors inline-flex items-center gap-0.5 group/word underline decoration-pink-200 underline-offset-2"
                                onClick={() => geminiService.speak(String(props.children))}
                                onMouseEnter={(e) => handleWordLookup(String(props.children), e)}
                                onMouseLeave={cancelLookup}
                                title="Click to hear pronunciation | Hover for definition"
                              >
                                {props.children}
                                <Volume2 className="w-2.5 h-2.5 opacity-0 group-hover/word:opacity-100 transition-opacity" />
                              </strong>
                            ),
                            code: (props: any) => {
                              const { inline, className, children } = props;
                              if (inline) {
                                return (
                                  <code 
                                    className="cursor-pointer bg-slate-100 text-pink-600 rounded px-1 transition-colors hover:bg-pink-100 inline-flex items-center gap-0.5 group/code underline decoration-pink-200 underline-offset-2"
                                    onClick={() => geminiService.speak(String(children))}
                                    onMouseEnter={(e) => handleWordLookup(String(children), e)}
                                    onMouseLeave={cancelLookup}
                                    title="Click to hear pronunciation | Hover for definition"
                                  >
                                    {children}
                                    <Volume2 className="w-2.5 h-2.5 opacity-0 group-hover/code:opacity-100 transition-opacity" />
                                  </code>
                                );
                              }
                              return <code className={className}>{children}</code>;
                            }
                          }}
                        >
                          {msg.text}
                        </ReactMarkdown>
                      </div>
                      <button 
                        onClick={() => geminiService.speak(msg.text)}
                        className="absolute -right-2 -bottom-2 p-2 bg-white border-2 border-pink-50 rounded-full shadow-sm text-pink-300 hover:text-pink-500 hover:scale-110 active:scale-95 transition-all opacity-0 group-hover/msg:opacity-100 flex items-center justify-center"
                        title="Read entire message"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
            {isTyping && (
                <div className="flex justify-start">
                    <div className="bg-white border-2 border-pink-50 p-5 rounded-full flex gap-1 items-center">
                        <div className="w-2 h-2 bg-pink-300 rounded-full animate-bounce"></div>
                        <div className="w-2 h-2 bg-pink-300 rounded-full animate-bounce delay-75"></div>
                        <div className="w-2 h-2 bg-pink-300 rounded-full animate-bounce delay-150"></div>
                    </div>
                </div>
            )}
          </div>

          <ChatInput onSend={handleSendMessage} disabled={isTyping} />
        </div>
      )}
    </div>
  );
};

const ChatInput: React.FC<{ onSend: (text: string) => void, disabled?: boolean }> = ({ onSend, disabled }) => {
  const [value, setValue] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const handleSend = () => {
    if (!value.trim() || disabled) return;
    onSend(value);
    setValue('');
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 150)}px`;
    }
  }, [value]);

  return (
    <div className="p-6 border-t-4 border-pink-100 bg-white flex items-end gap-3 rounded-t-[2.5rem]">
      <textarea 
        ref={textareaRef}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={handleKeyDown}
        disabled={disabled}
        placeholder={disabled ? "AI is thinking..." : "Your cute question..."}
        rows={1}
        className={`flex-1 p-4 rounded-3xl bg-pink-50 border-2 border-transparent outline-none focus:border-pink-500 font-bold placeholder-pink-200 text-pink-600 resize-none min-h-[56px] max-h-[150px] transition-all ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
      />
      <button 
        onClick={handleSend}
        disabled={disabled}
        className={`bg-pink-500 text-white p-4 rounded-full hover:scale-105 active:scale-95 transition-all shadow-lg mb-1 ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
      >
        <ChevronRight className="w-8 h-8" />
      </button>
    </div>
  );
};

const FlashcardView: React.FC<{ entries: DictionaryEntry[] }> = ({ entries }) => {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);

  if (entries.length === 0) return (
    <div className="h-full flex flex-col items-center justify-center p-8 text-center bg-[#FFF9FA]">
        <div className="bg-white p-8 rounded-[3rem] border-4 border-pink-100 shadow-xl">
            <GraduationCap className="w-20 h-20 mb-4 text-pink-200 mx-auto" />
            <h2 className="text-3xl font-black text-slate-800 tracking-tighter">Your deck is empty!</h2>
            <p className="mt-2 font-bold text-slate-400">Save some words to start playing.</p>
        </div>
    </div>
  );

  const current = entries[currentIndex];

  return (
    <div className="h-full flex flex-col items-center justify-center p-6 bg-[#FFF9FA] overflow-hidden">
      <div 
        className="w-full max-w-sm aspect-[3/4] perspective-1000 cursor-pointer"
        onClick={() => setIsFlipped(!isFlipped)}
      >
        <div className={`relative w-full h-full transition-transform duration-700 preserve-3d ${isFlipped ? 'rotate-y-180' : ''}`}>
          {/* Front */}
          <div className="absolute inset-0 backface-hidden bg-white rounded-[3.5rem] shadow-2xl overflow-hidden flex flex-col border-4 border-pink-100 p-8 items-center justify-center text-center">
             <div className="absolute top-8 right-8 bg-pink-500 text-white text-[10px] font-black px-4 py-2 rounded-full shadow-lg">
                 {currentIndex + 1} / {entries.length}
             </div>
             <div className="bg-pink-50 p-10 rounded-full mb-10 shadow-inner">
                <Sparkles className="w-20 h-20 text-pink-300 animate-pulse" />
             </div>
             <div>
                <span className="text-[10px] font-black uppercase text-pink-300 tracking-[1em] mb-4 block ml-[1em]">{current.partOfSpeech}</span>
                <div className="flex items-baseline gap-3 flex-wrap mb-2">
                  <h2 className="text-5xl font-black text-slate-800 tracking-tighter leading-none">{current.term}</h2>
                  {current.phonetic && (
                    <div className="flex flex-wrap gap-2">
                      {current.phonetic.split(/\s+/).map((p, i) => (
                        <span key={i} className="text-pink-400 font-mono text-xl font-bold whitespace-nowrap">{p}</span>
                      ))}
                    </div>
                  )}
                </div>
                <div className="w-24 h-2 bg-pink-100 rounded-full mx-auto"></div>
             </div>
          </div>
          {/* Back */}
          <div className="absolute inset-0 backface-hidden rotate-y-180 bg-pink-500 text-white rounded-[3.5rem] shadow-2xl p-10 flex flex-col justify-center text-center border-4 border-white">
            <h3 className="text-pink-100 text-[10px] font-black uppercase tracking-[0.3em] mb-6 underline underline-offset-8">The Secret</h3>
            <p className="text-3xl font-bold mb-10 leading-tight tracking-tight">{current.nativeExplanation}</p>
            <div className="space-y-4 text-left">
                <p className="text-pink-100 text-[10px] font-black uppercase tracking-widest">Example</p>
                <div className="bg-white/20 p-6 rounded-[2rem] border-2 border-white/10 shadow-inner">
                    <p className="font-bold text-lg mb-1 leading-tight">{current.examples[0].target}</p>
                    <p className="text-sm opacity-70 font-bold">{current.examples[0].native}</p>
                </div>
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-4 mt-12">
        <button 
          disabled={currentIndex === 0}
          onClick={(e) => { e.stopPropagation(); setCurrentIndex(i => i - 1); setIsFlipped(false); }}
          className="p-6 rounded-[2rem] bg-white text-pink-500 shadow-xl border-4 border-pink-50 disabled:opacity-30 active:scale-90 transition-all"
        >
          <ChevronLeft className="w-8 h-8" />
        </button>
        <button 
          disabled={currentIndex === entries.length - 1}
          onClick={(e) => { e.stopPropagation(); setCurrentIndex(i => i + 1); setIsFlipped(false); }}
          className="p-6 rounded-[2.5rem] bg-pink-500 text-white shadow-2xl shadow-pink-100 disabled:opacity-30 active:scale-90 transition-all px-12 font-black"
        >
          <ChevronRight className="w-8 h-8" />
        </button>
      </div>
    </div>
  );
};

const NotebookView: React.FC<{ 
    entries: DictionaryEntry[], 
    onDelete: (id: string) => void,
    onView: (entry: DictionaryEntry) => void 
}> = ({ entries, onDelete, onView }) => {
    const [story, setStory] = useState<string | null>(null);
    const [isGeneratingStory, setIsGeneratingStory] = useState(false);

    const generateStory = async () => {
        if (entries.length < 2) {
            alert("Save at least 2 words to make a story!");
            return;
        }
        setIsGeneratingStory(true);
        try {
            const text = await geminiService.generateStory(entries.map(e => e.term), entries[0].nativeLang);
            setStory(text);
        } catch (err) {
            console.error(err);
        } finally {
            setIsGeneratingStory(false);
        }
    };

    return (
        <div className="p-6 pb-10 space-y-10 animate-in fade-in duration-700 bg-[#FFF9FA] min-h-full">
            <header className="flex justify-between items-end pt-10">
                <div>
                  <h2 className="text-4xl font-black text-slate-800 tracking-tighter">My Collection 🍓</h2>
                  <p className="text-pink-300 font-black text-[10px] uppercase tracking-widest mt-1">Stored with Love</p>
                </div>
                <div className="bg-pink-100 text-pink-500 px-5 py-2 rounded-2xl text-[10px] font-black border-2 border-pink-200">
                    {entries.length} ITEMS
                </div>
            </header>

            {/* Story Button */}
            <button 
                onClick={generateStory}
                disabled={entries.length < 2 || isGeneratingStory}
                className="w-full p-6 bg-gradient-to-r from-pink-500 to-rose-400 rounded-[2.5rem] text-white font-black text-xl flex items-center justify-center gap-3 shadow-xl shadow-pink-100 disabled:opacity-50 hover:scale-[1.02] active:scale-[0.98] transition-all"
            >
                <Sparkles className="w-6 h-6" />
                {isGeneratingStory ? 'TELLING TALES...' : 'GENERATE AI STORY'}
            </button>

            {story && (
                <div className="bg-white rounded-[3rem] p-8 border-4 border-pink-100 shadow-2xl animate-in zoom-in-95 duration-500 relative">
                    <button onClick={() => setStory(null)} className="absolute top-6 right-6 text-slate-200 hover:text-pink-500 p-2 bg-pink-50 rounded-2xl transition-all">
                        <X className="w-5 h-5" />
                    </button>
                    <div className="flex items-center gap-2 mb-6">
                      <div className="w-12 h-12 bg-pink-100 rounded-full flex items-center justify-center text-pink-500 shadow-inner">
                        <Sparkles className="w-6 h-6" />
                      </div>
                      <h3 className="font-black text-pink-500 text-2xl tracking-tight">Vibe Story</h3>
                    </div>
                    <div className="text-slate-700 leading-relaxed font-bold text-lg whitespace-pre-wrap">{story}</div>
                </div>
            )}

            {entries.length === 0 ? (
                <div className="text-center py-24">
                    <div className="w-36 h-36 bg-white rounded-full flex items-center justify-center mx-auto mb-6 border-4 border-dashed border-pink-100 shadow-sm">
                      <Heart className="w-16 h-16 text-pink-50 opacity-50 fill-current" />
                    </div>
                    <h3 className="text-2xl font-black text-slate-800 tracking-tighter">Your stash is empty!</h3>
                    <p className="font-bold text-slate-400 mt-2">Find words and hit the heart button!</p>
                </div>
            ) : (
                <div className="grid grid-cols-1 gap-6">
                    {entries.map(entry => (
                        <div key={entry.id} className="bg-white rounded-[2.5rem] p-5 shadow-sm border-2 border-pink-50 flex items-center gap-5 hover:border-pink-300 hover:shadow-xl transition-all cursor-pointer group animate-in slide-in-from-right duration-500"
                             onClick={() => onView(entry)}>
                            <div className="w-14 h-14 bg-pink-50 rounded-2xl flex-shrink-0 flex items-center justify-center text-pink-300 group-hover:bg-pink-500 group-hover:text-white transition-all">
                                <BookOpen className="w-7 h-7" />
                            </div>
                            <div className="flex-1 overflow-hidden">
                                <div className="flex items-baseline gap-2 mb-1 flex-wrap">
                                  <h4 className="font-black text-2xl text-slate-800 tracking-tighter truncate leading-none">{entry.term}</h4>
                                  {entry.phonetic && (
                                    <div className="flex flex-wrap gap-1">
                                      {entry.phonetic.split(/\s+/).map((p, i) => (
                                        <span key={i} className="text-xs text-pink-400 font-mono font-bold whitespace-nowrap">{p}</span>
                                      ))}
                                    </div>
                                  )}
                                </div>
                                <div className="flex items-center gap-2">
                                    <span className="text-[8px] font-black uppercase text-pink-400 bg-pink-50 px-2 py-0.5 rounded-full border border-pink-100">{entry.partOfSpeech}</span>
                                    <p className="text-xs text-slate-400 font-bold truncate flex-1">{entry.nativeExplanation}</p>
                                </div>
                            </div>
                            <button 
                                onClick={(e) => { e.stopPropagation(); onDelete(entry.id); }}
                                className="w-14 h-14 flex items-center justify-center text-slate-200 hover:text-rose-500 hover:bg-rose-50 rounded-2xl transition-all active:scale-90"
                            >
                                <Trash2 className="w-7 h-7" />
                            </button>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
};

// --- Main App Logic ---

const AppContent: React.FC = () => {
  const [userLangs, setUserLangs] = useState<{ native: string, target: string } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [currentEntry, setCurrentEntry] = useState<DictionaryEntry | null>(() => {
    try {
      const saved = sessionStorage.getItem('lingovibe_current_entry');
      return saved ? JSON.parse(saved) : null;
    } catch (err) {
      console.error("Session storage corruption:", err);
      return null;
    }
  });
  const [isLoading, setIsLoading] = useState(false);
  const [notebook, setNotebook] = useState<DictionaryEntry[]>(() => {
    try {
      const saved = localStorage.getItem('lingovibe_notebook');
      return saved ? JSON.parse(saved) : [];
    } catch (err) {
      console.error("Local storage corruption:", err);
      return [];
    }
  });
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    const saved = localStorage.getItem('lingovibe_settings');
    if (saved) setUserLangs(JSON.parse(saved));
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('lingovibe_notebook', JSON.stringify(notebook));
    } catch (err) {
      console.error("Failed to save notebook to localStorage:", err);
      if (err instanceof DOMException && err.name === 'QuotaExceededError') {
        const hasImages = notebook.some(item => item.imageUrl);
        if (hasImages) {
          const stripped = notebook.map(item => ({ ...item, imageUrl: undefined }));
          try {
            localStorage.setItem('lingovibe_notebook', JSON.stringify(stripped));
            // Don't call setNotebook(stripped) here to avoid potential recursion
            // Instead, just alert and let the user delete things if needed
            alert("Storage full! Images were removed to save space. ✨");
          } catch (e) {
            console.error("Critical storage failure");
          }
        }
      }
    }
  }, [notebook]);

  useEffect(() => {
    try {
      if (currentEntry) {
        sessionStorage.setItem('lingovibe_current_entry', JSON.stringify(currentEntry));
      } else {
        sessionStorage.removeItem('lingovibe_current_entry');
      }
    } catch (err) {
      console.error("Failed to save current entry to sessionStorage:", err);
    }
  }, [currentEntry]);

  const saveSettings = (native: string, target: string) => {
    const settings = { native, target };
    setUserLangs(settings);
    localStorage.setItem('lingovibe_settings', JSON.stringify(settings));
  };

  const handleSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!searchQuery.trim() || !userLangs) return;

    // Check for cached definitions
    const existingEntry = notebook.find(e => e.term.toLowerCase() === searchQuery.toLowerCase());
    if (existingEntry) {
        setCurrentEntry(existingEntry);
        navigate('/');
        return;
    }

    setIsLoading(true);
    setCurrentEntry(null);
    navigate('/');

    try {
      const def = await geminiService.defineTerm(searchQuery, userLangs.native, userLangs.target);
      
      const newEntry: DictionaryEntry = {
        ...def,
        id: Date.now().toString(),
        imageUrl: undefined,
        timestamp: Date.now()
      };
      setCurrentEntry(newEntry);
    } catch (err: any) {
      console.error(err);
      const msg = err.message || "Something went wrong.";
      alert(`Oops! ${msg}`);
    } finally {
      setIsLoading(false);
    }
  };

  const addToNotebook = (entry: DictionaryEntry) => {
    const existing = notebook.find(e => e.term === entry.term);
    if (existing) {
        removeFromNotebook(existing.id);
        return;
    }
    setNotebook([entry, ...notebook]);
  };

  const removeFromNotebook = (id: string) => {
    setNotebook(notebook.filter(e => e.id !== id));
  };

  if (!userLangs) {
    return <LanguageSelector onComplete={saveSettings} />;
  }

  const isHome = location.pathname === '/' && !currentEntry && !isLoading;

  return (
    <div className="max-w-xl mx-auto h-[100dvh] bg-white relative shadow-2xl overflow-hidden flex flex-col selection:bg-pink-100 selection:text-pink-600">
      {/* Scrollable Content Area */}
      <main className="flex-1 overflow-y-auto w-full relative">
        {/* Search Landing Page */}
        {isHome && (
          <div className="p-8 bg-[#FFF9FA] min-h-full animate-in fade-in slide-in-from-top-4 duration-1000 flex flex-col justify-center items-center">
            <div className="w-full max-w-sm">
              <header className="mb-10 text-center">
                <div className="flex justify-center mb-6">
                    <div className="bg-white p-5 rounded-full shadow-xl border-4 border-pink-50 animate-bounce">
                        <Sparkles className="w-10 h-10 text-pink-500" />
                    </div>
                </div>
                <h1 className="text-5xl font-black text-slate-800 leading-[0.85] tracking-tighter">
                  Pure <br/>
                  <span className="text-pink-500">Magic.</span>
                </h1>
                <p className="text-pink-300 font-black uppercase tracking-[0.3em] text-[8px] mt-4">Sweet Language Learning</p>
              </header>
              
              <form onSubmit={handleSearch} className="relative group mb-10">
                <input 
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Type your vibe..."
                  className="w-full bg-white p-6 pr-20 rounded-full shadow-2xl shadow-pink-100 border-4 border-transparent focus:border-pink-500 outline-none text-xl font-black transition-all placeholder-pink-100"
                />
                <button 
                  type="submit"
                  className="absolute right-2 top-1/2 -translate-y-1/2 bg-pink-500 text-white p-4 rounded-full hover:scale-110 active:scale-95 transition-all shadow-xl shadow-pink-100"
                >
                  <Search className="w-6 h-6" />
                </button>
              </form>

              <div className="grid grid-cols-2 gap-3 mb-10">
                 <div className="bg-white p-6 rounded-[2.5rem] shadow-sm border-4 border-pink-50 text-center">
                    <p className="text-pink-200 text-[8px] font-black uppercase tracking-widest mb-1">TARGET</p>
                    <p className="font-black text-xl text-pink-500 tracking-tight">{userLangs.target}</p>
                 </div>
                 <div className="bg-white p-6 rounded-[2.5rem] shadow-sm border-4 border-pink-50 text-center">
                    <p className="text-pink-200 text-[8px] font-black uppercase tracking-widest mb-1">NATIVE</p>
                    <p className="font-black text-xl text-slate-700 tracking-tight">{userLangs.native}</p>
                 </div>
              </div>
            </div>
          </div>
        )}

        {isLoading && (
          <div className="flex flex-col items-center justify-center min-h-full bg-[#FFF9FA] space-y-6 p-10 text-center">
            <div className="relative">
              <div className="w-24 h-24 border-[10px] border-white border-t-pink-500 rounded-full animate-spin shadow-xl"></div>
              <Heart className="w-10 h-10 text-pink-500 absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 animate-pulse fill-current" />
            </div>
            <div>
              <h3 className="text-3xl font-black text-slate-800 tracking-tighter">Polishing... ✨</h3>
              <p className="text-pink-300 font-black text-[8px] uppercase tracking-widest mt-2">Consulting the Cute AI Oracle</p>
            </div>
          </div>
        )}

        <Routes>
          <Route path="/" element={
            currentEntry ? (
              <div className="relative bg-[#FFF9FA] min-h-full">
                  <button 
                      onClick={() => { setCurrentEntry(null); setSearchQuery(''); }}
                      className="absolute top-8 left-6 z-20 bg-white/80 backdrop-blur-xl p-4 rounded-full text-pink-500 hover:bg-white active:scale-90 transition-all shadow-xl border-2 border-pink-50"
                  >
                      <ArrowLeft className="w-8 h-8" />
                  </button>
                  <DefinitionView 
                      entry={currentEntry} 
                      onSave={addToNotebook}
                      isSaved={notebook.some(e => e.term === currentEntry.term)}
                  />
              </div>
            ) : null
          } />
          <Route path="/notebook" element={
              <NotebookView 
                  entries={notebook} 
                  onDelete={removeFromNotebook}
                  onView={(entry) => {
                      setCurrentEntry(entry);
                      navigate('/');
                  }}
              />
          } />
          <Route path="/study" element={<FlashcardView entries={notebook} />} />
          <Route path="/settings" element={
              <div className="p-10 pt-32 min-h-full bg-[#FFF9FA]">
                  <h2 className="text-5xl font-black text-slate-800 mb-2 tracking-tighter">Gear ⚙️</h2>
                  <p className="text-pink-300 font-bold mb-14 uppercase text-[10px] tracking-[0.3em]">Configure the Lab</p>
                  <button 
                      onClick={() => {
                          localStorage.removeItem('lingovibe_settings');
                          setUserLangs(null);
                      }}
                      className="w-full bg-white border-4 border-rose-50 text-rose-500 p-8 rounded-[3rem] font-black text-xl flex items-center justify-center gap-4 hover:bg-rose-50 active:scale-95 transition-all shadow-xl shadow-rose-100"
                  >
                      <Trash2 className="w-7 h-7" />
                      RESET EXPERIENCE
                  </button>
                  
                  <div className="mt-12 p-10 bg-white rounded-[3.5rem] border-4 border-pink-50 shadow-sm text-center">
                      <Heart className="w-10 h-10 text-pink-100 mx-auto mb-4 fill-current" />
                      <p className="text-pink-300 text-[10px] font-black uppercase tracking-widest mb-2">Love & Logic</p>
                      <p className="text-slate-800 font-black text-2xl tracking-tighter leading-none mb-4">Powered by Gemini AI</p>
                      <div className="flex flex-col items-center gap-1.5 font-bold">
                          <span className="text-[10px] text-slate-400 bg-slate-50 px-3 py-1 rounded-full border border-slate-100 uppercase tracking-widest">
                              Model: Gemini 2.5 Flash
                          </span>
                          <span className={`text-[10px] px-3 py-1 rounded-full border flex items-center gap-1.5 uppercase tracking-widest transition-colors ${
                              apiStatus === 'Active' ? 'text-emerald-500 bg-emerald-50 border-emerald-100' :
                              apiStatus === 'Busy' ? 'text-orange-500 bg-orange-50 border-orange-100' :
                              'text-red-500 bg-red-50 border-red-100'
                          }`}>
                              <div className={`w-1.5 h-1.5 rounded-full ${
                                  apiStatus === 'Active' ? 'bg-emerald-500 animate-pulse' :
                                  apiStatus === 'Busy' ? 'bg-orange-500 animate-bounce' :
                                  'bg-red-500'
                              }`}></div>
                              API Status: {apiStatus}
                          </span>
                      </div>
                  </div>
              </div>
          } />
        </Routes>
      </main>

      {/* Bottom Navigation - Cuter Icons & Layout */}
      <nav className="shrink-0 bg-white/90 backdrop-blur-2xl border-t-4 border-pink-50 px-10 py-6 flex justify-between items-center z-40 rounded-t-[3.5rem] shadow-[0_-15px_60px_rgba(255,182,193,0.15)]">
        <Link to="/" className={`flex flex-col items-center gap-1.5 transition-all ${location.pathname === '/' ? 'text-pink-500 scale-125' : 'text-slate-200 hover:text-pink-200'}`}>
          <Search className="w-8 h-8" strokeWidth={3.5} />
          <span className="text-[8px] font-black uppercase tracking-widest">FIND</span>
        </Link>
        <Link to="/notebook" className={`flex flex-col items-center gap-1.5 transition-all ${location.pathname === '/notebook' ? 'text-pink-500 scale-125' : 'text-slate-200 hover:text-pink-200'}`}>
          <Heart className={`w-8 h-8 ${location.pathname === '/notebook' ? 'fill-current' : ''}`} strokeWidth={3.5} />
          <span className="text-[8px] font-black uppercase tracking-widest">SAVED</span>
        </Link>
        <Link to="/study" className={`flex flex-col items-center gap-1.5 transition-all group ${location.pathname === '/study' ? 'text-pink-500 scale-125' : 'text-slate-200'}`}>
          <div className={`p-5 rounded-full -mt-20 shadow-2xl transition-all group-hover:scale-110 group-active:scale-95 ${location.pathname === '/study' ? 'bg-pink-500 text-white shadow-pink-200' : 'bg-slate-800 text-white shadow-slate-200'}`}>
            <GraduationCap className="w-10 h-10" strokeWidth={2.5} />
          </div>
          <span className="text-[8px] font-black uppercase tracking-widest mt-1">PLAY</span>
        </Link>
        <Link to="/settings" className={`flex flex-col items-center gap-1.5 transition-all ${location.pathname === '/settings' ? 'text-pink-500 scale-125' : 'text-slate-200 hover:text-pink-200'}`}>
          <Settings className="w-8 h-8" strokeWidth={3.5} />
          <span className="text-[8px] font-black uppercase tracking-widest">GEAR</span>
        </Link>
      </nav>
    </div>
  );
};

const App: React.FC = () => {
  return (
    <HashRouter>
      <AppContent />
    </HashRouter>
  );
};

export default App;
