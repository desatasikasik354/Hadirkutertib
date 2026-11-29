module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, error: 'Method not allowed.' });
  }

  const gasUrl = process.env.GAS_WEB_APP_URL;
  const secret = process.env.GAS_API_SECRET;
  if (!gasUrl || !secret) {
    return res.status(500).json({ ok: false, error: 'Environment Variable GAS_WEB_APP_URL atau GAS_API_SECRET belum diatur di Vercel.' });
  }

  const body = req.body || {};
  if (typeof body.action !== 'string' || !Array.isArray(body.args)) {
    return res.status(400).json({ ok: false, error: 'Format permintaan API tidak valid.' });
  }

  try {
    const upstream = await fetch(gasUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret, action: body.action, args: body.args }),
      redirect: 'follow'
    });
    const raw = await upstream.text();
    let payload;
    try {
      payload = JSON.parse(raw);
    } catch (_) {
      throw new Error('Apps Script tidak mengembalikan JSON. Pastikan URL deployment /exec benar dan deployment dapat diakses.');
    }

    if (!upstream.ok || !payload || payload.ok !== true) {
      return res.status(400).json({ ok: false, error: (payload && payload.error) || 'Apps Script menolak permintaan.' });
    }
    return res.status(200).json({ ok: true, result: payload.result });
  } catch (error) {
    return res.status(502).json({ ok: false, error: error.message || 'Tidak dapat menghubungi backend Apps Script.' });
  }
};
