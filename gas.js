module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, error: 'Method not allowed.' });
  }

  const gasUrl = process.env.GAS_WEB_APP_URL;
  const secret = process.env.GAS_API_SECRET;

  if (!gasUrl || !secret) {
    console.error('[HADIRKUTERTIB API] Konfigurasi environment belum lengkap.', {
      hasGasUrl: Boolean(gasUrl),
      hasSecret: Boolean(secret)
    });
    return res.status(500).json({
      ok: false,
      error: 'Environment Variable GAS_WEB_APP_URL atau GAS_API_SECRET belum diatur di Vercel.'
    });
  }

  // Lapisan allowlist tambahan. Otorisasi tetap wajib ditegakkan di Apps Script.
  const ALLOWED_ACTIONS = new Set([
    "verifyStaffPin",
    "verifyStaffCredentials",
    "listStaffAccounts",
    "saveStaffAccount",
    "setStaffAccountActive",
    "getSdcFormOptions",
    "getSdcScheduleOptions",
    "searchSdcJamaah",
    "submitSdcRequest",
    "getAttendanceSessionOptions",
    "getMakeupScheduleOptions",
    "listSdcRequests",
    "reviewSdcRequest",
    "getSdcRequestStatus",
    "verifyPiketPin",
    "logoutStaff",
    "getEventOptions",
    "getPermissionAccessStatus",
    "checkPermissionSession",
    "getPermissionScheduleOptions",
    "checkPermissionStaffSession",
    "editAttendanceStatus",
    "unlockPermissionAccess",
    "getJamaahList",
    "getSettingJamaahData",
    "saveSettingJamaah",
    "setJamaahArchiveStatus",
    "saveGuardianRelations",
    "getGuardianRelations",
    "getEligibilitySettings",
    "saveEligibilitySettings",
    "getEligibilityCriteria",
    "saveEligibilityCriteria",
    "getMuslimunAssignmentData",
    "saveMuslimunAssignments",
    "getEligibilityOverview",
    "getAdminEventRules",
    "saveAdminEventRules",
    "getTamuList",
    "submitAttendanceByScan",
    "submitAttendance",
    "submitAttendanceFast",
    "getManualAttendanceData",
    "submitAttendanceBulk",
    "submitAttendanceMakeup",
    "getMakeupAttendanceStatuses",
    "checkAttendanceSchedule",
    "addTamu",
    "submitPermission",
    "getDashboard",
    "getEventDashboard",
    "getPersonalAttendance",
    "getPermissionRecapReport",
    "getDetailedRecapReport",
    "getJadwalAmrin",
    "getAmrinScheduleSeries",
    "saveJadwalAmrin",
    "saveJadwalAmrinBatch",
    "updateJadwalAmrin",
    "deleteJadwalAmrin",
    "getAmrinScheduleTemplates",
    "saveJadwalAmrinRecurring"
  ]);

  const body = req.body || {};
  if (typeof body.action !== 'string' || !ALLOWED_ACTIONS.has(body.action) || !Array.isArray(body.args) || body.args.length > 8) {
    return res.status(400).json({ ok: false, error: 'Format permintaan API tidak valid.' });
  }

  const serializedBody = JSON.stringify(body);
  if (Buffer.byteLength(serializedBody, 'utf8') > 50000) return res.status(413).json({ ok:false, error:'Permintaan terlalu besar.' });

  // Jangan mencatat secret, isi args, data jamaah, atau isi lengkap respons backend.
  const requestId = req.headers['x-vercel-id'] || req.headers['x-request-id'] || 'tidak-tersedia';
  const startedAt = Date.now();
  const action = body.action;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);
  try {
    const upstream = await fetch(gasUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret, action, args: body.args, clientKey: String(req.headers['x-real-ip'] || (req.headers['x-forwarded-for'] || '').split(',').pop() || req.socket?.remoteAddress || 'unknown').trim().slice(0, 100) }),
      redirect: 'follow',
      signal: controller.signal
    });

    const raw = await upstream.text();
    const durationMs = Date.now() - startedAt;
    const contentType = upstream.headers.get('content-type') || 'tidak-diketahui';

    let payload;
    try {
      payload = JSON.parse(raw);
    } catch (_) {
      console.error('[HADIRKUTERTIB API] Respons Apps Script bukan JSON.', {
        requestId,
        action,
        upstreamStatus: upstream.status,
        contentType,
        responseLength: raw.length,
        durationMs
      });

      return res.status(502).json({
        ok: false,
        error: 'Apps Script tidak mengembalikan JSON. Periksa detail Request ID di log Vercel.',
        requestId
      });
    }

    if (!upstream.ok) {
      console.error('[HADIRKUTERTIB API] Apps Script mengembalikan HTTP error.', {
        requestId,
        action,
        upstreamStatus: upstream.status,
        contentType,
        responseLength: raw.length,
        backendError: payload && typeof payload.error === 'string' ? payload.error.slice(0, 300) : undefined,
        durationMs
      });

      return res.status(502).json({
        ok: false,
        error: 'Backend Apps Script mengalami kegagalan (HTTP ' + upstream.status + '). Periksa log Vercel menggunakan Request ID.',
        requestId
      });
    }

    if (!payload || payload.ok !== true) {
      console.error('[HADIRKUTERTIB API] Apps Script menolak permintaan.', {
        requestId,
        action,
        backendError: payload && typeof payload.error === 'string' ? payload.error.slice(0, 300) : 'Pesan error tidak tersedia.',
        durationMs
      });

      return res.status(400).json({
        ok: false,
        error: (payload && payload.error) || 'Apps Script menolak permintaan.',
        requestId
      });
    }
if (action === 'getManualAttendanceData') {
  const result = payload.result || {};
  const reasons = result.eligibilityReasons || {};

  const reasonCounts = {};
  Object.values(reasons).forEach(reason => {
    const key = String(reason || 'Alasan tidak tersedia');
    reasonCounts[key] = (reasonCounts[key] || 0) + 1;
  });

  console.info('[HADIRKUTERTIB DIAGNOSTIC]', {
    requestId,
    eligibleCount: Array.isArray(result.eligibleIds)
      ? result.eligibleIds.length
      : -1,
    rejectedCount: Object.keys(reasons).length,
    reasonCounts,
    durationMs
  });
}
    console.info('[HADIRKUTERTIB API] Permintaan berhasil.', {
      requestId,
      action,
      upstreamStatus: upstream.status,
      durationMs
    });

    return res.status(200).json({ ok: true, result: payload.result });
  } catch (error) {
    const durationMs = Date.now() - startedAt;
    console.error('[HADIRKUTERTIB API] Gagal menghubungi Apps Script.', {
      requestId,
      action,
      error: error && error.message ? error.message.slice(0, 300) : 'Kesalahan tidak diketahui.',
      durationMs
    });

    return res.status(502).json({
      ok: false,
      error: 'Tidak dapat menghubungi backend Apps Script. Periksa log Vercel menggunakan Request ID.',
      requestId
    });
  } finally {
    clearTimeout(timeout);
  }
};
