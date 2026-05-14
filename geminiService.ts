
import { GoogleGenAI, Type, Modality, GenerateContentResponse } from "@google/genai";
import { DictionaryEntry, Language } from "./types";

const getAI = () => {
  const apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY;
  if (!apiKey) {
    throw new Error("Missing Gemini API Key. Please configure GEMINI_API_KEY in your environment.");
  }
  return new GoogleGenAI({ apiKey });
};

export const geminiService = {
  async defineTerm(term: string, nativeLang: string, targetLang: string): Promise<Omit<DictionaryEntry, 'id' | 'timestamp' | 'imageUrl'>> {
    const ai = getAI();
    const prompt = `Define the following term/phrase in ${targetLang} for a speaker of ${nativeLang}.
    Term: "${term}"
    
    Requirements:
    - partOfSpeech: The grammatical category (e.g., Noun, Verb, Phrase, etc.).
    - wordForms: A few other forms of the word (e.g., plural, past tense, comparative) if applicable.
    - nativeExplanation: A natural, clear definition in ${nativeLang}.
    - examples: exactly 2 realistic examples in ${targetLang} with their ${nativeLang} translations.
    - usageNotes: A conversational, "friend-to-friend" explanation in ${nativeLang} covering culture, context, tone, and similar/confusable words. Be concise and witty, avoiding textbook style.
    `;

    const response = await ai.models.generateContent({
      model: 'gemini-2.0-flash-exp',
      contents: [{ parts: [{ text: prompt }] }],
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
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

    const data = JSON.parse(response.text);
    return {
      term,
      partOfSpeech: data.partOfSpeech,
      wordForms: data.wordForms,
      nativeExplanation: data.nativeExplanation,
      examples: data.examples,
      usageNotes: data.usageNotes,
      nativeLang,
      targetLang
    };
  },

  async speak(text: string): Promise<void> {
    try {
      const ai = getAI();
      const response = await ai.models.generateContent({
        model: "gemini-2.0-flash-exp",
        contents: [{ parts: [{ text: `Speak naturally with clear pronunciation: ${text}` }] }],
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Kore' },
            },
          },
        },
      });

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (base64Audio) {
        const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
        const binaryString = atob(base64Audio);
        const len = binaryString.length;
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }
        
        const dataInt16 = new Int16Array(bytes.buffer);
        const buffer = audioCtx.createBuffer(1, dataInt16.length, 24000);
        const channelData = buffer.getChannelData(0);
        for (let i = 0; i < dataInt16.length; i++) {
          channelData[i] = dataInt16[i] / 32768.0;
        }

        const source = audioCtx.createBufferSource();
        source.buffer = buffer;
        source.connect(audioCtx.destination);
        source.start();
        return; // Success
      }
    } catch (err) {
      console.warn("Gemini TTS failed, falling back to browser speech:", err);
    }

    // Fallback: Browser Native Speech
    if (window.speechSynthesis) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      const voices = window.speechSynthesis.getVoices();
      const englishVoice = voices.find(v => v.lang.startsWith('en')) || voices[0];
      if (englishVoice) {
        utterance.voice = englishVoice;
        utterance.lang = englishVoice.lang;
      }
      window.speechSynthesis.speak(utterance);
    }
  },

  async chat(history: { role: 'user' | 'model', text: string }[], newMessage: string, context: DictionaryEntry): Promise<string> {
    const ai = getAI();
    
    // Format history for the API. 
    // The history passed to chats.create MUST end with a 'model' message 
    // because sendMessage will append a 'user' message.
    // We also ensure roles alternate.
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

    // If the last message in history is 'user', we must remove it 
    // because chat.sendMessage will append another 'user' message.
    if (formattedHistory.length > 0 && formattedHistory[formattedHistory.length - 1].role === 'user') {
      formattedHistory.pop();
    }

    const chat = ai.chats.create({
      model: 'gemini-2.0-flash-exp',
      history: formattedHistory,
      config: {
        systemInstruction: `You are a friendly language tutor. The user is currently learning the word "${context.term}" (${context.partOfSpeech}) (from ${context.targetLang} to ${context.nativeLang}). 
        
        CRITICAL FORMATTING RULES:
        1. Use clear Markdown structure.
        2. Use paragraphs for different ideas.
        3. Use bullet points or numbered lists for examples or steps.
        4. Use bold text (**word**) for emphasis on key terms.
        5. Use headings (###) for major sections if the explanation is long.
        6. Ensure there is a blank line between paragraphs and list items.
        7. Avoid long walls of text. Break them up into digestible chunks.
        
        Be helpful, funny, and conversational while maintaining this structure.`
      }
    });

    const response = await chat.sendMessage({ message: newMessage });
    return response.text || "Sorry, I couldn't process that.";
  },

  async generateStory(terms: string[], nativeLang: string): Promise<string> {
    const ai = getAI();
    const prompt = `Create a short, funny, and engaging story in both the target languages and ${nativeLang} using these words: ${terms.join(', ')}. The goal is to help a student memorize them in context. Keep it under 200 words. Make it very vivid and creative!`;
    
    const response = await ai.models.generateContent({
      model: 'gemini-2.0-flash-exp',
      contents: [{ parts: [{ text: prompt }] }]
    });
    return response.text || "Could not generate a story.";
  }
};
