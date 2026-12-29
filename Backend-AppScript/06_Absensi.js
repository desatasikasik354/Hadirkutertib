function validateLocation_(lat, lng) {
const a = Number(lat);
const b = Number(lng);
if (!Number.isFinite(a) || !Number.isFinite(b) || a < -90 || a > 90 || b < -180 || b > 180) {
throw new Error('Koordinat GPS tidak valid.');
}
const d = haversine_(a, b, CONFIG.TARGET_LAT, CONFIG.TARGET_LNG);
if (d > CONFIG.MAX_RADIUS_METERS) {
throw new Error('Di luar area absensi. Jarak sekitar ' + Math.round(d) + ' meter.');
}
return d;
}

function haversine_(a, b, c, d) {
const R = 6371000;
const rad = x => x * Math.PI / 180;
const dl = rad(c - a);
const dn = rad(d - b);
const q = Math.sin(dl / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(dn / 2) ** 2;
return R * 2 * Math.atan2(Math.sqrt(q), Math.sqrt(1 - q));
}

function submitAttendanceByScan(p) {
const session = validateAnySessionToken_(p && p.token, isPiketEvent_(p));
const raw = String(p && p.scannedId || '').trim();
const match = raw.match(/JMH-\d+/i);
const id = match ? match[0].toUpperCase() : raw;
const j = findJamaah_(id);
if (!j) throw new Error('ID jamaah tidak ditemukan atau sudah diarsipkan.');
const ket = isPiketEvent_(p) ? 'Scan QR Piket' : 'Scan QR Eksternal Petugas';
authorizeAttendanceScope_(session, p, j);
return recordAttendance_(j, 'jamaah', 'Hadir', ket, p);
}

function submitAttendance(p) {
const session = validateAnySessionToken_(p && p.token, isPiketEvent_(p));
const type = p && p.tipePeserta === 'tamu' ? 'tamu' : 'jamaah';
const person = type === 'tamu' ? findTamu_(p.id) : findJamaah_(p.id);
if (!person) throw new Error('Data peserta tidak ditemukan.');
if (type === 'jamaah') authorizeAttendanceScope_(session, p, person);
else if (session.role === 'petugas' && session.scope !== 'Desa Indihiang') throw new Error('Akun kelompok tidak dapat mencatat kehadiran tamu.');
const ket = isPiketEvent_(p) ? 'Absensi piket' : 'Absensi petugas';
return recordAttendance_(person, type, 'Hadir', ket, p);
}

/**
* Absensi manual satu kali panggilan normal.
* Peringatan jadwal tetap dipertahankan; jika ada peringatan, frontend meminta konfirmasi
* lalu mengirim ulang dengan confirmScheduleWarning=true.
*/
function submitAttendanceFast(p) {
p = p || {};
validateAnySessionToken_(p.token, isPiketEvent_(p));
const schedule = checkAttendanceSchedule(p);
if (schedule && schedule.warning && p.confirmScheduleWarning !== true) {
return { warning: true, message: schedule.message };
}
return submitAttendance(p);
}

/**
 * Mengembalikan alasan kelayakan per jamaah untuk membantu petugas memahami
 * mengapa peserta tidak dapat dipilih. Aturan EVENT_GROUP / EVENT_VILLAGE,
 * dapukan, gender, wilayah, dan penetapan jadwal tetap menjadi sumber kebenaran.
 */
function getManualEligibilityReason_(person, p, ev, session, now, lookupCache) {
  now = now || new Date();
  if (session.role === 'petugas' && session.scope !== 'Desa Indihiang' &&
      String(person.kelompok || '').trim() !== String(session.scope).trim()) {
    if (ev.nama !== 'MUSLIMUN' || !isMuslimunParentRepresentative_(person, Object.assign({},p,{kelompok:session.scope}), ev, now, lookupCache)) {
      return 'Di luar wilayah tugas petugas';
    }
  }
  const legacyAssigned=isLegacyAssignedParticipant_(person,p,ev,now,lookupCache);
  const isAdditionalMuslimunParent=ev.nama==='MUSLIMUN'&&isAnyActiveParentForSchedule_(person,p,ev,now,lookupCache);
  const personLevel = String(person.jenjang || '').trim().toLocaleLowerCase('id');
  const allowedLevels = (ev.rule.jenjang || []).map(x => String(x || '').trim().toLocaleLowerCase('id'));
  if (!legacyAssigned && !isAdditionalMuslimunParent && !allowedLevels.includes(personLevel)) return 'Jenjang tidak sesuai acara';
  if (!legacyAssigned && !isAdditionalMuslimunParent && !hasEligibleDapukanForEvent_(person, ev)) return 'Dapukan tidak memenuhi ketentuan acara';
  if (!legacyAssigned && !isAdditionalMuslimunParent && ev.rule.gender && String(person.jenisKelamin || '').trim().toUpperCase() !== ev.rule.gender) {
    return ev.rule.gender === 'P' ? 'Khusus peserta perempuan' : 'Khusus peserta laki-laki';
  }
  if (ev.nama === 'MUSLIMUN' && !isMuslimunParticipantAssigned_(person, p, ev, now, lookupCache)) {
    return 'Belum ditetapkan untuk jadwal MUSLIMUN ini';
  }
  if (ev.nama !== 'MUSLIMUN' && !isScheduledParticipantAssigned_(person, p, ev, now, lookupCache)) {
    return 'Belum masuk penetapan peserta jadwal ini';
  }
  return '';
}

/**
 * Mengambil status kehadiran jamaah untuk absensi manual massal.
 * Daftar layak tetap dihitung memakai ketetapan acara yang sudah ada.
 * Endpoint hanya membaca data dan tidak mengubah catatan kehadiran.
 */
function getManualAttendanceData(p) {
  p = p || {};
  const session = validateAnySessionToken_(p.token, isPiketEvent_(p));
  if(session.role==='petugas'&&session.scope!=='Desa Indihiang'&&session.scope!=='ALL')p.kelompok=session.scope;
  const ev = validateEvent_(p);
  if (session.role === 'petugas' && session.scope !== 'Desa Indihiang' && (ev.tingkat !== 'Kelompok')) {
    throw new Error('Akun ini hanya boleh mengabsen kegiatan kelompoknya.');
  }
  const today = Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd');
  const now = new Date();
  const allPeople = getJamaahListInternal_();
  // Semua sumber lookup dibaca satu kali per permintaan, bukan satu kali per jamaah.
  const lookupCache = buildManualEligibilityLookupCache_(p, ev, now);
  const eligibilityReasons = {};
  const eligible = [];
  allPeople.forEach(person => {
    const reason = getManualEligibilityReason_(person, p, ev, session, now, lookupCache);
    if (reason) eligibilityReasons[person.id] = reason;
    else eligible.push(person);
  });

  const eligibleIds = new Set(eligible.map(person => person.id));
  const eligibleById = new Map(eligible.map(person => [person.id, person]));
  const scheduleByPersonId = new Map();
  eligible.forEach(person => {
    scheduleByPersonId.set(person.id, findMatchingAttendanceSchedule_(p, ev, person, now, lookupCache));
  });
  const sameRegionScheduleCount = new Map();
  lookupCache.schedules.forEach(row => {
    if (normalizeDate_(row.Tanggal) !== today || String(row.Nama_Acara || '').trim() !== ev.nama) return;
    const region = String(row.Wilayah || '').trim();
    sameRegionScheduleCount.set(region, (sameRegionScheduleCount.get(region) || 0) + 1);
  });
  const statusById = {};
  readObjects_(CONFIG.SHEET_ABSEN).forEach(row => {
    const id = String(row.ID_Jamaah || '').trim();
    if (!id || !eligibleIds.has(id)) return;
    if (normalizeDate_(row.Tanggal) !== today || String(row.Nama_Acara || '').trim() !== ev.nama) return;
    const person = eligibleById.get(id);
    const schedule = scheduleByPersonId.get(id);
    const rowScheduleId = String(row.Jadwal_ID || '').trim();
    if (schedule && rowScheduleId && rowScheduleId !== String(schedule.Jadwal_ID || '').trim()) return;
    if (schedule && !rowScheduleId) {
      const region = ev.tingkat === 'Desa' ? 'Desa Indihiang' : String(person.kelompok || '').trim();
      if ((sameRegionScheduleCount.get(region) || 0) > 1) return;
    }
    statusById[id] = String(row.Status || '').trim() || 'Tercatat';
  });

  return {
    tanggal: today,
    acara: ev.nama,
    eligibleIds: Array.from(eligibleIds),
    statuses: statusById,
    eligibilityReasons: eligibilityReasons
  };
}

/**
 * Absensi manual massal jamaah tetap.
 * Semua peserta divalidasi dahulu, kemudian ditulis dalam satu operasi setValues.
 * Tidak mengubah skema sheet maupun jalur absensi QR dan izin/sakit.
 */
function submitAttendanceBulk(p) {
  p = p || {};
  const session = validateAnySessionToken_(p.token, isPiketEvent_(p));
  if(session.role==='petugas'&&session.scope!=='Desa Indihiang'&&session.scope!=='ALL')p.kelompok=session.scope;

  const ids = Array.isArray(p.ids)
    ? p.ids.map(id => String(id || '').trim()).filter(Boolean)
    : [];
  if (!ids.length) throw new Error('Pilih minimal satu jamaah untuk dicatat.');
  if (ids.length > 300) throw new Error('Maksimal 300 jamaah dalam satu kali penyimpanan.');

  const uniqueIds = Array.from(new Set(ids));
  if (uniqueIds.length !== ids.length) throw new Error('Daftar pilihan memuat ID jamaah ganda.');

  if (CONFIG.ENABLE_GEOFENCE) validateLocation_(p.lat, p.lng);
  const ev = validateEvent_(p);

  const peopleById = new Map(getJamaahListInternal_().map(person => [person.id, person]));
  const people = uniqueIds.map(id => {
    const person = peopleById.get(id);
    if (!person) throw new Error('Jamaah dengan ID ' + id + ' tidak ditemukan atau sudah diarsipkan.');
    validatePersonForEvent_(person, ev, p);
    authorizeAttendanceScope_(session, p, person);
    return person;
  });
  // Untuk acara tingkat Kelompok, periksa jadwal setiap kelompok yang dipilih.
  // Untuk acara tingkat Desa, jadwal cukup diperiksa satu kali pada wilayah desa.
  const scheduleGroups = ev.tingkat === 'Desa'
    ? ['']
    : Array.from(new Set(people.map(person => String(person.kelompok || '').trim())));
  const scheduleWarnings = scheduleGroups
    .map(group => checkAttendanceSchedule(Object.assign({}, p, { kelompok: group })))
    .filter(result => result && result.warning);
  if (scheduleWarnings.length && p.confirmScheduleWarning !== true) {
    const messages = Array.from(new Set(scheduleWarnings.map(result => result.message)));
    return { warning: true, message: messages.join('\n') };
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const now = new Date();
    const scheduleById = new Map(people.map(person => [person.id, findMatchingAttendanceSchedule_(Object.assign({}, p, { kelompok: person.kelompok }), ev, person, now)]));
    const timingById = new Map(people.map(person => [person.id, validateAttendanceTime_(Object.assign({}, p, { kelompok: person.kelompok }), ev, person, now)]));
    const today = Utilities.formatDate(now, CONFIG.TIMEZONE, 'yyyy-MM-dd');
    const sheet = getSheet_(CONFIG.SHEET_ABSEN);
    ensureAttendanceColumns_(sheet);
    const existing = readObjects_(CONFIG.SHEET_ABSEN);
    const idSet = new Set(uniqueIds);

    const duplicates = existing.filter(row =>
      idSet.has(String(row.ID_Jamaah || '').trim()) &&
      normalizeDate_(row.Tanggal) === today &&
      String(row.Nama_Acara || '').trim() === ev.nama &&
      (String(row.Jadwal_ID || '').trim() === String((scheduleById.get(String(row.ID_Jamaah||'').trim()) || {}).Jadwal_ID || '').trim() || (!row.Jadwal_ID && !scheduleById.get(String(row.ID_Jamaah||'').trim())))
    );
    if (duplicates.length) {
      const duplicateIds = new Set(duplicates.map(row => String(row.ID_Jamaah || '').trim()));
      const duplicateNames = people.filter(person => duplicateIds.has(person.id)).map(person => person.nama);
      throw new Error('Tidak ada data yang disimpan. Sudah tercatat untuk acara ini: ' + duplicateNames.join(', ') + '.');
    }

    if (ev.rule.max) {
      const allToday = existing.concat(readObjects_(CONFIG.SHEET_ABSEN_TAMU));
      const count = allToday.filter(row =>
        normalizeDate_(row.Tanggal) === today &&
        String(row.Nama_Acara || '').trim() === ev.nama &&
        String(row.Status || '').trim() === 'Hadir'
      ).length;
      if (count + people.length > ev.rule.max) {
        throw new Error('Kuota ' + ev.nama + ' tidak mencukupi. Sisa kuota ' +
          Math.max(0, ev.rule.max - count) + ' orang, sedangkan pilihan Anda ' + people.length + ' orang.');
      }
    }

    const requiredHeaders = [
      'Timestamp', 'Tanggal', 'ID_Jamaah', 'Nama_Lengkap',
      'Status', 'Keterangan', 'Nama_Acara'
    ];
    const map = headerMap_(sheet);
    const missing = requiredHeaders.filter(header => map[header] === undefined);
    if (missing.length) {
      throw new Error('Absensi tidak dapat disimpan. Kolom wajib tidak ditemukan di sheet ' +
        sheet.getName() + ': ' + missing.join(', ') + '.');
    }

    const lastCol = sheet.getLastColumn();
    const rows = people.map(person => {
      const row = new Array(lastCol).fill('');
      const values = {
        Timestamp: now,
        Tanggal: today,
        ID_Jamaah: person.id,
        Nama_Lengkap: person.nama,
        Kelompok: person.kelompok || '',
        Dapukan: person.dapukan || '',
        Status: 'Hadir',
        Keterangan: isPiketEvent_(p) ? 'Absensi piket manual massal' : 'Absensi petugas manual massal',
        Petugas: session.displayName || session.username || session.role,
        Jenjang_Pengajian: person.jenjang || '',
        Jenis_Kelamin: person.jenisKelamin || '',
        Tingkat_Kegiatan: ev.tingkat,
        Jenis_Kegiatan: ev.jenis,
        Nama_Acara: ev.nama,
        Jadwal_ID: (scheduleById.get(person.id) || {}).Jadwal_ID || '',
        Ketepatan_Waktu: timingById.get(person.id) || '',
        Waktu_Hadir_Sebenarnya: now,
        Jenis_Input: 'Normal',
        Alasan_Absensi_Susulan: ''
      };
      Object.keys(values).forEach(key => {
        if (map[key] !== undefined) row[map[key]] = values[key];
      });
      return row;
    });

    const startRow = Math.max(sheet.getLastRow() + 1, 2);
    sheet.getRange(startRow, 1, rows.length, lastCol).setValues(rows);
    SpreadsheetApp.flush();

    const written = sheet.getRange(startRow, 1, rows.length, lastCol).getDisplayValues();
    const verifyMap = headerMap_(sheet);
    for (let i = 0; i < written.length; i++) {
      if (String(written[i][verifyMap.ID_Jamaah] || '').trim() !== people[i].id ||
          String(written[i][verifyMap.Nama_Acara] || '').trim() !== ev.nama) {
        throw new Error('Verifikasi penyimpanan gagal pada baris jamaah ' + people[i].nama + '.');
      }
    }

    return {
      success: true,
      count: people.length,
      ids: uniqueIds,
      names: people.map(person => person.nama),
      acara: ev.nama,
      tanggal: today,
      waktu: Utilities.formatDate(now, CONFIG.TIMEZONE, 'HH:mm:ss')
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Absensi susulan khusus petugas berwenang.
 * Timestamp tetap mencatat waktu input; Waktu_Hadir_Sebenarnya mencatat waktu jamaah hadir.
 * Hanya dapat dibuat bila jadwal resmi pada tanggal tersebut ditemukan.
 */
function getMakeupScheduleOptions(p) {
  p = p || {};
  const session = validateAnySessionToken_(p.token, isPiketEvent_(p));
  if(session.role==='petugas'&&session.scope!=='Desa Indihiang'&&session.scope!=='ALL')p.kelompok=session.scope;
  const ev = validateEvent_(p);
  // UPDATE: Terima nama field tanggal dari frontend lama maupun baru.
  const date = String(p.tanggal || p.tanggalHadir || p.tanggalKegiatan || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { schedules: [] };

  let region = ev.tingkat === 'Desa'
    ? 'Desa Indihiang'
    : String(p.kelompok || p.wilayah || '').trim(); // UPDATE: fallback wilayah untuk payload frontend lama.
  if (ev.tingkat === 'Kelompok' && !region) return { schedules: [], requiresGroup: true };

  if (session.role === 'petugas' && ev.tingkat === 'Kelompok' && session.scope !== region) {
    throw new Error('Jadwal yang dipilih berada di luar wilayah akses petugas.');
  }

  // UPDATE: Filter tetap wajib cocok tanggal, wilayah, tingkat, jenis, dan nama acara.
  // Tidak mengambil jadwal acara lain hanya untuk membuat daftar terlihat.
  const rows = readScheduleObjects_().filter(row =>
    normalizeDate_(row.Tanggal) === date &&
    String(row.Wilayah || '').trim() === region &&
    String(row.Tingkat_Kegiatan || '').trim() === ev.tingkat &&
    String(row.Jenis_Kegiatan || '').trim() === ev.jenis &&
    String(row.Nama_Acara || '').trim() === ev.nama &&
    String(row.Jadwal_ID || '').trim()
  ).sort((a,b) =>
    String(normalizeClockTime_(a.Waktu_Mulai) || '').localeCompare(String(normalizeClockTime_(b.Waktu_Mulai) || '')) ||
    String(a.Jadwal_ID).localeCompare(String(b.Jadwal_ID))
  );

  return {
    schedules: rows.map((row,index) => {
      const n = Number(row.Sesi_Ke || 0);
      const label = String(row.Tipe_Sesi || '').toLowerCase() === 'satu sesi'
        ? 'Satu Sesi'
        : (n > 0 ? 'Sesi ' + n : (rows.length > 1 ? 'Jadwal ' + (index+1) : 'Satu Sesi'));
      const start = normalizeClockTime_(row.Waktu_Mulai) || '';
      const end = normalizeClockTime_(row.Waktu_Selesai) || '';
      return {
        jadwalId: String(row.Jadwal_ID),
        label,
        tanggal: date,
        waktuMulai: start,
        waktuSelesai: end,
        display: label + ' • ' + (start || 'Waktu belum diatur') + (end ? '–' + end : '') + (row.Tempat ? ' • ' + row.Tempat : '')
      };
    })
  };
}

function getMakeupAttendanceStatuses(p) {
  p = p || {};
  const session = validateAnySessionToken_(p.token, isPiketEvent_(p));
  if(session.role==='petugas'&&session.scope!=='Desa Indihiang'&&session.scope!=='ALL')p.kelompok=session.scope;
  const ev = validateEvent_(p);
  const date = String(p.tanggal || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Pilih tanggal kegiatan untuk melihat status Absensi Susulan.');
  const type = p.tipePeserta === 'tamu' ? 'tamu' : 'jamaah';
  const people = type === 'tamu' ? getTamuListInternal_() : getJamaahListInternal_();
  const attendance = readObjects_(type === 'tamu' ? CONFIG.SHEET_ABSEN_TAMU : CONFIG.SHEET_ABSEN);
  const idHeader = type === 'tamu' ? 'ID_Tamu' : 'ID_Jamaah';
  const allSchedules = readScheduleObjects_().filter(row => normalizeDate_(row.Tanggal) === date &&
    String(row.Tingkat_Kegiatan || '').trim() === ev.tingkat && String(row.Jenis_Kegiatan || '').trim() === ev.jenis &&
    String(row.Nama_Acara || '').trim() === ev.nama);
  const statuses = {};
  people.forEach(person => {
    try {
      if (type === 'jamaah') authorizeAttendanceScope_(session, Object.assign({}, p, { kelompok:person.kelompok }), person);
      else if (session.role === 'petugas' && session.scope !== 'Desa Indihiang') return;
    } catch (_) { return; }
    const region = ev.tingkat === 'Desa' ? 'Desa Indihiang' : String(person.kelompok || p.kelompok || '').trim();
    const schedules = allSchedules.filter(row => String(row.Wilayah || '').trim() === region)
      .sort((a,b) => String(normalizeClockTime_(a.Waktu_Mulai) || '').localeCompare(String(normalizeClockTime_(b.Waktu_Mulai) || '')) || String(a.Jadwal_ID || '').localeCompare(String(b.Jadwal_ID || '')));
    statuses[String(person.id)] = schedules.map((schedule,index) => {
      const jadwalId = String(schedule.Jadwal_ID || '').trim();
      const explicitNo = Number(schedule.Sesi_Ke || 0);
      const label = String(schedule.Tipe_Sesi || '').toLowerCase() === 'satu sesi' ? 'Satu Sesi' : (explicitNo > 0 ? 'Sesi ' + explicitNo : (schedules.length > 1 ? 'Jadwal ' + (index+1) : 'Satu Sesi'));
      let found = attendance.filter(row => String(row[idHeader] || '').trim() === String(person.id) &&
        (jadwalId ? String(row.Jadwal_ID || '').trim() === jadwalId : (!String(row.Jadwal_ID || '').trim() && schedules.length === 1)));
      found.sort((a,b) => timestampValue_(b.Timestamp) - timestampValue_(a.Timestamp));
      const record = found[0] || null;
      let status = 'TK', tone = 'absent';
      if (record) {
        const raw = String(record.Status || '').trim().toLowerCase();
        if (raw === 'hadir') { const timing=String(record.Ketepatan_Waktu || '').trim(); status='Hadir'+(timing?' • '+timing:''); tone='present'; }
        else if (raw === 'izin') { status='Izin'; tone='permission'; }
        else if (raw === 'sakit') { status='Sakit'; tone='sick'; }
        else { status=String(record.Status || 'Tercatat'); tone='other'; }
      }
      return { sesi:explicitNo || index+1, label, jadwalId, status, tone };
    });
  });
  return { tanggal:date, acara:ev.nama, statuses };
}

function submitAttendanceMakeup(p) {
  p = p || {};
  const session = validateAnySessionToken_(p.token, isPiketEvent_(p));
  const type = p.tipePeserta === 'tamu' ? 'tamu' : 'jamaah';
  const person = type === 'tamu' ? findTamu_(p.id) : findJamaah_(p.id);
  if (!person) throw new Error('Data peserta tidak ditemukan.');
  if(!p.tanggal&&p.tanggalHadir)p.tanggal=p.tanggalHadir;
  if(session.role==='petugas'&&session.scope!=='Desa Indihiang'&&session.scope!=='ALL')p.kelompok=session.scope;
  else if(!p.kelompok&&type==='jamaah'&&String(p.namaAcara||'')!=='MUSLIMUN')p.kelompok=String(person.kelompok||'').trim();
  if(type==='jamaah'&&String(p.namaAcara||'')==='MUSLIMUN'&&!p.jadwalId){
    const preliminaryEvent={nama:'MUSLIMUN',tingkat:String(p.tingkatKegiatan||''),jenis:String(p.jenisKegiatan||'')};
    const parentSchedule=findMatchingAttendanceSchedule_(p,preliminaryEvent,person,new Date(normalizeDate_(p.tanggal)+'T12:00:00+07:00'));
    if(parentSchedule){p.jadwalId=String(parentSchedule.Jadwal_ID||'');p.kelompok=String(parentSchedule.Wilayah||'');}
  }
  const ev = validateEvent_(p);

  const date = String(p.tanggalHadir || p.tanggal || '').trim(); // UPDATE: dukung payload tanggal dari frontend lama.
  const clock = String(p.waktuHadir || '').trim();
  const reason = String(p.alasan || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Tanggal kehadiran sebenarnya wajib diisi dengan benar.');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(clock)) throw new Error('Waktu kehadiran sebenarnya wajib diisi dengan format HH:MM.');
  if (reason.length < 5) throw new Error('Alasan absensi susulan wajib diisi minimal 5 karakter.');
  if (reason.length > 500) throw new Error('Alasan absensi susulan maksimal 500 karakter.');

  if (type === 'jamaah') {
    // UPDATE: pemeriksaan wilayah dan kelayakan memakai tanggal kegiatan yang dipilih.
    const makeupPayload = Object.assign({}, p, { tanggal: date });
    authorizeAttendanceScope_(session, makeupPayload, person);
    validatePersonForEvent_(person, ev, makeupPayload);
  } else {
    if (session.role === 'petugas' && session.scope !== 'Desa Indihiang') {
      throw new Error('Akun kelompok tidak dapat mencatat absensi susulan tamu.');
    }
    if (ev.rule.gender && String(person.jenisKelamin || '').toUpperCase() !== ev.rule.gender) {
      throw new Error('Tamu tidak memenuhi syarat jenis kelamin acara.');
    }
  }

  const actual = new Date(date + 'T' + clock + ':00+07:00');
  const now = new Date();
  if (isNaN(actual.getTime()) || Utilities.formatDate(actual, CONFIG.TIMEZONE, 'yyyy-MM-dd') !== date) {
    throw new Error('Tanggal atau waktu kehadiran tidak valid.');
  }
  if (actual.getTime() > now.getTime()) throw new Error('Waktu hadir sebenarnya tidak boleh melebihi waktu sekarang.');

  const region = ev.tingkat === 'Desa'
    ? 'Desa Indihiang'
    : String((person && person.kelompok) || p.kelompok || p.wilayah || '').trim();
  const requestedScheduleId = String(p.jadwalId || p.Jadwal_ID || '').trim(); // UPDATE: dukung nama field ID jadwal lama.
  const matchingSchedules = readScheduleObjects_().filter(row =>
    normalizeDate_(row.Tanggal) === date &&
    String(row.Wilayah || '').trim() === region &&
    String(row.Tingkat_Kegiatan || '').trim() === ev.tingkat &&
    String(row.Jenis_Kegiatan || '').trim() === ev.jenis &&
    String(row.Nama_Acara || '').trim() === ev.nama &&
    String(row.Jadwal_ID || '').trim()
  );

  // UPDATE: Absensi susulan memilih jadwal berdasarkan Jadwal_ID bila dikirim.
  // Frontend versi ini mengirim nomor sesi (sesiKe), sehingga backend memetakannya
  // ke Jadwal_ID resmi milik peserta/wilayah yang bersangkutan.
  const requestedSessionNo = Number(p.sesiKe || p.sesi || 0);
  const orderedSchedules = matchingSchedules.slice().sort((a,b) =>
    String(normalizeClockTime_(a.Waktu_Mulai) || '').localeCompare(String(normalizeClockTime_(b.Waktu_Mulai) || '')) ||
    String(a.Jadwal_ID || '').localeCompare(String(b.Jadwal_ID || ''))
  );
  let schedule = null;
  if (requestedScheduleId) {
    schedule = matchingSchedules.find(row => String(row.Jadwal_ID || '').trim() === requestedScheduleId) || null;
  } else if (requestedSessionNo > 0) {
    schedule = orderedSchedules.find((row,index) =>
      (Number(row.Sesi_Ke || 0) || index + 1) === requestedSessionNo
    ) || null;
  } else if (orderedSchedules.length === 1) {
    schedule = orderedSchedules[0];
  }

  if (!requestedScheduleId && orderedSchedules.length > 1 && !requestedSessionNo) {
    throw new Error('Terdapat lebih dari satu jadwal/sesi resmi untuk acara ini. Pilih Sesi 1 atau Sesi 2 terlebih dahulu.');
  }
  if (!schedule) {
    if (!matchingSchedules.length) {
      throw new Error('Jadwal resmi tidak ditemukan untuk tanggal ' + date + ', wilayah ' + region + ', dan acara ' + ev.nama + '. Periksa tanggal serta data Jadwal Amrin Jami\'.');
    }
    throw new Error(requestedSessionNo > 0
      ? "Sesi " + requestedSessionNo + " tidak ditemukan pada jadwal resmi peserta untuk tanggal dan acara tersebut. Periksa kolom Sesi_Ke di Sheet Jadwal Amrin Jami\'."
      : 'Jadwal yang dipilih tidak cocok dengan tanggal, wilayah, atau acara peserta. Muat ulang pilihan jadwal.');
  }

  const makeupScheduleId = String(schedule.Jadwal_ID || '').trim(); // UPDATE: ID resmi dipakai pada penyimpanan absensi susulan.
  const start = normalizeClockTime_(schedule.Waktu_Mulai);
  if (!start) throw new Error('Waktu mulai pada jadwal resmi belum diatur. Absensi susulan tidak dapat diproses.');
  const startAt = new Date(date + 'T' + start + ':00+07:00');
  const openAt = new Date(startAt.getTime() - 60 * 60 * 1000);
  if (actual.getTime() < openAt.getTime()) {
    throw new Error('Waktu hadir sebenarnya lebih awal dari waktu pembukaan absensi (1 jam sebelum acara).');
  }
  const ketepatan = classifyAttendanceTiming_(clock, start);

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sheetName = type === 'tamu' ? CONFIG.SHEET_ABSEN_TAMU : CONFIG.SHEET_ABSEN;
    const sheet = getSheet_(sheetName);
    ensureAttendanceColumns_(sheet);
    const idHeader = type === 'tamu' ? 'ID_Tamu' : 'ID_Jamaah';
    const rows = readObjects_(sheetName);
    const duplicate = rows.find(row =>
      String(row[idHeader] || '').trim() === String(person.id) &&
      normalizeDate_(row.Tanggal) === date &&
      String(row.Nama_Acara || '').trim() === ev.nama &&
      (String(row.Jadwal_ID || '').trim() === makeupScheduleId || (!row.Jadwal_ID && !makeupScheduleId))
    );
    if (duplicate) throw new Error(person.nama + ' sudah tercatat pada sesi ini untuk tanggal tersebut. Absensi susulan tidak membuat catatan ganda.');

    if (ev.rule.max) {
      const all = readObjects_(CONFIG.SHEET_ABSEN).concat(readObjects_(CONFIG.SHEET_ABSEN_TAMU));
      const count = all.filter(row => normalizeDate_(row.Tanggal) === date && String(row.Nama_Acara || '').trim() === ev.nama && String(row.Status || '') === 'Hadir').length;
      if (count >= ev.rule.max) throw new Error('Kuota ' + ev.nama + ' pada tanggal tersebut sudah penuh.');
    }

    const obj = {
      Timestamp: now,
      Tanggal: date,
      ID_Jamaah: type === 'jamaah' ? person.id : '',
      ID_Tamu: type === 'tamu' ? person.id : '',
      Nama_Lengkap: person.nama,
      Kelompok: person.kelompok || '',
      Dapukan: person.dapukan || '',
      Status: 'Hadir',
      Keterangan: 'Absensi Susulan',
      Petugas: session.displayName || session.username || session.role,
      Jenjang_Pengajian: person.jenjang || '',
      Jenis_Kelamin: person.jenisKelamin || '',
      Asal_Desa: person.asalDesa || '',
      Tingkat_Kegiatan: ev.tingkat,
      Jenis_Kegiatan: ev.jenis,
      Nama_Acara: ev.nama,
      Jadwal_ID: makeupScheduleId,
      Ketepatan_Waktu: ketepatan,
      Waktu_Hadir_Sebenarnya: actual,
      Jenis_Input: 'Absensi Susulan',
      Alasan_Absensi_Susulan: reason
    };
    appendObject_(sheet, obj);
    SpreadsheetApp.flush();
    return {
      success: true,
      nama: person.nama,
      id: person.id,
      acara: ev.nama,
      tanggal: date,
      waktuHadir: clock,
      waktuInput: Utilities.formatDate(now, CONFIG.TIMEZONE, 'yyyy-MM-dd HH:mm:ss'),
      ketepatanWaktu: ketepatan,
      jenisInput: 'Absensi Susulan'
    };
  } finally {
    lock.releaseLock();
  }
}

function ensureOfficerColumn_(sheet) {
  const headers = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getDisplayValues()[0].map(x => String(x).trim());
  if (!headers.includes('Petugas')) sheet.getRange(1, sheet.getLastColumn() + 1).setValue('Petugas');
}

function recordAttendance_(person, type, status, detail, p) {
p=p||{};
if (CONFIG.ENABLE_GEOFENCE) validateLocation_(p.lat, p.lng);
const session = validateAnySessionToken_(p && p.token, isPiketEvent_(p));
// UPDATE: untuk petugas kelompok, konteks wilayah dipastikan agar snapshot jadwal dan relasi orang tua tepat.
const attendanceContext=Object.assign({},p);
if(session.role==='petugas'&&session.scope!=='Desa Indihiang'&&session.scope!=='ALL')attendanceContext.kelompok=session.scope;
else if(!attendanceContext.kelompok&&type==='jamaah'&&String(p.namaAcara||'')!=='MUSLIMUN')attendanceContext.kelompok=String(person.kelompok||'').trim();
// UPDATE: MUSLIMUN menentukan jadwal berdasarkan kelompok anak yang terkait bila orang tua berasal dari kelompok lain.
if(type==='jamaah'&&String(p.namaAcara||'')==='MUSLIMUN'&&!attendanceContext.jadwalId){
  const preliminaryEvent={nama:'MUSLIMUN',tingkat:String(p.tingkatKegiatan||''),jenis:String(p.jenisKegiatan||'')};
  const parentSchedule=findMatchingAttendanceSchedule_(attendanceContext,preliminaryEvent,person,new Date());
  if(parentSchedule){attendanceContext.jadwalId=String(parentSchedule.Jadwal_ID||'');attendanceContext.kelompok=String(parentSchedule.Wilayah||'');}
}
const ev = validateEvent_(attendanceContext);

if (type === 'jamaah') {
authorizeAttendanceScope_(session, attendanceContext, person);
validatePersonForEvent_(person, ev, attendanceContext);
} else if (ev.rule.gender && String(person.jenisKelamin || '').toUpperCase() !== ev.rule.gender) {
throw new Error('Tamu tidak memenuhi syarat jenis kelamin acara.');
}

const lock = LockService.getScriptLock();
lock.waitLock(30000);
try {
const now = new Date();
const today = Utilities.formatDate(now, CONFIG.TIMEZONE, 'yyyy-MM-dd');
const ketepatanWaktu = validateAttendanceTime_(attendanceContext, ev, person, now);
const matchedSchedule = findMatchingAttendanceSchedule_(attendanceContext, ev, person, now);
const matchedScheduleId = String(matchedSchedule && matchedSchedule.Jadwal_ID || '').trim();
const sheet = getSheet_(type === 'tamu' ? CONFIG.SHEET_ABSEN_TAMU : CONFIG.SHEET_ABSEN);
ensureAttendanceColumns_(sheet);
const data = readObjects_(type === 'tamu' ? CONFIG.SHEET_ABSEN_TAMU : CONFIG.SHEET_ABSEN);
const id = person.id;

const duplicate = data.find(
x => String(x[type === 'tamu' ? 'ID_Tamu' : 'ID_Jamaah']) === id &&
normalizeDate_(x.Tanggal) === today &&
String(x.Nama_Acara || '') === ev.nama && (String(x.Jadwal_ID || '').trim() === matchedScheduleId || (!x.Jadwal_ID && !matchedScheduleId))
);
if (duplicate) {
throw new Error(person.nama + ' sudah tercatat hadir pada acara ini hari ini.');
}

if (ev.rule.max) {
const allToday = readObjects_(CONFIG.SHEET_ABSEN).concat(readObjects_(CONFIG.SHEET_ABSEN_TAMU));
const count = allToday.filter(
x => normalizeDate_(x.Tanggal) === today &&
String(x.Nama_Acara) === ev.nama &&
String(x.Status) === 'Hadir'
).length;
if (count >= ev.rule.max) {
throw new Error('Kuota ' + ev.nama + ' sudah penuh, maksimal ' + ev.rule.max + ' orang per hari.');
}
}

const obj = {
Timestamp: now,
Tanggal: today,
ID_Jamaah: type === 'jamaah' ? id : '',
ID_Tamu: type === 'tamu' ? id : '',
Nama_Lengkap: person.nama,
Kelompok: person.kelompok || '',
Dapukan: person.dapukan || '',
Status: status,
Keterangan: detail,
Petugas: session.displayName || session.username || session.role,
Jenjang_Pengajian: person.jenjang || '',
Jenis_Kelamin: person.jenisKelamin || '',
Asal_Desa: person.asalDesa || '',
Tingkat_Kegiatan: ev.tingkat,
Jenis_Kegiatan: ev.jenis,
Nama_Acara: ev.nama,
Jadwal_ID: matchedScheduleId,
Ketepatan_Waktu: ketepatanWaktu,
Waktu_Hadir_Sebenarnya: now,
Jenis_Input: 'Normal',
Alasan_Absensi_Susulan: ''
};

const requiredHeaders = type === 'tamu'
? ['Timestamp', 'Tanggal', 'ID_Tamu', 'Nama_Lengkap', 'Status', 'Keterangan', 'Nama_Acara']
: ['Timestamp', 'Tanggal', 'ID_Jamaah', 'Nama_Lengkap', 'Status', 'Keterangan', 'Nama_Acara'];
const headerMap = headerMap_(sheet);
const missingHeaders = requiredHeaders.filter(h => headerMap[h] === undefined);
if (missingHeaders.length) {
throw new Error('Absensi tidak dapat disimpan. Kolom wajib tidak ditemukan di sheet ' + sheet.getName() + ': ' + missingHeaders.join(', ') + '.');
}
appendObject_(sheet, obj);
SpreadsheetApp.flush();
const writtenRow = sheet.getLastRow();
const written = sheet.getRange(writtenRow, 1, 1, sheet.getLastColumn()).getDisplayValues()[0];
const writtenMap = headerMap_(sheet);
if (String(written[writtenMap[type === 'tamu' ? 'ID_Tamu' : 'ID_Jamaah']] || '').trim() !== id ||
String(written[writtenMap.Nama_Acara] || '').trim() !== ev.nama) {
throw new Error('Penyimpanan absensi gagal diverifikasi pada sheet ' + sheet.getName() + '.');
}
return {
success: true,
message: 'Berhasil dicatat sebagai ' + status + '.',
id,
nama: person.nama,
kelompok: person.kelompok || person.asalDesa || '',
jenjang: person.jenjang || '',
status,
waktu: Utilities.formatDate(now, CONFIG.TIMEZONE, 'HH:mm:ss'),
acara: ev.nama,
ketepatanWaktu
};
} finally {
lock.releaseLock();
}
}