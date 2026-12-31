import { replaceLatexInSpeechText } from '../../shared/mathDisplay';

export interface SpeechRecognitionEventLike {
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [subIndex: number]: {
        transcript: string;
      };
    };
  };
}

export interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function getSpeechRecognitionConstructor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export function resolveSpeechRecognitionLang(lang?: string): string {
  const code = (lang || 'en-IN').trim();
  const lower = code.toLowerCase();
  if (lower === 'en' || lower.startsWith('en-')) return 'en-IN';
  if (lower === 'ta' || lower.startsWith('ta-')) return 'ta-IN';
  if (lower === 'ml' || lower.startsWith('ml-')) return 'ml-IN';
  return code || 'en-IN';
}

export function normalizeUnicodeCommandText(rawTranscript: string): string {
  return rawTranscript
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  const curr = new Array<number>(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

function singularizeLooseToken(tok: string): string {
  return tok.length > 4 && tok.endsWith('s') && !tok.endsWith('ss') ? tok.slice(0, -1) : tok;
}

function matchesLoosePhrase(normalized: string, candidates: string[]): boolean {
  const rawTokens = normalized.split(' ').filter(Boolean);
  if (rawTokens.length === 0) return false;
  const singularNormalized = rawTokens.map(singularizeLooseToken).join(' ');

  for (const candidate of candidates) {
    const cleanCand = normalizeUnicodeCommandText(candidate);
    if (!cleanCand) continue;
    if (normalized.includes(cleanCand) || singularNormalized.includes(cleanCand)) {
      return true;
    }

    const candTokens = cleanCand.split(' ').filter(Boolean);
    const windowSize = candTokens.length;
    const isShortSingleAscii = windowSize === 1 && /^[a-z0-9]+$/.test(cleanCand) && cleanCand.length <= 4;
    if (isShortSingleAscii) continue;

    const maxDist = cleanCand.length >= 8 ? 2 : 1;
    const candDigits = (cleanCand.match(/\d+/g) || []).join(',');
    for (let i = 0; i <= rawTokens.length - windowSize; i++) {
      const rawWin = rawTokens.slice(i, i + windowSize).join(' ');
      if (candDigits) {
        const winDigits = (rawWin.match(/\d+/g) || []).join(',');
        if (winDigits !== candDigits) continue;
      }
      const singWin = rawTokens.slice(i, i + windowSize).map(singularizeLooseToken).join(' ');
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

export type ParsedQuizVoiceCommand =
  | { type: 'select_option'; optionIndex: number; label: string }
  | { type: 'submit_quiz' }
  | { type: 'next_question' }
  | { type: 'previous_question' }
  | { type: 'unknown'; transcript: string };

/**
 * Parses spoken or typed quiz commands across English, Tamil, and Malayalam:
 * "option two", "option 2", "விருப்பம் இரண்டு", "ഓപ്ഷൻ രണ്ട്", "next", "submit".
 */
export function parseQuizVoiceCommand(rawTranscript: string): ParsedQuizVoiceCommand {
  const normalized = normalizeUnicodeCommandText(rawTranscript);

  if (!normalized) {
    return { type: 'unknown', transcript: rawTranscript };
  }

  if (
    /\b(submit|check answers|finish quiz|grade)\b/.test(normalized) ||
    matchesLoosePhrase(normalized, [
      'submit',
      'submit quiz',
      'check answers',
      'சமர்ப்பி',
      'சரிபார்',
      'സമർപ്പിക്കുക',
      'പൂർത്തിയാക്കുക',
    ])
  ) {
    return { type: 'submit_quiz' };
  }
  if (
    /\b(next|next question|forward)\b/.test(normalized) ||
    matchesLoosePhrase(normalized, ['next question', 'அடுத்த கேள்வி', 'അടുത്ത ചോദ്യം'])
  ) {
    return { type: 'next_question' };
  }
  if (
    /\b(previous|prev|back|last question)\b/.test(normalized) ||
    matchesLoosePhrase(normalized, ['previous', 'previous question', 'முந்தைய கேள்வி', 'മുൻ ചോദ്യം'])
  ) {
    return { type: 'previous_question' };
  }

  const optionMatchers: Array<{
    pattern: RegExp;
    fuzzyPhrases: string[];
    index: number;
    label: string;
  }> = [
    {
      pattern:
        /\b(option one|option 1|number one|number 1|first option|first|choice one|choice 1|choice a|option a|select a|select 1|select one|select answer one|select answer 1|answer one|answer 1)\b|^1$|^one$|^a$/,
      fuzzyPhrases: [
        'option one',
        'option 1',
        'விருப்பம் ஒன்று',
        'விருப்பம் 1',
        'ஆப்ஷன் ஒன்று',
        'ஆப்ஷன் 1',
        'முதல் விருப்பம்',
        'ഓപ്ഷൻ ഒന്ന്',
        'ഓപ്ഷൻ 1',
        'ആദ്യ ഓപ്ഷൻ',
        'ഒന്ന്',
        'ஒன்று',
      ],
      index: 0,
      label: 'Option 1',
    },
    {
      pattern:
        /\b(option two|option 2|option to|option too|number two|number 2|second option|second|choice two|choice 2|choice b|option b|select b|select 2|select two|select answer two|select answer 2|answer two|answer 2)\b|^2$|^two$|^b$/,
      fuzzyPhrases: [
        'option two',
        'option 2',
        'option too',
        'விருப்பம் இரண்டு',
        'விருப்பம் 2',
        'ஆப்ஷன் இரண்டு',
        'ஆப்ஷன் 2',
        'இரண்டாவது விருப்பம்',
        'ഓപ്ഷൻ രണ്ട്',
        'ഓപ്ഷൻ 2',
        'രണ്ടാം ഓപ്ഷൻ',
        'രണ്ട്',
        'இரண்டு',
      ],
      index: 1,
      label: 'Option 2',
    },
    {
      pattern:
        /\b(option three|option 3|number three|number 3|third option|third|choice three|choice 3|choice c|option c|select c|select 3|select three|select answer three|select answer 3|answer three|answer 3)\b|^3$|^three$|^c$/,
      fuzzyPhrases: [
        'option three',
        'option 3',
        'விருப்பம் மூன்று',
        'விருப்பம் 3',
        'ஆப்ஷன் மூன்று',
        'ஆப்ஷன் 3',
        'மூன்றாவது விருப்பம்',
        'ഓപ്ഷൻ മൂന്ന്',
        'ഓപ്ഷൻ 3',
        'മൂന്നാം ഓപ്ഷൻ',
        'മൂന്ന്',
        'மூன்று',
      ],
      index: 2,
      label: 'Option 3',
    },
    {
      pattern:
        /\b(option four|option 4|option for|number four|number 4|fourth option|fourth|choice four|choice 4|choice d|option d|select d|select 4|select four|select answer four|select answer 4|answer four|answer 4)\b|^4$|^four$|^d$/,
      fuzzyPhrases: [
        'option four',
        'option 4',
        'விருப்பம் நான்கு',
        'விருப்பம் 4',
        'ஆப்ஷன் நான்கு',
        'ஆப்ஷன் 4',
        'நான்காவது விருப்பம்',
        'ഓപ്ഷൻ നാല്',
        'ഓപ്ഷൻ 4',
        'നാലാം ഓപ്ഷൻ',
        'നാല്',
        'நான்கு',
      ],
      index: 3,
      label: 'Option 4',
    },
  ];

  for (const matcher of optionMatchers) {
    if (
      matcher.pattern.test(normalized) ||
      matcher.fuzzyPhrases.some((hint) => normalized.includes(normalizeUnicodeCommandText(hint)))
    ) {
      return { type: 'select_option', optionIndex: matcher.index, label: matcher.label };
    }
  }

  for (const matcher of optionMatchers) {
    if (matchesLoosePhrase(normalized, matcher.fuzzyPhrases)) {
      return { type: 'select_option', optionIndex: matcher.index, label: matcher.label };
    }
  }

  return { type: 'unknown', transcript: rawTranscript };
}

export type GlobalVoiceIntent =
  // Application
  | { type: 'open_dashboard' }
  | { type: 'open_documents' }
  | { type: 'go_back' }
  | { type: 'open_settings' }
  | { type: 'open_analytics' }
  | { type: 'open_onboarding' }
  | { type: 'help' }
  | { type: 'set_mode'; mode: 'blind' | 'dyslexia' | 'general' }
  // Document
  | { type: 'upload_document' }
  | { type: 'open_textbook' }
  | { type: 'read_page' }
  | { type: 'open_chapter'; chapterNumber: number }
  | { type: 'next_chapter' }
  | { type: 'previous_chapter' }
  | { type: 'repeat_section' }
  | { type: 'repeat_last_sentence' }
  // Audio
  | { type: 'start_reading' }
  | { type: 'pause_audio' }
  | { type: 'resume_audio' }
  | { type: 'stop_audio' }
  | { type: 'replay_audio' }
  | { type: 'increase_speed' }
  | { type: 'decrease_speed' }
  | { type: 'change_language'; languageHint?: string }
  // Learning
  | { type: 'explain_concept' }
  | { type: 'explain_formula' }
  | { type: 'describe_diagram' }
  | { type: 'generate_notes' }
  | { type: 'generate_mindmap' }
  | { type: 'start_quiz' }
  | { type: 'open_cards' }
  | { type: 'open_tutor' }
  | { type: 'repeat_question' }
  | { type: 'select_answer'; optionIndex: number }
  | { type: 'submit_quiz' }
  | { type: 'tell_score' }
  | { type: 'unknown'; transcript: string };

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  first: 1,
  two: 2,
  second: 2,
  three: 3,
  third: 3,
  four: 4,
  fourth: 4,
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
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
};

function hasAnyPhrase(text: string, phrases: string[]): boolean {
  return phrases.some((p) => text.includes(p));
}

/**
 * Full Autonomous Voice Command Intent Engine supporting Application, Document,
 * Audio, and Learning commands across English, Tamil (ta-IN), and Malayalam (ml-IN).
 */
export function parseGlobalVoiceCommand(rawTranscript: string): GlobalVoiceIntent {
  const n = normalizeUnicodeCommandText(rawTranscript);

  if (!n) return { type: 'unknown', transcript: rawTranscript };

  // Help
  if (
    /^(?:help|commands|command list|keyboard shortcuts|what can i say|say help)$/.test(n) ||
    /\b(voice commands|keyboard shortcuts|help menu)\b/.test(n) ||
    hasAnyPhrase(n, ['உதவி', 'கட்டளைகள்', 'സഹായം', 'കമാൻഡുകൾ'])
  ) {
    return { type: 'help' };
  }

  // Mode switches
  if (/\b(activate|enable|switch to|turn on|open)\s+blind\s*(learner)?\s*(mode)?\b|^blind mode$/.test(n)) {
    return { type: 'set_mode', mode: 'blind' };
  }
  if (/\b(activate|enable|switch to|turn on|open)\s+dyslexia\s*(friendly)?\s*(mode)?\b|^dyslexia mode$/.test(n)) {
    return { type: 'set_mode', mode: 'dyslexia' };
  }
  if (/\b(activate|enable|switch to|turn on|open)\s+(general|standard|normal)\s*(mode)?\b|^general mode$/.test(n)) {
    return { type: 'set_mode', mode: 'general' };
  }

  // Application navigation
  if (/\b(open learnlens|go to dashboard|go home|home|dashboard)\b/.test(n)) {
    return { type: 'open_dashboard' };
  }
  if (
    /\b(open my documents|my documents|show documents|saved documents)\b/.test(n) ||
    hasAnyPhrase(n, ['என் ஆவணங்கள்', 'ஆவணங்கள்', 'എന്റെ ഡോക്യുമെന്റുകൾ', 'ഡോക്യുമെന്റുകൾ'])
  ) {
    return { type: 'open_documents' };
  }
  if (
    /\b(open settings|settings|preferences)\b/.test(n) ||
    hasAnyPhrase(n, ['அமைப்புகள்', 'ക്രമീകരണങ്ങൾ'])
  ) {
    return { type: 'open_settings' };
  }
  if (/\b(open analytics|learning analytics|my progress|progress report|revision recommendations)\b/.test(n)) {
    return { type: 'open_analytics' };
  }
  if (/\b(onboarding|assistant help|how to use|voice help|tutorial|voice guide)\b/.test(n)) {
    return { type: 'open_onboarding' };
  }

  // Section / Chapter navigation vs Go Back
  if (
    /\b(go to the previous chapter|previous chapter|previous section|previous page|prev section|previous|prev)\b/.test(n) ||
    matchesLoosePhrase(n, [
      'previous',
      'previous section',
      'previous chapter',
      'previous page',
      'முந்தைய பகுதி',
      'முந்தைய பாடம்',
      'முந்தைய பக்கம்',
      'முந்தைய',
      'മുൻ ഭാഗം',
      'മുൻ സെക്ഷൻ',
      'മുൻ പേജ്',
    ])
  ) {
    return { type: 'previous_chapter' };
  }

  if (
    /\b(go back)\b|^back$/.test(n) ||
    matchesLoosePhrase(n, ['go back', 'பின்னே செல்', 'பின்னே', 'പിന്നോട്ട്', 'തിരികെ പോകുക', 'തിരികെ'])
  ) {
    return { type: 'go_back' };
  }

  if (
    /\b(go to the next chapter|next chapter|next section|next session|next page|next)\b/.test(n) ||
    matchesLoosePhrase(n, [
      'next section',
      'next session',
      'next chapter',
      'next page',
      'அடுத்த பகுதி',
      'அடுத்த பாடம்',
      'அடுத்த அத்தியாயம்',
      'அடுத்த பக்கம்',
      'அடுத்து',
      'അടുത്ത ഭാഗം',
      'അടുത്ത സെക്ഷൻ',
      'അടുത്ത അധ്യായം',
      'അടുത്ത പേജ്',
    ])
  ) {
    return { type: 'next_chapter' };
  }

  // Document intents
  if (/\b(upload a document|upload document|upload file|upload pdf|upload chapter|new upload)\b/.test(n)) {
    return { type: 'upload_document' };
  }
  if (/\b(open my textbook|open textbook|open active document)\b/.test(n)) {
    return { type: 'open_textbook' };
  }
  if (/\b(read this page|read page|read aloud)\b/.test(n)) {
    return { type: 'read_page' };
  }

  const chapterMatch = n.match(
    /\b(?:open|go to)\s+(?:chapter|page|section)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen)\b/
  );
  if (chapterMatch) {
    const token = chapterMatch[1];
    const num = /^\d+$/.test(token) ? Number(token) : NUMBER_WORDS[token] || 1;
    return { type: 'open_chapter', chapterNumber: Math.max(1, num) };
  }

  if (/\b(repeat this section|repeat section)\b/.test(n)) {
    return { type: 'repeat_section' };
  }

  if (
    /\b(repeat|repeat last sentence|repeat sentence|repeat that|say again)\b/.test(n) ||
    matchesLoosePhrase(n, [
      'repeat',
      'repeat sentence',
      'மீண்டும்',
      'மீண்டும் படி',
      'திரும்ப படி',
      'ആവർത്തിക്കുക',
      'വീണ്ടും വായിക്കുക',
      'വീണ്ടും പറയുക',
    ])
  ) {
    return { type: 'repeat_last_sentence' };
  }

  if (
    /\b(increase speed|read faster|faster|speed up|fast)\b/.test(n) ||
    matchesLoosePhrase(n, [
      'faster',
      'read faster',
      'increase speed',
      'speed up',
      'வேகமாக படி',
      'வேகமாக',
      'வேகம் கூட்டு',
      'വേഗത്തിൽ വായിക്കുക',
      'വേഗത്തിൽ',
      'വേഗത കൂട്ടുക',
    ])
  ) {
    return { type: 'increase_speed' };
  }
  if (
    /\b(decrease speed|read slower|slower|slow down|slow)\b/.test(n) ||
    matchesLoosePhrase(n, [
      'slower',
      'read slower',
      'decrease speed',
      'slow down',
      'மெதுவாக படி',
      'மெதுவாக',
      'வேகம் குறை',
      'പതുക്കെ വായിക്കുക',
      'പതുക്കെ',
      'വേഗത കുറയ്ക്കുക',
    ])
  ) {
    return { type: 'decrease_speed' };
  }

  // Audio controls
  if (
    /\b(start reading|play audio|listen|play lesson|play)\b/.test(n) ||
    hasAnyPhrase(n, ['படிக்க தொடங்கு', 'வாசி', 'വായിക്കുക', 'പ്ലേ'])
  ) {
    return { type: 'start_reading' };
  }
  if (
    /\b(pause|pause audio|pause reading)\b/.test(n) ||
    matchesLoosePhrase(n, ['pause', 'இடைநிறுத்து', 'താൽക്കാലികമായി നിർത്തുക'])
  ) {
    return { type: 'pause_audio' };
  }
  if (
    /\b(resume|continue reading|resume audio)\b/.test(n) ||
    matchesLoosePhrase(n, ['resume', 'தொடர்', 'மீண்டும் தொடர்', 'തുടരുക'])
  ) {
    return { type: 'resume_audio' };
  }
  if (
    /\b(stop|stop reading|stop audio)\b/.test(n) ||
    hasAnyPhrase(n, ['நிறுத்து', 'நிறுத்தவும்', 'നിർത്തുക', 'അവസാനിപ്പിക്കുക'])
  ) {
    return { type: 'stop_audio' };
  }
  if (/\b(replay|play again)\b/.test(n)) {
    return { type: 'replay_audio' };
  }

  const langMatch = n.match(
    /\b(?:change language|switch language|language)(?:\s+to)?\s*(tamil|malayalam|hindi|telugu|kannada|marathi|english)?\b/
  );
  if (langMatch) {
    return { type: 'change_language', languageHint: langMatch[1] };
  }
  if (hasAnyPhrase(n, ['தமிழ்', 'तमिल']) && hasAnyPhrase(n, ['மொழி', 'மாற்று'])) {
    return { type: 'change_language', languageHint: 'tamil' };
  }
  if (hasAnyPhrase(n, ['മലയാളം']) && hasAnyPhrase(n, ['ഭാഷ', 'മാറ്റുക'])) {
    return { type: 'change_language', languageHint: 'malayalam' };
  }

  // Learning intents
  if (/\b(explain this formula|explain formula|read formula|math breakdown)\b/.test(n)) {
    return { type: 'explain_formula' };
  }
  if (/\b(describe this diagram|explain diagram|diagram description|describe diagram)\b/.test(n)) {
    return { type: 'describe_diagram' };
  }
  if (/\b(explain this concept|explain concept|ask tutor|open tutor|ai tutor)\b/.test(n)) {
    return { type: 'open_tutor' };
  }
  if (/\b(generate notes|create notes|open notes|simplified notes)\b/.test(n)) {
    return { type: 'generate_notes' };
  }
  if (/\b(generate a mind map|generate mind map|mind map|mindmap)\b/.test(n)) {
    return { type: 'generate_mindmap' };
  }
  if (/\b(learning cards|flashcards|open cards|study cards)\b/.test(n)) {
    return { type: 'open_cards' };
  }
  if (
    /\b(start a quiz|start quiz|open quiz|take quiz|generate quiz|quiz)\b/.test(n) ||
    matchesLoosePhrase(n, ['start quiz', 'open quiz', 'வினாடி வினா', 'தேர்வு தொடங்கு', 'ക്വിസ് തുടങ്ങുക', 'ക്വിസ്'])
  ) {
    return { type: 'start_quiz' };
  }
  if (/\b(repeat the question|repeat question|read question)\b/.test(n)) {
    return { type: 'repeat_question' };
  }
  if (/\b(tell me my score|what is my score|my score|check score)\b/.test(n)) {
    return { type: 'tell_score' };
  }

  // Check quiz answer selection across EN / TA / ML (supports loose/fuzzy match)
  const quizCmd = parseQuizVoiceCommand(n);
  if (quizCmd.type === 'select_option') {
    return { type: 'select_answer', optionIndex: quizCmd.optionIndex };
  }
  if (quizCmd.type === 'submit_quiz') {
    return { type: 'submit_quiz' };
  }
  if (quizCmd.type === 'next_question') {
    return { type: 'next_chapter' };
  }
  if (quizCmd.type === 'previous_question') {
    return { type: 'previous_chapter' };
  }

  return { type: 'unknown', transcript: rawTranscript };
}

export interface LocalizedHelpCommandEntry {
  phrase: string;
  action: string;
}

export function getLocalizedHelpCommands(lang?: string): {
  languageLabel: string;
  commands: LocalizedHelpCommandEntry[];
} {
  const resolved = resolveSpeechRecognitionLang(lang);
  if (resolved === 'ta-IN') {
    return {
      languageLabel: 'தமிழ் (Tamil)',
      commands: [
        { phrase: 'அடுத்த பகுதி', action: 'Next section (or say "next section")' },
        { phrase: 'பின்னே', action: 'Go back (or say "go back")' },
        { phrase: 'முந்தைய பகுதி', action: 'Previous section (or say "previous")' },
        { phrase: 'மீண்டும்', action: 'Repeat (or say "repeat")' },
        { phrase: 'மெதுவாக படி', action: 'Slower (or say "slower")' },
        { phrase: 'வேகமாக படி', action: 'Faster (or say "faster")' },
        { phrase: 'வினாடி வினா', action: 'Quiz (or say "quiz")' },
        { phrase: 'விருப்பம் இரண்டு', action: 'Option 2 (or say "option two")' },
        { phrase: 'இடைநிறுத்து', action: 'Pause (or say "pause")' },
        { phrase: 'தொடர்', action: 'Resume (or say "resume")' },
        { phrase: 'நிறுத்து', action: 'Stop (or say "stop")' },
        { phrase: 'உதவி', action: 'Help (or say "help")' },
      ],
    };
  }
  if (resolved === 'ml-IN') {
    return {
      languageLabel: 'മലയാളം (Malayalam)',
      commands: [
        { phrase: 'അടുത്ത ഭാഗം', action: 'Next section (or say "next section")' },
        { phrase: 'പിന്നോട്ട്', action: 'Go back (or say "go back")' },
        { phrase: 'മുൻ ഭാഗം', action: 'Previous section (or say "previous")' },
        { phrase: 'ആവർത്തിക്കുക', action: 'Repeat (or say "repeat")' },
        { phrase: 'പതുക്കെ വായിക്കുക', action: 'Slower (or say "slower")' },
        { phrase: 'വേഗത്തിൽ വായിക്കുക', action: 'Faster (or say "faster")' },
        { phrase: 'ക്വിസ് തുടങ്ങുക', action: 'Quiz (or say "quiz")' },
        { phrase: 'ഓപ്ഷൻ രണ്ട്', action: 'Option 2 (or say "option two")' },
        { phrase: 'താൽക്കാലികമായി നിർത്തുക', action: 'Pause (or say "pause")' },
        { phrase: 'തുടരുക', action: 'Resume (or say "resume")' },
        { phrase: 'നിർത്തുക', action: 'Stop (or say "stop")' },
        { phrase: 'സഹായം', action: 'Help (or say "help")' },
      ],
    };
  }
  return {
    languageLabel: 'English (en-IN)',
    commands: [
      { phrase: 'Next section', action: 'Move to the next section' },
      { phrase: 'Go back', action: 'Return to previous view or section' },
      { phrase: 'Previous', action: 'Move to the previous section or question' },
      { phrase: 'Repeat', action: 'Repeat last spoken sentence' },
      { phrase: 'Slower', action: 'Decrease reading speed' },
      { phrase: 'Faster', action: 'Increase reading speed' },
      { phrase: 'Quiz', action: 'Start or open Practice Quiz' },
      { phrase: 'Option two', action: 'Select quiz option 2 (1–4)' },
      { phrase: 'Pause', action: 'Pause audio walkthrough' },
      { phrase: 'Resume', action: 'Resume audio walkthrough' },
      { phrase: 'Stop', action: 'Stop playback' },
      { phrase: 'Help', action: 'Open commands and shortcuts list' },
    ],
  };
}

/**
 * Splits a block into clean, speakable sentences without breaking short notation like "p. 5" or "Fig. 2".
 */
export function splitSpokenSentences(text: string): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const masked = clean
    .replace(/\b(Fig|Eq|Dr|Prof|Mr|Ms|No|p|pp|vs|e\.g|i\.e)\./gi, '$1<DOT>')
    .replace(/(\d)\.(\d)/g, '$1<DOT>$2');
  const parts = masked
    .split(/(?<=[.!?।])\s+/)
    .map((s) => s.replace(/<DOT>/g, '.').trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : [clean];
}

export interface BrowserSpeechResult {
  started: boolean;
  hasMatchingLocaleVoice: boolean;
  voiceName?: string;
}

/**
 * Speaks via Web Speech API ONLY when a suitable voice is available,
 * surfacing whether a native locale voice matched and forwarding real onboundary events.
 */
export function speakBrowserUtterance(params: {
  text: string;
  lang?: string;
  rate?: number;
  allowCrossLocaleFallback?: boolean;
  onBoundary?: (charIndex: number, charLength: number) => void;
  onEnd?: () => void;
  onError?: (reason: string) => void;
}): BrowserSpeechResult {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    params.onError?.('Browser speech synthesis is not supported.');
    return { started: false, hasMatchingLocaleVoice: false };
  }

  const synth = window.speechSynthesis;
  synth.cancel();

  const targetLang = (params.lang || 'en-IN').toLowerCase();
  const baseLang = targetLang.split('-')[0];
  const voices = synth.getVoices();

  const matchingVoice =
    voices.find((v) => v.lang.toLowerCase() === targetLang) ||
    voices.find(
      (v) => v.lang.toLowerCase().startsWith(`${baseLang}-`) || v.lang.toLowerCase() === baseLang
    );

  if (!matchingVoice && baseLang !== 'en' && !params.allowCrossLocaleFallback) {
    params.onError?.(
      `No device voice installed for ${params.lang}. Use Server Audio Narration above for authentic regional speech.`
    );
    return { started: false, hasMatchingLocaleVoice: false };
  }

  const spokenText = replaceLatexInSpeechText(params.text, params.lang || 'en-IN');
  const utterance = new SpeechSynthesisUtterance(spokenText);
  utterance.lang = params.lang || 'en-IN';
  utterance.rate = Math.min(2.0, Math.max(0.6, params.rate || 1.0));
  if (matchingVoice) {
    utterance.voice = matchingVoice;
  }

  utterance.onboundary = (event: SpeechSynthesisEvent) => {
    if (typeof event.charIndex === 'number') {
      params.onBoundary?.(event.charIndex, event.charLength || 1);
    }
  };
  utterance.onend = () => params.onEnd?.();
  utterance.onerror = (ev: SpeechSynthesisErrorEvent) => {
    if (ev?.error === 'canceled' || ev?.error === 'interrupted') {
      return;
    }
    params.onError?.(ev?.error || 'Speech synthesis stopped.');
  };

  try {
    synth.speak(utterance);
  } catch {
    params.onError?.('Speech synthesis could not start.');
    return { started: false, hasMatchingLocaleVoice: Boolean(matchingVoice) };
  }

  return {
    started: true,
    hasMatchingLocaleVoice: Boolean(matchingVoice),
    voiceName: matchingVoice?.name,
  };
}

export function stopBrowserUtterance(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}
