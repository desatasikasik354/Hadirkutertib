function getSdcFormOptions() { return { events: getEventOptions() }; }

/** Daftar jadwal resmi untuk form SDC. Pengguna wajib memilih Jadwal_ID yang tepat. */
function getSdcScheduleOptions(p) {
  p = p || {};
  const date = String(p.tanggal || '').trim();
  const personId = String(p.idJamaah || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { schedules: [] };
  const person = getJamaahListInternal_().find(x => x.id === personId);
  if (!person) return { schedules: [] };
  const ev = validateEvent_(p);
  const region = ev.tingkat === 'Desa' ? 'Desa Indihiang' : String(person.kelompok || '').trim();
  if (!region) return { schedules: [] };
  const schedules = readScheduleObjects_().filter(row =>
    normalizeDate_(row.Tanggal) === date &&
    String(row.Wilayah || '').trim() === region &&
    String(row.Tingkat_Kegiatan || '').trim() === ev.tingkat &&
    String(row.Jenis_Kegiatan || '').trim() === ev.jenis &&
    String(row.Nama_Acara || '').trim() === ev.nama &&
    String(row.Jadwal_ID || '').trim()
  ).sort((a,b) => String(normalizeClockTime_(a.Waktu_Mulai) || '').localeCompare(String(normalizeClockTime_(b.Waktu_Mulai) || '')) || String(a.Jadwal_ID).localeCompare(String(b.Jadwal_ID)));
  return { schedules: schedules.map((row, index) => {
    const explicitNo = Number(row.Sesi_Ke || 0);
    const label = String(row.Tipe_Sesi || '').toLowerCase() === 'satu sesi'
      ? 'Satu Sesi'
      : (explicitNo > 0 ? 'Sesi ' + explicitNo : (schedules.length > 1 ? 'Jadwal ' + (index + 1) : 'Satu Sesi'));
    const start = normalizeClockTime_(row.Waktu_Mulai) || '';
    const end = normalizeClockTime_(row.Waktu_Selesai) || '';
    return { jadwalId:String(row.Jadwal_ID), tanggal:normalizeDate_(row.Tanggal), label,
      waktuMulai:start, waktuSelesai:end, tempat:String(row.Tempat || ''),
      display:label + ' • ' + (start || 'Waktu belum diatur') + (end ? '–' + end : '') + (row.Tempat ? ' • ' + row.Tempat : '') };
  }) };
}

/** Pencarian publik dibatasi minimal 3 karakter dan hasil maksimum 25; tidak membocorkan seluruh master jamaah. */
function searchSdcJamaah(p) {
  const q = String(p && p.query || '').trim().toLowerCase();
  if (q.length < 3) return [];
  return getJamaahListInternal_().filter(x => x.nama.toLowerCase().includes(q) || x.id.toLowerCase().includes(q))
    .slice(0,25).map(x => ({ id:x.id, nama:x.nama, kelompok:x.kelompok }));
}

function sdcRequestSheet_() {
  const sh = getSheet_('SDC_Pengajuan');
  const required = BASE_HEADERS.SDC_Pengajuan;
  ensureHeaders_(sh, required);
  return sh;
}

function submitSdcRequest(p) {
  p = p || {};
  const id = String(p.idJamaah || '').trim();
  const tanggal = String(p.tanggal || '').trim();
  const alasan = String(p.alasan || '').trim();
  const jenisPengaju = String(p.jenisPengaju || '').trim();
  let namaPengaju = String(p.namaPengaju || '').trim();
  const idPengaju = String(p.idPengaju || '').trim();
  const hubungan = String(p.hubunganPengaju || '').trim();
  if (!id || !tanggal || !alasan) throw new Error('Nama jamaah, tanggal, dan alasan wajib diisi.');
  if (alasan.length < 5 || alasan.length > 500) throw new Error('Alasan harus 5–500 karakter.');
  if (!['Peserta','Keluarga','Petugas'].includes(jenisPengaju)) throw new Error('Jenis pengaju tidak valid.');
  if (!namaPengaju || namaPengaju.length > 100) throw new Error('Nama pengaju wajib diisi (maksimal 100 karakter).');
  if (jenisPengaju === 'Keluarga' && !hubungan) throw new Error('Hubungan keluarga dengan peserta wajib diisi.');
  if (jenisPengaju === 'Keluarga' && !idPengaju) throw new Error('Pilih nama pemohon keluarga dari hasil pencarian.');
  if (jenisPengaju !== 'Keluarga' && hubungan) throw new Error('Hubungan pengaju tidak sesuai.');
  const date = new Date(tanggal + 'T00:00:00+07:00');
  if (isNaN(date.getTime()) || Utilities.formatDate(date, CONFIG.TIMEZONE, 'yyyy-MM-dd') !== tanggal) throw new Error('Tanggal pengajian tidak valid.');
  const today = Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd');
  if (tanggal > today) throw new Error('Tanggal pengajian tidak boleh di masa depan.');
  const jamaahMaster = getJamaahListInternal_();
  const person = jamaahMaster.find(x => x.id === id);
  if (!person) throw new Error('Jamaah tidak ditemukan pada data Jamaah Tetap. Muat ulang form.');
  if (jenisPengaju === 'Peserta') { namaPengaju = person.nama; }
  if (jenisPengaju === 'Keluarga') {
    const family = jamaahMaster.find(x => x.id === idPengaju);
    if (!family) throw new Error('Nama pemohon keluarga tidak ditemukan pada master Jamaah Tetap.');
    const validRelation = readObjects_(CONFIG.SHEET_WALI).some(rel =>
      String(rel.ID_Orang_Tua || '').trim() === idPengaju &&
      String(rel.ID_Anak || '').trim() === id &&
      String(rel.Aktif).toLowerCase() !== 'false'
    );
    if (!validRelation) throw new Error('Relasi pemohon keluarga dengan peserta belum terdaftar/aktif pada data Relasi Orang Tua. Hubungi administrator untuk memperbarui relasi.');
    namaPengaju = family.nama;
  }
  const ev = validateEvent_(p);
  const selectedScheduleId = String(p.jadwalId || '').trim();
  if (!selectedScheduleId) throw new Error("Pilih jadwal Amrin Jami' yang akan diajukan melalui SDC.");
  const expectedRegion = ev.tingkat === 'Desa' ? 'Desa Indihiang' : String(person.kelompok || '').trim();
  const sdcSchedule = readScheduleObjects_().find(row =>
    String(row.Jadwal_ID || '').trim() === selectedScheduleId &&
    normalizeDate_(row.Tanggal) === tanggal &&
    String(row.Wilayah || '').trim() === expectedRegion &&
    String(row.Tingkat_Kegiatan || '').trim() === ev.tingkat &&
    String(row.Jenis_Kegiatan || '').trim() === ev.jenis &&
    String(row.Nama_Acara || '').trim() === ev.nama
  );
  if (!sdcSchedule) throw new Error('Jadwal yang dipilih tidak cocok dengan tanggal, wilayah, atau acara jamaah. Muat ulang pilihan jadwal.');
  // UPDATE: validasi kelayakan memakai tanggal dan Jadwal_ID yang sama dengan pilihan form SDC.
  validatePersonForEvent_(person, ev, {
    tanggal: tanggal,
    jadwalId: selectedScheduleId,
    kelompok: expectedRegion,
    sesiKe: Number(sdcSchedule.Sesi_Ke || 1)
  });
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const sh = sdcRequestSheet_();
    const rows = readObjects_('SDC_Pengajuan');
    const duplicateRequest = rows.find(x => String(x.ID_Jamaah) === id && String(x.Jadwal_ID || '').trim() === selectedScheduleId && ['Menunggu Konfirmasi','Disetujui'].includes(String(x.Status_Verifikasi)));
    if (duplicateRequest) throw new Error('Pengajuan SDC untuk jamaah dan jadwal ini sudah ada (' + duplicateRequest.Status_Verifikasi + ').');
    const attendance = readObjects_(CONFIG.SHEET_ABSEN);
    const alreadyInSchedule = attendance.find(x => String(x.ID_Jamaah) === id && String(x.Jadwal_ID || '').trim() === selectedScheduleId);
    if (alreadyInSchedule) throw new Error('Jamaah sudah tercatat pada jadwal ini. Pengajuan SDC tidak dapat dibuat.');
    const requestId = 'SDC-' + Utilities.getUuid().replace(/-/g,'').slice(0,16).toUpperCase();
    appendObject_(sh, { Request_ID:requestId, Timestamp_Pengajuan:new Date(), Tanggal:tanggal, ID_Jamaah:id, Nama_Lengkap:person.nama, Kelompok:person.kelompok, Jenjang_Pengajian:person.jenjang, Tingkat_Kegiatan:ev.tingkat, Jenis_Kegiatan:ev.jenis, Nama_Acara:ev.nama, Alasan:alasan, Jenis_Pengaju:jenisPengaju, Nama_Pengaju:namaPengaju, ID_Pengaju:idPengaju, Hubungan_Pengaju:hubungan, Keterangan:String(p.keterangan || '').trim().slice(0,500), Status_Verifikasi:'Menunggu Konfirmasi', Diajukan_Oleh:jenisPengaju, Jadwal_ID:selectedScheduleId });
    return { success:true, requestId, message:'Pengajuan diterima dan menunggu konfirmasi pembimbing/petugas.' };
  } finally { lock.releaseLock(); }
}

function requireSdcApprover_(token) {
  const session = validateSessionToken_(token);
  if (session.role === 'admin') return session;
  const account = staffAccounts_().find(a => String(a.username || '').toLowerCase() === String(session.username || '').toLowerCase() && a.active !== false);
  if (!account || account.sdcApprove !== true) throw new Error('Akun ini belum diberi wewenang verifikasi SDC oleh Administrator.');
  return session;
}

function listSdcRequests(p) {
  requireSdcApprover_(p && p.token);
  const scheduleById = new Map(readScheduleObjects_().filter(row => String(row.Jadwal_ID || '').trim()).map(row => [String(row.Jadwal_ID).trim(), row]));
  return readObjects_('SDC_Pengajuan').filter(x => String(x.Status_Verifikasi) === 'Menunggu Konfirmasi').map(x => {
    const schedule = scheduleById.get(String(x.Jadwal_ID || '').trim()) || null;
    const sessionNo = Number(schedule && schedule.Sesi_Ke || 0);
    const scheduleLabel = schedule ? (String(schedule.Tipe_Sesi || '') === 'Satu Sesi' ? 'Satu Sesi' : (sessionNo > 0 ? 'Sesi ' + sessionNo : 'Jadwal terpilih')) : 'Jadwal tidak ditemukan';
    return { requestId:x.Request_ID, tanggal:x.Tanggal, idJamaah:x.ID_Jamaah, nama:x.Nama_Lengkap, kelompok:x.Kelompok, jenjang:x.Jenjang_Pengajian, tingkatKegiatan:x.Tingkat_Kegiatan, jenisKegiatan:x.Jenis_Kegiatan, namaAcara:x.Nama_Acara, alasan:x.Alasan, jenisPengaju:x.Jenis_Pengaju, namaPengaju:x.Nama_Pengaju, hubunganPengaju:x.Hubungan_Pengaju, keterangan:x.Keterangan, jadwalId:String(x.Jadwal_ID || ''), jadwalLabel, waktuMulai:schedule ? normalizeClockTime_(schedule.Waktu_Mulai) : '', waktuSelesai:schedule ? normalizeClockTime_(schedule.Waktu_Selesai) : '', tempat:schedule ? String(schedule.Tempat || '') : '' };
  });
}

function reviewSdcRequest(p) {
  p = p || {};
  const session = requireSdcApprover_(p.token);
  const requestId = String(p.requestId || '').trim();
  const decision = String(p.decision || '').trim();
  const note = String(p.note || '').trim().slice(0,500);
  if (!requestId || !['Disetujui','Ditolak'].includes(decision)) throw new Error('Permintaan verifikasi tidak valid.');
  if (decision === 'Ditolak' && !note) throw new Error('Catatan alasan penolakan wajib diisi agar pemohon mengetahui penyebabnya.');
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const sh = sdcRequestSheet_();
    const rows = readObjects_('SDC_Pengajuan');
    const request = rows.find(x => String(x.Request_ID) === requestId);
    if (!request) throw new Error('Pengajuan SDC tidak ditemukan.');
    if (String(request.Status_Verifikasi) !== 'Menunggu Konfirmasi') throw new Error('Pengajuan ini sudah diproses sebelumnya. Muat ulang daftar.');
    const now = new Date();
    const headers = headerMap_(sh);
    const rowIndex = rows.findIndex(x => String(x.Request_ID) === requestId) + 2;
    if (decision === 'Disetujui') {
      const person = getJamaahListInternal_().find(x => x.id === String(request.ID_Jamaah));
      if (!person) throw new Error('Data jamaah tidak ditemukan. Pengajuan tidak dapat disahkan.');
      const event = validateEvent_({ tingkatKegiatan:request.Tingkat_Kegiatan, jenisKegiatan:request.Jenis_Kegiatan, namaAcara:request.Nama_Acara });
      const selectedScheduleId = String(request.Jadwal_ID || '').trim();
      if (!selectedScheduleId) throw new Error('Pengajuan SDC lama tidak memiliki Jadwal_ID. Perlu pemeriksaan manual sebelum disahkan.');
      const expectedRegion = event.tingkat === 'Desa' ? 'Desa Indihiang' : String(person.kelompok || '').trim();
      const sdcSchedule = readScheduleObjects_().find(row => String(row.Jadwal_ID || '').trim() === selectedScheduleId &&
        normalizeDate_(row.Tanggal) === normalizeDate_(request.Tanggal) && String(row.Wilayah || '').trim() === expectedRegion &&
        String(row.Tingkat_Kegiatan || '').trim() === event.tingkat && String(row.Jenis_Kegiatan || '').trim() === event.jenis &&
        String(row.Nama_Acara || '').trim() === event.nama);
      if (!sdcSchedule) throw new Error('Jadwal yang tersimpan pada pengajuan SDC tidak ditemukan atau tidak lagi cocok. Pengajuan tidak dapat disahkan.');
      // UPDATE: validasi persetujuan memakai tanggal dan Jadwal_ID dari record pengajuan.
      validatePersonForEvent_(person, event, {
        tanggal: normalizeDate_(request.Tanggal),
        jadwalId: selectedScheduleId,
        kelompok: expectedRegion,
        sesiKe: Number(sdcSchedule.Sesi_Ke || 1)
      });
      const attendance = getSheet_(CONFIG.SHEET_ABSEN); ensureAttendanceColumns_(attendance);
      const existing = readObjects_(CONFIG.SHEET_ABSEN).find(x => String(x.ID_Jamaah) === person.id && String(x.Jadwal_ID || '').trim() === selectedScheduleId);
      if (existing) throw new Error('Jamaah sudah tercatat pada jadwal ini. Pengajuan SDC tidak dapat disahkan agar tidak terjadi hitung ganda.');
      appendObject_(attendance, { Timestamp:now, Tanggal:normalizeDate_(request.Tanggal), ID_Jamaah:person.id, Nama_Lengkap:person.nama, Kelompok:person.kelompok, Dapukan:person.dapukan, Status:'Hadir', Keterangan:'Hadir via SDC. Alasan: ' + String(request.Alasan), Petugas:session.displayName || session.username || 'Administrator', Jenjang_Pengajian:person.jenjang, Jenis_Kelamin:person.jenisKelamin, Tingkat_Kegiatan:event.tingkat, Jenis_Kegiatan:event.jenis, Nama_Acara:event.nama, Jadwal_ID:selectedScheduleId, Ketepatan_Waktu:'Via SDC', Waktu_Hadir_Sebenarnya:'', Jenis_Input:'SDC', Alasan_Absensi_Susulan:String(request.Alasan), Metode_Kehadiran:'Hadir via SDC', Alasan_SDC:String(request.Alasan), SDC_Request_ID:requestId, Diverifikasi_Oleh:session.displayName || session.username || 'Administrator', Waktu_Verifikasi:now });
    }
    sh.getRange(rowIndex, headers.Status_Verifikasi + 1).setValue(decision);
    sh.getRange(rowIndex, headers.Timestamp_Verifikasi + 1).setValue(now);
    sh.getRange(rowIndex, headers.Diverifikasi_Oleh + 1).setValue(session.displayName || session.username || 'Administrator');
    sh.getRange(rowIndex, headers.Catatan_Verifikasi + 1).setValue(note);
    SpreadsheetApp.flush();
    return { success:true, message:decision === 'Disetujui' ? 'Pengajuan disetujui dan dicatat sebagai Hadir via SDC.' : 'Pengajuan ditolak.', decision };
  } finally { lock.releaseLock(); }
}

function getSdcRequestStatus(p) {
  const requestId = String((p && p.requestId) || '').trim().toUpperCase();
  if (!/^SDC-[A-F0-9]{16}$/.test(requestId)) throw new Error('Kode pelacakan tidak valid.');
  const row = readObjects_('SDC_Pengajuan').find(x => String(x.Request_ID || '').toUpperCase() === requestId);
  if (!row) throw new Error('Pengajuan tidak ditemukan. Periksa kembali kode pelacakan.');
  const requestScheduleId = String(row.Jadwal_ID || '').trim();
  const schedule = requestScheduleId ? readScheduleObjects_().find(item => String(item.Jadwal_ID || '').trim() === requestScheduleId) : null;
  const sessionNo = Number(schedule && schedule.Sesi_Ke || 0);
  return {
    requestId: requestId,
    nama: String(row.Nama_Lengkap || ''),
    tanggal: normalizeDate_(row.Tanggal),
    acara: String(row.Nama_Acara || ''),
    jadwal: schedule ? (String(schedule.Tipe_Sesi || '') === 'Satu Sesi' ? 'Satu Sesi' : (sessionNo > 0 ? 'Sesi ' + sessionNo : 'Jadwal terpilih')) : 'Jadwal tidak ditemukan',
    waktuMulai: schedule ? normalizeClockTime_(schedule.Waktu_Mulai) : '',
    status: String(row.Status_Verifikasi || 'Menunggu Konfirmasi'),
    catatan: String(row.Catatan_Verifikasi || ''),
    waktuVerifikasi: row.Timestamp_Verifikasi ? String(row.Timestamp_Verifikasi) : ''
  };
}