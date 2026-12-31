import type { TargetLanguage } from '../types';

export interface ClientLanguageOption {
  code: TargetLanguage | string;
  name: string;
  nativeName: string;
  bcp47: string;
  active: boolean;
  statusNote: string;
}

export const ACTIVE_LANGUAGES: ClientLanguageOption[] = [
  {
    code: 'ta-IN',
    name: 'Tamil',
    nativeName: 'தமிழ்',
    bcp47: 'ta',
    active: true,
    statusNote: 'Full support with physics & engineering glossary',
  },
  {
    code: 'ml-IN',
    name: 'Malayalam',
    nativeName: 'മലയാളം',
    bcp47: 'ml',
    active: true,
    statusNote: 'Full support with technical term protection',
  },
  {
    code: 'hi-IN',
    name: 'Hindi',
    nativeName: 'हिन्दी',
    bcp47: 'hi',
    active: true,
    statusNote: 'Full translation & audio support',
  },
  {
    code: 'te-IN',
    name: 'Telugu',
    nativeName: 'తెలుగు',
    bcp47: 'te',
    active: true,
    statusNote: 'Full translation & audio support',
  },
  {
    code: 'kn-IN',
    name: 'Kannada',
    nativeName: 'ಕನ್ನಡ',
    bcp47: 'kn',
    active: true,
    statusNote: 'Full translation & audio support',
  },
  {
    code: 'mr-IN',
    name: 'Marathi',
    nativeName: 'मराठी',
    bcp47: 'mr',
    active: true,
    statusNote: 'Full translation & audio support',
  },
  {
    code: 'en-IN',
    name: 'English',
    nativeName: 'English',
    bcp47: 'en',
    active: true,
    statusNote: 'Full source & spoken audio support',
  },
];

export const EXTENSIBLE_LANGUAGES: ClientLanguageOption[] = [
  { code: 'bn-IN', name: 'Bengali', nativeName: 'বাংলা', bcp47: 'bn', active: false, statusNote: 'Extensible — requires provider verification' },
  { code: 'gu-IN', name: 'Gujarati', nativeName: 'ગુજરાતી', bcp47: 'gu', active: false, statusNote: 'Extensible — requires provider verification' },
  { code: 'pa-IN', name: 'Punjabi', nativeName: 'ਪੰਜਾਬী', bcp47: 'pa', active: false, statusNote: 'Extensible — requires provider verification' },
  { code: 'or-IN', name: 'Odia', nativeName: 'ଓଡ଼ିଆ', bcp47: 'or', active: false, statusNote: 'Extensible — requires provider verification' },
  { code: 'as-IN', name: 'Assamese', nativeName: 'অসমীয়া', bcp47: 'as', active: false, statusNote: 'Extensible — requires provider verification' },
  { code: 'ur-IN', name: 'Urdu', nativeName: 'اردو', bcp47: 'ur', active: false, statusNote: 'Extensible — requires provider verification' },
  { code: 'sa-IN', name: 'Sanskrit', nativeName: 'संस्कृतम्', bcp47: 'sa', active: false, statusNote: 'Extensible — requires provider verification' },
  { code: 'kok-IN', name: 'Konkani', nativeName: 'कोंकणी', bcp47: 'kok', active: false, statusNote: 'Extensible — requires provider verification' },
  { code: 'ks-IN', name: 'Kashmiri', nativeName: 'कॉशुर', bcp47: 'ks', active: false, statusNote: 'Extensible — requires provider verification' },
  { code: 'ne-NP', name: 'Nepali', nativeName: 'नेपाली', bcp47: 'ne', active: false, statusNote: 'Extensible — requires provider verification' },
];

export const ALL_LANGUAGE_OPTIONS: ClientLanguageOption[] = [
  ...ACTIVE_LANGUAGES,
  ...EXTENSIBLE_LANGUAGES,
];

export const PRIMARY_LANGUAGES: Array<{
  code: TargetLanguage;
  name: string;
  nativeName: string;
  label: string;
}> = [
  {
    code: 'en-IN',
    name: 'English',
    nativeName: 'English',
    label: 'English',
  },
  {
    code: 'ta-IN',
    name: 'Tamil',
    nativeName: 'தமிழ்',
    label: 'தமிழ் (Tamil)',
  },
  {
    code: 'ml-IN',
    name: 'Malayalam',
    nativeName: 'മലയാളം',
    label: 'മലയാളം (Malayalam)',
  },
  {
    code: 'hi-IN',
    name: 'Hindi',
    nativeName: 'हिन्दी',
    label: 'हिन्दी (Hindi)',
  },
];

export function isPrimaryLanguage(code: string): code is TargetLanguage {
  return PRIMARY_LANGUAGES.some((l) => l.code === code);
}

export function isActiveTargetLanguage(code: string): code is TargetLanguage {
  return ACTIVE_LANGUAGES.some((l) => l.code === code);
}

export function getClientLanguageMeta(code: string): ClientLanguageOption {
  return (
    ALL_LANGUAGE_OPTIONS.find((l) => l.code === code) || {
      code: 'en-IN',
      name: 'English',
      nativeName: 'English',
      bcp47: 'en',
      active: true,
      statusNote: 'Full support',
    }
  );
}
