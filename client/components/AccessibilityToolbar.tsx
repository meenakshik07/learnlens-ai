import {
  Accessibility,
  ChevronDown,
  ChevronUp,
  Contrast,
  Eye,
  Hand,
  HelpCircle,
  Sliders,
  Sparkles,
  Type,
  Volume2,
  ZoomIn,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  AccessibilityPreferences,
  ColorPreset,
  DyslexiaFontFamily,
  LearningMode,
} from '../types';

interface AccessibilityToolbarProps {
  prefs: AccessibilityPreferences;
  onUpdatePrefs: (next: AccessibilityPreferences) => void;
  onOpenBlindOnboarding?: () => void;
  onOpenVoiceHelp?: () => void;
}

export function ReadingRulerOverlay({ enabled }: { enabled: boolean }) {
  const [yPos, setYPos] = useState(260);

  useEffect(() => {
    if (!enabled) return;
    const onPointerMove = (e: PointerEvent) => {
      setYPos(e.clientY);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.key === 'ArrowDown') {
        e.preventDefault();
        setYPos((y) => Math.min(window.innerHeight - 60, y + 28));
      } else if (e.altKey && e.key === 'ArrowUp') {
        e.preventDefault();
        setYPos((y) => Math.max(60, y - 28));
      }
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [enabled]);

  if (!enabled) return null;

  return (
    <div
      aria-hidden="true"
      className="fixed inset-x-0 pointer-events-none z-40 border-y-2 border-[var(--accent-teal)] bg-[var(--accent-teal)]/10 transition-transform duration-75"
      style={{ top: `${Math.max(40, yPos - 22)}px`, height: '44px' }}
    />
  );
}

export function AccessibilityToolbar({
  prefs,
  onUpdatePrefs,
  onOpenBlindOnboarding,
  onOpenVoiceHelp,
}: AccessibilityToolbarProps) {
  const [expanded, setExpanded] = useState(prefs.learningMode === 'dyslexia');

  useEffect(() => {
    if (prefs.learningMode === 'blind') {
      setExpanded(false);
    }
  }, [prefs.learningMode]);

  const setMode = (mode: LearningMode) => {
    const updated: AccessibilityPreferences = {
      ...prefs,
      learningMode: mode,
      ...(mode === 'dyslexia' && prefs.lineHeight < 1.8 ? { lineHeight: 1.9, wordSpacingEm: 0.08 } : {}),
      ...(mode === 'blind' ? { largeControls: true } : {}),
    };
    onUpdatePrefs(updated);
    if (mode === 'dyslexia') {
      setExpanded(true);
    } else if (mode === 'blind') {
      setExpanded(false);
    }
  };

  return (
    <section
      aria-label="Learning mode and accessibility controls"
      className="bg-[var(--bg-surface)] border-b border-[var(--border-subtle)]"
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2">
        {/* Three Distinct Learning Modes */}
        <div
          role="group"
          aria-label="Select learning experience mode"
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)]"
        >
          <button
            type="button"
            aria-pressed={prefs.learningMode === 'general'}
            onClick={() => setMode('general')}
            className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1 text-xs sm:text-sm font-medium rounded-lg transition-colors cursor-pointer ${
              prefs.learningMode === 'general'
                ? 'bg-[var(--accent-teal)] text-white shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>General</span>
          </button>

          <button
            type="button"
            aria-pressed={prefs.learningMode === 'blind'}
            onClick={() => setMode('blind')}
            className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1 text-xs sm:text-sm font-medium rounded-lg transition-colors cursor-pointer ${
              prefs.learningMode === 'blind'
                ? 'bg-[var(--accent-teal)] text-white shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Blind / Voice-First</span>
          </button>

          <button
            type="button"
            aria-pressed={prefs.learningMode === 'dyslexia'}
            onClick={() => setMode('dyslexia')}
            className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1 text-xs sm:text-sm font-medium rounded-lg transition-colors cursor-pointer ${
              prefs.learningMode === 'dyslexia'
                ? 'bg-[var(--accent-teal)] text-white shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Type className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Dyslexia-Friendly</span>
          </button>
        </div>

        {/* Quick Accessibility & Low-Vision Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          {prefs.learningMode === 'blind' && onOpenBlindOnboarding && (
            <button
              type="button"
              onClick={onOpenBlindOnboarding}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1 text-xs font-semibold rounded-lg border border-[var(--accent-teal)] bg-[var(--bg-callout)] text-[var(--accent-teal-text)] hover:opacity-90 cursor-pointer"
            >
              <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Voice Guide</span>
            </button>
          )}

          {onOpenVoiceHelp && (
            <button
              type="button"
              onClick={onOpenVoiceHelp}
              aria-label="Keyboard & Voice Commands (Alt+V)"
              className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1 text-xs font-medium rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              title="Keyboard & Voice Commands (Alt+V)"
            >
              <Accessibility className="w-3.5 h-3.5 text-[var(--accent-teal)]" aria-hidden="true" />
              <span className="hidden sm:inline">Commands</span>
            </button>
          )}

          {prefs.learningMode !== 'blind' && (
            <>
              <button
                type="button"
                aria-pressed={prefs.highContrast}
                aria-label="Toggle High Contrast"
                onClick={() => onUpdatePrefs({ ...prefs, highContrast: !prefs.highContrast })}
                className={`inline-flex items-center gap-1 min-h-[36px] px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                  prefs.highContrast
                    ? 'bg-[var(--accent-teal)] border-[var(--accent-teal)] text-white'
                    : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
                title="Toggle High Contrast"
              >
                <Contrast className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden md:inline">Contrast</span>
              </button>

              <button
                type="button"
                aria-pressed={prefs.readingRuler}
                aria-label="Toggle horizontal Reading Ruler"
                onClick={() => onUpdatePrefs({ ...prefs, readingRuler: !prefs.readingRuler })}
                className={`inline-flex items-center gap-1 min-h-[36px] px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                  prefs.readingRuler
                    ? 'bg-[var(--accent-teal)] border-[var(--accent-teal)] text-white'
                    : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
                title="Toggle horizontal Reading Ruler (Alt+Up/Down to move with keyboard)"
              >
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden md:inline">Ruler</span>
              </button>
            </>
          )}

          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1 text-xs font-medium rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
          >
            <Sliders className="w-3.5 h-3.5 text-[var(--accent-teal)]" aria-hidden="true" />
            <span>
              {prefs.learningMode === 'blind' ? 'Visual settings' : 'Reading & Vision'}
            </span>
            {expanded ? (
              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Expandable Customization Drawer */}
      {expanded && (
        <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            {/* Low-Vision Magnification & Large Controls */}
            <div className="space-y-2">
              <label htmlFor="a11y-zoom" className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                <ZoomIn className="w-3.5 h-3.5 text-[var(--accent-teal)]" aria-hidden="true" />
                <span>Magnification ({prefs.zoomPercent}%)</span>
              </label>
              <select
                id="a11y-zoom"
                value={String(prefs.zoomPercent)}
                onChange={(e) => onUpdatePrefs({ ...prefs, zoomPercent: Number(e.target.value) })}
                className="w-full min-h-[38px] rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-sm text-[var(--text-primary)]"
              >
                <option value="100">100% (Default)</option>
                <option value="115">115% (Comfortable)</option>
                <option value="130">130% (Large)</option>
                <option value="150">150% (Extra Large)</option>
              </select>
              <label className="flex items-center gap-2 pt-1 cursor-pointer text-[var(--text-primary)]">
                <input
                  type="checkbox"
                  checked={prefs.largeControls}
                  onChange={(e) => onUpdatePrefs({ ...prefs, largeControls: e.target.checked })}
                  className="w-4 h-4 accent-[var(--accent-teal)]"
                />
                <span>Large buttons &amp; hit targets</span>
              </label>
            </div>

            {/* Color & Contrast Presets */}
            <div className="space-y-2">
              <label htmlFor="a11y-preset" className="font-semibold text-[var(--text-primary)] block">
                Background &amp; Contrast Palette
              </label>
              <select
                id="a11y-preset"
                value={prefs.colorPreset}
                onChange={(e) =>
                  onUpdatePrefs({ ...prefs, colorPreset: e.target.value as ColorPreset })
                }
                className="w-full min-h-[38px] rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-sm text-[var(--text-primary)]"
              >
                <option value="default">Default Warm Paper</option>
                <option value="cream">Soft Cream (Low Glare)</option>
                <option value="soft-yellow">Pastel Yellow Tint</option>
                <option value="high-contrast-light">High Contrast Light</option>
                <option value="high-contrast-dark">High Contrast Dark (Yellow/Black)</option>
              </select>
              <label className="flex items-center gap-2 pt-1 cursor-pointer text-[var(--text-primary)]">
                <input
                  type="checkbox"
                  checked={prefs.distractionFree}
                  onChange={(e) => onUpdatePrefs({ ...prefs, distractionFree: e.target.checked })}
                  className="w-4 h-4 accent-[var(--accent-teal)]"
                />
                <span>Distraction-reduced reading view</span>
              </label>
            </div>

            {/* Typography & Dyslexia Font */}
            <div className="space-y-2">
              <label htmlFor="a11y-font" className="font-semibold text-[var(--text-primary)] block">
                Reading Font &amp; Size ({prefs.fontSizePx}px)
              </label>
              <select
                id="a11y-font"
                value={prefs.dyslexiaFont}
                onChange={(e) =>
                  onUpdatePrefs({ ...prefs, dyslexiaFont: e.target.value as DyslexiaFontFamily })
                }
                className="w-full min-h-[38px] rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-sm text-[var(--text-primary)]"
              >
                <option value="default">Inter + Noto Sans (Standard)</option>
                <option value="atkinson">Atkinson Hyperlegible (Low-Vision)</option>
                <option value="lexend">Lexend (High Readability)</option>
                <option value="opendyslexic">OpenDyslexic (Weighted Base)</option>
              </select>
              <input
                type="range"
                aria-label="Reading font size in pixels"
                min={15}
                max={26}
                step={1}
                value={prefs.fontSizePx}
                onChange={(e) => onUpdatePrefs({ ...prefs, fontSizePx: Number(e.target.value) })}
                className="w-full accent-[var(--accent-teal)]"
              />
            </div>

            {/* Line, Word, Letter Spacing & Column */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[var(--text-primary)] font-semibold">
                <span>Line spacing: {prefs.lineHeight.toFixed(1)}</span>
                <span>Letter: +{prefs.letterSpacingEm.toFixed(2)}em</span>
              </div>
              <input
                type="range"
                aria-label="Line spacing"
                min={1.4}
                max={2.4}
                step={0.1}
                value={prefs.lineHeight}
                onChange={(e) => onUpdatePrefs({ ...prefs, lineHeight: Number(e.target.value) })}
                className="w-full accent-[var(--accent-teal)]"
              />
              <div className="flex items-center justify-between text-[var(--text-primary)] font-semibold pt-0.5">
                <span>Word spacing: +{prefs.wordSpacingEm.toFixed(2)}em</span>
              </div>
              <input
                type="range"
                aria-label="Word spacing"
                min={0}
                max={0.35}
                step={0.05}
                value={prefs.wordSpacingEm}
                onChange={(e) =>
                  onUpdatePrefs({
                    ...prefs,
                    wordSpacingEm: Number(e.target.value),
                    letterSpacingEm: Number((Number(e.target.value) * 0.35).toFixed(2)),
                  })
                }
                className="w-full accent-[var(--accent-teal)]"
              />
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <label className="flex items-center gap-1.5 cursor-pointer text-[var(--text-primary)]">
                  <input
                    type="checkbox"
                    checked={prefs.narrowColumn}
                    onChange={(e) => onUpdatePrefs({ ...prefs, narrowColumn: e.target.checked })}
                    className="w-4 h-4 accent-[var(--accent-teal)]"
                  />
                  <span>Narrow column</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer text-[var(--text-primary)]">
                  <input
                    type="checkbox"
                    checked={prefs.sentenceHighlight}
                    onChange={(e) =>
                      onUpdatePrefs({ ...prefs, sentenceHighlight: e.target.checked })
                    }
                    className="w-4 h-4 accent-[var(--accent-teal)]"
                  />
                  <span>Sentence focus</span>
                </label>
                <button
                  type="button"
                  onClick={() =>
                    onUpdatePrefs({
                      ...prefs,
                      fontSizePx: 17,
                      lineHeight: 1.7,
                      letterSpacingEm: 0,
                      wordSpacingEm: 0,
                      narrowColumn: false,
                      dyslexiaFont: 'default',
                      colorPreset: 'default',
                      highContrast: false,
                      zoomPercent: 100,
                      largeControls: false,
                      readingRuler: false,
                      distractionFree: false,
                    })
                  }
                  className="text-[var(--accent-teal-text)] underline font-semibold cursor-pointer"
                >
                  <Hand className="w-3 h-3 inline mr-0.5" aria-hidden="true" />
                  Reset
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
