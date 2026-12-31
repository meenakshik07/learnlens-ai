import { ArrowLeft, ArrowRight, Check, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { AccessibilityPreferences, ColorPreset, DyslexiaFontFamily } from '../types';

interface DyslexiaComfortModalProps {
  open: boolean;
  prefs: AccessibilityPreferences;
  onSavePrefs: (next: AccessibilityPreferences) => void;
  onClose: () => void;
}

type SpacingPresetId = 'compact' | 'comfortable' | 'roomy';

const FONT_OPTIONS: Array<{
  id: DyslexiaFontFamily;
  label: string;
  description: string;
  sampleFamily: string;
}> = [
  {
    id: 'atkinson',
    label: 'Atkinson Hyperlegible',
    description: 'Clear, distinct letter shapes for easy reading',
    sampleFamily: '"Atkinson Hyperlegible", "Inter", sans-serif',
  },
  {
    id: 'lexend',
    label: 'Lexend',
    description: 'Open spacing built to reduce visual crowding',
    sampleFamily: '"Lexend", "Inter", sans-serif',
  },
  {
    id: 'opendyslexic',
    label: 'OpenDyslexic',
    description: 'Weighted bottoms to help anchor each letter',
    sampleFamily: '"OpenDyslexic", "Lexend", "Inter", sans-serif',
  },
  {
    id: 'default',
    label: 'Inter (standard)',
    description: 'Clean, calm sans-serif font',
    sampleFamily: '"Inter", system-ui, sans-serif',
  },
];

const SPACING_OPTIONS: Array<{
  id: SpacingPresetId;
  label: string;
  description: string;
  fontSizePx: number;
  lineHeight: number;
  letterSpacingEm: number;
  wordSpacingEm: number;
}> = [
  {
    id: 'compact',
    label: 'Balanced',
    description: '17px text · 1.65 line height · standard word gaps',
    fontSizePx: 17,
    lineHeight: 1.65,
    letterSpacingEm: 0.01,
    wordSpacingEm: 0.04,
  },
  {
    id: 'comfortable',
    label: 'Comfortable (recommended)',
    description: '18px text · 1.9 line height · gently wider word gaps',
    fontSizePx: 18,
    lineHeight: 1.9,
    letterSpacingEm: 0.03,
    wordSpacingEm: 0.1,
  },
  {
    id: 'roomy',
    label: 'Extra roomy',
    description: '20px text · 2.15 line height · wide letter and word gaps',
    fontSizePx: 20,
    lineHeight: 2.15,
    letterSpacingEm: 0.06,
    wordSpacingEm: 0.16,
  },
];

const BG_OPTIONS: Array<{
  id: ColorPreset;
  label: string;
  description: string;
  bgHex: string;
  textHex: string;
  highlightHex: string;
  borderHex: string;
}> = [
  {
    id: 'default',
    label: 'Warm off-white',
    description: 'Soft paper white with deep navy text',
    bgHex: '#FAF8F4',
    textHex: '#14213D',
    highlightHex: '#D8EFEA',
    borderHex: '#C9C2B4',
  },
  {
    id: 'cream',
    label: 'Cream',
    description: 'Gentle warm tint to reduce screen glare',
    bgHex: '#F7F0DE',
    textHex: '#14213D',
    highlightHex: '#E2E9D5',
    borderHex: '#BDB090',
  },
  {
    id: 'soft-yellow',
    label: 'Soft yellow',
    description: 'Calm pale yellow tint preferred by many readers',
    bgHex: '#FBF5C9',
    textHex: '#14213D',
    highlightHex: '#E8DE88',
    borderHex: '#A7963E',
  },
  {
    id: 'high-contrast-light',
    label: 'High contrast white',
    description: 'Crisp black text on pure white background',
    bgHex: '#FFFFFF',
    textHex: '#000000',
    highlightHex: '#CCEAE5',
    borderHex: '#000000',
  },
];

function inferSpacingPreset(prefs: AccessibilityPreferences): SpacingPresetId {
  if (prefs.lineHeight >= 2.05 || prefs.wordSpacingEm >= 0.13) return 'roomy';
  if (prefs.lineHeight <= 1.72 && prefs.wordSpacingEm <= 0.05) return 'compact';
  return 'comfortable';
}

export function DyslexiaComfortModal({
  open,
  prefs,
  onSavePrefs,
  onClose,
}: DyslexiaComfortModalProps) {
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [selectedFont, setSelectedFont] = useState<DyslexiaFontFamily>(
    prefs.dyslexiaFont === 'default' ? 'atkinson' : prefs.dyslexiaFont
  );
  const [selectedSpacing, setSelectedSpacing] = useState<SpacingPresetId>(() =>
    inferSpacingPreset(prefs)
  );
  const [selectedBg, setSelectedBg] = useState<ColorPreset>(
    BG_OPTIONS.some((b) => b.id === prefs.colorPreset) ? prefs.colorPreset : 'cream'
  );

  const headingRef = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setStep(0);
    setSelectedFont(prefs.dyslexiaFont === 'default' ? 'atkinson' : prefs.dyslexiaFont);
    setSelectedSpacing(inferSpacingPreset(prefs));
    setSelectedBg(BG_OPTIONS.some((b) => b.id === prefs.colorPreset) ? prefs.colorPreset : 'cream');
  }, [open, prefs.colorPreset, prefs.dyslexiaFont]);

  useEffect(() => {
    if (!open) return;
    headingRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const activeFont = FONT_OPTIONS.find((f) => f.id === selectedFont) || FONT_OPTIONS[0];
  const activeSpacing = SPACING_OPTIONS.find((s) => s.id === selectedSpacing) || SPACING_OPTIONS[1];
  const activeBg = BG_OPTIONS.find((b) => b.id === selectedBg) || BG_OPTIONS[1];

  const handleFinish = () => {
    onSavePrefs({
      ...prefs,
      learningMode: 'dyslexia',
      dyslexiaFont: selectedFont,
      fontSizePx: activeSpacing.fontSizePx,
      lineHeight: activeSpacing.lineHeight,
      letterSpacingEm: activeSpacing.letterSpacingEm,
      wordSpacingEm: activeSpacing.wordSpacingEm,
      colorPreset: selectedBg,
      narrowColumn: true,
      dyslexiaOnboardingCompleted: true,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#14213d]/45"
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="reading-comfort-title"
        className="w-full max-w-xl ll-card p-6 sm:p-7 space-y-6 max-h-[90vh] overflow-y-auto text-left"
      >
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-[var(--accent-teal-text)] tabular-nums">
              Step {step + 1} of 3
            </p>
            <h2
              id="reading-comfort-title"
              ref={headingRef}
              tabIndex={-1}
              className="text-xl font-semibold text-[var(--text-primary)] outline-none"
            >
              Reading comfort setup
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              Choose how Dyslexia-Friendly notes look. Your choices are saved automatically.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close reading comfort setup"
            title="Close reading comfort setup"
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-[var(--radius-control)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Progress bar */}
        <div
          className="w-full h-2 rounded-full bg-[var(--bg-subtle)] overflow-hidden"
          aria-hidden="true"
        >
          <div
            className="h-full bg-[var(--accent-teal)] transition-all duration-150"
            style={{ width: `${((step + 1) / 3) * 100}%` }}
          />
        </div>

        {/* Step 1: Font */}
        {step === 0 && (
          <fieldset className="space-y-3">
            <legend className="text-base font-semibold text-[var(--text-primary)] mb-1">
              1. Pick a reading font
            </legend>
            <div className="grid grid-cols-1 gap-2.5">
              {FONT_OPTIONS.map((font) => {
                const active = selectedFont === font.id;
                return (
                  <button
                    key={font.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedFont(font.id)}
                    className={`w-full min-h-[56px] p-4 rounded-xl border text-left transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                      active
                        ? 'bg-[var(--bg-callout)] border-[var(--accent-teal)]'
                        : 'bg-[var(--bg-surface)] border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <div className="space-y-0.5">
                      <p
                        className="text-base font-semibold text-[var(--text-primary)]"
                        style={{ fontFamily: font.sampleFamily }}
                      >
                        {font.label}
                      </p>
                      <p className="text-sm text-[var(--text-secondary)]">{font.description}</p>
                    </div>
                    {active && (
                      <Check
                        className="w-5 h-5 text-[var(--accent-teal-text)] shrink-0"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </fieldset>
        )}

        {/* Step 2: Spacing */}
        {step === 1 && (
          <fieldset className="space-y-3">
            <legend className="text-base font-semibold text-[var(--text-primary)] mb-1">
              2. Pick text size and spacing
            </legend>
            <div className="grid grid-cols-1 gap-2.5">
              {SPACING_OPTIONS.map((opt) => {
                const active = selectedSpacing === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedSpacing(opt.id)}
                    className={`w-full min-h-[56px] p-4 rounded-xl border text-left transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                      active
                        ? 'bg-[var(--bg-callout)] border-[var(--accent-teal)]'
                        : 'bg-[var(--bg-surface)] border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <div className="space-y-0.5">
                      <p className="text-base font-semibold text-[var(--text-primary)]">
                        {opt.label}
                      </p>
                      <p className="text-sm text-[var(--text-secondary)]">{opt.description}</p>
                    </div>
                    {active && (
                      <Check
                        className="w-5 h-5 text-[var(--accent-teal-text)] shrink-0"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </fieldset>
        )}

        {/* Step 3: Background Colour */}
        {step === 2 && (
          <fieldset className="space-y-3">
            <legend className="text-base font-semibold text-[var(--text-primary)] mb-1">
              3. Pick a background colour
            </legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {BG_OPTIONS.map((bg) => {
                const active = selectedBg === bg.id;
                return (
                  <button
                    key={bg.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedBg(bg.id)}
                    style={{
                      backgroundColor: bg.bgHex,
                      color: bg.textHex,
                      borderColor: active ? '#0F766E' : bg.borderHex,
                    }}
                    className="w-full min-h-[68px] p-4 rounded-xl border-2 text-left transition-colors cursor-pointer flex items-start justify-between gap-2"
                  >
                    <div className="space-y-0.5">
                      <p className="text-sm font-semibold">{bg.label}</p>
                      <p className="text-xs opacity-90">{bg.description}</p>
                    </div>
                    {active && (
                      <Check className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    )}
                  </button>
                );
              })}
            </div>
          </fieldset>
        )}

        {/* Live calm reading preview */}
        <div
          className="rounded-xl p-4 border space-y-1.5 text-left"
          style={{
            backgroundColor: activeBg.bgHex,
            color: activeBg.textHex,
            borderColor: activeBg.borderHex,
          }}
        >
          <p className="text-xs font-semibold opacity-80">Live preview</p>
          <p
            style={{
              fontFamily: activeFont.sampleFamily,
              fontSize: `${activeSpacing.fontSizePx}px`,
              lineHeight: activeSpacing.lineHeight,
              letterSpacing: `${activeSpacing.letterSpacingEm}em`,
              wordSpacing: `${activeSpacing.wordSpacingEm}em`,
              maxWidth: '60ch',
              textAlign: 'left',
              fontStyle: 'normal',
            }}
          >
            Light moves in straight lines called{' '}
            <strong
              className="rounded px-1 font-semibold"
              style={{ backgroundColor: activeBg.highlightHex, color: activeBg.textHex }}
            >
              rays
            </strong>
            . Short chunks help your eyes rest on each idea one at a time.
          </p>
        </div>

        {/* Navigation Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-subtle)]">
          <button
            type="button"
            onClick={() => {
              if (step === 0) {
                onClose();
              } else {
                setStep((s) => (s - 1) as 0 | 1 | 2);
              }
            }}
            className="ll-btn-secondary"
          >
            {step > 0 && <ArrowLeft className="w-4 h-4" aria-hidden="true" />}
            <span>{step === 0 ? 'Skip for now' : 'Back'}</span>
          </button>

          {step < 2 ? (
            <button
              type="button"
              onClick={() => setStep((s) => (s + 1) as 0 | 1 | 2)}
              className="ll-btn-primary"
            >
              <span>Next</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          ) : (
            <button type="button" onClick={handleFinish} className="ll-btn-primary">
              <Check className="w-4 h-4" aria-hidden="true" />
              <span>Save reading comfort</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
