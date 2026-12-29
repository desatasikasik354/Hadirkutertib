function submitPermission(p) {
const accessType = String(p && p.accessType || 'menu') === 'link' ? 'link' : 'menu';
const statusAkses = getPermissionAccessStatus(accessType);
// UPDATE: Mode Petugas menerima sesi Admin/Petugas yang diverifikasi server.
// Mode Mandiri tetap menggunakan permissionToken seperti sebelumnya.
if (accessType === 'menu' && String(p && p.token || '').trim()) { // UPDATE: validasi sesi petugas tetap menjadi jalur otorisasi petugas.
  const staffSession = validateAnySessionToken_(p.token, false);
  if (!['admin','petugas'].includes(String(staffSession.role || '').toLowerCase())) throw new Error('Perizinan Petugas memerlukan sesi Admin/Petugas yang valid.');
} else if (statusAkses.locked) {
  validatePermissionSession_(p && p.permissionToken, accessType);
}
const j = findJamaah_(p && p.id);
if (!j) throw new Error('Jamaah tidak ditemukan.');
const status = String(p.status || '');
if (!['Izin', 'Sakit'].includes(status)) throw new Error('Status hanya boleh Izin atau Sakit.');
const reason = String(p.keterangan || '').trim();
if (!reason || reason.length > 500) throw new Error('Keterangan wajib diisi, maksimal 500 karakter.');
const donation = String(p.shodaqoh || '').trim();
const method = String(p.caraPenyetoran || '').trim();
if (donation && !['Titip ke Ulil Amri kelompok', 'Transfer ke rekening KU DESA'].includes(method)) {
throw new Error('Pilih cara penyetoran Shodaqoh yang valid.');
}
if (!donation && method) throw new Error('Cara penyetoran hanya diisi jika Shodaqoh diisi.');
return savePermission_(j, status, reason, donation, method, p);
}

function savePermission_(j, status, reason, donation, method, extra) {
const lock = LockService.getScriptLock();
lock.waitLock(30000);
try {
const sh = getSheet_(CONFIG.SHEET_ABSEN);
const today = Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd');
const rows = readObjects_(CONFIG.SHEET_ABSEN);
const namaAcara = (extra && extra.namaAcara) ? extra.namaAcara : 'Perizinan Mandiri';
const tingkatKegiatan = (extra && extra.tingkatKegiatan) ? extra.tingkatKegiatan : '-';
const jenisKegiatan = (extra && extra.jenisKegiatan) ? extra.jenisKegiatan : 'Perizinan';
// UPDATE: Kaitkan pengajuan dengan Jadwal_ID yang dipilih; payload lama tetap didukung.
const selectedScheduleId = String(extra && extra.jadwalId || '').trim();
let selectedSchedule = null;
let permissionDate = today;
if (selectedScheduleId) {
  selectedSchedule = readScheduleObjects_().find(row => String(row.Jadwal_ID || '').trim() === selectedScheduleId) || null;
  if (!selectedSchedule) throw new Error('Jadwal resmi yang dipilih tidak ditemukan. Muat ulang pilihan jadwal.');
  const expectedRegion = tingkatKegiatan === 'Desa' ? 'Desa Indihiang' : String(j.kelompok || '').trim();
  if (String(selectedSchedule.Wilayah || '').trim() !== expectedRegion ||
      String(selectedSchedule.Tingkat_Kegiatan || '').trim() !== tingkatKegiatan ||
      String(selectedSchedule.Jenis_Kegiatan || '').trim() !== jenisKegiatan ||
      String(selectedSchedule.Nama_Acara || '').trim() !== namaAcara) {
    throw new Error('Jadwal yang dipilih tidak cocok dengan jamaah, wilayah, atau acara.');
  }
  permissionDate = normalizeDate_(selectedSchedule.Tanggal) || today;
  const staffMode = !!String(extra && extra.token || '').trim(); // UPDATE: hanya petugas boleh mengoreksi TK lampau.
  if (permissionDate !== today && (!staffMode || permissionDate > today)) throw new Error('Perizinan Mandiri hanya berlaku untuk jadwal hari ini. Jadwal lampau hanya dapat dikoreksi oleh Petugas.');
  if (permissionDate < today) {
    try { validatePersonForEvent_(j, validateEvent_({tingkatKegiatan,jenisKegiatan,namaAcara}), {tanggal:permissionDate}); }
    catch (err) { throw new Error('Jamaah tidak memenuhi ketentuan acara pada tanggal tersebut: ' + err.message); }
  }
  // UPDATE: Dua sesi dalam satu rangkaian adalah satu kewajiban izin/sakit.
  const seriesId = String(selectedSchedule.ID_Rangkaian || '').trim();
  const siblingIds = readScheduleObjects_().filter(row => {
    if (seriesId) return String(row.ID_Rangkaian || '').trim() === seriesId && normalizeDate_(row.Tanggal) === permissionDate; // UPDATE: satu kewajiban hanya dalam tanggal yang sama.
    return normalizeDate_(row.Tanggal) === permissionDate && String(row.Wilayah||'').trim() === String(selectedSchedule.Wilayah||'').trim() && String(row.Tingkat_Kegiatan||'').trim() === tingkatKegiatan && String(row.Jenis_Kegiatan||'').trim() === jenisKegiatan && String(row.Nama_Acara||'').trim() === namaAcara;
  }).map(row => String(row.Jadwal_ID || '').trim()).filter(Boolean);
  const duplicateSeries = rows.some(x => String(x.ID_Jamaah || '').trim() === j.id && siblingIds.includes(String(x.Jadwal_ID || '').trim()));
  if (duplicateSeries) throw new Error('Izin/Sakit untuk kewajiban acara ini sudah tercatat pada salah satu sesi. Sistem hanya menerima satu catatan untuk dua sesi.');
}
const alreadyRecorded = !selectedScheduleId && rows.some(x => String(x.ID_Jamaah || '') === j.id && String(x.Nama_Acara || '') === namaAcara && normalizeDate_(x.Tanggal) === today);
if (alreadyRecorded) throw new Error('Perizinan jamaah untuk acara/jadwal ini sudah tercatat.');

ensureAttendanceColumns_(sh); // UPDATE: tambah kolom sistem secara aditif bila belum tersedia.
appendObject_(sh, {
Timestamp: new Date(),
Tanggal: permissionDate,
ID_Jamaah: j.id,
Nama_Lengkap: j.nama,
Kelompok: j.kelompok,
Dapukan: j.dapukan || '',
Status: status,
Keterangan: reason,
Jenjang_Pengajian: j.jenjang,
Jenis_Kelamin: j.jenisKelamin,
Tingkat_Kegiatan: tingkatKegiatan,
Jenis_Kegiatan: jenisKegiatan,
Nama_Acara: namaAcara,
Jadwal_ID: selectedScheduleId, // UPDATE: hubungan izin dengan sesi resmi yang dipilih.
Shodaqoh: donation,
Cara_Penyetoran: method
});

return { success: true, message: 'Perizinan ' + status + ' berhasil dicatat.', id: j.id, nama: j.nama };
} finally {
lock.releaseLock();
}
}

function menuAturPinIzin() {
const ui = SpreadsheetApp.getUi();
const r = ui.prompt('Atur PIN Izin', 'Masukkan PIN izin baru (minimal 4 karakter):', ui.ButtonSet.OK_CANCEL);
if (r.getSelectedButton() !== ui.Button.OK) return;
const pin = String(r.getResponseText() || '').trim();
if (pin.length < 4 || pin.length > 64) {
ui.alert('PIN izin harus 4–64 karakter.');
return;
}
const props = PropertiesService.getScriptProperties();
const salt = Utilities.getUuid();
props.setProperty('IZIN_PIN_SALT', salt);
props.setProperty('IZIN_PIN_HASH', staffPinHash_(pin, salt));
props.deleteProperty(CONFIG.IZIN_PIN_PROPERTY);
setPermissionLock_(true);
ui.alert('PIN izin berhasil disimpan dalam bentuk hash. Akses menu dan link perizinan otomatis DIKUNCI.');
}

// Menu internal dan tautan ?page=izin menggunakan satu status kunci server.
// Dengan demikian tidak ada jalur alternatif yang dapat melewati kunci melalui RPC.
function getPermissionAccessStatus(accessType) {
const props = PropertiesService.getScriptProperties();
const raw = props.getProperty(CONFIG.IZIN_LOCKED_PROPERTY);
const locked = raw !== 'false'; // fail-closed: selain nilai eksplisit false, akses dianggap terkunci
const hasPin = Boolean(String(props.getProperty('IZIN_PIN_HASH') || '').trim() || String(props.getProperty(CONFIG.IZIN_PIN_PROPERTY) || '').trim());
return { locked, hasPin, accessType: accessType === 'link' ? 'link' : 'menu' };
}

// UPDATE: Jadwal resmi untuk Perizinan Mandiri/Petugas diambil dari jadwal yang tersimpan.
function getPermissionScheduleOptions(p) {
  p = p || {};
  const id = String(p.id || '').trim();
  const person = findJamaah_(id);
  if (!person) throw new Error('Jamaah tidak ditemukan atau sudah tidak aktif.');
  const source = String(p.source || 'mandiri') === 'petugas' ? 'petugas' : 'mandiri';
  let staffSession = null;
  if (source === 'petugas') staffSession = validateAnySessionToken_(p.token, false); // UPDATE: mode petugas diverifikasi di server.
  const level = String(p.tingkatKegiatan || '').trim();
  const kind = String(p.jenisKegiatan || '').trim();
  const name = String(p.namaAcara || '').trim();
  const event = validateEvent_({tingkatKegiatan: level, jenisKegiatan: kind, namaAcara: name});
  const region = level === 'Desa' ? 'Desa Indihiang' : String(person.kelompok || '').trim();
  if (level === 'Kelompok' && !region) throw new Error('Kelompok jamaah belum terisi.');
  const today = Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd');
  const attendance = readObjects_(CONFIG.SHEET_ABSEN);
  const matchingSchedules = readScheduleObjects_().filter(row =>
    String(row.Wilayah || '').trim() === region &&
    String(row.Tingkat_Kegiatan || '').trim() === level &&
    String(row.Jenis_Kegiatan || '').trim() === String(event.jenis || '').trim() &&
    String(row.Nama_Acara || '').trim() === name && !!String(row.Jadwal_ID || '').trim()
  );
  const schedules = matchingSchedules.map(row => {
    const date = normalizeDate_(row.Tanggal);
    const seriesId = String(row.ID_Rangkaian || '').trim();
    const siblings = matchingSchedules.filter(other => {
      if (seriesId) return String(other.ID_Rangkaian || '').trim() === seriesId && normalizeDate_(other.Tanggal) === date; // UPDATE: jangan menggabungkan tanggal berulang dalam satu template.
      return normalizeDate_(other.Tanggal) === date && String(other.Wilayah||'').trim() === String(row.Wilayah||'').trim() && String(other.Tingkat_Kegiatan||'').trim() === String(row.Tingkat_Kegiatan||'').trim() && String(other.Jenis_Kegiatan||'').trim() === String(row.Jenis_Kegiatan||'').trim() && String(other.Nama_Acara||'').trim() === String(row.Nama_Acara||'').trim();
    });
    const siblingIds = siblings.map(other => String(other.Jadwal_ID || '').trim());
    // UPDATE: kewajiban dua sesi dianggap satu; hadir/izin/sakit pada salah satu sesi menutup opsi sesi pasangannya.
    const hasAttendance = attendance.some(a => String(a.ID_Jamaah || '').trim() === id && siblingIds.includes(String(a.Jadwal_ID || '').trim()));
    const pastTk = date < today && !hasAttendance;
    return {row, date, hasAttendance, pastTk};
  }).filter(x => x.date === today || (source === 'petugas' && x.pastTk && x.date < today))
    .filter(x => !x.hasAttendance)
    .filter(x => {
      if (!x.pastTk) return true;
      try { validatePersonForEvent_(person, event, {tanggal:x.date}); return true; } catch (_) { return false; }
    })
    .map(x => ({
      id:String(x.row.Jadwal_ID || ''), tanggal:x.date, namaAcara:String(x.row.Nama_Acara || ''),
      waktuMulai:normalizeClockTime_(x.row.Waktu_Mulai) || '', waktuSelesai:normalizeClockTime_(x.row.Waktu_Selesai) || '',
      tempat:String(x.row.Tempat || ''), sesiKe:Number(x.row.Sesi_Ke || 0) || 0,
      tipeSesi:String(x.row.Tipe_Sesi || ''), keterangan:String(x.row.Keterangan || ''),
      pastTk:!!x.pastTk
    })).sort((a,b)=>a.tanggal.localeCompare(b.tanggal)||a.waktuMulai.localeCompare(b.waktuMulai));
  return {jadwal:schedules,message:schedules.length?'Pilih jadwal resmi yang tersedia. Jadwal lampau hanya ditampilkan untuk koreksi TK oleh Petugas.':'Tidak ada jadwal yang tersedia untuk tanggal hari ini.'};
}

// UPDATE: Verifikasi sesi Admin/Petugas menggunakan validator sesi yang sudah ada.
function checkPermissionStaffSession(token) {
  try {
    const session = validateAnySessionToken_(token, false);
    if (!['admin','petugas'].includes(String(session.role || '').toLowerCase())) throw new Error('Sesi ini bukan sesi Admin/Petugas.');
    return {valid:true,name:session.name || session.username || '',role:session.role};
  } catch (error) {
    return {valid:false,message:error.message || 'Sesi Admin/Petugas tidak valid.'};
  }
}

function setPermissionLock_(locked) {
const props = PropertiesService.getScriptProperties();
props.setProperty(CONFIG.IZIN_LOCKED_PROPERTY, String(!!locked));
const cache = CacheService.getScriptCache();
const keys = props.getProperty('PERMISSION_SESSION_KEYS');
if (keys) {
try { JSON.parse(keys).forEach(k => cache.remove(k)); } catch (e) {}
props.deleteProperty('PERMISSION_SESSION_KEYS');
}
return !!locked;
}

function menuKunciBukaIzin() {
const ui = SpreadsheetApp.getUi();
const current = getPermissionAccessStatus().locked;
const next = !current;
setPermissionLock_(next);
ui.alert(next
? 'Menu Izin / Sakit dan link perizinan jamaah berhasil DIKUNCI.'
: 'Menu Izin / Sakit dan link perizinan jamaah berhasil DIBUKA.');
}

function menuKunciBukaMenuIzin() { menuKunciBukaIzin(); }
function menuKunciBukaLinkIzin() { menuKunciBukaIzin(); }

function unlockPermissionAccess(pin, accessType) {
const type = 'izin';
const status = getPermissionAccessStatus(accessType);
if (!status.locked) return { success: true, token: '', accessType: type, message: 'Akses sedang dibuka.' };
const props = PropertiesService.getScriptProperties();
const enteredPin = String(pin || '').trim();
const pinSalt = String(props.getProperty('IZIN_PIN_SALT') || '');
const pinHash = String(props.getProperty('IZIN_PIN_HASH') || '');
const legacyPin = String(props.getProperty(CONFIG.IZIN_PIN_PROPERTY) || '').trim();
if (!pinHash && !legacyPin) throw new Error('PIN izin belum diatur. Atur melalui ABSENSI PENGAJIAN > Atur PIN Izin.');
let validPin = !!(pinSalt && pinHash && staffPinHash_(enteredPin, pinSalt) === pinHash);
if (!pinHash && legacyPin && enteredPin === legacyPin) {
  const newSalt = Utilities.getUuid();
  props.setProperty('IZIN_PIN_SALT', newSalt);
  props.setProperty('IZIN_PIN_HASH', staffPinHash_(enteredPin, newSalt));
  props.deleteProperty(CONFIG.IZIN_PIN_PROPERTY);
  validPin = true;
}
if (!validPin) { enforceLoginFailureThrottle_('permission_pin'); throw new Error('PIN izin salah.'); }
clearLoginFailureThrottle_('permission_pin');
const token = 'PERM_' + Utilities.getUuid();
const cacheKey = CONFIG.PERMISSION_SESSION_PREFIX + token;
CacheService.getScriptCache().put(cacheKey, type, CONFIG.SESSION_TIMEOUT_MINUTES * 60);
const keys = props.getProperty('PERMISSION_SESSION_KEYS');
let list = [];
try { list = keys ? JSON.parse(keys) : []; } catch (e) { list = []; }
list.push(cacheKey);
props.setProperty('PERMISSION_SESSION_KEYS', JSON.stringify(list.slice(-100)));
return { success: true, token, accessType: type, message: 'Akses Izin / Sakit terbuka selama 10 menit.' };
}

function validatePermissionSession_(token, accessType) {
const clean = String(token || '').trim();
if (!clean) throw new Error('Sesi izin tidak ditemukan. Masukkan PIN terlebih dahulu.');
const cacheKey = CONFIG.PERMISSION_SESSION_PREFIX + clean;
const type = CacheService.getScriptCache().get(cacheKey);
if (type !== 'izin') {
throw new Error('Sesi izin tidak valid atau telah berakhir. Masukkan PIN kembali.');
}
return true;
}

// Dipakai webapp untuk memastikan token yang tersimpan di browser masih sah.
function checkPermissionSession(token, accessType) {
try {
validatePermissionSession_(token, accessType);
return { valid: true };
} catch (err) {
return { valid: false, message: err.message || 'Sesi izin tidak valid.' };
}
}

// UPDATE: PIN khusus edit status disimpan terpisah dari PIN login dan PIN izin.
function menuAturPinEditStatusKehadiran() {
  const ui = SpreadsheetApp.getUi();
  const props = PropertiesService.getScriptProperties();
  const adminPrompt = ui.prompt('Verifikasi Administrator', 'Masukkan PIN/password Administrator:', ui.ButtonSet.OK_CANCEL);
  if (adminPrompt.getSelectedButton() !== ui.Button.OK) return;
  const entered = String(adminPrompt.getResponseText() || '');
  const hash = String(props.getProperty('STAFF_PASSWORD_HASH') || '');
  const salt = String(props.getProperty('STAFF_PASSWORD_SALT') || '');
  const legacy = String(props.getProperty(CONFIG.STAFF_PIN_PROPERTY) || '').trim();
  const validAdmin = (hash && salt && hash === staffPinHash_(entered, salt)) || (!hash && legacy && entered.trim() === legacy);
  if (!validAdmin) { ui.alert('Verifikasi administrator gagal. PIN edit tidak diubah.'); return; }
  const pinPrompt = ui.prompt('Atur PIN Edit Status', 'Masukkan PIN khusus minimal 6 karakter:', ui.ButtonSet.OK_CANCEL);
  if (pinPrompt.getSelectedButton() !== ui.Button.OK) return;
  const pin = String(pinPrompt.getResponseText() || '').trim();
  if (pin.length < 6 || pin.length > 64) { ui.alert('PIN harus 6–64 karakter.'); return; }
  const pinSalt = Utilities.getUuid();
  props.setProperty('HK_ATTENDANCE_EDIT_PIN_SALT', pinSalt);
  props.setProperty('HK_ATTENDANCE_EDIT_PIN_HASH', staffPinHash_(pin, pinSalt));
  ui.alert('PIN khusus Edit Status Kehadiran berhasil diperbarui.');
}

// UPDATE: Koreksi satu record berdasarkan ID Jamaah + Jadwal_ID; audit disimpan aditif.
function editAttendanceStatus(p) {
  p = p || {};
  const session = validateAnySessionToken_(p.token, false);
  if (!['admin','petugas'].includes(String(session.role || '').toLowerCase())) throw new Error('Edit status hanya untuk Admin/Petugas.');
  const props = PropertiesService.getScriptProperties();
  const salt = String(props.getProperty('HK_ATTENDANCE_EDIT_PIN_SALT') || '');
  const savedHash = String(props.getProperty('HK_ATTENDANCE_EDIT_PIN_HASH') || '');
  if (!salt || !savedHash) throw new Error('PIN khusus edit status belum diatur melalui menu ABSENSI PENGAJIAN di Spreadsheet.');
  if (staffPinHash_(String(p.editPin || ''), salt) !== savedHash) { enforceLoginFailureThrottle_('attendance_edit_pin'); throw new Error('PIN khusus edit status salah.'); }
  clearLoginFailureThrottle_('attendance_edit_pin');
  const id = String(p.id || '').trim();
  const jadwalId = String(p.jadwalId || '').trim();
  const newStatus = String(p.status || '').trim();
  const reason = String(p.alasan || '').trim();
  if (!id || !jadwalId) throw new Error('ID Jamaah dan Jadwal_ID wajib diisi.');
  if (!['Hadir','Izin','Sakit','Tanpa Keterangan'].includes(newStatus)) throw new Error('Status baru tidak valid.');
  if (reason.length < 5 || reason.length > 500) throw new Error('Alasan perubahan wajib diisi 5–500 karakter.');
  const person = findJamaah_(id);
  if (!person) throw new Error('Jamaah tidak ditemukan atau sudah tidak aktif.');
  if (session.role === 'petugas' && session.scope !== 'Desa Indihiang' && session.scope !== 'ALL' && String(person.kelompok || '').trim() !== String(session.scope || '').trim()) {
    throw new Error('Petugas hanya dapat mengubah status Jamaah pada wilayah tugasnya.');
  }
  const sh = getSheet_(CONFIG.SHEET_ABSEN);
  ensureHeaders_(sh, ['Status_Sebelumnya','Diubah_Pada','Diubah_Oleh','Alasan_Perubahan']); // UPDATE: kolom audit tambahan, tanpa menghapus kolom lama.
  const map = headerMap_(sh);
  const last = sh.getLastRow();
  if (last < 2) throw new Error('Belum ada catatan kehadiran untuk dikoreksi.');
  const rows = readObjects_(CONFIG.SHEET_ABSEN);
  const matches = [];
  rows.forEach((row, index) => {
    if (String(row.ID_Jamaah || '').trim() === id && String(row.Jadwal_ID || '').trim() === jadwalId) matches.push({row, rowNumber:index+2});
  });
  if (matches.length !== 1) throw new Error(matches.length ? 'Ditemukan lebih dari satu catatan untuk ID Jamaah dan jadwal ini. Koreksi dibatalkan demi keamanan.' : 'Catatan kehadiran untuk ID Jamaah dan Jadwal_ID tersebut tidak ditemukan.');
  const target = matches[0];
  const oldStatus = String(target.row.Status || '').trim();
  const now = new Date();
  const actor = String(session.displayName || session.username || session.role || 'Petugas');
  sh.getRange(target.rowNumber, map.Status + 1).setValue(newStatus);
  if (map.Keterangan !== undefined) sh.getRange(target.rowNumber, map.Keterangan + 1).setValue(reason);
  sh.getRange(target.rowNumber, map.Status_Sebelumnya + 1).setValue(oldStatus);
  sh.getRange(target.rowNumber, map.Diubah_Pada + 1).setValue(now);
  sh.getRange(target.rowNumber, map.Diubah_Oleh + 1).setValue(actor);
  sh.getRange(target.rowNumber, map.Alasan_Perubahan + 1).setValue(reason);
  SpreadsheetApp.flush();
  return {success:true, id, jadwalId, statusSebelumnya:oldStatus, statusBaru:newStatus, message:'Status kehadiran berhasil diperbarui dan riwayat koreksi tersimpan.'};
}

/** Status publik berbasis kode acak pengajuan; hanya mengembalikan data minimum. */