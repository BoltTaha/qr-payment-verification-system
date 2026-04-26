/**
 * Gemini REST client (Google AI / AI Studio key).
 *
 * Official references:
 * - Generate content (REST): https://ai.google.dev/api/generate-content
 * - API overview + auth header: https://ai.google.dev/api
 * - API keys: https://ai.google.dev/gemini-api/docs/api-key
 * - Models: https://ai.google.dev/gemini-api/docs/models
 *
 * Request shape: POST .../v1beta/models/{model}:generateContent
 * Auth: header x-goog-api-key (recommended in current docs; ?key= also appears in older samples)
 * Multimodal image: contents[].parts[] with { inline_data: { mime_type, data: base64 } }
 */
const axios = require('axios');
const fs = require('fs');
const path = require('path');

/** Model id without "models/" prefix. Old ids like gemini-1.5-flash may return HTTP 404 — pick a current vision model from the models doc. */
const getGenerateContentUrl = () => {
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  return `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
};

// ---- Gemini free tier limits (per project, shared across all IPs) ----
// Free:  15 RPM | 1,000,000 TPM | 1,500 RPD
// We keep a 1-call safety margin on RPM so bursts do not spill into 429s.
const RPM_LIMIT = parseInt(process.env.GEMINI_RPM_LIMIT || '14', 10);
const RPD_LIMIT = parseInt(process.env.GEMINI_RPD_LIMIT || '1500', 10);

// Sliding-window of call timestamps within the last 60s
const recentCalls = [];
let dailyCount = 0;
let dailyResetAt = Date.now() + 24 * 60 * 60 * 1000;

/**
 * Block until this process is allowed to make another Gemini call
 * without exceeding RPM / RPD free-tier limits.
 * Throws GEMINI_QUOTA_EXHAUSTED if the daily cap is already hit.
 */
const waitForRateLimit = async () => {
  if (Date.now() >= dailyResetAt) {
    dailyCount = 0;
    dailyResetAt = Date.now() + 24 * 60 * 60 * 1000;
  }
  if (dailyCount >= RPD_LIMIT) {
    throw new Error(`GEMINI_QUOTA_EXHAUSTED: Daily request limit (${RPD_LIMIT} RPD) reached. Try again tomorrow.`);
  }

  const cutoff = Date.now() - 60_000;
  while (recentCalls.length && recentCalls[0] < cutoff) recentCalls.shift();

  if (recentCalls.length >= RPM_LIMIT) {
    const waitMs = recentCalls[0] + 60_000 - Date.now() + 50;
    console.warn(`Gemini RPM cap reached (${RPM_LIMIT}/min). Waiting ${waitMs}ms before next call.`);
    await new Promise(r => setTimeout(r, waitMs));
    return waitForRateLimit();
  }

  recentCalls.push(Date.now());
  dailyCount++;
};

/** Returns current usage counters — useful for an admin / debug endpoint. */
const getUsage = () => {
  const cutoff = Date.now() - 60_000;
  const rpm_used = recentCalls.filter(t => t >= cutoff).length;
  return {
    rpm_used,
    rpm_limit: RPM_LIMIT,
    rpd_used: dailyCount,
    rpd_limit: RPD_LIMIT,
    rpd_resets_at: new Date(dailyResetAt).toISOString(),
  };
};

const VALIDATION_TZ = process.env.VALIDATION_TIMEZONE || 'Asia/Karachi';

const buildPktNowBlock = () => {
  const now = new Date();
  const calYmd = new Intl.DateTimeFormat('en-CA', {
    timeZone: VALIDATION_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const human = new Intl.DateTimeFormat('en-GB', {
    timeZone: VALIDATION_TZ,
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZoneName: 'short',
  }).format(now);
  return `AUTHORITATIVE "TODAY" FOR DATE CHECKS (Pakistan local time, IANA ${VALIDATION_TZ} — use ONLY this block; never guess "today" from training data):
- Calendar date for comparisons (YYYY-MM-DD): ${calYmd}
- Full local timestamp: ${human}
A transaction date on or before ${calYmd} is NOT in the future. Only flag a "future" date if the receipt's calendar date is STRICTLY after ${calYmd}.`;
};

const buildExtractionPrompt = () => `You are a payment verification assistant. You will receive a screenshot of a payment transaction made via a mobile banking app or payment service (such as JazzCash, EasyPaisa, bank transfer, etc).

${buildPktNowBlock()}

TASK 1 — DATA EXTRACTION:
Extract the following fields from the image. If a field is not visible or cannot be determined, set it to null.
- transaction_id: the unique transaction or reference number
- date: the transaction date as YYYY-MM-DD (calendar date shown on the receipt; prefer this exact format)
- time: the transaction time as shown
- amount: the numeric amount only (no currency symbol, no commas)
- currency: the currency code or name (e.g. PKR, USD)
- sender_name: the name of the person sending money
- receiver_name: the name of the person receiving money
- payment_method: the platform or method (e.g. JazzCash, EasyPaisa, HBL, Meezan Bank, etc.)
- payment_status: the status shown (e.g. Success, Successful, Failed, Pending)

TASK 2 — FRAUD DETECTION (be conservative; real screenshots must usually pass):
Almost ALL genuine phone screenshots show JPEG/PNG compression, subpixel anti-aliasing, slightly different font weights between labels vs values, mild blur from scrolling captures or brightness — these are NORMAL, not fraud. NEVER output fraud reasons that only mention: font rendering, font weight, "inconsistencies" in typography, anti-aliasing, "subtle blurring", pixelation, moire, JPEG blocks, or "content-aware editing" unless you also see unmistakable proof (e.g. duplicated layer edges, text floating above the UI, wrong bank logo, impossible geometry).
If your only concerns are rendering/artifact wording above, you MUST set is_suspicious to false, confidence "low", and reasons to [].
Only set is_suspicious true with confidence "high" or "medium" for STRONG evidence: obvious copy-paste halos, duplicated UI chrome, impossible layout, wrong official branding, text at impossible angles, or clear contradictions that cannot be explained by a normal screenshot pipeline.
Do NOT claim a date is "in the future" unless it is strictly after the authoritative calendar date in the block above.
Do NOT use hedging like "suggesting potential digital editing" for screenshot-quality effects alone.

IMPORTANT: Return ONLY a valid JSON object with no markdown formatting, no code blocks, no explanation text before or after. The response must be parseable by JSON.parse() directly.

Required JSON format:
{
  "extracted": {
    "transaction_id": null,
    "date": null,
    "time": null,
    "amount": null,
    "currency": null,
    "sender_name": null,
    "receiver_name": null,
    "payment_method": null,
    "payment_status": null
  },
  "fraud_assessment": {
    "is_suspicious": false,
    "confidence": "low",
    "reasons": []
  }
}`;

/**
 * Send image to Gemini (vision) for extraction + fraud detection.
 * Implements exponential backoff with jitter for 429 rate limit errors.
 *
 * @param {string} imagePath - absolute path to the image file
 * @param {number} retries - number of retries remaining
 * @returns {Promise<{extracted: object, fraud_assessment: object}>}
 */
/**
 * Pull plain text from generateContent JSON (first candidate, any part with .text).
 * Handles safety blocks and empty candidates with clear errors.
 */
const extractTextFromGeminiResponse = (data) => {
  const block = data?.promptFeedback?.blockReason;
  if (block) {
    throw new Error(`Gemini blocked the request (promptFeedback.blockReason=${block})`);
  }
  if (data?.error?.message) {
    throw new Error(`Gemini API error object: ${data.error.message}`);
  }
  const cands = data?.candidates;
  if (!Array.isArray(cands) || cands.length === 0) {
    throw new Error(`No candidates in Gemini response: ${JSON.stringify(data).slice(0, 600)}`);
  }
  const parts = cands[0]?.content?.parts;
  if (!Array.isArray(parts)) {
    const fr = cands[0]?.finishReason;
    throw new Error(`Gemini candidate has no parts (finishReason=${fr || 'unknown'})`);
  }
  const texts = parts.map((p) => (typeof p?.text === 'string' ? p.text : '')).filter(Boolean);
  const combined = texts.join('\n').trim();
  if (!combined) {
    const fr = cands[0]?.finishReason;
    throw new Error(
      `Gemini returned no text in any part (finishReason=${fr || 'unknown'}). ` +
        `Try another GEMINI_MODEL or increase maxOutputTokens.`
    );
  }
  return combined;
};

const analyzeImage = async (imagePath, retries = 3) => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'test_key') {
    return getMockResponse();
  }

  const imageBuffer = fs.readFileSync(imagePath);
  const base64Image = imageBuffer.toString('base64');
  const ext = path.extname(imagePath).toLowerCase().replace('.', '');
  const mimeType = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;

  const maxOut = parseInt(process.env.GEMINI_MAX_OUTPUT_TOKENS || '2048', 10);

  const requestBody = {
    contents: [{
      parts: [
        { text: buildExtractionPrompt() },
        {
          inline_data: {
            mime_type: mimeType,
            data: base64Image,
          },
        },
      ],
    }],
    generationConfig: {
      temperature: 0.1,
      maxOutputTokens: maxOut,
    },
  };

  try {
    await waitForRateLimit();

    const response = await axios.post(getGenerateContentUrl(), requestBody, {
      timeout: 60000,
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
    });

    const rawText = extractTextFromGeminiResponse(response.data);
    const cleaned = rawText.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
    if (!cleaned) {
      throw new Error(
        `Gemini returned empty text after cleanup. Raw preview: ${String(rawText).slice(0, 400)}`
      );
    }

    let parsed;
    try {
      parsed = JSON.parse(cleaned);
    } catch (parseErr) {
      throw new Error(
        `Gemini JSON parse failed (${parseErr.message}). First 400 chars: ${cleaned.slice(0, 400)}`
      );
    }

    if (!parsed.extracted || !parsed.fraud_assessment) {
      throw new Error('Invalid response shape from Gemini');
    }

    return parsed;

  } catch (err) {
    if (err.response?.status === 429 && retries > 0) {
      const attempt = 4 - retries;
      const baseDelay = Math.pow(2, attempt) * 1000;
      const jitter = Math.random() * 500;
      const delay = baseDelay + jitter;

      console.warn(`Gemini 429 rate limit hit. Retrying in ${Math.round(delay)}ms... (${retries} retries left)`);
      await new Promise(resolve => setTimeout(resolve, delay));
      return analyzeImage(imagePath, retries - 1);
    }

    if (err.response?.status === 429) {
      throw new Error('GEMINI_QUOTA_EXHAUSTED: Daily request limit reached. Try again after midnight Pacific Time.');
    }

    const status = err.response?.status;
    const detail = err.response?.data
      ? JSON.stringify(err.response.data).slice(0, 500)
      : '';
    if (status === 404) {
      const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
      throw new Error(
        `Gemini API 404: model may be unavailable or wrong. Current GEMINI_MODEL=${model}. ` +
          `Set GEMINI_MODEL in .env to a supported vision model (e.g. gemini-2.5-flash, gemini-2.0-flash). ${detail}`
      );
    }

    throw new Error(`Gemini API error: ${err.message}${status ? ` (HTTP ${status})` : ''}${detail ? ` — ${detail}` : ''}`);
  }
};

const getMockResponse = () => ({
  extracted: {
    transaction_id: 'TXN-MOCK-001',
    date: '2025-01-01',
    time: '12:00 PM',
    amount: 1000,
    currency: 'PKR',
    sender_name: 'Test User',
    receiver_name: 'Merchant',
    payment_method: 'JazzCash',
    payment_status: 'Success',
  },
  fraud_assessment: {
    is_suspicious: false,
    confidence: 'low',
    reasons: [],
  },
});

module.exports = { analyzeImage, getMockResponse, getUsage };
