import { AlertCircle, AlertTriangle, Download, FileText, Info, Languages, RefreshCw, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  auditAndNormalizeTranslatedSections,
  checkSentenceCompleteness,
  cleanHeadingTitle,
  GLOSSARY_TERMS_NEEDS_REVIEW,
  HINDI_GLOSSARY_TERMS_NEEDS_REVIEW,
  INCOMPLETE_TRANSLATION_MARKER,
  MALAYALAM_GLOSSARY_TERMS_NEEDS_REVIEW,
  MAX_REPORTED_GLOSSARY_CONFLICTS,
  type IncompleteTranslationEntry,
} from '../../shared/indicTextQuality';
import type { ChapterOutlineItem, DisplayLanguage, TargetLanguage, TranslationResult } from '../types';
import {
  downloadAccessibleNotesHtml,
  downloadStudyNotesPdf,
  preloadIndicPrintFonts,
} from '../utils/exportPdf';
import { getClientLanguageMeta } from '../utils/languages';
import { MathFormula } from './MathFormula';
import { ReviewBadgeBar } from './ReviewBadgeBar';
import { RichMathText } from './RichMathText';

interface TranslateTabProps {
  documentTitle?: string;
  fileName?: string;
  outline?: ChapterOutlineItem[];
  displayLanguage: DisplayLanguage;
  targetLanguage: TargetLanguage;
  translation?: TranslationResult;
  loading: boolean;
  error: string | null;
  reviewed: boolean;
  onToggleReviewed: () => void;
  onGenerate: () => void;
  onExplainMath?: (formula: string, context?: string) => void;
}

export function TranslateTab({
  documentTitle = 'Study Notes',
  fileName,
  outline,
  displayLanguage,
  targetLanguage,
  translation,
  loading,
  error,
  reviewed,
  onToggleReviewed,
  onGenerate,
  onExplainMath,
}: TranslateTabProps) {
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfExportError, setPdfExportError] = useState<string | null>(null);
  const [pdfExportNotice, setPdfExportNotice] = useState<{
    text: string;
    tone: 'info' | 'warning';
  } | null>(null);
  const langMeta = getClientLanguageMeta(targetLanguage);
  const langName = `${langMeta.name} (${langMeta.nativeName})`;

  useEffect(() => {
    void preloadIndicPrintFonts(targetLanguage);
  }, [targetLanguage]);

  const auditedTranslation = useMemo(() => {
    if (!translation || translation.sections.length === 0) {
      return {
        sections: [],
        conflicts: (translation?.glossaryConflicts || []).slice(0, MAX_REPORTED_GLOSSARY_CONFLICTS),
        incompleteItems: (translation?.incompleteTranslations || []) as IncompleteTranslationEntry[],
      };
    }
    const result = auditAndNormalizeTranslatedSections(translation.sections, targetLanguage);
    const serverIncomplete = translation.incompleteTranslations || [];
    const seenKeys = new Set(
      serverIncomplete.map((e) => `${e.sectionId}:${e.field}:${e.index ?? 0}`)
    );
    const extraIncomplete: IncompleteTranslationEntry[] = [];
    const checkedSections =
      targetLanguage === 'en-IN'
        ? result.sections
        : result.sections.map((sec) => {
            const label = cleanHeadingTitle(sec.englishTitle || sec.translatedTitle) || `Page ${sec.page}`;
            const nextIdeas = sec.translatedKeyIdeas.map((idea, i) => {
              const en = sec.englishKeyIdeas?.[i] || '';
              if (idea.includes(INCOMPLETE_TRANSLATION_MARKER)) {
                const key = `${sec.id}:keyIdea:${i + 1}`;
                if (!seenKeys.has(key)) {
                  seenKeys.add(key);
                  extraIncomplete.push({
                    sectionId: sec.id,
                    sectionTitle: label,
                    page: sec.page,
                    field: 'keyIdea',
                    index: i + 1,
                    reason: 'incomplete translation',
                    provider: translation.providerUsed || 'translation',
                    originalEnglish: en,
                  });
                }
                return idea;
              }
              const check = checkSentenceCompleteness(en, idea);
              if (!check.complete) {
                const key = `${sec.id}:keyIdea:${i + 1}`;
                if (!seenKeys.has(key)) {
                  seenKeys.add(key);
                  extraIncomplete.push({
                    sectionId: sec.id,
                    sectionTitle: label,
                    page: sec.page,
                    field: 'keyIdea',
                    index: i + 1,
                    reason: check.reason || 'incomplete sentence',
                    provider: translation.providerUsed || 'translation',
                    originalEnglish: en,
                  });
                }
                return en
                  ? `${en.trim()} ${INCOMPLETE_TRANSLATION_MARKER}`
                  : `${idea.trim()} ${INCOMPLETE_TRANSLATION_MARKER}`;
              }
              return idea;
            });
            return { ...sec, translatedKeyIdeas: nextIdeas };
          });
    return {
      sections: checkedSections,
      conflicts: (result.conflicts.length > 0
        ? result.conflicts
        : translation.glossaryConflicts || []
      ).slice(0, MAX_REPORTED_GLOSSARY_CONFLICTS),
      incompleteItems: [...serverIncomplete, ...extraIncomplete],
    };
  }, [translation, targetLanguage]);

  const handleDownloadTranslatedPdf = async () => {
    if (!translation || translation.sections.length === 0) {
      setPdfExportNotice(null);
      setPdfExportError(`There are no ${langMeta.name} translated sections to export yet. Translate your notes first, then try again.`);
      return;
    }
    setPdfExportError(null);
    setPdfExportNotice(null);
    setExportingPdf(true);
    try {
      const result = await downloadStudyNotesPdf({
        title: documentTitle,
        fileName,
        outline,
        sections: [],
        translatedSections: translation.sections,
        targetLanguage,
        languageLabel: langMeta.name,
        translationReviewed: reviewed,
        glossaryConflicts: auditedTranslation.conflicts,
      });
      setPdfExportNotice({
        text: result.message,
        tone: result.mode === 'fallback_html' ? 'warning' : 'info',
      });
    } catch (err) {
      setPdfExportError(
        err instanceof Error
          ? err.message
          : `Could not export ${langMeta.name} notes as PDF. Try again or use Accessible HTML.`
      );
    } finally {
      setExportingPdf(false);
    }
  };

  const handleDownloadTranslatedHtml = () => {
    if (!translation || translation.sections.length === 0) {
      setPdfExportNotice(null);
      setPdfExportError(`There are no ${langMeta.name} translated sections to export yet. Translate your notes first, then try again.`);
      return;
    }
    setPdfExportError(null);
    setPdfExportNotice(null);
    try {
      const result = downloadAccessibleNotesHtml({
        title: documentTitle,
        fileName,
        outline,
        sections: [],
        translatedSections: translation.sections,
        targetLanguage,
        languageLabel: langMeta.name,
        translationReviewed: reviewed,
        glossaryConflicts: auditedTranslation.conflicts,
      });
      setPdfExportNotice({ text: result.message, tone: 'info' });
    } catch (err) {
      setPdfExportError(
        err instanceof Error
          ? err.message
          : `Could not export ${langMeta.name} notes as HTML. Please try again.`
      );
    }
  };

  if (displayLanguage === 'en') {
    return (
      <div className="ll-card rounded-2xl p-10 text-center space-y-4">
        <Languages className="w-8 h-8 text-[var(--accent-teal)] mx-auto" aria-hidden="true" />
        <div className="max-w-lg mx-auto space-y-2">
          <h2 className="font-display text-xl font-semibold text-[var(--text-primary)]">
            Showing notes in English
          </h2>
          <p className="text-base text-[var(--text-secondary)]">
            Use the <strong>Language</strong> selector in the top bar to translate your notes into Tamil, Malayalam, or Hindi with English technical terms preserved.
          </p>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="ll-card p-8 space-y-5" aria-busy="true">
        <div className="ll-skeleton h-6 w-64" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="ll-skeleton h-44" />
          <div className="ll-skeleton h-44" />
        </div>
        <p className="text-sm text-[var(--text-secondary)]">
          Translating simplified notes into {langName} while keeping English technical terms visible…
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div role="alert" className="ll-card rounded-2xl p-6 border-[var(--danger-border)] space-y-4">
        <div className="flex items-start gap-3 text-[var(--danger-text)]">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <h2 className="font-display font-semibold text-lg">Translation unavailable</h2>
            <p className="text-sm mt-1">{error}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onGenerate}
          className="ll-btn-primary"
        >
          <RefreshCw className="w-4 h-4" aria-hidden="true" />
          <span>Try again</span>
        </button>
      </div>
    );
  }

  if (!translation) {
    return (
      <div className="ll-card rounded-2xl p-10 text-center space-y-4">
        <Languages className="w-8 h-8 text-[var(--accent-teal)] mx-auto" aria-hidden="true" />
        <div className="max-w-lg mx-auto space-y-1.5">
          <h2 className="font-display text-xl font-semibold text-[var(--text-primary)]">
            Side-by-side {langName} translation
          </h2>
          <p className="text-base text-[var(--text-secondary)]">
            Translates your simplified study notes into {langName} while keeping English technical terms visible beside each translated concept.
          </p>
        </div>
        <button
          type="button"
          onClick={onGenerate}
          className="ll-btn-primary"
        >
          Translate to {langMeta.name}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="ll-card rounded-2xl p-6 space-y-4">
        <ReviewBadgeBar
          reviewed={reviewed}
          onToggle={onToggleReviewed}
          contextLabel={`${langName} · Technical terms preserved`}
        />

        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className="text-sm font-medium text-[var(--text-secondary)]">
            Translation language: <strong className="text-[var(--text-primary)]">{langName}</strong>
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={exportingPdf || translation.sections.length === 0}
              onClick={() => void handleDownloadTranslatedPdf()}
              aria-label="Download translated notes as PDF"
              title="Download translated notes as tagged, accessible PDF"
              className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 text-sm font-medium rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            >
              <Download className="w-4 h-4 text-[var(--accent-teal)]" aria-hidden="true" />
              <span>{exportingPdf ? 'Creating PDF...' : 'Download Translated PDF'}</span>
            </button>

            <button
              type="button"
              disabled={translation.sections.length === 0}
              onClick={handleDownloadTranslatedHtml}
              aria-label="Download translated accessible HTML notes"
              title="Download accessible HTML notes for screen readers"
              className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 text-sm font-medium rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            >
              <FileText className="w-4 h-4 text-[var(--accent-teal)]" aria-hidden="true" />
              <span>Accessible HTML</span>
            </button>

            <button
              type="button"
              onClick={onGenerate}
              className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 text-sm font-medium text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-xl hover:bg-[var(--bg-subtle)] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              <span>Refresh translation</span>
            </button>
          </div>
        </div>

        {pdfExportNotice && (
          <div
            role={pdfExportNotice.tone === 'warning' ? 'alert' : 'status'}
            aria-live={pdfExportNotice.tone === 'warning' ? 'assertive' : 'polite'}
            className={`flex items-start justify-between gap-3 p-3 rounded-xl border text-sm ${
              pdfExportNotice.tone === 'warning'
                ? 'bg-[var(--warning-bg)] border-[var(--warning-border)] text-[var(--warning-text)]'
                : 'bg-[var(--bg-callout)] border-[var(--border-strong)] text-[var(--text-primary)]'
            }`}
          >
            <div className="flex items-start gap-2">
              {pdfExportNotice.tone === 'warning' && (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <span>{pdfExportNotice.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setPdfExportNotice(null)}
              aria-label="Dismiss PDF export notice"
              title="Dismiss notice"
              className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center rounded-lg hover:bg-black/5 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {pdfExportError && (
          <div
            role="alert"
            className="flex items-start gap-2 p-3 rounded-xl bg-[var(--danger-bg)] border border-[var(--danger-border)] text-sm text-[var(--danger-text)]"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{pdfExportError}</span>
          </div>
        )}

        {translation.fallbackNotice && (
          <div
            role="status"
            className="flex items-start gap-2 p-3 rounded-xl bg-[var(--warning-bg)] border border-[var(--warning-border)] text-xs text-[var(--warning-text)]"
          >
            <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{translation.fallbackNotice}</span>
          </div>
        )}
        {(auditedTranslation.conflicts.length > 0 ||
          auditedTranslation.incompleteItems.length > 0 ||
          targetLanguage === 'ta-IN' ||
          targetLanguage === 'ml-IN' ||
          targetLanguage === 'hi-IN') && (
          <details className="print:hidden rounded-xl bg-[var(--bg-subtle)]/70 border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
            <summary className="px-3.5 py-2.5 min-h-[40px] flex items-center gap-2 font-medium text-[var(--text-primary)] cursor-pointer select-none">
              <Info className="w-3.5 h-3.5 shrink-0 text-[var(--accent-teal)]" aria-hidden="true" />
              <span>
                Reviewer notes
                {(() => {
                  const parts: string[] = [];
                  if (auditedTranslation.incompleteItems.length > 0) {
                    parts.push(`${auditedTranslation.incompleteItems.length} incomplete`);
                  }
                  if (auditedTranslation.conflicts.length > 0) {
                    parts.push(
                      `${auditedTranslation.conflicts.length} conflict${auditedTranslation.conflicts.length === 1 ? '' : 's'}`
                    );
                  }
                  return parts.length > 0 ? ` (${parts.join(', ')})` : '';
                })()}
              </span>
            </summary>
            <div className="px-3.5 pb-3 pt-1 space-y-2.5 border-t border-[var(--border-subtle)]">
              {auditedTranslation.incompleteItems.length > 0 && (
                <div className="space-y-1">
                  <p className="font-semibold text-[var(--text-primary)]">
                    Incomplete translations (English shown):
                  </p>
                  <ul className="list-disc pl-4 space-y-0.5">
                    {auditedTranslation.incompleteItems.map((item, idx) => (
                      <li key={`${item.sectionId}-${item.field}-${item.index ?? idx}`}>
                        &ldquo;{item.sectionTitle}&rdquo; (p. {item.page}),{' '}
                        {item.field === 'keyIdea' && item.index
                          ? `key idea ${item.index}`
                          : item.field}{' '}
                        &mdash; {item.reason}{' '}
                        <span className="italic">{INCOMPLETE_TRANSLATION_MARKER}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {auditedTranslation.conflicts.length > 0 && (
                <div className="space-y-1">
                  <p className="font-semibold text-[var(--text-primary)]">
                    Glossary consistency (max {MAX_REPORTED_GLOSSARY_CONFLICTS} real conflicts):
                  </p>
                  <ul className="list-disc pl-4 space-y-0.5">
                    {auditedTranslation.conflicts.map((c) => (
                      <li key={c.english}>
                        &ldquo;{c.english}&rdquo; &rarr; {c.canonical} (found: {c.renderings.join(' / ')})
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {targetLanguage === 'ta-IN' && (
                <div className="space-y-1">
                  <p className="font-semibold text-[var(--text-primary)]">
                    Tamil glossary updates pending native-speaker confirmation:
                  </p>
                  <ul className="list-disc pl-4 space-y-0.5">
                    {GLOSSARY_TERMS_NEEDS_REVIEW.map((entry) => (
                      <li key={entry.english}>
                        {entry.english}
                        {entry.note ? ` (${entry.note})` : ''} &rarr; {entry.tamil}{' '}
                        <span className="italic">({entry.status})</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {targetLanguage === 'ml-IN' && (
                <div className="space-y-1">
                  <p className="font-semibold text-[var(--text-primary)]">
                    Malayalam glossary entries pending native-speaker review:
                  </p>
                  <ul className="list-disc pl-4 space-y-0.5">
                    {MALAYALAM_GLOSSARY_TERMS_NEEDS_REVIEW.map((entry) => (
                      <li key={entry.english}>
                        {entry.english}
                        {entry.note ? ` (${entry.note})` : ''} &rarr; {entry.malayalam}{' '}
                        <span className="italic">({entry.status})</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {targetLanguage === 'hi-IN' && (
                <div className="space-y-1">
                  <p className="font-semibold text-[var(--text-primary)]">
                    Hindi glossary entries pending native-speaker review:
                  </p>
                  <ul className="list-disc pl-4 space-y-0.5">
                    {HINDI_GLOSSARY_TERMS_NEEDS_REVIEW.map((entry) => (
                      <li key={entry.english}>
                        {entry.english}
                        {entry.note ? ` (${entry.note})` : ''} &rarr; {entry.hindi}{' '}
                        <span className="italic">({entry.status})</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </details>
        )}
      </div>

      {auditedTranslation.sections.length === 0 ? (
        <div className="ll-card rounded-2xl p-8 text-center text-[var(--text-secondary)]">
          No sections are available to translate. Check the Notes or Source pages drawer first.
        </div>
      ) : (
        <div className="space-y-6">
          {auditedTranslation.sections.map((sec, idx) => (
            <article key={sec.id} className="ll-card rounded-2xl overflow-hidden">
              <div className="px-6 py-4 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-xl font-semibold text-[var(--text-primary)]">
                  {idx + 1}. <RichMathText text={cleanHeadingTitle(sec.englishTitle)} />
                </h2>
                <span className="px-3 py-1 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-secondary)] tabular-nums">
                  {sec.pageStart && sec.pageEnd && sec.pageStart !== sec.pageEnd
                    ? `pp. ${sec.pageStart}–${sec.pageEnd}`
                    : `p. ${sec.page}`}
                </span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-subtle)]">
                <div className="p-6 space-y-4">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                    English simplified text
                  </h3>
                  <p className="ll-reading-surface text-[var(--text-primary)]">
                    <RichMathText text={sec.englishDefinition} />
                  </p>
                  {sec.englishKeyIdeas.length > 0 && (
                    <ul className="space-y-2 list-disc pl-5 text-[16px] leading-[1.65]">
                      {sec.englishKeyIdeas.map((idea, i) => (
                        <li key={i}><RichMathText text={idea} /></li>
                      ))}
                    </ul>
                  )}
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)] mb-1">
                      Example
                    </p>
                    <p className="text-[16px] leading-[1.65]">
                      <RichMathText text={sec.englishExample} />
                    </p>
                  </div>
                </div>

                <div className="p-6 space-y-4 bg-[var(--bg-callout)]/40" lang={langMeta.bcp47}>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-teal-text)]">
                    {langName}
                  </h3>
                  <p className="font-indic font-semibold text-[var(--text-primary)]">
                    <RichMathText text={sec.translatedTitle} />
                  </p>
                  <p className="font-indic text-[var(--text-primary)]">
                    <RichMathText text={sec.translatedDefinition} />
                  </p>
                  {sec.translatedKeyIdeas.length > 0 && (
                    <ul className="font-indic space-y-2.5 list-disc pl-5 text-[var(--text-primary)]">
                      {sec.translatedKeyIdeas.map((idea, i) => (
                        <li key={i}><RichMathText text={idea} /></li>
                      ))}
                    </ul>
                  )}
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)] mb-1">
                      Example
                    </p>
                    <p className="font-indic text-[var(--text-primary)]">
                      <RichMathText text={sec.translatedExample} />
                    </p>
                  </div>
                </div>
              </div>

              {(sec.equations.length > 0 || sec.protectedTerms.length > 0) && (
                <div className="px-6 py-4 border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 space-y-3">
                  {sec.equations.length > 0 && (
                    <div className="space-y-2">
                      <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)] block">
                        Formulas
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {sec.equations.map((eq, i) => (
                          <MathFormula
                            key={i}
                            formula={eq}
                            compact
                            targetLanguage={targetLanguage}
                            onExplain={
                              onExplainMath ? (f) => onExplainMath(f, sec.englishDefinition) : undefined
                            }
                          />
                        ))}
                      </div>
                    </div>
                  )}
                  {sec.protectedTerms.length > 0 && (
                    <p className="text-sm text-[var(--text-secondary)]">
                      <span className="font-semibold text-[var(--text-primary)]">Preserved terms: </span>
                      {sec.protectedTerms
                        .map((t) =>
                          t.translated && t.translated.toLowerCase() !== t.english.toLowerCase()
                            ? `${t.translated} (${t.english})`
                            : t.english
                        )
                        .join(' · ')}
                    </p>
                  )}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
