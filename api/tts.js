function normalizeTtsLang(bcp47) {
  const raw = String(bcp47 || 'en').trim();
  const lower = raw.toLowerCase();
  if (lower.startsWith('zh')) return 'zh-CN';
  if (lower.startsWith('he')) return 'iw';
  if (lower.startsWith('nb') || lower.startsWith('nn')) return 'no';
  return lower.split('-')[0] || 'en';
}

function pcmToWav(pcmBuffer, sampleRate = 24000, numChannels = 1, bitsPerSample = 16) {
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const dataSize = pcmBuffer.length;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataSize, 40);
  return Buffer.concat([header, pcmBuffer]);
}

function splitChunks(text, maxLen = 180) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return [clean];
  const parts = clean.split(/(?<=[.!?。！？،؛\n])\s+/);
  const chunks = [];
  let current = '';
  for (const part of parts) {
    if ((current + ' ' + part).trim().length <= maxLen) {
      current = (current + ' ' + part).trim();
    } else {
      if (current) chunks.push(current);
      if (part.length <= maxLen) {
        current = part;
      } else {
        for (let i = 0; i < part.length; i += maxLen) {
          chunks.push(part.slice(i, i + maxLen));
        }
        current = '';
      }
    }
  }
  if (current) chunks.push(current);
  return chunks.slice(0, 6);
}

async function fetchWithTimeout(url, options, timeoutMs = 5500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function synthesizeGeminiTts(text, bcp47, apiKey, voiceName = 'Kore') {
  // Use single fast model with strict timeout so Vercel Hobby 10s limit is never hit
  const model = 'gemini-3.1-flash-tts-preview';
  const prompt = `Read the following text aloud naturally and clearly (language: ${bcp47}). Say only the exact text:\n${text}`;
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const upstream = await fetchWithTimeout(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 1.0,
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName }
            }
          }
        }
      })
    }, 5500);

    if (!upstream.ok) return null;
    const data = await upstream.json();
    const inline = data?.candidates?.[0]?.content?.parts?.[0]?.inlineData;
    if (inline && inline.data) {
      const raw = Buffer.from(inline.data, 'base64');
      const mime = String(inline.mimeType || '').toLowerCase();
      if (mime.includes('wav')) {
        return { buffer: raw, contentType: 'audio/wav', engine: model };
      }
      if (mime.includes('mp3') || mime.includes('mpeg')) {
        return { buffer: raw, contentType: 'audio/mpeg', engine: model };
      }
      const rateMatch = mime.match(/rate=(\d+)/);
      const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
      return { buffer: pcmToWav(raw, sampleRate, 1, 16), contentType: 'audio/wav', engine: model };
    }
  } catch (e) {
    return null;
  }
  return null;
}

async function synthesizeGoogleFallback(text, bcp47) {
  const tl = normalizeTtsLang(bcp47);
  const chunks = splitChunks(text, 180);
  const buffers = [];
  for (const chunk of chunks) {
    const ttsUrl = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(tl)}&q=${encodeURIComponent(chunk)}`;
    const upstream = await fetchWithTimeout(ttsUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Referer': 'https://translate.google.com/'
      }
    }, 4500);
    if (!upstream.ok) {
      throw new Error(`TTS upstream ${upstream.status}`);
    }
    const arr = await upstream.arrayBuffer();
    buffers.push(Buffer.from(arr));
  }
  return { buffer: Buffer.concat(buffers), contentType: 'audio/mpeg', engine: 'google-fallback' };
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  try {
    const text = req.method === 'POST' ? (req.body?.text || '') : (req.query?.text || '');
    const lang = req.method === 'POST' ? (req.body?.lang || 'en-US') : (req.query?.lang || 'en-US');
    const voice = req.method === 'POST' ? (req.body?.voice || 'Kore') : (req.query?.voice || 'Kore');
    const fast = (req.method === 'POST' ? req.body?.fast : req.query?.fast) === '1';
    const clean = String(text).replace(/[*_#`]/g, '').trim();

    if (!clean) {
      return res.status(400).json({ error: 'Text is required' });
    }

    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    let result = null;

    if (apiKey && !fast) {
      result = await synthesizeGeminiTts(clean, lang, apiKey, voice);
    }
    if (!result) {
      result = await synthesizeGoogleFallback(clean, lang);
    }

    res.setHeader('Content-Type', result.contentType);
    res.setHeader('X-TTS-Engine', result.engine);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.status(200).send(result.buffer);
  } catch (err) {
    return res.status(500).json({ error: err.message || 'TTS server error' });
  }
};
