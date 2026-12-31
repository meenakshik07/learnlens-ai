export const FRIENDLY_AI_BUSY_MESSAGE =
  "The AI service is busy. We're retrying automatically.";

/**
 * Sanitizes any AI/API/network error message before displaying to users so raw SDK
 * payloads, status codes, or model errors never surface in the UI.
 */
export function toFriendlyAiError(errOrMessage: unknown): string {
  const raw =
    errOrMessage instanceof Error
      ? errOrMessage.message
      : typeof errOrMessage === 'string'
        ? errOrMessage
        : '';

  const trimmed = raw.trim();
  if (!trimmed) {
    return FRIENDLY_AI_BUSY_MESSAGE;
  }

  // Preserve explicit user-actionable local document/validation messages
  if (
    /missing locally|not found in your browser|re-upload|larger than 20 MB|unsupported file|captured page|valid.*url|add your (?:gemini|sarvam)_api_key to \.env/i.test(
      trimmed
    )
  ) {
    return trimmed;
  }

  if (trimmed === FRIENDLY_AI_BUSY_MESSAGE) {
    return FRIENDLY_AI_BUSY_MESSAGE;
  }

  // Scrub any raw API/Gemini/JSON/quota/5xx/429/timeout/generic AI error messages
  return FRIENDLY_AI_BUSY_MESSAGE;
}
