
import { GoogleGenAI, Type, Modality, GenerateContentResponse } from "@google/genai";
import { DictionaryEntry, Language } from "./types";

const getAI = () => {
  const apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY;
  if (!apiKey) {
    throw new Error("Missing Gemini API Key. Please configure GEMINI_API_KEY in your environment.");
  }
  return new GoogleGenAI({ apiKey });
};

const handleGeminiError = (err: any) => {
  console.error("Gemini API Error:", err);
  const status = err.status || err.error?.code;
  const message = err.message || err.error?.message || "";

  if (message.includes("key") || status === 401) {
    return "API Key 无效或未设置，请在设置中检查。";
  } else if (message.includes("billing") || status === 403) {
    return "需开启付费模式或配额偏低，请检查 Google AI Studio 结算设置。";
  } else if (status === 429) {
    return "请求太频繁（配额限制），请稍后再试或升级为付费版。";
  } else if (status === 503 || message.includes("high demand") || message.includes("UNAVAILABLE")) {
    return "Gemini 服务器当前负载过高，请稍后刷新重试。";
  }
  return `API 调用失败: ${message || "未知错误"}`;
};

let audioCtx: AudioContext | null = null;
const audioCache = new Map<string, string>();
const getAudioContext = () => {
  const AudioContext = (window as any).AudioContext || (window as any).webkitAudioContext;
  if (!audioCtx) {
    audioCtx = new AudioContext({ sampleRate: 24000 });
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
  return audioCtx;
};

// 已根据用户要求固定使用 Gemini 2.5 Flash 模型，确保输出的一致性与稳定性。
const FIXED_MODEL = 'gemini-2.5-flash';

export const geminiService = {
  async defineTerm(term: string, nativeLang: string, targetLang: string): Promise<Omit<DictionaryEntry, 'id' | 'timestamp' | 'imageUrl'>> {
    const ai = getAI();
    const prompt = `Define the following term/phrase in ${targetLang} for a speaker of ${nativeLang}.
    Term: "${term}"
    
    Requirements:
    - phonetic: IPA phonetic notation for the word (e.g., /əˈmeɪzɪŋ/). If the phrase doesn't have a standard IPA, provide a phonetic guide.
    - partOfSpeech: The grammatical category (e.g., Noun, Verb, Phrase, etc.).
    - wordForms: A few other forms of the word (e.g., plural, past tense, comparative) if applicable.
    - nativeExplanation: A natural, clear definition in ${nativeLang}.
    - examples: exactly 2 realistic examples in ${targetLang} with their ${nativeLang} translations.
    - usageNotes: A conversational, "friend-to-friend" explanation in ${nativeLang} covering culture, context, tone, and similar/confusable words. 
      IMPORTANT: If you list or explain words, ALWAYS include the phonetic and part of speech in brackets right after the word (e.g., **Word** [/ipa/] (pos): ...). 
      Be concise and witty, avoiding textbook style.
    `;

    try {
        let response;
        try {
            response = await ai.models.generateContent({
              model: FIXED_MODEL,
              contents: [{ parts: [{ text: prompt }] }],
              config: {
                responseMimeType: "application/json",
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    phonetic: { type: Type.STRING },
                    partOfSpeech: { type: Type.STRING },
                    wordForms: { 
                      type: Type.ARRAY,
                      items: { type: Type.STRING }
                    },
                    nativeExplanation: { type: Type.STRING },
                    examples: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          target: { type: Type.STRING },
                          native: { type: Type.STRING }
                        },
                        required: ["target", "native"]
                      }
                    },
                    usageNotes: { type: Type.STRING }
                  },
                  required: ["nativeExplanation", "examples", "usageNotes", "partOfSpeech"]
                }
              }
            });
        } catch (initialErr: any) {
            if (initialErr.message?.includes('503') || initialErr.status === 503) {
                console.warn("Gemini 2.5 busy, retrying in 1s...");
                await new Promise(resolve => setTimeout(resolve, 1000));
                response = await ai.models.generateContent({
                  model: FIXED_MODEL,
                  contents: [{ parts: [{ text: prompt }] }],
                  config: {
                    responseMimeType: "application/json",
                    responseSchema: {
                      type: Type.OBJECT,
                      properties: {
                        phonetic: { type: Type.STRING },
                        partOfSpeech: { type: Type.STRING },
                        wordForms: { 
                          type: Type.ARRAY,
                          items: { type: Type.STRING }
                        },
                        nativeExplanation: { type: Type.STRING },
                        examples: {
                          type: Type.ARRAY,
                          items: {
                            type: Type.OBJECT,
                            properties: {
                              target: { type: Type.STRING },
                              native: { type: Type.STRING }
                            },
                            required: ["target", "native"]
                          }
                        },
                        usageNotes: { type: Type.STRING }
                      },
                      required: ["nativeExplanation", "examples", "usageNotes", "partOfSpeech"]
                    }
                  }
                });
            } else {
                throw initialErr;
            }
        }

        const data = JSON.parse(response.text);
        return {
          term,
          phonetic: data.phonetic,
          partOfSpeech: data.partOfSpeech,
          wordForms: data.wordForms,
          nativeExplanation: data.nativeExplanation,
          examples: data.examples,
          usageNotes: data.usageNotes,
          nativeLang,
          targetLang
        };
    } catch (err: any) {
        throw new Error(handleGeminiError(err));
    }
  },
  async speak(text: string): Promise<void> {
    // Strip Chinese characters, brackets, and common punctuation from audio text
    const cleanText = text
      .replace(/[\u4e00-\u9fa5]/g, '') // Remove Chinese
      .replace(/[（）()]/g, ' ')       // Remove brackets
      .replace(/[*#_~]/g, '')         // Remove MD symbols
      .replace(/\s+/g, ' ')           // Collapse spaces
      .trim();
    
    if (!cleanText || cleanText.length < 2) return;

    if (audioCache.has(cleanText)) {
        try {
            const ctx = getAudioContext();
            const base64Audio = audioCache.get(cleanText)!;
            const binaryString = atob(base64Audio);
            const bytes = new Uint8Array(binaryString.length);
            for (let i = 0; i < binaryString.length; i++) {
                bytes[i] = binaryString.charCodeAt(i);
            }
            
            const dataInt16 = new Int16Array(bytes.buffer);
            const buffer = ctx.createBuffer(1, dataInt16.length, 24000);
            const channelData = buffer.getChannelData(0);
            for (let i = 0; i < dataInt16.length; i++) {
                channelData[i] = dataInt16[i] / 32768.0;
            }

            const source = ctx.createBufferSource();
            source.buffer = buffer;
            source.connect(ctx.destination);
            source.start();
            return;
        } catch (e) {
            console.error("Cache playback failed, refetching...", e);
            audioCache.delete(cleanText);
        }
    }
    try {
      const ai = getAI();
      const response = await ai.models.generateContent({
        model: FIXED_MODEL,
        contents: [{ parts: [{ text: `Speak this text clearly: ${cleanText}` }] }],
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Puck' },
            },
          },
        },
      });

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (base64Audio) {
        audioCache.set(cleanText, base64Audio);

        const ctx = getAudioContext();
        if (ctx.state === 'suspended') await ctx.resume();
        
        const binaryString = atob(base64Audio);
        const bytes = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }
        
        const dataInt16 = new Int16Array(bytes.buffer);
        const buffer = ctx.createBuffer(1, dataInt16.length, 24000);
        const channelData = buffer.getChannelData(0);
        for (let i = 0; i < dataInt16.length; i++) {
          channelData[i] = dataInt16[i] / 32768.0;
        }

        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);
        source.start();
        return; 
      } else {
        console.warn("No audio data returned from Gemini");
      }
    } catch (err) {
      console.warn("Gemini 2.5 TTS failed, falling back to browser speech:", err);
    }

    // Fallback: Browser Native Speech
    if (window.speechSynthesis) {
        try {
            window.speechSynthesis.cancel();
            const utterance = new SpeechSynthesisUtterance(cleanText);
            const voices = window.speechSynthesis.getVoices();
            // Prefer natural sounding English voices
            const englishVoice = voices.find(v => v.lang === 'en-US' && (v.name.includes('Natural') || v.name.includes('Google'))) 
                           || voices.find(v => v.lang.startsWith('en')) 
                           || voices[0];
            if (englishVoice) {
              utterance.voice = englishVoice;
              utterance.lang = englishVoice.lang;
            }
            utterance.rate = 0.9; // Slightly slower for clarity
            window.speechSynthesis.speak(utterance);
        } catch (e) {
            console.error("Browser TTS fatal failure:", e);
        }
    }
  },

  async chat(history: { role: 'user' | 'model', text: string }[], newMessage: string, context: DictionaryEntry): Promise<string> {
    const ai = getAI();
    
    const historyToUse = history.length > 0 && history[history.length - 1].text === newMessage
      ? history.slice(0, -1)
      : history;

    const formattedHistory: { role: 'user' | 'model', parts: [{ text: string }] }[] = [];
    let lastRole: 'user' | 'model' | null = null;

    for (const msg of historyToUse) {
      if (msg.role === lastRole) continue;
      formattedHistory.push({
        role: msg.role,
        parts: [{ text: msg.text }]
      });
      lastRole = msg.role;
    }

    if (formattedHistory.length > 0 && formattedHistory[formattedHistory.length - 1].role === 'user') {
      formattedHistory.pop();
    }

    try {
        const chat = ai.chats.create({
          model: FIXED_MODEL,
          history: formattedHistory,
          config: {
            systemInstruction: `You are a friendly language tutor. The user is currently learning the word "${context.term}" (${context.partOfSpeech}) (from ${context.targetLang} to ${context.nativeLang}). 
            Be helpful, witty, and ensure your answers are formatted using clear Markdown.
            IMPORTANT: When you mention or list words in the target language (${context.targetLang}), ALWAYS include their phonetic (IPA) and part of speech in brackets right after the word (e.g., word [/ipa/] (pos)).`
          }
        });

        const response = await chat.sendMessage({ message: newMessage });
        return response.text || "抱歉，我无法处理该请求。";
    } catch (err) {
        return handleGeminiError(err);
    }
  },

  async generateStory(terms: string[], nativeLang: string): Promise<string> {
    const ai = getAI();
    const prompt = `Create a short, funny, and engaging story in both the target languages and ${nativeLang} using these words: ${terms.join(', ')}. The goal is to help a student memorize them in context. Keep it under 200 words. Make it very vivid and creative!`;
    
    const response = await ai.models.generateContent({
      model: FIXED_MODEL,
      contents: [{ parts: [{ text: prompt }] }]
    });
    return response.text || "Could not generate a story.";
  }
};
