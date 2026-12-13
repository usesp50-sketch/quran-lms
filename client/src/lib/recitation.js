const DIACRITICS =
  /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640\u200C\u200D\u200E\u200F]/g;

// Normalise Arabic for comparison: drop diacritics and tatweel, unify the
// common letter variants, and keep only Arabic letters and spaces.
export function normalizeArabic(value) {
  return String(value || "")
    .replace(DIACRITICS, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[^\u0621-\u064A\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function arabicWords(value) {
  const text = normalizeArabic(value);
  return text ? text.split(" ") : [];
}

// Words such as "الله" or "الذين" appear on almost every line, so they are
// weighted down. Rare words identify the line the student is actually reading.
function buildWeights(lines) {
  const counts = new Map();
  for (const line of lines) {
    for (const word of new Set(arabicWords(line.text))) {
      counts.set(word, (counts.get(word) || 0) + 1);
    }
  }
  const weights = new Map();
  for (const [word, count] of counts) weights.set(word, 1 / (1 + Math.log(1 + count)));
  return weights;
}

export function scoreLine(windowWords, lineWords, weights) {
  if (!windowWords.length || !lineWords.length) return 0;
  const set = new Set(lineWords);
  let hit = 0;
  let total = 0;
  for (const word of new Set(windowWords)) {
    const weight = weights.get(word) || 1;
    total += weight;
    if (set.has(word)) hit += weight;
  }
  return total ? hit / total : 0;
}

/**
 * Find the page line that best matches the last few recognised words.
 * Returns { index, score } or null when nothing matches confidently.
 */
export function matchLine(transcript, lines, windowSize = 9, minScore = 0.42) {
  if (!Array.isArray(lines) || !lines.length) return null;
  const words = arabicWords(transcript);
  if (words.length < 2) return null;
  const window = words.slice(-windowSize);
  const weights = buildWeights(lines);

  let best = null;
  lines.forEach((line, index) => {
    const score = scoreLine(window, arabicWords(line.text), weights);
    if (!best || score > best.score) best = { index, score };
  });

  if (!best || best.score < minScore) return null;
  return best;
}

export function isSpeechSupported() {
  return typeof window !== "undefined" && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

export function createRecognition(lang = "ar-SA") {
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Speech) return null;
  const recognition = new Speech();
  recognition.lang = lang;
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;
  return recognition;
}

// The safety monitor and the recitation checker both need the microphone's
// speech recognition, and a browser runs only one at a time. Recitation wins
// while it is active because its server route also checks the same word list.
let recitationActive = false;
const recitationListeners = new Set();

export function setRecitationActive(value) {
  const next = Boolean(value);
  if (next === recitationActive) return;
  recitationActive = next;
  for (const fn of recitationListeners) {
    try {
      fn(next);
    } catch {
      // A listener must never break the class.
    }
  }
}

export function isRecitationActive() {
  return recitationActive;
}

export function onRecitationActive(fn) {
  recitationListeners.add(fn);
  return () => recitationListeners.delete(fn);
}
