function json(statusCode, payload) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  };
}

function shouldUseArabicVoice(lang, text) {
  if (String(lang || '').toLowerCase().startsWith('ar')) return true;
  return /[\u0600-\u06FF]/.test(String(text || ''));
}

function cleanInput(text) {
  return String(text || '')
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1800);
}

async function requestElevenLabs(text, lang) {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) return null;

  const voiceId = shouldUseArabicVoice(lang, text)
    ? (process.env.ELEVENLABS_VOICE_ID_AR || process.env.ELEVENLABS_VOICE_ID || 'Xb7hH8MSUJpSbSDYk0k2')
    : (process.env.ELEVENLABS_VOICE_ID_FR || process.env.ELEVENLABS_VOICE_ID || 'EXAVITQu4vr4xnSDxMaL');
  const modelId = process.env.ELEVENLABS_MODEL_ID || 'eleven_multilingual_v2';
  const timeoutMs = Number(process.env.ELEVENLABS_TIMEOUT_MS || 20000);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'audio/mpeg',
        'xi-api-key': apiKey
      },
      body: JSON.stringify({
        text,
        model_id: modelId,
        voice_settings: {
          stability: 0.45,
          similarity_boost: 0.8,
          style: 0.15,
          use_speaker_boost: true
        }
      })
    });

    if (!response.ok) {
      const details = await response.text().catch(() => '');
      console.error('ElevenLabs TTS error:', response.status, details.slice(0, 500));
      return null;
    }

    const audioBuffer = await response.arrayBuffer();
    return {
      audioBase64: Buffer.from(audioBuffer).toString('base64'),
      mimeType: 'audio/mpeg',
      provider: 'elevenlabs'
    };
  } catch (error) {
    if (error.name === 'AbortError') {
      console.error('ElevenLabs TTS timeout');
      return null;
    }
    console.error('ElevenLabs TTS failure:', error);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

exports.handler = async function(event) {
  if (event.httpMethod !== 'POST') {
    return json(405, { error: 'Method not allowed' });
  }

  try {
    const body = JSON.parse(event.body || '{}');
    const text = cleanInput(body.text || '');
    const lang = String(body.lang || 'fr-FR');

    if (!text) {
      return json(400, { error: 'Text is required' });
    }

    const remoteAudio = await requestElevenLabs(text, lang);
    if (remoteAudio) {
      return json(200, remoteAudio);
    }

    return {
      statusCode: 204,
      body: ''
    };
  } catch (error) {
    console.error('TTS handler failed:', error);
    return json(500, { error: 'TTS unavailable' });
  }
};
