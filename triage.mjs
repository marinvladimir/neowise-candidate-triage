export const MODEL_TIMEOUT_MS = 300;

const TOPICS = new Set(["delivery", "pricing", "other"]);

const isNonEmptyString = (value) => typeof value === "string" && value.trim() !== "";

/** Returns the request text, or null if the body does not match the API contract. */
export function parseRequest(body) {
  try {
    const { text } = JSON.parse(body);
    return isNonEmptyString(text) ? text : null;
  } catch {
    return null;
  }
}

/** Returns { topic, draft }, or null if the model answer cannot be shown to a manager. */
export function parseModelAnswer(raw) {
  try {
    // Pick the fields explicitly so the model cannot add or override anything in our response.
    const { topic, draft } = JSON.parse(raw);
    return TOPICS.has(topic) && isNonEmptyString(draft) ? { topic, draft } : null;
  } catch {
    return null;
  }
}

/**
 * Asks the model for a topic and a draft. Never throws: any model failure becomes manual_review.
 * The reason is logged without the request text, which may contain personal data.
 */
export async function triage(text, { classify, timeoutMs = MODEL_TIMEOUT_MS, log = console.warn }) {
  const manualReview = (reason) => {
    log(`manual_review: ${reason}`);
    return { status: "manual_review", topic: null, draft: null };
  };

  const timeout = new AbortController();
  let timer;
  try {
    const raw = await Promise.race([
      classify(text, { signal: timeout.signal }),
      // abort() alone is not enough: a model client may ignore the signal.
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          timeout.abort();
          reject(timeout.signal.reason);
        }, timeoutMs);
      }),
    ]);
    const answer = parseModelAnswer(raw);
    return answer ? { status: "ready", ...answer } : manualReview("invalid_answer");
  } catch {
    return manualReview(timeout.signal.aborted ? "timeout" : "model_error");
  } finally {
    clearTimeout(timer);
  }
}
