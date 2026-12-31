import { ChevronLeft, ChevronRight, RotateCcw, Volume2, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { TargetLanguage } from '../types';
import { PRIMARY_LANGUAGES } from '../utils/languages';
import { speakBrowserUtterance, stopBrowserUtterance } from '../utils/voice';

interface BlindOnboardingModalProps {
  open: boolean;
  selectedLanguage: TargetLanguage;
  pace: number;
  onChangeLanguage: (lang: TargetLanguage) => void;
  onChangePace: (pace: number) => void;
  onComplete: () => void;
}

const ONBOARDING_STEPS = [
  {
    title: 'Welcome to LearnLens Voice-First Mode',
    body: 'LearnLens helps you study textbooks, slides, and web chapters completely hands-free or with keyboard shortcuts and screen readers. Press R anytime to repeat a step, Right Arrow for next, or Escape to skip.',
  },
  {
    title: 'Choose Your Language & Listening Speed',
    body: 'You can study in English, Tamil, Malayalam, Hindi, Telugu, Kannada, or Marathi. Pick your preferred study language and audio speed right below.',
  },
  {
    title: 'How to Upload & Navigate Chapters',
    body: 'Use the Upload card to upload PDFs, PowerPoint slides, images, multi-page camera scans, or public educational web links. Say "Open my documents", "Read this page", or "Open chapter three" to navigate.',
  },
  {
    title: 'Using AI Tutor, Notes, Diagrams & Quizzes',
    body: 'Say "Generate notes", "Explain this formula", "Describe this diagram", or "Open tutor" to ask questions grounded in your pages. In quizzes, say "Option one" through "Option four", "Submit", and "Tell me my score".',
  },
];

export function BlindOnboardingModal({
  open,
  selectedLanguage,
  pace,
  onChangeLanguage,
  onChangePace,
  onComplete,
}: BlindOnboardingModalProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [isSpeaking, setIsSpeaking] = useState(false);

  const currentStep = ONBOARDING_STEPS[stepIndex];

  const speakCurrentStep = useCallback(() => {
    const step = ONBOARDING_STEPS[stepIndex];
    if (!step) return;
    setIsSpeaking(true);
    speakBrowserUtterance({
      text: `${step.title}. ${step.body}`,
      lang: 'en-IN',
      rate: pace,
      allowCrossLocaleFallback: true,
      onEnd: () => setIsSpeaking(false),
      onError: () => setIsSpeaking(false),
    });
  }, [pace, stepIndex]);

  useEffect(() => {
    if (!open) {
      stopBrowserUtterance();
      return;
    }
    speakCurrentStep();
    return () => {
      stopBrowserUtterance();
    };
  }, [open, stepIndex, speakCurrentStep]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopBrowserUtterance();
        onComplete();
      } else if (e.key === 'r' || e.key === 'R') {
        speakCurrentStep();
      } else if (e.key === 'ArrowRight') {
        if (stepIndex < ONBOARDING_STEPS.length - 1) setStepIndex((i) => i + 1);
      } else if (e.key === 'ArrowLeft') {
        if (stepIndex > 0) setStepIndex((i) => i - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, stepIndex, speakCurrentStep, onComplete]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="blind-onboarding-title"
        className="w-full max-w-xl ll-card rounded-2xl p-6 sm:p-8 space-y-6 border-2 border-[var(--accent-teal)]"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-teal-text)] tabular-nums">
              Accessible Onboarding · Step {stepIndex + 1} of {ONBOARDING_STEPS.length}
            </p>
            <h2
              id="blind-onboarding-title"
              className="font-display text-2xl font-bold text-[var(--text-primary)] mt-1"
            >
              {currentStep.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              stopBrowserUtterance();
              onComplete();
            }}
            aria-label="Skip onboarding assistant"
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <p className="text-base leading-relaxed text-[var(--text-primary)]">{currentStep.body}</p>

        {stepIndex === 1 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-[var(--bg-subtle)] p-4 rounded-xl border border-[var(--border-subtle)]">
            <div className="space-y-1.5">
              <label htmlFor="onboard-lang" className="block text-sm font-semibold">
                Preferred language
              </label>
              <select
                id="onboard-lang"
                value={selectedLanguage}
                onChange={(e) => onChangeLanguage(e.target.value as TargetLanguage)}
                className="w-full min-h-[44px] rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm"
              >
                {PRIMARY_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="onboard-pace" className="block text-sm font-semibold">
                Reading speed
              </label>
              <select
                id="onboard-pace"
                value={String(pace)}
                onChange={(e) => onChangePace(Number(e.target.value))}
                className="w-full min-h-[44px] rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm"
              >
                <option value="0.85">0.85x (Careful)</option>
                <option value="1">1.0x (Standard)</option>
                <option value="1.15">1.15x (Brisk)</option>
                <option value="1.25">1.25x (Fast)</option>
              </select>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-subtle)]">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={speakCurrentStep}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 text-sm font-medium rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            >
              {isSpeaking ? (
                <Volume2 className="w-4 h-4 text-[var(--accent-teal)]" aria-hidden="true" />
              ) : (
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
              )}
              <span>Repeat audio (R)</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={stepIndex === 0}
              onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
              className="inline-flex items-center gap-1 min-h-[44px] px-4 py-2 text-sm font-medium rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] disabled:opacity-45 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              <span>Previous</span>
            </button>

            {stepIndex < ONBOARDING_STEPS.length - 1 ? (
              <button
                type="button"
                onClick={() => setStepIndex((i) => i + 1)}
                className="inline-flex items-center gap-1 min-h-[44px] px-5 py-2 text-sm font-semibold text-white bg-[var(--accent-teal)] rounded-xl hover:bg-[var(--accent-teal-hover)] cursor-pointer"
              >
                <span>Next</span>
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  stopBrowserUtterance();
                  onComplete();
                }}
                className="min-h-[44px] px-5 py-2 text-sm font-semibold text-white bg-[var(--accent-teal)] rounded-xl hover:bg-[var(--accent-teal-hover)] cursor-pointer"
              >
                Start Learning
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
