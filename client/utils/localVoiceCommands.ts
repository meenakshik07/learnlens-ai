import type { VoiceAssistantPlan, VoiceSupportedLanguage } from '../types';
import { levenshteinDistance, normalizeUnicodeCommandText } from './voice';

const NUMBER_WORDS: Record<string, number> = {
  // English
  one: 1,
  first: 1,
  two: 2,
  second: 2,
  to: 2,
  too: 2,
  three: 3,
  third: 3,
  four: 4,
  fourth: 4,
  for: 4,
  five: 5,
  fifth: 5,
  six: 6,
  sixth: 6,
  seven: 7,
  seventh: 7,
  eight: 8,
  eighth: 8,
  nine: 9,
  ninth: 9,
  ten: 10,
  tenth: 10,
  eleven: 11,
  twelve: 12,
  // Tamil
  'ஒன்று': 1,
  'முதல்': 1,
  'ஒன்னு': 1,
  'இரண்டு': 2,
  'ரெண்டு': 2,
  'இரண்டாவது': 2,
  'மூன்று': 3,
  'மூணு': 3,
  'மூன்றாவது': 3,
  'நான்கு': 4,
  'நாலு': 4,
  'நான்காவது': 4,
  'ஐந்து': 5,
  'அஞ்சு': 5,
  'ஆறு': 6,
  'ஏழு': 7,
  'எட்டு': 8,
  'ஒன்பது': 9,
  'பத்து': 10,
  // Malayalam
  'ഒന്ന്': 1,
  'ആദ്യ': 1,
  'രണ്ട്': 2,
  'രണ്ടാം': 2,
  'രണ്ടാമത്തെ': 2,
  'മൂന്ന്': 3,
  'മൂന്നാം': 3,
  'നാല്': 4,
  'നാലാം': 4,
  'അഞ്ച്': 5,
  'ആറ്': 6,
  'ഏഴ്': 7,
  'എട്ട്': 8,
  'ഒൻപത്': 9,
  'പത്ത്': 10,
  // Hindi
  'एक': 1,
  'दो': 2,
  'तीन': 3,
  'चार': 4,
  'पांच': 5,
};

export function detectTranscriptLanguage(
  transcript: string,
  fallback: VoiceSupportedLanguage = 'en-IN'
): VoiceSupportedLanguage {
  if (/[\u0B80-\u0BFF]/.test(transcript)) return 'ta-IN';
  if (/[\u0D00-\u0D7F]/.test(transcript)) return 'ml-IN';
  if (/[\u0900-\u097F]/.test(transcript)) return 'hi-IN';
  if (/[a-zA-Z]/.test(transcript)) return 'en-IN';
  return fallback;
}

function singularizeToken(tok: string): string {
  return tok.length > 4 && tok.endsWith('s') && !tok.endsWith('ss') ? tok.slice(0, -1) : tok;
}

function matchesLooseCandidates(normalized: string, candidates: string[]): boolean {
  const tokens = normalized.split(' ').filter(Boolean);
  if (tokens.length === 0) return false;
  const singularNorm = tokens.map(singularizeToken).join(' ');

  for (const rawCandidate of candidates) {
    const cleanCand = normalizeUnicodeCommandText(rawCandidate);
    if (!cleanCand) continue;

    if (
      normalized === cleanCand ||
      singularNorm === cleanCand ||
      normalized.includes(cleanCand) ||
      singularNorm.includes(cleanCand)
    ) {
      return true;
    }

    const candTokens = cleanCand.split(' ').filter(Boolean);
    const windowSize = candTokens.length;
    if (tokens.length < windowSize) continue;

    // Allow fuzzy matching on tokens >= 4 chars (or Indic words >= 3 chars)
    const isShortSingleAscii =
      windowSize === 1 && /^[a-z0-9]+$/.test(cleanCand) && cleanCand.length <= 3;
    if (isShortSingleAscii) continue;

    const maxDist = cleanCand.length >= 8 ? 2 : 1;
    const candDigits = (cleanCand.match(/\d+/g) || []).join(',');

    for (let i = 0; i <= tokens.length - windowSize; i++) {
      const slice = tokens.slice(i, i + windowSize);
      const rawWin = slice.join(' ');
      if (candDigits) {
        const winDigits = (rawWin.match(/\d+/g) || []).join(',');
        if (winDigits !== candDigits) continue;
      }
      const singWin = slice.map(singularizeToken).join(' ');
      if (
        levenshteinDistance(rawWin, cleanCand) <= maxDist ||
        levenshteinDistance(singWin, cleanCand) <= maxDist
      ) {
        return true;
      }
    }
  }
  return false;
}

function extractNumberFromToken(tok: string): number | null {
  if (/^\d+$/.test(tok)) {
    const parsed = Number(tok);
    return parsed >= 1 && parsed <= 99 ? parsed : null;
  }
  if (tok in NUMBER_WORDS) {
    return NUMBER_WORDS[tok];
  }
  return null;
}

function localizedReply(
  lang: VoiceSupportedLanguage,
  replies: { en: string; ta: string; ml: string; hi?: string }
): string {
  switch (lang) {
    case 'ta-IN':
      return replies.ta;
    case 'ml-IN':
      return replies.ml;
    case 'hi-IN':
      return replies.hi || replies.en;
    default:
      return replies.en;
  }
}

function makePlan(
  lang: VoiceSupportedLanguage,
  partial: Omit<VoiceAssistantPlan, 'spokenLanguage' | 'citedPages' | 'groundedInDocument'>
): VoiceAssistantPlan {
  return {
    ...partial,
    spokenLanguage: lang,
    citedPages: [],
    groundedInDocument: false,
  };
}

/**
 * Offline local command matcher (zero AI, zero network).
 * Matches spoken/typed control commands across English, Tamil, and Malayalam.
 * Returns null for natural questions or complex requests that genuinely require AI.
 */
export function matchLocalVoiceCommand(
  rawTranscript: string,
  fallbackLang: VoiceSupportedLanguage = 'en-IN'
): VoiceAssistantPlan | null {
  const n = normalizeUnicodeCommandText(rawTranscript);
  if (!n) return null;

  const lang = detectTranscriptLanguage(rawTranscript, fallbackLang);
  const tokens = n.split(' ').filter(Boolean);

  // If the user is clearly asking an open-ended question / explanation request, leave it for AI
  const looksLikeNaturalQuestion =
    tokens.length >= 4 &&
    (/^(?:what|why|how|when|where|who|explain|describe|summarize|tell me|define)\b/.test(n) ||
      /(?:என்ன|ஏன்|எப்படி|விளக்கு|எளிமையா|சுருக்கு|എന്താണ്|എന്തുകൊണ്ട്|എങ്ങനെ|വിശദീകരിക്കൂ|ചുരുക്കൂ)/.test(
        n
      ));

  if (looksLikeNaturalQuestion) {
    // Only allow explicit quiz/language/section imperatives to still match below
    const hasExplicitControlWord =
      /\b(section|chapter|quiz|option|tamil|malayalam|english|hindi|slower|faster|pause|resume|repeat|help)\b/.test(
        n
      ) ||
      /(?:பகுதி|வினாடி|விருப்பம்|தமிழ்|ஆங்கிலம்|மலையாளம்|மெதுவாக|வேகமாக|உதவி|ഭാഗം|ക്വിസ്|ഓപ്ഷൻ|തമിഴ്|മലയാളം|പതുക്കെ|വേഗത്തിൽ|സഹായം)/.test(
        n
      );
    if (!hasExplicitControlWord) return null;
  }

  // 1. Change language
  const langTargetMap: Array<{
    target: VoiceSupportedLanguage;
    label: { en: string; ta: string; ml: string };
    candidates: string[];
  }> = [
    {
      target: 'ta-IN',
      label: { en: 'Tamil', ta: 'தமிழ்', ml: 'തമിഴ്' },
      candidates: [
        'tamil',
        'change to tamil',
        'switch to tamil',
        'change language to tamil',
        'switch language to tamil',
        'தமிழ்',
        'தமிழ் மொழி',
        'തമിഴ്',
      ],
    },
    {
      target: 'ml-IN',
      label: { en: 'Malayalam', ta: 'மலையாளம்', ml: 'മലയാളം' },
      candidates: [
        'malayalam',
        'change to malayalam',
        'switch to malayalam',
        'change language to malayalam',
        'switch language to malayalam',
        'മലയാളം',
        'മലയാളം ഭാഷ',
        'மலையாளம்',
      ],
    },
    {
      target: 'en-IN',
      label: { en: 'English', ta: 'ஆங்கிலம்', ml: 'ഇംഗ്ലീഷ്' },
      candidates: [
        'english',
        'change to english',
        'switch to english',
        'change language to english',
        'switch language to english',
        'ஆங்கிலம்',
        'ഇംഗ്ലീഷ്',
      ],
    },
    {
      target: 'hi-IN',
      label: { en: 'Hindi', ta: 'இந்தி', ml: 'ഹിന്ദി' },
      candidates: [
        'hindi',
        'change to hindi',
        'switch to hindi',
        'change language to hindi',
        'हिंदी',
        'இந்தி',
        'ഹിന്ദി',
      ],
    },
  ];

  const mentionsLanguageIntent =
    tokens.length <= 5 ||
    /\b(language|switch|change)\b/.test(n) ||
    /(?:மொழி|மாற்று|ഭാഷ|മാറ്റുക)/.test(n);

  if (mentionsLanguageIntent) {
    for (const item of langTargetMap) {
      if (matchesLooseCandidates(n, item.candidates)) {
        return makePlan(item.target, {
          action: 'change_language',
          targetLanguage: item.target,
          spokenReply: localizedReply(item.target, {
            en: `Switching language to ${item.label.en}.`,
            ta: `மொழியை ${item.label.ta} ஆக மாற்றுகிறேன்.`,
            ml: `ഭാഷ ${item.label.ml} ആയി മാറ്റുന്നു.`,
            hi: 'भाषा बदल रही हूँ।',
          }),
        });
      }
    }
  }

  // 2. Help / What can you do
  if (
    matchesLooseCandidates(n, [
      'help',
      'commands',
      'list commands',
      'what can you do',
      'shortcuts',
      'உதவி',
      'கட்டளைகள்',
      'என்ன செய்ய முடியும்',
      'സഹായം',
      'കമാൻഡുകൾ',
      'എന്തൊക്കെ ചെയ്യാം',
    ])
  ) {
    return makePlan(lang, {
      action: 'what_can_you_do',
      spokenReply: localizedReply(lang, {
        en: 'Opening help and commands. You can say next section, previous, repeat, slower, faster, open introduction, section number, start quiz, option 1 to 4, or pause.',
        ta: 'உதவி மற்றும் கட்டளைகள் பட்டியலைத் திறக்கிறேன். அடுத்த பகுதி, முந்தைய பகுதி, மீண்டும், மெதுவாக, வேகமாக, வினாடி வினா, விருப்பம் 1 முதல் 4, இடைநிறுத்து என்று சொல்லலாம்.',
        ml: 'സഹായവും കമാൻഡുകളും തുറക്കുന്നു. അടുത്ത ഭാഗം, പിന്നോട്ട്, ആവർത്തിക്കുക, പതുക്കെ, വേഗത്തിൽ, ക്വിസ്, ഓപ്ഷൻ 1 മുതൽ 4, നിർത്തുക എന്നിവ പറയാം.',
      }),
    });
  }

  // 3. Quiz option 1-4 (check before general numbers so "option 2" matches answer_quiz, not section 2)
  const optionGroups: Array<{ index: number; num: number; candidates: string[] }> = [
    {
      index: 0,
      num: 1,
      candidates: [
        'option 1',
        'option one',
        'first option',
        'choice 1',
        'choice a',
        'answer 1',
        'answer one',
        'விருப்பம் 1',
        'விருப்பம் ஒன்று',
        'ஆப்ஷன் 1',
        'ஆப்ஷன் ஒன்று',
        'ഓപ്ഷൻ 1',
        'ഓപ്ഷൻ ഒന്ന്',
      ],
    },
    {
      index: 1,
      num: 2,
      candidates: [
        'option 2',
        'option two',
        'option to',
        'option too',
        'second option',
        'choice 2',
        'choice b',
        'answer 2',
        'answer two',
        'விருப்பம் 2',
        'விருப்பம் இரண்டு',
        'ஆப்ஷன் 2',
        'ஆப்ஷன் இரண்டு',
        'ഓപ്ഷൻ 2',
        'ഓപ്ഷൻ രണ്ട്',
      ],
    },
    {
      index: 2,
      num: 3,
      candidates: [
        'option 3',
        'option three',
        'third option',
        'choice 3',
        'choice c',
        'answer 3',
        'answer three',
        'விருப்பம் 3',
        'விருப்பம் மூன்று',
        'ஆப்ஷன் 3',
        'ஆப்ஷன் மூன்று',
        'ഓപ്ഷൻ 3',
        'ഓപ്ഷൻ മൂന്ന്',
      ],
    },
    {
      index: 3,
      num: 4,
      candidates: [
        'option 4',
        'option four',
        'option for',
        'fourth option',
        'choice 4',
        'choice d',
        'answer 4',
        'answer four',
        'விருப்பம் 4',
        'விருப்பம் நான்கு',
        'ஆப்ஷன் 4',
        'ஆப்ஷன் நான்கு',
        'ഓപ്ഷൻ 4',
        'ഓപ്ഷൻ നാല്',
      ],
    },
  ];
  for (const opt of optionGroups) {
    if (matchesLooseCandidates(n, opt.candidates)) {
      return makePlan(lang, {
        action: 'answer_quiz',
        optionIndex: opt.index,
        spokenReply: localizedReply(lang, {
          en: `Selecting option ${opt.num}.`,
          ta: `விருப்பம் ${opt.num} தேர்வு செய்கிறேன்.`,
          ml: `ഓപ്ഷൻ ${opt.num} തിരഞ്ഞെടുക്കുന്നു.`,
        }),
      });
    }
  }

  // 4. Read/open introduction or section N
  if (
    matchesLooseCandidates(n, [
      'open introduction',
      'read introduction',
      'introduction',
      'intro',
      'open intro',
      'read intro',
      'அறிமுகம்',
      'அறிமுகம் படி',
      'அறிமுகத்தைத் திற',
      'ആമുഖം',
      'ആമുഖം വായിക്കൂ',
      'ആമുഖം തുറക്കൂ',
    ])
  ) {
    return makePlan(lang, {
      action: 'read_section',
      sectionNumber: 1,
      spokenReply: localizedReply(lang, {
        en: 'Opening introduction, section 1.',
        ta: 'அறிமுகம், பகுதி 1 ஐத் திறக்கிறேன்.',
        ml: 'ആമുഖം, ഭാഗം 1 തുറക്കുന്നു.',
      }),
    });
  }

  // Section/part N detection across EN/TA/ML
  const hasSectionCue =
    /\b(section|chapter|part|read|open|goto)\b/.test(n) ||
    /(?:பகுதி|பாடம்|பிரிவு|படி|திற|ഭാഗം|അധ്യായം|വായിക്കൂ|തുറക്കൂ)/.test(n);

  if (hasSectionCue) {
    const regexNum = n.match(
      /(?:section|chapter|part|பகுதி|பாடம்|பிரிவு|ഭാഗം|അധ്യായം)\s*(?:number\s*)?([^\s]+)/
    );
    let parsedSection: number | null = regexNum ? extractNumberFromToken(regexNum[1]) : null;
    if (parsedSection === null) {
      for (const tok of tokens) {
        const num = extractNumberFromToken(tok);
        if (num !== null) {
          parsedSection = num;
          break;
        }
      }
    }
    if (parsedSection !== null) {
      return makePlan(lang, {
        action: 'read_section',
        sectionNumber: parsedSection,
        spokenReply: localizedReply(lang, {
          en: `Opening section ${parsedSection}.`,
          ta: `பகுதி ${parsedSection} ஐத் திறக்கிறேன்.`,
          ml: `ഭാഗം ${parsedSection} തുറക്കുന്നു.`,
        }),
      });
    }
  }

  // 5. Open / Go to study tabs (EN / TA / ML)
  const tabMatchers: Array<{
    tab: NonNullable<VoiceAssistantPlan['targetTab']>;
    phrases: string[];
    replies: { en: string; ta: string; ml: string };
  }> = [
    {
      tab: 'mindmap',
      phrases: [
        'open mind map',
        'go to mind map',
        'show mind map',
        'open mindmap',
        'go to mindmap',
        'mind map',
        'மன வரைபடம் திற',
        'மன வரைபடத்திற்கு செல்',
        'மன வரைபடம்',
        'மைண்ட் மேப் திற',
        'மைண்ட் மேப்',
        'മൈൻഡ് മാപ്പ് തുറക്കൂ',
        'മൈൻഡ് മാപ്പ് തുറക്കുക',
        'മൈൻഡ് മാപ്പിലേക്ക് പോകുക',
        'മൈൻഡ് മാപ്പ്',
      ],
      replies: {
        en: 'Opening Mind map.',
        ta: 'மன வரைபடத்தைத் திறக்கிறேன்.',
        ml: 'മൈൻഡ് മാപ്പ് തുറക്കുന്നു.',
      },
    },
    {
      tab: 'notes',
      phrases: [
        'open notes',
        'go to notes',
        'show notes',
        'notes tab',
        'notes',
        'குறிப்புகள் திற',
        'குறிப்புகளை திற',
        'குறிப்புகளுக்கு செல்',
        'குறிப்புகள்',
        'நோட்ஸ் திற',
        'நோட்ஸ்',
        'നോട്ട്സ് തുറക്കൂ',
        'നോട്ട്സ് തുറക്കുക',
        'നോട്ട്സിലേക്ക് പോകുക',
        'കുറിപ്പുകൾ തുറക്കൂ',
        'കുറിപ്പുകൾ തുറക്കുക',
        'നോട്ട്സ്',
      ],
      replies: {
        en: 'Opening Notes.',
        ta: 'குறிப்புகளைத் திறக்கிறேன்.',
        ml: 'നോട്ട്സ് തുറക്കുന്നു.',
      },
    },
    {
      tab: 'translate',
      phrases: [
        'open translate',
        'go to translate',
        'open translation',
        'go to translation',
        'translate tab',
        'மொழிபெயர்ப்பு திற',
        'மொழிபெயர்ப்புக்கு செல்',
        'மொழிபெயர்ப்பு',
        'டிரான்ஸ்லேட் திற',
        'പരിഭാഷ തുറക്കൂ',
        'പരിഭാഷ തുറക്കുക',
        'പരിഭാഷയിലേക്ക് പോകുക',
        'വിവർത്തനം തുറക്കുക',
        'ട്രാൻസ്ലേറ്റ് തുറക്കൂ',
      ],
      replies: {
        en: 'Opening Translate.',
        ta: 'மொழிபெயர்ப்பைத் திறக்கிறேன்.',
        ml: 'പരിഭാഷ തുറക്കുന്നു.',
      },
    },
    {
      tab: 'listen',
      phrases: [
        'open listen',
        'go to listen',
        'show listen',
        'listen tab',
        'open audio',
        'go to audio',
        'கேள் திற',
        'கேள் பகுதிக்கு செல்',
        'லிசன் திற',
        'ஆடியோ திற',
        'ஒலி திற',
        'കേൾക്കുക തുറക്കൂ',
        'കേൾക്കൂ തുറക്കുക',
        'ലിസൺ തുറക്കൂ',
        'ലിസണിലേക്ക് പോകുക',
        'ഓഡിയോ തുറക്കൂ',
      ],
      replies: {
        en: 'Opening Listen.',
        ta: 'கேள் பகுதியைத் திறக்கிறேன்.',
        ml: 'കേൾക്കുക തുറക്കുന്നു.',
      },
    },
    {
      tab: 'tutor',
      phrases: [
        'open ai tutor',
        'go to ai tutor',
        'open tutor',
        'go to tutor',
        'ai tutor',
        'tutor tab',
        'ஆசிரியர் திற',
        'ஏஐ ஆசிரியர் திற',
        'டியூட்டர் திற',
        'டியூட்டருக்கு செல்',
        'എഐ ട്യൂട്ടർ തുറക്കൂ',
        'ട്യൂട്ടർ തുറക്കൂ',
        'ട്യൂട്ടർ തുറക്കുക',
        'ട്യൂട്ടറിലേക്ക് പോകുക',
      ],
      replies: {
        en: 'Opening AI Tutor.',
        ta: 'ஆசிரியரைத் திறக்கிறேன்.',
        ml: 'എഐ ട്യൂട്ടർ തുറക്കുന്നു.',
      },
    },
    {
      tab: 'cards',
      phrases: [
        'open cards',
        'go to cards',
        'open learning cards',
        'open flashcards',
        'go to flashcards',
        'cards tab',
        'அட்டைகள் திற',
        'கற்றல் அட்டைகள் திற',
        'கார்ட்ஸ் திற',
        'அட்டைகள்',
        'കാർഡുകൾ തുറക്കൂ',
        'കാർഡുകൾ തുറക്കുക',
        'കാർഡ്സ് തുറക്കൂ',
        'പഠന കാർഡുകൾ തുറക്കൂ',
      ],
      replies: {
        en: 'Opening Cards.',
        ta: 'அட்டைகளைத் திறக்கிறேன்.',
        ml: 'കാർഡുകൾ തുറക്കുന്നു.',
      },
    },
    {
      tab: 'quiz',
      phrases: [
        'open quiz',
        'go to quiz',
        'quiz tab',
        'வினாடி வினா திற',
        'வினாடி வினாவுக்கு செல்',
        'க்விஸ் திற',
        'ക്വിസ് തുറക്കൂ',
        'ക്വിസ് തുറക്കുക',
        'ക്വിസിലേക്ക് പോകുക',
      ],
      replies: {
        en: 'Opening Quiz.',
        ta: 'வினாடி வினாவைத் திறக்கிறேன்.',
        ml: 'ക്വിസ് തുറക്കുന്നു.',
      },
    },
  ];

  for (const matcher of tabMatchers) {
    if (matchesLooseCandidates(n, matcher.phrases)) {
      return makePlan(lang, {
        action: 'open_tab',
        targetTab: matcher.tab,
        spokenReply: localizedReply(lang, matcher.replies),
      });
    }
  }

  // 5a. Start quiz
  if (
    matchesLooseCandidates(n, [
      'start quiz',
      'take quiz',
      'quiz',
      'start test',
      'வினாடி வினா',
      'தேர்வு தொடங்கு',
      'க்விஸ்',
      'ക്വിസ്',
      'ക്വിസ് തുടങ്ങുക',
    ])
  ) {
    return makePlan(lang, {
      action: 'start_quiz',
      spokenReply: localizedReply(lang, {
        en: 'Opening practice quiz.',
        ta: 'பயிற்சி வினாடி வினாவைத் திறக்கிறேன்.',
        ml: 'പ്രാക്ടീസ് ക്വിസ് തുറക്കുന്നു.',
      }),
    });
  }

  // 5b. Stop / Pause Conversation & Load next pages (before next_section/previous_section/pause so "load next pages" and "stop" match specifically)
  if (
    !/\b(stop reading|stop audio)\b/.test(n) &&
    matchesLooseCandidates(n, [
      'pause conversation',
      'stop conversation',
      'end conversation',
      'stop listening',
      'cancel conversation',
      'stop',
      'உரையாடலை நிறுத்து',
      'உரையாடலை இடைநிறுத்து',
      'பேச்சை நிறுத்து',
      'நிறுத்து',
      'நிறுத்தவும்',
      'போதும்',
      'സംഭാഷണം നിർത്തുക',
      'സംസാരം നിർത്തുക',
      'നിർത്തുക',
      'നിർത്തൂ',
      'മതി',
    ])
  ) {
    return makePlan(lang, {
      action: 'stop_conversation',
      spokenReply: localizedReply(lang, {
        en: 'Conversation paused. Press T to start again.',
        ta: 'உரையாடல் நிறுத்தப்பட்டது. மீண்டும் தொடங்க T ஐ அழுத்தவும்.',
        ml: 'സംഭാഷണം നിർത്തി. വീണ്ടും തുടങ്ങാൻ T അമർത്തുക.',
      }),
    });
  }

  if (
    matchesLooseCandidates(n, [
      'load next pages',
      'load more pages',
      'open next pages',
      'load next batch',
      'அடுத்த பக்கங்களை ஏற்று',
      'அடுத்த பக்கங்கள்',
      'അടുത്ത പേജുകൾ ലോഡ് ചെയ്യൂ',
      'അടുത്ത പേജുകൾ',
    ])
  ) {
    return makePlan(lang, {
      action: 'load_next_pages',
      spokenReply: localizedReply(lang, {
        en: 'Loading the next pages.',
        ta: 'அடுத்த பக்கங்களை ஏற்றுகிறேன்.',
        ml: 'അടുത്ത പേജുകൾ ലോഡ് ചെയ്യുന്നു.',
      }),
    });
  }

  // 6. Next / Previous section
  if (
    matchesLooseCandidates(n, [
      'previous section',
      'previous chapter',
      'previous page',
      'previous',
      'prev',
      'go back',
      'back',
      'முந்தைய பகுதி',
      'முந்தைய',
      'பின்னே',
      'பின்னே செல்',
      'മുൻ ഭാഗം',
      'പിന്നോട്ട്',
      'തിരികെ',
      'തിരികെ പോകുക',
    ])
  ) {
    return makePlan(lang, {
      action: 'previous_section',
      spokenReply: localizedReply(lang, {
        en: 'Moving to the previous section.',
        ta: 'முந்தைய பகுதிக்குச் செல்கிறேன்.',
        ml: 'മുൻ ഭാഗത്തേക്ക് പോകുന്നു.',
      }),
    });
  }

  if (
    matchesLooseCandidates(n, [
      'next section',
      'next session',
      'next chapter',
      'next one',
      'next please',
      'next',
      'forward',
      'அடுத்த பகுதி',
      'அடுத்தது',
      'அடுத்து',
      'അടുത്ത ഭാഗം',
      'അടുത്തത്',
      'അടുത്ത',
    ])
  ) {
    return makePlan(lang, {
      action: 'next_section',
      spokenReply: localizedReply(lang, {
        en: 'Moving to the next section.',
        ta: 'அடுத்த பகுதிக்குச் செல்கிறேன்.',
        ml: 'അടുത്ത ഭാഗത്തേക്ക് പോകുന്നു.',
      }),
    });
  }

  // 7. Repeat
  if (
    matchesLooseCandidates(n, [
      'repeat last sentence',
      'repeat sentence',
      'repeat section',
      'repeat',
      'say again',
      'read again',
      'மீண்டும்',
      'மீண்டும் படி',
      'திரும்ப படி',
      'ஆവർത്തിക്കുക',
      'വീണ്ടും വായിക്കുക',
      'വീണ്ടും പറയുക',
    ])
  ) {
    return makePlan(lang, {
      action: 'repeat',
      spokenReply: localizedReply(lang, {
        en: 'Repeating the last sentence.',
        ta: 'கடைசி வாக்கியத்தை மீண்டும் படிக்கிறேன்.',
        ml: 'അവസാന വാചകം വീണ്ടും വായിക്കുന്നു.',
      }),
    });
  }

  // 8. Speed slower / faster
  if (
    matchesLooseCandidates(n, [
      'read slower',
      'slow down',
      'decrease speed',
      'slower',
      'slow',
      'மெதுவாக',
      'மெதுவாக படி',
      'வேகம் குறை',
      'പതുക്കെ',
      'പതുക്കെ വായിക്കുക',
      'വേഗത കുറയ്ക്കുക',
    ])
  ) {
    return makePlan(lang, {
      action: 'speed',
      speedDirection: 'down',
      spokenReply: localizedReply(lang, {
        en: 'Reading slower.',
        ta: 'வேகத்தைக் குறைக்கிறேன்.',
        ml: 'വേഗത കുറയ്ക്കുന്നു.',
      }),
    });
  }

  if (
    matchesLooseCandidates(n, [
      'read faster',
      'speed up',
      'increase speed',
      'faster',
      'fast',
      'வேகமாக',
      'வேகமாக படி',
      'வேகம் கூட்டு',
      'വേഗത്തിൽ',
      'വേഗത്തിൽ വായിക്കുക',
      'വേഗത കൂട്ടുക',
    ])
  ) {
    return makePlan(lang, {
      action: 'speed',
      speedDirection: 'up',
      spokenReply: localizedReply(lang, {
        en: 'Reading faster.',
        ta: 'வேகத்தை அதிகரிக்கிறேன்.',
        ml: 'വേഗത കൂട്ടുന്നു.',
      }),
    });
  }

  // 9. Pause & Resume audio playback
  if (
    matchesLooseCandidates(n, [
      'pause reading',
      'pause audio',
      'pause',
      'stop reading',
      'stop audio',
      'இடைநிறுத்து',
      'താൽക്കാലികമായി നിർത്തുക',
    ])
  ) {
    return makePlan(lang, {
      action: 'pause',
      spokenReply: localizedReply(lang, {
        en: 'Paused.',
        ta: 'இடைநிறுத்தப்பட்டது.',
        ml: 'താൽക്കാലികമായി നിർത്തി.',
      }),
    });
  }

  if (
    matchesLooseCandidates(n, [
      'resume reading',
      'resume audio',
      'resume',
      'continue reading',
      'continue',
      'start reading',
      'play audio',
      'play',
      'தொடர்',
      'மீண்டும் தொடர்',
      'படிக்க தொடங்கு',
      'வாசி',
      'തുടരുക',
      'വായിക്കുക',
    ])
  ) {
    return makePlan(lang, {
      action: 'resume',
      spokenReply: localizedReply(lang, {
        en: 'Resuming audio.',
        ta: 'மீண்டும் தொடர்கிறேன்.',
        ml: 'വായന തുടരുന്നു.',
      }),
    });
  }

  return null;
}
