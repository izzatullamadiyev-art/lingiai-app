function normalizeTtsLang(bcp47) {
  const raw = String(bcp47 || 'en').trim();
  const lower = raw.toLowerCase();
  if (lower.startsWith('zh')) return 'zh-CN';
  if (lower.startsWith('he')) return 'iw';
  if (lower.startsWith('nb') || lower.startsWith('nn')) return 'no';
  return lower.split('-')[0] || 'en';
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

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  try {
    const text = req.method === 'POST' ? (req.body?.text || '') : (req.query?.text || '');
    const lang = req.method === 'POST' ? (req.body?.lang || 'en') : (req.query?.lang || 'en');
    const clean = String(text).replace(/[*_#`]/g, '').trim();

    if (!clean) {
      return res.status(400).json({ error: 'Text is required' });
    }

    const tl = normalizeTtsLang(lang);
    const chunks = splitChunks(clean, 180);
    const buffers = [];

    for (const chunk of chunks) {
      const ttsUrl = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(tl)}&q=${encodeURIComponent(chunk)}`;
      const upstream = await fetch(ttsUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Referer': 'https://translate.google.com/'
        }
      });
      if (!upstream.ok) {
        return res.status(502).json({ error: `TTS upstream ${upstream.status}` });
      }
      const arr = await upstream.arrayBuffer();
      buffers.push(Buffer.from(arr));
    }

    const merged = Buffer.concat(buffers);
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.status(200).send(merged);
  } catch (err) {
    return res.status(500).json({ error: err.message || 'TTS server error' });
  }
}
