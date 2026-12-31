import { Fragment } from 'react';
import { fromUnicodeSub, fromUnicodeSup } from '../../shared/mathDisplay';
import { tokenizeMathText } from '../utils/mathFormat';
import { splitHighlightSegments } from '../utils/searchHighlight';

interface RichMathTextProps {
  text: string;
  highlightPatterns?: string[];
  className?: string;
}

function renderHighlightedSlice(text: string, patterns?: string[]) {
  if (!text || !patterns || patterns.length === 0) return text;
  const segments = splitHighlightSegments(text, patterns);
  if (segments.length === 1 && !segments[0].highlighted) return text;

  return segments.map((seg, idx) =>
    seg.highlighted ? (
      <mark
        key={idx}
        className="bg-[var(--accent-teal-soft)] text-[var(--text-primary)] rounded px-0.5"
      >
        {seg.text}
      </mark>
    ) : (
      <span key={idx}>{seg.text}</span>
    )
  );
}

function renderVisualSupSub(token: string) {
  const pieces = token.split(/([⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿⁱ]+|[₀₁₂₃₄₅₆₇₈₉₊₋ₙᵢⱼₖₘₑₚₐₜₓₛₒᵣ]+)/g);
  return pieces.map((piece, idx) => {
    if (!piece) return null;
    if (/^[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿⁱ]+$/.test(piece)) {
      const ascii = fromUnicodeSup(piece).replace('-', '−');
      return (
        <sup key={idx} className="text-[0.75em] leading-none align-super">
          {ascii}
        </sup>
      );
    }
    if (/^[₀₁₂₃₄₅₆₇₈₉₊₋ₙᵢⱼₖₘₑₚₐₜₓₛₒᵣ]+$/.test(piece)) {
      const ascii = fromUnicodeSub(piece);
      return (
        <sub key={idx} className="text-[0.75em] leading-none align-sub">
          {ascii}
        </sub>
      );
    }
    return <Fragment key={idx}>{piece}</Fragment>;
  });
}

/**
 * Renders inline scientific notation, powers, subscripts, and × operators cleanly
 * with real <sup>/<sub> elements and screen-reader aria-labels.
 */
export function RichMathText({ text, highlightPatterns, className }: RichMathTextProps) {
  const parts = tokenizeMathText(text);
  if (parts.length === 0) return null;

  const content = parts.map((part, idx) => {
    if (part.type === 'text') {
      return <Fragment key={idx}>{renderHighlightedSlice(part.raw, highlightPatterns)}</Fragment>;
    }

    const isHighlighted =
      highlightPatterns &&
      highlightPatterns.some((p) => part.raw.toLowerCase().includes(p.toLowerCase()));

    return (
      <span
        key={idx}
        role="math"
        aria-label={part.ariaLabel}
        className={
          isHighlighted
            ? 'bg-[var(--accent-teal-soft)] text-[var(--text-primary)] rounded px-0.5 whitespace-nowrap'
            : 'whitespace-nowrap'
        }
      >
        <span aria-hidden="true">{renderVisualSupSub(part.raw)}</span>
      </span>
    );
  });

  return className ? <span className={className}>{content}</span> : <>{content}</>;
}
