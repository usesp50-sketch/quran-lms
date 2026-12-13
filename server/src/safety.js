const ARABIC_DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640\u200C\u200D]/g;

// One normal form for English, Urdu and Arabic so the same list works on a
// phone keyboard and on speech-recognition output.
export function normalizeText(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(ARABIC_DIACRITICS, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/ة/g, "ه")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeWord(value) {
  return normalizeText(value).slice(0, 80);
}

/**
 * Find blocked words present in a transcript. Matching is whole-word based,
 * so "class" does not fire for "classic".
 */
export function findBlockedWords(text, words) {
  const normalized = normalizeText(text);
  if (!normalized) return [];
  const padded = ` ${normalized} `;
  const hits = [];
  for (const entry of words) {
    const word = normalizeWord(entry.normalized || entry.word);
    if (!word) continue;
    if (padded.includes(` ${word} `)) hits.push(entry);
  }
  return hits;
}

export function snippetFor(text, max = 300) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  return clean.length > max ? `…${clean.slice(-max)}` : clean;
}

/**
 * Check one transcript chunk against the admin list and store an alert for
 * each new hit. The same student + word is ignored for two minutes so a long
 * sentence does not create dozens of duplicate alerts.
 */
export async function recordSafetyAlerts(pool, { classId, studentId, teacherId, text, language, source }) {
  if (!studentId || !text) return [];
  const [words] = await pool.query("SELECT id, word, normalized FROM blocked_words LIMIT 500");
  if (!words.length) return [];
  const hits = findBlockedWords(text, words);
  const flagged = [];

  for (const hit of hits.slice(0, 5)) {
    const [[recent]] = await pool.query(
      `SELECT id FROM safety_alerts
       WHERE class_id = ? AND student_id = ? AND LOWER(matched_word) = LOWER(?)
         AND created_at > (NOW() - INTERVAL 2 MINUTE)
       LIMIT 1`,
      [classId, studentId, hit.word]
    );
    if (recent) continue;

    await pool.query(
      `INSERT INTO safety_alerts
         (class_id, student_id, teacher_id, matched_word, snippet, language, source)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        classId,
        studentId,
        teacherId || null,
        hit.word,
        snippetFor(text),
        String(language || "").slice(0, 20) || null,
        String(source || "monitor").slice(0, 20),
      ]
    );
    flagged.push(hit.word);
  }
  return flagged;
}

