/************************************************************
* HADIRKUTERTIB — Advanced 2.3
* Migrasi aman: kolom lama dipertahankan, fitur baru ditambahkan.
************************************************************/
const CONFIG = {
SHEET_JAMAAH: 'Jamaah_Tetap',
SHEET_ABSEN: 'Kehadiran',
SHEET_ARSIP: 'Arsip_Jamaah',
SHEET_TAMU: 'Data_Tamu',
SHEET_ABSEN_TAMU: 'Kehadiran_Tamu',
SHEET_JADWAL: 'Jadwal_Amrin', // Sheet Baru untuk Jadwal Amrin Jami'
SHEET_WALI: 'Relasi_Orang_Tua',
SHEET_MUSLIMUN: 'Peserta_Wajib_MUSLIMUN',
TIMEZONE: 'Asia/Jakarta',
TARGET_LAT: -7.3037151,
TARGET_LNG: 108.2022747,
MAX_RADIUS_METERS: 100,
START_TIME: '01:00',
END_TIME: '23:00',
ENABLE_GEOFENCE: false,
ID_PREFIX: 'JMH-',
ID_DIGITS: 4,
COUNTER_PROPERTY: 'LAST_JAMAAH_ID',
TAMU_PREFIX: 'TAM-',
TAMU_COUNTER_PROPERTY: 'LAST_TAMU_ID',
STAFF_PIN_PROPERTY: 'STAFF_PIN',
PIKET_PIN_PROPERTY: 'PIKET_PIN',
SESSION_TIMEOUT_MINUTES: 10,
MAX_JANOKO_PER_DAY: 4,
IZIN_PIN_PROPERTY: 'IZIN_PIN',
IZIN_LOCKED_PROPERTY: 'IZIN_LOCKED', // kompatibilitas versi lama
IZIN_MENU_LOCKED_PROPERTY: 'IZIN_MENU_LOCKED',
IZIN_LINK_LOCKED_PROPERTY: 'IZIN_LINK_LOCKED',
PERMISSION_SESSION_PREFIX: 'PERM_SESSION_',
};

// PIN DEFAULT UNTUK MENU JADWAL AMRIN JAMI' (Dapat diubah di sini)
const AMRIN_PINS = {
'Desa Indihiang': '1111',
'Panyingkiran': '1212',
'Bungursari': '1313',
'Cihideung': '1414',
'Cilembang': '1515',
'Linggajaya': '1616',
'Cilamajang': '1717'
};

const JENJANG_URUTAN = ['Caberawit', 'APR/AR', 'Usman', 'Dewasa'];

// Dapukan yang memenuhi syarat peserta Forum Musyawaroh Pleno Desa.
// KMM Desa dan Wakil KMM Desa merupakan alternatif (salah satu sudah memenuhi).
const DAPUKAN_FORUM_MUSYAWAROH_PLENO_DESA = [
  '994',
  'Wakil 994',
  'Penerobos Desa',
  'Mubaligh Desa',
  'Agnia Desa',
  'KU Desa',
  'Penulis KU Desa',
  '995',
  'Wakil 995',
  'Penerobos Kelompok',
  'Mubaligh Kelompok',
  'Agnia Kelompok',
  'KU Kelompok',
  'Penulis KU Kelompok',
  'Perwakilan dari Wakil 993',
  'KMM Desa',
  'Wakil KMM Desa'
];

function hasEligibleDapukanForEvent_(person, event) {
  const allowed = event && event.rule && event.rule.dapukanAny;
  if (!Array.isArray(allowed) || !allowed.length) return true;
  const raw = String(person && person.dapukan || '');
  const personRoles = raw.split(/[;,|\n\r]+/).map(role => role.trim().toLowerCase()).filter(Boolean);
  const allowedRoles = new Set(allowed.map(role => String(role).trim().toLowerCase()));
  return personRoles.some(role => allowedRoles.has(role));
}

const BASE_HEADERS = {
Jamaah_Tetap: ['ID_Jamaah', 'Nama_Lengkap', 'Kelompok', 'Dapukan', 'Jenjang_Pengajian'],
Kehadiran: ['Timestamp', 'Tanggal', 'ID_Jamaah', 'Nama_Lengkap', 'Kelompok', 'Status', 'Keterangan', 'Jenjang_Pengajian'],
Arsip_Jamaah: ['ID_Jamaah', 'Nama_Lengkap', 'Kelompok', 'Dapukan', 'Tanggal_Diarsipkan', 'Jenjang_Pengajian'],
Data_Tamu: ['ID_Tamu', 'Nama_Lengkap', 'Jenis_Kelamin', 'Asal_Desa', 'Keterangan'],
Kehadiran_Tamu: ['Timestamp', 'Tanggal', 'ID_Tamu', 'Nama_Lengkap', 'Jenis_Kelamin', 'Asal_Desa', 'Status', 'Keterangan', 'Tingkat_Kegiatan', 'Jenis_Kegiatan', 'Nama_Acara'],
Jadwal_Amrin: ['Timestamp', 'Tanggal', 'Wilayah', 'Tingkat_Kegiatan', 'Jenis_Kegiatan', 'Nama_Acara', 'Waktu_Mulai', 'Waktu_Selesai', 'Materi', 'Keterangan', 'Jadwal_ID', 'Tempat'],
Template_Jadwal_Amrin: ['Template_ID','Wilayah','Nama_Template','Tingkat_Kegiatan','Jenis_Kegiatan','Nama_Acara','Hari_Minggu','Waktu_Mulai','Waktu_Selesai','Materi','Tempat','Keterangan','Diubah_Pada'],
Relasi_Orang_Tua: ['Relasi_ID','ID_Orang_Tua','ID_Anak','Hubungan','Aktif','Dibuat_Pada','Diubah_Pada'],
Peserta_Wajib_MUSLIMUN: ['Penetapan_ID','Jadwal_ID','Tanggal','Kelompok','Kriteria','ID_Jamaah','Nama_Snapshot','Dibuat_Pada','Diubah_Pada'],
SDC_Pengajuan: ['Request_ID','Timestamp_Pengajuan','Tanggal','ID_Jamaah','Nama_Lengkap','Kelompok','Jenjang_Pengajian','Tingkat_Kegiatan','Jenis_Kegiatan','Nama_Acara','Alasan','Jenis_Pengaju','Nama_Pengaju','ID_Pengaju','Hubungan_Pengaju','Keterangan','Status_Verifikasi','Diajukan_Oleh','Timestamp_Verifikasi','Diverifikasi_Oleh','Catatan_Verifikasi','Jadwal_ID']
};

const EXTRA_HEADERS = {
Jamaah_Tetap: ['Jenis_Kelamin','Tanggal_Lahir','Nomor_WhatsApp','Status_Yatim_Piatu'],
Kehadiran: [
  'Jenis_Kelamin',
  'Tingkat_Kegiatan',
  'Jenis_Kegiatan',
  'Nama_Acara',
  'Shodaqoh',
  'Cara_Penyetoran',
  'Dapukan',
  'Ketepatan_Waktu',
  'Waktu_Hadir_Sebenarnya',
  'Jenis_Input',
  'Alasan_Absensi_Susulan',
  'Metode_Kehadiran',
  'Alasan_SDC',
  'SDC_Request_ID',
  'Diverifikasi_Oleh',
  'Waktu_Verifikasi',
  'Jadwal_ID',          // UPDATE
  'Sumber_Perizinan',   // UPDATE
  'Diajukan_Oleh',      // UPDATE
  'ID_Pengaju'          // UPDATE
],
Kehadiran_Tamu: ['Ketepatan_Waktu', 'Waktu_Hadir_Sebenarnya', 'Jenis_Input', 'Alasan_Absensi_Susulan'],
Arsip_Jamaah: ['Jenis_Kelamin','Tanggal_Lahir','Nomor_WhatsApp','Status_Yatim_Piatu']
};

const EVENT_GROUP = {
'Pengajian Umum': { jenjang: ['APR/AR', 'Usman', 'Dewasa'] },
'Pengajian Khusus Caberawit': { jenjang: ['Caberawit'] },
'Pengajian Khusus APR/AR': { jenjang: ['APR/AR'] },
'Pengajian Khusus Usman': { jenjang: ['Usman'] },
'Pengajian Khusus Dewasa': { jenjang: ['Dewasa'] },
'Pengajian Khusus Ibu-Ibu': { jenjang: ['Dewasa'], gender: 'P' },
'MUSLIMUN': { jenjang: JENJANG_URUTAN },
'Latihan ASAD': { jenjang: JENJANG_URUTAN },
'Amrin Jami\' Lainnya': { jenjang: JENJANG_URUTAN },
'Forum Musyawaroh Lainnya': { jenjang: JENJANG_URUTAN }
};

const EVENT_VILLAGE = {
'Pengajian': {
'Pengajian Ibu-Ibu Desa': { jenjang: ['Dewasa'], gender: 'P' },
'Pengajian Desaan Umum': { jenjang: JENJANG_URUTAN },
'Pengajian Khusus Usman': { jenjang: ['Usman'] },
'Pengajian Khusus APR/AR': { jenjang: ['APR/AR'] },
'Pengajian Khusus Dewasa': { jenjang: ['Dewasa'] },
'Pengajian Ulil Amri': { jenjang: JENJANG_URUTAN },
'Amrin Jami\' Lainnya': { jenjang: JENJANG_URUTAN }
},
'Piket': {
'Piket Janoko Masjid Baitul A\'la': { jenjang: ['APR/AR', 'Usman', 'Dewasa'], gender: 'L', max: 4 }
},
'Forum Musyawaroh': {
'Forum Musyawaroh Pleno': { jenjang: JENJANG_URUTAN, dapukanAny: DAPUKAN_FORUM_MUSYAWAROH_PLENO_DESA },
'Forum Musyawaroh PPG': { jenjang: JENJANG_URUTAN },
'Forum Musyawaroh KMM': { jenjang: JENJANG_URUTAN },
'Forum Musyawaroh 4S Desa': { jenjang: JENJANG_URUTAN },
'Forum Musyawaroh Lainnya': { jenjang: JENJANG_URUTAN }
}
};

function onOpen() {
SpreadsheetApp.getUi().createMenu('ABSENSI PENGAJIAN')
.addItem('Inisialisasi / Migrasi Database', 'setupDatabase')
.addSeparator()
.addItem('Tambah Jamaah Baru', 'menuTambahJamaah')
.addItem('Arsipkan Jamaah Terpilih (PIN Petugas)', 'menuArsipJamaah')
.addItem('Pulihkan Jamaah dari Arsip (PIN Petugas)', 'menuPulihkanJamaah')
.addSeparator()
.addItem('Atur Password Administrator', 'menuAturPIN')
.addItem('Atur PIN Piket', 'menuAturPinPiket')
.addItem('Periksa Counter ID', 'menuPeriksaCounter')
.addItem('Isi ID Jamaah Lama', 'menuIsiIdJamaahLama')
.addItem('Proses Banyak Jamaah', 'menuProsesBanyakJamaah')
.addItem('Rapikan & Urutkan Data Jamaah', 'menuRapikanDataJamaah')
.addItem('Perbarui Layout QR', 'updateLayoutQR')
.addItem('Atur PIN Izin', 'menuAturPinIzin')
.addItem('Kunci / Buka Menu & Link Izin-Sakit', 'menuKunciBukaIzin')
.addSeparator()
.addItem('Buat Kunci API Vercel', 'menuBuatKunciVercel')
.addToUi();
}

/**
* API bridge khusus frontend Vercel.
* Vercel meneruskan request server-to-server; rahasia API tidak ditanam di frontend.
*/
function doPost(e) {
try {
const request = JSON.parse((e && e.postData && e.postData.contents) || '{}');
const expectedSecret = PropertiesService.getScriptProperties().getProperty('VERCEL_API_SECRET');
if (!expectedSecret || String(request.secret || '') !== expectedSecret) {
throw new Error('Akses API tidak sah.');
}

const actions = {
verifyStaffPin: verifyStaffPin,
verifyStaffCredentials: verifyStaffCredentials,
listStaffAccounts: listStaffAccounts,
saveStaffAccount: saveStaffAccount,
setStaffAccountActive: setStaffAccountActive,
getSdcFormOptions: getSdcFormOptions,
searchSdcJamaah: searchSdcJamaah,
submitSdcRequest: submitSdcRequest,
getAttendanceSessionOptions: getAttendanceSessionOptions,
listSdcRequests: listSdcRequests,
reviewSdcRequest: reviewSdcRequest,
getSdcRequestStatus: getSdcRequestStatus,
verifyPiketPin: verifyPiketPin,
logoutStaff: logoutStaff,
getEventOptions: getEventOptions,
getPermissionAccessStatus: getPermissionAccessStatus,
checkPermissionSession: checkPermissionSession,
unlockPermissionAccess: unlockPermissionAccess,
getJamaahList: getJamaahList,
getSettingJamaahData: getSettingJamaahData,
saveSettingJamaah: saveSettingJamaah,
setJamaahArchiveStatus: setJamaahArchiveStatus,
saveGuardianRelations: saveGuardianRelations,
getGuardianRelations: getGuardianRelations,
getEligibilitySettings: getEligibilitySettings,
saveEligibilitySettings: saveEligibilitySettings,
getEligibilityCriteria: getEligibilityCriteria,
saveEligibilityCriteria: saveEligibilityCriteria,
getMuslimunAssignmentData: getMuslimunAssignmentData,
saveMuslimunAssignments: saveMuslimunAssignments,
getEligibilityOverview: getEligibilityOverview,
getTamuList: getTamuList,
submitAttendanceByScan: submitAttendanceByScan,
submitAttendance: submitAttendance,
submitAttendanceFast: submitAttendanceFast,
getManualAttendanceData: getManualAttendanceData,
submitAttendanceBulk: submitAttendanceBulk,
submitAttendanceMakeup: submitAttendanceMakeup,
checkAttendanceSchedule: checkAttendanceSchedule,
addTamu: addTamu,
getPermissionScheduleOptions: getPermissionScheduleOptions,
checkPermissionStaffSession: checkPermissionStaffSession,
submitPermission: submitPermission,
getDashboard: getDashboard,
getEventDashboard: getEventDashboard,
getPersonalAttendance: getPersonalAttendance,
getPermissionRecapReport: getPermissionRecapReport,
getDetailedRecapReport: getDetailedRecapReport,
getJadwalAmrin: getJadwalAmrin,
saveJadwalAmrin: saveJadwalAmrin,
saveJadwalAmrinBatch: saveJadwalAmrinBatch,
updateJadwalAmrin: updateJadwalAmrin,
deleteJadwalAmrin: deleteJadwalAmrin,
getAmrinScheduleTemplates: getAmrinScheduleTemplates,
saveJadwalAmrinRecurring: saveJadwalAmrinRecurring
};

const action = String(request.action || '');
if (!Object.prototype.hasOwnProperty.call(actions, action)) {
throw new Error('Aksi API tidak diizinkan.');
}
const args = Array.isArray(request.args) ? request.args : [];
const result = actions[action].apply(null, args);
return ContentService
.createTextOutput(JSON.stringify({ ok: true, result: result === undefined ? null : result }))
.setMimeType(ContentService.MimeType.JSON);
} catch (error) {
return ContentService
.createTextOutput(JSON.stringify({ ok: false, error: error && error.message ? error.message : String(error) }))
.setMimeType(ContentService.MimeType.JSON);
}
}

/** Membuat rahasia acak untuk komunikasi Vercel -> Apps Script. */
function menuBuatKunciVercel() {
const ui = SpreadsheetApp.getUi();

// Meminta PIN administrator
const response = ui.prompt(
'Verifikasi Administrator',
'Masukkan PIN login petugas/admin untuk membuat Kunci API Vercel:',
ui.ButtonSet.OK_CANCEL
);

// Jika dibatalkan, kunci lama tidak berubah
if (response.getSelectedButton() !== ui.Button.OK) {
ui.alert('Pembuatan Kunci API dibatalkan. Kunci lama tetap berlaku.');
return;
}

const inputPin = String(response.getResponseText() || '').trim();

// Membaca PIN petugas/admin dari Script Properties
const savedPin = String(
PropertiesService.getScriptProperties()
.getProperty(CONFIG.STAFF_PIN_PROPERTY) || ''
).trim();

// Memastikan PIN sudah tersedia
if (!savedPin) {
ui.alert('PIN administrator belum diatur. Kunci API tidak diubah.');
return;
}

// Memeriksa PIN
if (!inputPin || inputPin !== savedPin) {
ui.alert('PIN salah. Kunci API tidak diubah.');
return;
}

// Membuat kunci API baru setelah PIN benar
const secret = 'HKV_' +
Utilities.getUuid().replace(/-/g, '') +
Utilities.getUuid().replace(/-/g, '');

PropertiesService.getScriptProperties()
.setProperty('VERCEL_API_SECRET', secret);

ui.alert(
'Kunci API Vercel berhasil dibuat.',
'Simpan kunci berikut dan masukkan ke Environment Variable Vercel dengan nama GAS_API_SECRET:\n\n' +
secret,
ui.ButtonSet.OK
);
}

function doGet(e) {
return ContentService
.createTextOutput('Backend HADIRKUTERTIB aktif. Silakan buka aplikasi melalui alamat Vercel.')
.setMimeType(ContentService.MimeType.TEXT);
}

function isPiketEvent_(p) {
return String(p && p.jenisKegiatan || '').trim().toLowerCase() === 'piket';
}

function staffPinHash_(pin, salt) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(salt) + ':' + String(pin), Utilities.Charset.UTF_8);
  return Utilities.base64Encode(bytes);
}
function staffAccounts_() {
  const raw = PropertiesService.getScriptProperties().getProperty('STAFF_ACCOUNTS');
  if (!raw) return [];
  let accounts;
  try { accounts = JSON.parse(raw); } catch (e) {
    throw new Error('Data akun petugas tidak dapat dibaca. Penyimpanan dihentikan agar akun lama tidak tertimpa.');
  }
  if (!Array.isArray(accounts)) {
    throw new Error('Format data akun petugas tidak valid. Penyimpanan dihentikan agar data lama aman.');
  }
  return accounts;
}
function saveStaffAccounts_(accounts) {
  const serialized = JSON.stringify(accounts);
  PropertiesService.getScriptProperties().setProperty('STAFF_ACCOUNTS', serialized);
  const check = PropertiesService.getScriptProperties().getProperty('STAFF_ACCOUNTS');
  if (check !== serialized) throw new Error('Verifikasi penyimpanan akun gagal. Data belum dapat dipastikan tersimpan.');
}
// Kunci properti untuk menandai satu sesi aktif per akun petugas.
// Nama properti dibuat dari hash username agar aman dan konsisten.
function staffActiveSessionProperty_(username) {
  const normalized = String(username || '').trim().toLowerCase();
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, normalized, Utilities.Charset.UTF_8);
  return 'ACTIVE_STAFF_SESSION_' + Utilities.base64EncodeWebSafe(digest).replace(/=+$/g, '');
}
function newSession_(role, username, scope, displayName) {
  const token = (role === 'piket' ? 'PIKET_' : 'SESS_') + Utilities.getUuid();
  const session = { token, role, username: username || role, displayName: displayName || username || role, scope: scope || 'ALL', lastActive: Date.now(), createdAt: Date.now() };
  const cache = CacheService.getScriptCache();

  if (role === 'petugas') {
    // Lock memastikan dua login bersamaan tidak sama-sama dianggap aktif.
    const lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      PropertiesService.getScriptProperties().setProperty(staffActiveSessionProperty_(session.username), token);
      cache.put('SESSION_' + token, JSON.stringify(session), CONFIG.SESSION_TIMEOUT_MINUTES * 60);
    } finally {
      lock.releaseLock();
    }
  } else {
    cache.put('SESSION_' + token, JSON.stringify(session), CONFIG.SESSION_TIMEOUT_MINUTES * 60);
  }
  return { success: true, token, role, username: session.username, displayName: session.displayName, scope: session.scope, message: 'Login berhasil.' };
}
function verifyStaffCredentials(username, password) {
  const u = String(username || '').trim().toLowerCase();
  const entered = String(password || '');
  if (!u || !entered) throw new Error('Username dan password wajib diisi.');

  const props = PropertiesService.getScriptProperties();
  if (u === 'admin') {
    const adminHash = String(props.getProperty('STAFF_PASSWORD_HASH') || '');
    const adminSalt = String(props.getProperty('STAFF_PASSWORD_SALT') || '');
    if (adminHash && adminSalt) {
      if (adminHash !== staffPinHash_(entered, adminSalt)) throw new Error('Username atau password administrator salah.');
    } else {
      // Kompatibilitas: administrator yang belum migrasi tetap dapat memakai PIN lama.
      const legacyAdminPin = String(props.getProperty(CONFIG.STAFF_PIN_PROPERTY) || '').trim();
      if (!legacyAdminPin || entered !== legacyAdminPin) throw new Error('Username atau password administrator salah.');
    }
    return newSession_('admin', 'admin', 'ALL', 'Administrator');
  }

  const account = staffAccounts_().find(a => String(a.username || '').toLowerCase() === u && a.active !== false);
  if (!account) throw new Error('Username atau password petugas salah, atau akun tidak aktif.');

  // Password hash baru diprioritaskan. Akun lama tetap menggunakan pinHash sampai admin
  // menetapkan password baru melalui Pengelolaan Petugas.
  let valid = false;
  if (account.passwordHash && account.passwordSalt) {
    valid = account.passwordHash === staffPinHash_(entered, account.passwordSalt);
  } else if (account.pinHash && account.pinSalt) {
    valid = account.pinHash === staffPinHash_(entered, account.pinSalt);
  }
  if (!valid) throw new Error('Username atau password petugas salah, atau akun tidak aktif.');
  return newSession_('petugas', account.username, account.scope, account.name);
}
// Kompatibilitas untuk frontend lama: PIN lama tetap masuk sebagai administrator.
function verifyStaffPin(pin) { return verifyStaffCredentials('admin', pin); }
function verifyPiketPin(pin) {
  const saved = PropertiesService.getScriptProperties().getProperty(CONFIG.PIKET_PIN_PROPERTY);
  if (!saved) throw new Error('PIN piket belum diatur.');
  if (String(pin || '').trim() !== saved) throw new Error('PIN piket salah.');
  return newSession_('piket', 'piket', 'ALL');
}
function validateAnySessionToken_(token, requirePiket = false) {
  const clean = String(token || '').trim();
  if (!clean) throw new Error('Sesi tidak ditemukan. Masukkan username dan password terlebih dahulu.');
  const key = 'SESSION_' + clean;
  const raw = CacheService.getScriptCache().get(key);
  if (!raw) throw new Error('Sesi berakhir atau tidak valid. Silakan login kembali.');
  const session = JSON.parse(raw);
  if (requirePiket && session.role !== 'piket') throw new Error('Kegiatan Piket memerlukan PIN Piket khusus.');
  if (!requirePiket && session.role === 'piket') throw new Error('Sesi Piket tidak dapat digunakan untuk absensi petugas.');
  if ((Date.now() - Number(session.lastActive || 0)) / 60000 > CONFIG.SESSION_TIMEOUT_MINUTES) {
    CacheService.getScriptCache().remove(key); throw new Error('Sesi berakhir karena 10 menit tidak aktif.');
  }
  if (session.role === 'petugas') {
    const activeToken = PropertiesService.getScriptProperties().getProperty(staffActiveSessionProperty_(session.username));
    if (!activeToken || activeToken !== clean) {
      CacheService.getScriptCache().remove(key);
      throw new Error('Akun ini sudah digunakan untuk login di perangkat lain. Silakan login kembali jika perangkat ini yang akan digunakan.');
    }
    const a = staffAccounts_().find(x => String(x.username || '').toLowerCase() === String(session.username || '').toLowerCase());
    if (!a || a.active === false) { CacheService.getScriptCache().remove(key); throw new Error('Akun petugas sudah dinonaktifkan.'); }
    session.scope = a.scope;
  }
  session.lastActive = Date.now();
  CacheService.getScriptCache().put(key, JSON.stringify(session), CONFIG.SESSION_TIMEOUT_MINUTES * 60);
  return session;
}
function validateSessionToken_(token) { return validateAnySessionToken_(token, false); }
function logoutStaff(token) {
  const clean = String(token || '').trim();
  if (clean) {
    const cache = CacheService.getScriptCache();
    const raw = cache.get('SESSION_' + clean);
    cache.remove('SESSION_' + clean);
    if (raw) {
      try {
        const session = JSON.parse(raw);
        if (session.role === 'petugas') {
          const lock = LockService.getScriptLock();
          lock.waitLock(30000);
          try {
            const prop = staffActiveSessionProperty_(session.username);
            // Logout dari perangkat lama tidak boleh memutus sesi perangkat yang lebih baru.
            if (PropertiesService.getScriptProperties().getProperty(prop) === clean) {
              PropertiesService.getScriptProperties().deleteProperty(prop);
            }
          } finally {
            lock.releaseLock();
          }
        }
      } catch (err) {
        // Logout tetap diselesaikan; token cache sudah dihapus.
      }
    }
  }
  return { success: true, message: 'Berhasil keluar.' };
}
function requireAdmin_(token) {
  const session = validateAnySessionToken_(token, false);
  if (session.role !== 'admin') throw new Error('Hanya administrator yang boleh mengelola akun petugas.');
  return session;
}

function listStaffAccounts(p) {
  requireAdmin_(p && p.token);
  return staffAccounts_().map(a => ({
    username: a.username, name: a.name, scope: a.scope,
    active: a.active !== false,
    hasPassword: !!(a.passwordHash && a.passwordSalt),
    sdcApprove: a.sdcApprove === true
  }));
}
function saveStaffAccount(p) {
  p = p || {}; requireAdmin_(p.token);
  const username = String(p.username || '').trim().toLowerCase();
  const name = String(p.name || '').trim();
  const scope = String(p.scope || '').trim();
  const password = String(p.password || '');
  const sdcApprove = p.sdcApprove === true;
  // p.pin tetap diterima sementara agar frontend versi lama tidak kehilangan kompatibilitas.
  const legacyPin = String(p.pin || '').trim();
  if (!/^[a-z0-9._-]{3,30}$/.test(username) || username === 'admin') throw new Error('Username 3–30 karakter: huruf kecil, angka, titik, garis bawah, atau tanda hubung.');
  if (!name) throw new Error('Nama petugas wajib diisi.');
  if (!['Desa Indihiang','Panyingkiran','Bungursari','Cihideung','Cilembang','Linggajaya','Cilamajang'].includes(scope)) throw new Error('Wilayah tugas tidak valid.');
  if (password && password.length < 8) throw new Error('Password minimal 8 karakter.');
  if (password && password.length > 128) throw new Error('Password maksimal 128 karakter.');
  if (!password && legacyPin && !/^\d{4,12}$/.test(legacyPin)) throw new Error('PIN lama harus 4–12 angka.');
  const existingBeforeLock = staffAccounts_().some(a => String(a.username || '').trim().toLowerCase() === username);
  if (!password && !legacyPin && !existingBeforeLock) throw new Error('Password wajib diisi untuk akun baru.');

  // Lock mencegah dua proses simpan bersamaan membaca daftar lama lalu saling menimpa.
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const accounts = staffAccounts_();
    const idx = accounts.findIndex(a => String(a.username || '').trim().toLowerCase() === username);
    if (idx >= 0) {
      accounts[idx].username = username;
      accounts[idx].name = name;
      accounts[idx].scope = scope;
      accounts[idx].sdcApprove = sdcApprove;
      if (password) {
        const salt = Utilities.getUuid();
        accounts[idx].passwordSalt = salt;
        accounts[idx].passwordHash = staffPinHash_(password, salt);
        // Setelah password baru disimpan, kredensial PIN lama dihapus agar tidak tetap berlaku.
        delete accounts[idx].pinSalt;
        delete accounts[idx].pinHash;
        delete accounts[idx].pin;
      } else if (legacyPin) {
        const salt = Utilities.getUuid();
        accounts[idx].pinSalt = salt;
        accounts[idx].pinHash = staffPinHash_(legacyPin, salt);
        delete accounts[idx].passwordSalt;
        delete accounts[idx].passwordHash;
        delete accounts[idx].pin;
      }
      accounts[idx].active = true;
    } else {
      if (password) {
        const salt = Utilities.getUuid();
        accounts.push({ username, name, scope, sdcApprove, passwordSalt: salt, passwordHash: staffPinHash_(password, salt), active: true, createdAt: Date.now() });
      } else {
        const salt = Utilities.getUuid();
        accounts.push({ username, name, scope, sdcApprove, pinSalt: salt, pinHash: staffPinHash_(legacyPin, salt), active: true, createdAt: Date.now() });
      }
    }
    saveStaffAccounts_(accounts);
    const saved = staffAccounts_();
    if (!saved.some(a => String(a.username || '').trim().toLowerCase() === username)) {
      throw new Error('Akun tidak ditemukan pada pemeriksaan setelah simpan. Daftar akun lama tidak dihapus.');
    }
    return { success: true, message: idx >= 0 ? (password ? 'Akun diperbarui dan berhasil beralih ke password.' : 'Data akun berhasil diperbarui; kredensial lama tetap dipertahankan.') : 'Akun petugas baru berhasil ditambahkan.' };
  } finally {
    lock.releaseLock();
  }
}
function setStaffAccountActive(p) {
  p = p || {}; requireAdmin_(p.token);
  const username = String(p.username || '').trim().toLowerCase();
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const accounts = staffAccounts_();
    const a = accounts.find(x => String(x.username || '').trim().toLowerCase() === username);
    if (!a) throw new Error('Akun tidak ditemukan.');
    a.active = p.active === true;
    saveStaffAccounts_(accounts);
    return { success: true, message: a.active ? 'Akun diaktifkan.' : 'Akun dinonaktifkan.' };
  } finally {
    lock.releaseLock();
  }
}
function authorizeAttendanceScope_(session, p, person) {
  if (!session || session.role === 'admin' || session.role === 'piket' || session.scope === 'Desa Indihiang' || session.scope === 'ALL') return true;
  const expected = String(session.scope || '').trim();
  const actual = String(person && person.kelompok || '').trim();
  const ev = (String(p && p.namaAcara || '')==='MUSLIMUN') ? {nama:'MUSLIMUN',tingkat:'Kelompok',jenis:String(p.jenisKegiatan||'')} : null;
  const schedule = ev ? findMatchingAttendanceSchedule_(p,ev,person,(p && p.tanggal)?new Date(normalizeDate_(p.tanggal)+'T12:00:00+07:00'):new Date()) : null;
  const parentRepresentative = !!(schedule && String(schedule.Wilayah||'').trim()===expected && readObjects_(CONFIG.SHEET_MUSLIMUN).some(x=>String(x.Jadwal_ID||'')===String(schedule.Jadwal_ID||'') && String(x.ID_Jamaah||'')===String(person.id||'') && String(x.Kriteria||'')==='Perwakilan Orang Tua'));
  if (String(p && p.tingkatKegiatan || '') !== 'Kelompok' || (actual !== expected && !parentRepresentative)) {
    throw new Error('Akun ini hanya boleh mengabsen peserta ' + session.scope + '.');
  }
  return true;
}

function headerMap_(sh) {
const h = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getDisplayValues()[0];
const m = {};
h.forEach((v, i) => {
if (v) m[String(v).trim()] = i;
});
return m;
}

function readObjects_(sheetName) {
const sh = getSheet_(sheetName);
const last = sh.getLastRow();
if (last < 2) return [];

const vals = sh.getRange(2, 1, last - 1, sh.getLastColumn()).getDisplayValues();
const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0];

return vals.map(row => {
const o = {};
headers.forEach((h, i) => {
if (h) o[String(h).trim()] = row[i];
});
return o;
});
}

/** Membaca hanya baris absensi pada tanggal tertentu, tanpa membangun objek
 * dari seluruh riwayat absensi setiap kali daftar manual dibuka. */
function readObjectsByDate_(sheetName, targetDate, dateHeader) {
  const sh = getSheet_(sheetName);
  const lastRow = sh.getLastRow();
  const lastCol = sh.getLastColumn();
  if (lastRow < 2 || lastCol < 1) return [];
  const headers = sh.getRange(1, 1, 1, lastCol).getDisplayValues()[0]
    .map(value => String(value || '').trim());
  const dateIndex = headers.indexOf(String(dateHeader || 'Tanggal'));
  if (dateIndex < 0) return readObjects_(sheetName).filter(row => normalizeDate_(row[dateHeader || 'Tanggal']) === targetDate);

  // Hanya satu kolom tanggal yang dipindai; kolom lain dibaca untuk baris yang cocok saja.
  const dateValues = sh.getRange(2, dateIndex + 1, lastRow - 1, 1).getDisplayValues();
  const matchingRows = [];
  dateValues.forEach((row, index) => {
    if (normalizeDate_(row[0]) === targetDate) matchingRows.push(index + 2);
  });
  if (!matchingRows.length) return [];

  const ranges = [];
  let start = matchingRows[0], previous = matchingRows[0];
  for (let i = 1; i < matchingRows.length; i++) {
    const current = matchingRows[i];
    if (current === previous + 1) { previous = current; continue; }
    ranges.push({ start, count: previous - start + 1 });
    start = previous = current;
  }
  ranges.push({ start, count: previous - start + 1 });

  const result = [];
  ranges.forEach(range => {
    const values = sh.getRange(range.start, 1, range.count, lastCol).getDisplayValues();
    values.forEach(row => {
      const obj = {};
      headers.forEach((header, index) => { if (header) obj[header] = row[index]; });
      result.push(obj);
    });
  });
  return result;
}

function initializeCounter_() {
return initializeIdCounter_(CONFIG.SHEET_JAMAAH, CONFIG.SHEET_ARSIP, CONFIG.COUNTER_PROPERTY, 'JMH-');
}

function initializeTamuCounter_() {
return initializeIdCounter_(CONFIG.SHEET_TAMU, null, CONFIG.TAMU_COUNTER_PROPERTY, 'TAM-');
}

function initializeIdCounter_(a, b, prop, prefix) {
let max = 0;
[a, b].filter(Boolean).forEach(n => {
readObjects_(n).forEach(o => {
const id = String(o.ID_Jamaah || o.ID_Tamu || '');
const m = id.match(new RegExp('^' + prefix + '(\\d+)$', 'i'));
if (m) max = Math.max(max, +m[1]);
});
});
const p = PropertiesService.getScriptProperties();
const v = Math.max(max, +p.getProperty(prop) || 0);
p.setProperty(prop, String(v));
return v;
}

function nextId_(prop, prefix, digits, initializer) {
const lock = LockService.getScriptLock();
lock.waitLock(30000);
try {
const n = initializer() + 1;
PropertiesService.getScriptProperties().setProperty(prop, String(n));
return prefix + String(n).padStart(digits, '0');
} finally {
lock.releaseLock();
}
}

function generateNextId_() {
return nextId_(CONFIG.COUNTER_PROPERTY, CONFIG.ID_PREFIX, CONFIG.ID_DIGITS, initializeCounter_);
}

function generateNextTamuId_() {
return nextId_(CONFIG.TAMU_COUNTER_PROPERTY, CONFIG.TAMU_PREFIX, 4, initializeTamuCounter_);
}

function getJamaahList() {
try {
return readObjects_(CONFIG.SHEET_JAMAAH)
.filter(o => String(o.ID_Jamaah || '').trim() && String(o.Nama_Lengkap || '').trim())
.map(o => ({
id: String(o.ID_Jamaah || '').trim(),
nama: String(o.Nama_Lengkap || '').trim(),
kelompok: String(o.Kelompok || '').trim(),
dapukan: String(o.Dapukan || '').trim(),
jenjang: String(o.Jenjang_Pengajian || '').trim(),
jenisKelamin: String(o.Jenis_Kelamin || '').trim(),
tanggalLahir: normalizeDate_(o.Tanggal_Lahir) || String(o.Tanggal_Lahir || '').trim(),
statusYatimPiatu: String(o.Status_Yatim_Piatu || '').trim().toUpperCase()==='YA',
whatsapp: String(o.Nomor_WhatsApp || '').trim()
}));
} catch (err) {
Logger.log('getJamaahList error: ' + err.message);
return [];
}
}

function getTamuList() {
try {
return readObjects_(CONFIG.SHEET_TAMU)
.filter(o => String(o.ID_Tamu || '').trim() && String(o.Nama_Lengkap || '').trim())
.map(o => ({
id: String(o.ID_Tamu || '').trim(),
nama: String(o.Nama_Lengkap || '').trim(),
jenisKelamin: String(o.Jenis_Kelamin || '').trim(),
asalDesa: String(o.Asal_Desa || '').trim(),
keterangan: String(o.Keterangan || '').trim()
}));
} catch (err) {
Logger.log('getTamuList error: ' + err.message);
return [];
}
}

function addTamu(p) {
validateSessionToken_(p && p.token);
const nama = String(p && p.nama || '').trim();
const gender = String(p && p.jenisKelamin || '').trim().toUpperCase();
const asal = String(p && p.asalDesa || '').trim();
const ket = String(p && p.keterangan || '').trim();

if (!nama) throw new Error('Nama tamu wajib diisi.');
if (!['L', 'P'].includes(gender)) throw new Error('Jenis kelamin tamu wajib L atau P.');
if (!asal) throw new Error('Asal desa tamu wajib diisi.');

const lock = LockService.getScriptLock();
lock.waitLock(30000);
try {
const n = initializeTamuCounter_() + 1;
const id = CONFIG.TAMU_PREFIX + String(n).padStart(4, '0');
PropertiesService.getScriptProperties().setProperty(CONFIG.TAMU_COUNTER_PROPERTY, String(n));
appendObject_(getSheet_(CONFIG.SHEET_TAMU), {
ID_Tamu: id,
Nama_Lengkap: nama,
Jenis_Kelamin: gender,
Asal_Desa: asal,
Keterangan: ket
});
return { id, nama, jenisKelamin: gender, asalDesa: asal };
} finally {
lock.releaseLock();
}
}

/** Pengelolaan master Jamaah oleh Administrator. Kolom baru ditambahkan tanpa menghapus kolom lama. */
function ensureSettingSchema_() {
  const sh = getSheet_(CONFIG.SHEET_JAMAAH);
  ensureHeaders_(sh, BASE_HEADERS.Jamaah_Tetap.concat(EXTRA_HEADERS.Jamaah_Tetap));
  const ar = getSheet_(CONFIG.SHEET_ARSIP);
  ensureHeaders_(ar, BASE_HEADERS.Arsip_Jamaah.concat(EXTRA_HEADERS.Arsip_Jamaah));
  const rel = getSheet_(CONFIG.SHEET_WALI);
  ensureHeaders_(rel, BASE_HEADERS.Relasi_Orang_Tua);
  const muslimun = getSheet_(CONFIG.SHEET_MUSLIMUN);
  ensureHeaders_(muslimun, BASE_HEADERS.Peserta_Wajib_MUSLIMUN);
}
function isDapukan995_(value) {
  return String(value||'').split(/[;,|\n\r]+/).some(x=>x.trim()==='995');
}
function hasOther995InGroup_(kelompok, excludeId) {
  const target=String(kelompok||'').trim().toLowerCase();
  return getJamaahList().some(x=>x.id!==String(excludeId||'').trim() && String(x.kelompok||'').trim().toLowerCase()===target && isDapukan995_(x.dapukan));
}
function findWali995ForGroup_(kelompok, excludeId) {
  const matches=getJamaahList().filter(x=>x.id!==String(excludeId||'').trim() && String(x.kelompok||'').trim().toLowerCase()===String(kelompok||'').trim().toLowerCase() && isDapukan995_(x.dapukan));
  return matches.length===1 ? matches[0] : null;
}
function assertWaliCanLeaveGroup_(waliId, group) {
  const dependents=getJamaahList().filter(x=>x.id!==String(waliId||'').trim() && x.statusYatimPiatu && String(x.kelompok||'').trim().toLowerCase()===String(group||'').trim().toLowerCase());
  if(dependents.length) throw new Error('Tidak dapat mengubah atau mengarsipkan Jamaah dapukkan 995 ini. Masih ada anak yatim piatu yang bergantung pada wali kelompok tersebut: '+dependents.map(x=>x.nama+' ('+x.id+')').join(', ')+'.');
}

function deactivateGuardianRelationsForChild_(childId) {
  const sh=getSheet_(CONFIG.SHEET_WALI), map=headerMap_(sh);
  if(map.ID_Anak===undefined || map.Aktif===undefined) return;
  const last=sh.getLastRow(); if(last<2) return;
  const rows=sh.getRange(2,1,last-1,sh.getLastColumn()).getValues();
  rows.forEach((r,i)=>{if(String(r[map.ID_Anak]||'').trim()===String(childId) && String(r[map.Aktif]).toLowerCase()!=='false'){sh.getRange(i+2,map.Aktif+1).setValue(false);if(map.Diubah_Pada!==undefined)sh.getRange(i+2,map.Diubah_Pada+1).setValue(new Date());}});
}
function getSettingJamaahData(p) {
  requireAdmin_(p && p.token); ensureSettingSchema_();
  const active = readObjects_(CONFIG.SHEET_JAMAAH).filter(x => x.ID_Jamaah && x.Nama_Lengkap).map(x => ({id:String(x.ID_Jamaah),nama:String(x.Nama_Lengkap),kelompok:String(x.Kelompok||''),dapukan:String(x.Dapukan||''),jenjang:String(x.Jenjang_Pengajian||''),jenisKelamin:String(x.Jenis_Kelamin||''),tanggalLahir:normalizeDate_(x.Tanggal_Lahir)||String(x.Tanggal_Lahir||''),statusYatimPiatu:String(x.Status_Yatim_Piatu||'').toUpperCase()==='YA',whatsapp:String(x.Nomor_WhatsApp||'')}));
  const archived = readObjects_(CONFIG.SHEET_ARSIP).filter(x => x.ID_Jamaah && x.Nama_Lengkap).map(x => ({id:String(x.ID_Jamaah),nama:String(x.Nama_Lengkap),kelompok:String(x.Kelompok||''),dapukan:String(x.Dapukan||''),jenjang:String(x.Jenjang_Pengajian||''),jenisKelamin:String(x.Jenis_Kelamin||''),tanggalLahir:normalizeDate_(x.Tanggal_Lahir)||String(x.Tanggal_Lahir||''),statusYatimPiatu:String(x.Status_Yatim_Piatu||'').toUpperCase()==='YA',whatsapp:String(x.Nomor_WhatsApp||''),tanggalArsip:String(x.Tanggal_Diarsipkan||'')}));
  active.forEach(x=>{x.waliOtomatis=x.statusYatimPiatu?findWali995ForGroup_(x.kelompok,x.id):null;});
  const groupCounts={}; active.filter(x=>isDapukan995_(x.dapukan)).forEach(x=>{const key=String(x.kelompok||'').trim().toLowerCase();groupCounts[key]=(groupCounts[key]||0)+1;});
  const integrityWarnings=Object.keys(groupCounts).filter(k=>groupCounts[k]>1).map(k=>'Kelompok '+k+' memiliki lebih dari satu Jamaah berdapukkan 995.');
  active.filter(x=>x.statusYatimPiatu&&!x.waliOtomatis).forEach(x=>integrityWarnings.push('Jamaah '+x.nama+' ('+x.id+') berstatus yatim piatu tetapi wali dapukkan 995 tidak ditemukan atau ganda di kelompok '+x.kelompok+'.'));
  return {active, archived, jenjang:JENJANG_URUTAN, integrityWarnings};
}
function saveSettingJamaah(p) {
  requireAdmin_(p && p.token); ensureSettingSchema_(); p=p||{};
  const id=String(p.id||'').trim();
  const nama=String(p.nama||'').trim(), kelompok=String(p.kelompok||'').trim();
  const dapukan=String(p.dapukan||'').trim(), jenjang=String(p.jenjang||'').trim();
  const gender=String(p.jenisKelamin||'').trim().toUpperCase();
  const dob=String(p.tanggalLahir||'').trim(), wa=String(p.whatsapp||'').trim();
  const yatimPiatu=p.statusYatimPiatu===true || String(p.statusYatimPiatu||'').toUpperCase()==='YA';
  if(!nama||!kelompok) throw new Error('Nama lengkap dan kelompok wajib diisi.');
  if(!JENJANG_URUTAN.includes(jenjang)) throw new Error('Jenjang pengajian tidak valid.');
  if(!['L','P'].includes(gender)) throw new Error('Jenis kelamin wajib dipilih.');
  if(dob && !/^\d{4}-\d{2}-\d{2}$/.test(dob)) throw new Error('Tanggal lahir harus menggunakan format tanggal yang valid.');
  if(wa && !/^[+0-9][0-9\s-]{7,19}$/.test(wa)) throw new Error('Nomor WhatsApp tidak valid. Gunakan kode negara bila diperlukan.');
  const existingPerson=id?getJamaahList().find(x=>x.id===id):null;
  if(existingPerson && isDapukan995_(existingPerson.dapukan) && (!isDapukan995_(dapukan) || String(existingPerson.kelompok).trim().toLowerCase()!==kelompok.toLowerCase())) assertWaliCanLeaveGroup_(id,existingPerson.kelompok);
  if(isDapukan995_(dapukan) && hasOther995InGroup_(kelompok,id)) throw new Error('Kelompok '+kelompok+' sudah memiliki Jamaah dengan dapukkan 995. Satu kelompok hanya boleh memiliki satu.');
  if(yatimPiatu && !findWali995ForGroup_(kelompok,id)) throw new Error('Tidak dapat menetapkan status yatim piatu: belum ada Jamaah dapukkan 995 yang aktif di kelompok '+kelompok+'. Daftarkan penanggung jawab kelompok terlebih dahulu.');
  const sh=getSheet_(CONFIG.SHEET_JAMAAH), m=headerMap_(sh);
  if(id){
    const values=sh.getRange(2,m.ID_Jamaah+1,Math.max(sh.getLastRow()-1,0),1).getDisplayValues();
    const rows=[]; values.forEach((r,i)=>{if(String(r[0]).trim()===id)rows.push(i+2);});
    if(rows.length!==1) throw new Error(rows.length?'ID Jamaah duplikat.':'Jamaah aktif tidak ditemukan.');
    const row=rows[0];
    const data={Nama_Lengkap:nama,Kelompok:kelompok,Dapukan:dapukan,Jenjang_Pengajian:jenjang,Jenis_Kelamin:gender,Tanggal_Lahir:dob,Nomor_WhatsApp:wa,Status_Yatim_Piatu:yatimPiatu?'YA':'TIDAK'};
    Object.keys(data).forEach(k=>{if(m[k]!==undefined)sh.getRange(row,m[k]+1).setValue(data[k]);});
    if(yatimPiatu) deactivateGuardianRelationsForChild_(id);
    return {success:true,id,nama,message:'Data Jamaah berhasil diperbarui.'};
  }
  const created=addJamaah_(nama,kelompok,dapukan,jenjang,gender,false,dob,wa,yatimPiatu);
  return {success:true,id:created.id,nama,message:'Jamaah baru berhasil ditambahkan.'};
}
function setJamaahArchiveStatus(p) {
  const session=requireAdmin_(p && p.token); ensureSettingSchema_();
  const id=String(p && p.id || '').trim(); if(!id) throw new Error('ID Jamaah wajib diisi.');
  if(p.archived===true) {
    const active=getJamaahList().find(x=>x.id===id); if(!active) throw new Error('Jamaah aktif tidak ditemukan.');
    if(isDapukan995_(active.dapukan)) assertWaliCanLeaveGroup_(id,active.kelompok);
    archiveJamaah_(id,'',true);
  } else {
    const archived=readObjects_(CONFIG.SHEET_ARSIP).find(x=>String(x.ID_Jamaah||'').trim()===id); if(!archived) throw new Error('Jamaah tidak ditemukan di arsip.');
    if(isDapukan995_(archived.Dapukan) && hasOther995InGroup_(archived.Kelompok,id)) throw new Error('Kelompok '+archived.Kelompok+' sudah memiliki Jamaah berdapukkan 995.');
    if(String(archived.Status_Yatim_Piatu||'').toUpperCase()==='YA' && !findWali995ForGroup_(archived.Kelompok,id)) throw new Error('Tidak dapat mengaktifkan kembali Jamaah yatim piatu karena wali dapukkan 995 di kelompoknya belum tersedia.');
    restoreJamaah_(id,'',true);
  }
  return {success:true,message:p.archived===true?'Jamaah berhasil diarsipkan.':'Jamaah berhasil diaktifkan kembali.'};
}
function getGuardianRelations(p) {
  requireAdmin_(p && p.token); ensureSettingSchema_();
  return readObjects_(CONFIG.SHEET_WALI).filter(x=>String(x.Aktif).toLowerCase()!=='false').map(x=>({id:String(x.Relasi_ID||''),parentId:String(x.ID_Orang_Tua||''),childId:String(x.ID_Anak||''),relationship:String(x.Hubungan||'')}));
}
function saveGuardianRelations(p) {
  requireAdmin_(p && p.token); ensureSettingSchema_(); p=p||{};
  const parentId=String(p.parentId||'').trim(), childId=String(p.childId||'').trim(), relationship=String(p.relationship||'').trim();
  if(!parentId||!childId||parentId===childId) throw new Error('Pilih orang tua dan anak yang berbeda.');
  if(!['Ayah','Ibu','Wali'].includes(relationship)) throw new Error('Hubungan harus Ayah, Ibu, atau Wali.');
  const jamaah=getJamaahList(); const ids=new Set(jamaah.map(x=>x.id)); const child=jamaah.find(x=>x.id===childId); if(child && child.statusYatimPiatu) throw new Error('Anak berstatus yatim piatu menggunakan wali otomatis dapukkan 995, bukan relasi orang tua manual.'); if(!ids.has(parentId)||!ids.has(childId)) throw new Error('Orang tua dan anak harus terdaftar sebagai Jamaah Tetap aktif.');
  const sh=getSheet_(CONFIG.SHEET_WALI), all=readObjects_(CONFIG.SHEET_WALI);
  if(all.some(x=>String(x.ID_Orang_Tua)===parentId&&String(x.ID_Anak)===childId&&String(x.Aktif).toLowerCase()!=='false')) throw new Error('Relasi orang tua dan anak tersebut sudah tercatat.');
  appendObject_(sh,{Relasi_ID:'REL-'+Utilities.getUuid(),ID_Orang_Tua:parentId,ID_Anak:childId,Hubungan:relationship,Aktif:true,Dibuat_Pada:new Date(),Diubah_Pada:new Date()});
  return {success:true,message:'Relasi orang tua dan anak berhasil disimpan.'};
}


const MUSLIMUN_DEFAULT_CRITERIA_ = ['995','Wakil 995','Perwakilan Orang Tua','Mubaligh Kelompok','Mubalighot Kelompok','Penerobos Kelompok','Pakar Pendidik','Agnia Kelompok','KU Kelompok','KMM Kelompok','BK Kelompok'];
function getMuslimunAssignmentData(p) {
  requireAdmin_(p && p.token); ensureSettingSchema_();
  const schedules = readObjects_(CONFIG.SHEET_JADWAL).map(x=>({id:String(x.Jadwal_ID||''),tanggal:normalizeDate_(x.Tanggal),kelompok:String(x.Wilayah||''),tingkatKegiatan:String(x.Tingkat_Kegiatan||''),jenisKegiatan:String(x.Jenis_Kegiatan||''),namaAcara:String(x.Nama_Acara||'')})).filter(x=>x.id);
  const people = getJamaahList();
  const group = String(p && p.kelompok || '').trim();
  const scheduleId = String(p && p.jadwalId || '').trim();
  const schedule = schedules.find(x=>x.id===scheduleId);
  if (scheduleId && !schedule) throw new Error('Jadwal acara tidak ditemukan.');
  const targetGroup = schedule ? (schedule.tingkatKegiatan==='Desa' ? '' : schedule.kelompok) : group;
  const groupPeople = targetGroup ? people.filter(x=>x.kelompok===targetGroup) : people;
  const allRows = readObjects_(CONFIG.SHEET_MUSLIMUN);
  let current = [];
  if (scheduleId) current = allRows.filter(x=>String(x.Jadwal_ID||'')===scheduleId);
  let previous = [];
  if (!current.length && schedule) {
    const earlier = schedules.filter(x=>x.kelompok===schedule.kelompok && x.tingkatKegiatan===schedule.tingkatKegiatan && x.jenisKegiatan===schedule.jenisKegiatan && x.namaAcara===schedule.namaAcara && (x.tanggal < schedule.tanggal || (x.tanggal===schedule.tanggal && x.id!==schedule.id))).sort((a,b)=>b.tanggal.localeCompare(a.tanggal));
    const prior = earlier.find(x=>allRows.some(r=>String(r.Jadwal_ID||'')===x.id));
    if (prior) previous = allRows.filter(x=>String(x.Jadwal_ID||'')===prior.id);
  }
  const source = current.length ? current : previous;
  const assignments = source.map(x=>({criteria:String(x.Kriteria||''),id:String(x.ID_Jamaah||''),nama:String(x.Nama_Snapshot||'')}));
  const criteriaRaw = PropertiesService.getScriptProperties().getProperty('HK_ELIGIBILITY_CRITERIA') || PropertiesService.getScriptProperties().getProperty('HK_MUSLIMUN_EXTRA_CRITERIA') || '[]';
  let extras=[]; try { extras=JSON.parse(criteriaRaw); } catch(_) {}
  const linkedParentIds=new Set(readObjects_(CONFIG.SHEET_WALI).filter(r=>String(r.Aktif).toLowerCase()!=='false' && groupPeople.some(ch=>ch.id===String(r.ID_Anak||''))).map(r=>String(r.ID_Orang_Tua||'')));
  const selectablePeople=targetGroup ? people.filter(x=>x.kelompok===targetGroup || linkedParentIds.has(x.id)) : people;
  return {schedules, selectedSchedule:schedule||null, group:targetGroup, people:selectablePeople.map(x=>({id:x.id,nama:x.nama,dapukan:x.dapukan,kelompok:x.kelompok,statusYatimPiatu:x.statusYatimPiatu})), criteria:Array.from(new Set(MUSLIMUN_DEFAULT_CRITERIA_.concat(extras))), assignments, copiedFromPrevious:!current.length && previous.length>0};
}
function saveMuslimunAssignments(p) {
  requireAdmin_(p && p.token); ensureSettingSchema_(); p=p||{};
  const scheduleId=String(p.jadwalId||'').trim();
  if(!scheduleId) throw new Error('Pilih jadwal acara terlebih dahulu.');
  const schedule=readObjects_(CONFIG.SHEET_JADWAL).find(x=>String(x.Jadwal_ID||'')===scheduleId);
  if(!schedule) throw new Error('Jadwal acara tidak ditemukan.');
  const todayForAssignment=Utilities.formatDate(new Date(),CONFIG.TIMEZONE,'yyyy-MM-dd');
  const existingAttendance=readObjects_(CONFIG.SHEET_ABSEN).some(x=>String(x.Jadwal_ID||'').trim()===scheduleId);
  if(normalizeDate_(schedule.Tanggal)<todayForAssignment || existingAttendance) throw new Error('Penetapan peserta jadwal ini sudah menjadi riwayat dan tidak dapat diubah. Untuk jadwal berikutnya, sistem akan menyalin daftar sebelumnya sebagai saran.');
  if(!Array.isArray(p.assignments)) throw new Error('Daftar peserta tidak valid.');
  const people=getJamaahList(), byId=new Map(people.map(x=>[x.id,x]));
  const groupPeople=String(schedule.Tingkat_Kegiatan||'').trim()==='Desa' ? people : people.filter(x=>x.kelompok===String(schedule.Wilayah||'').trim());
  const clean=[]; const seen=new Set();
  p.assignments.forEach(a=>{
    const criteria=String(a.criteria||'').trim(), id=String(a.id||'').trim();
    if(!criteria || !id) return;
    if(criteria.length>80) throw new Error('Nama kriteria maksimal 80 karakter.');
    const person=byId.get(id); if(!person) throw new Error('Jamaah '+id+' tidak aktif atau tidak ditemukan.');
    if(String(schedule.Tingkat_Kegiatan||'').trim()==='Kelompok' && criteria!=='Perwakilan Orang Tua' && person.kelompok!==String(schedule.Wilayah||'').trim()) throw new Error(person.nama+' bukan anggota kelompok '+schedule.Wilayah+'.');
    const key=criteria.toLowerCase()+'|'+id; if(seen.has(key)) throw new Error('Nama jamaah yang sama tercatat dua kali pada kriteria '+criteria+'.'); seen.add(key);
    if(criteria==='995' && !isDapukan995_(person.dapukan)) throw new Error(person.nama+' tidak memiliki dapukan 995.');
    if(criteria==='Wakil 995' && !String(person.dapukan||'').toLowerCase().split(/[;,|\n\r]+/).some(x=>x.trim()==='wakil 995')) throw new Error(person.nama+' tidak memiliki dapukan Wakil 995.');
    if(criteria==='Perwakilan Orang Tua') {
      const isParent=readObjects_(CONFIG.SHEET_WALI).some(r=>String(r.ID_Orang_Tua||'')===id && String(r.Aktif).toLowerCase()!=='false' && groupPeople.some(ch=>ch.id===String(r.ID_Anak||'')));
      const isOrphanWali=groupPeople.some(ch=>ch.statusYatimPiatu && findWali995ForGroup_(ch.kelompok,ch.id)?.id===id);
      if(!isParent && !isOrphanWali) throw new Error(person.nama+' belum terdaftar sebagai orang tua/wali anak pada kelompok ini.');
    }
    clean.push({criteria,id,nama:person.nama});
  });
  // Semua acara memakai aturan penetapan generik. Tidak ada kriteria wajib khusus MUSLIMUN di lapisan penyimpanan.
  const lock=LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const sh=getSheet_(CONFIG.SHEET_MUSLIMUN), m=headerMap_(sh);
    const all=readObjects_(CONFIG.SHEET_MUSLIMUN); const existing=all.filter(x=>String(x.Jadwal_ID||'')===scheduleId);
    all.map((x,i)=>({x,row:i+2})).filter(v=>String(v.x.Jadwal_ID||'')===scheduleId).sort((a,b)=>b.row-a.row).forEach(v=>sh.deleteRow(v.row));
    const rows=clean.map(x=>({Penetapan_ID:'PM-'+Utilities.getUuid(),Jadwal_ID:scheduleId,Tanggal:schedule.Tanggal,Kelompok:schedule.Wilayah,Kriteria:x.criteria,ID_Jamaah:x.id,Nama_Snapshot:x.nama,Dibuat_Pada:new Date(),Diubah_Pada:new Date()}));
    rows.forEach(x=>appendObject_(sh,x));
    return {success:true,count:rows.length,message:'Penetapan peserta wajib hadir berhasil disimpan.'};
  } finally { lock.releaseLock(); }
}

function getEligibilityOverview(p) {
  requireAdmin_(p && p.token); ensureSettingSchema_();
  const schedules=readObjects_(CONFIG.SHEET_JADWAL).map(x=>({
    id:String(x.Jadwal_ID||''), tanggal:normalizeDate_(x.Tanggal),
    tingkatKegiatan:String(x.Tingkat_Kegiatan||''), jenisKegiatan:String(x.Jenis_Kegiatan||''),
    namaAcara:String(x.Nama_Acara||''), kelompok:String(x.Wilayah||'')
  })).filter(x=>x.id);
  const scheduleMap=new Map(schedules.map(x=>[x.id,x]));
  const people=new Map(getJamaahList().map(x=>[x.id,x]));
  const rows=readObjects_(CONFIG.SHEET_MUSLIMUN).map(x=>{
    const sc=scheduleMap.get(String(x.Jadwal_ID||''));
    const person=people.get(String(x.ID_Jamaah||''));
    return sc ? {jadwalId:sc.id,tanggal:sc.tanggal,tingkat:sc.tingkatKegiatan,jenisKegiatan:sc.jenisKegiatan,namaAcara:sc.namaAcara,kelompok:sc.kelompok,kriteria:String(x.Kriteria||''),id:String(x.ID_Jamaah||''),nama:String(x.Nama_Snapshot||person?.nama||''),statusJamaah:person?'Aktif':'Tidak aktif/arsip'} : null;
  }).filter(Boolean);
  return {schedules, rows, total:rows.length};
}

const ELIGIBILITY_DEFAULT_CRITERIA_ = ['995','Wakil 995','Perwakilan Orang Tua','Mubaligh Kelompok','Mubalighot Kelompok','Penerobos Kelompok','Pakar Pendidik','Agnia Kelompok','KU Kelompok','KMM Kelompok','BK Kelompok'];
function getEligibilityCriteria(p) {
  requireAdmin_(p && p.token);
  const raw=PropertiesService.getScriptProperties().getProperty('HK_ELIGIBILITY_CRITERIA');
  let list=[]; try { list=raw?JSON.parse(raw):ELIGIBILITY_DEFAULT_CRITERIA_.slice(); } catch(_) { list=ELIGIBILITY_DEFAULT_CRITERIA_.slice(); }
  return {criteria:Array.from(new Set(list.map(x=>String(x||'').trim()).filter(Boolean))), defaults:ELIGIBILITY_DEFAULT_CRITERIA_.slice()};
}
function saveEligibilityCriteria(p) {
  requireAdmin_(p && p.token);
  if(!Array.isArray(p && p.criteria)) throw new Error('Daftar kriteria tidak valid.');
  const clean=Array.from(new Set(p.criteria.map(x=>String(x||'').trim()).filter(Boolean)));
  if(clean.length>100) throw new Error('Maksimal 100 kriteria.');
  if(clean.some(x=>x.length>80)) throw new Error('Nama kriteria maksimal 80 karakter.');
  if(!ELIGIBILITY_DEFAULT_CRITERIA_.every(x=>clean.includes(x))) throw new Error('Kriteria bawaan tidak boleh dihapus.');
  PropertiesService.getScriptProperties().setProperty('HK_ELIGIBILITY_CRITERIA',JSON.stringify(clean));
  return {success:true,criteria:clean,message:'Master kriteria peserta berhasil disimpan.'};
}

function getEligibilitySettings(p) {
  requireAdmin_(p && p.token);
  const raw=PropertiesService.getScriptProperties().getProperty('HK_ELIGIBILITY_SETTINGS');
  try{return raw?JSON.parse(raw):{muslimun:{parentMode:'representative',parentQuota:1,jenjang:JENJANG_URUTAN,gender:'',dapukanAny:[]}};}catch(_){return {muslimun:{parentMode:'representative',parentQuota:1,jenjang:JENJANG_URUTAN,gender:'',dapukanAny:[]}};}
}
function saveEligibilitySettings(p) {
  requireAdmin_(p && p.token); const v=p && p.settings || {}, m=v.muslimun||{};
  const mode=String(m.parentMode||'representative'); const quota=Number(m.parentQuota||0);
  if(!['representative','all'].includes(mode)) throw new Error('Mode peserta orang tua tidak valid.');
  if(mode==='representative'&&(!Number.isInteger(quota)||quota<1||quota>10000)) throw new Error('Kuota perwakilan harus berupa bilangan bulat lebih dari 0.');
  const clean={muslimun:{parentMode:mode,parentQuota:mode==='all'?0:quota,jenjang:Array.isArray(m.jenjang)?m.jenjang.filter(x=>JENJANG_URUTAN.includes(x)):JENJANG_URUTAN,gender:['L','P'].includes(m.gender)?m.gender:'',dapukanAny:Array.isArray(m.dapukanAny)?m.dapukanAny.map(x=>String(x).trim()).filter(Boolean):[]}};
  PropertiesService.getScriptProperties().setProperty('HK_ELIGIBILITY_SETTINGS',JSON.stringify(clean));
  return {success:true,message:'Pengaturan kriteria MUSLIMUN berhasil disimpan.'};
}

function findJamaah_(id) {
const x = String(id || '').trim().toUpperCase();
return getJamaahList().find(p => p.id.toUpperCase() === x) || null;
}

function findTamu_(id) {
const x = String(id || '').trim().toUpperCase();
return getTamuList().find(p => p.id.toUpperCase() === x) || null;
}

function menuTambahJamaah() {
const ui = SpreadsheetApp.getUi();
const ask = (title, msg) => ui.prompt(title, msg, ui.ButtonSet.OK_CANCEL);

const n = ask('Tambah Jamaah', 'Nama lengkap:');
if (n.getSelectedButton() !== ui.Button.OK) return;

const k = ask('Kelompok', 'Nama kelompok:');
if (k.getSelectedButton() !== ui.Button.OK) return;

const j = ask('Jenjang', 'Caberawit / APR/AR / Usman / Dewasa');
if (j.getSelectedButton() !== ui.Button.OK) return;

const d = ask('Dapukan', 'Dapukan/jabatan (boleh kosong):');
if (d.getSelectedButton() !== ui.Button.OK) return;

const g = ask('Jenis Kelamin', 'Masukkan L untuk laki-laki atau P untuk perempuan:');
if (g.getSelectedButton() !== ui.Button.OK) return;

const r = addJamaah_(
n.getResponseText(),
k.getResponseText(),
d.getResponseText(),
j.getResponseText(),
g.getResponseText()
);
ui.alert('Jamaah ditambahkan.\nID: ' + r.id + '\nNama: ' + r.nama);
}

function addJamaah_(nama, kelompok, dapukan, jenjang, gender, perbaruiLayout = true, tanggalLahir = '', whatsapp = '', statusYatimPiatu = false) {
nama = String(nama || '').trim();
kelompok = String(kelompok || '').trim();
jenjang = String(jenjang || '').trim();
gender = String(gender || '').trim().toUpperCase();

if (!nama || !kelompok) throw new Error('Nama dan kelompok wajib diisi.');
if (!JENJANG_URUTAN.includes(jenjang)) throw new Error('Jenjang tidak valid.');
if (gender && !['L', 'P'].includes(gender)) throw new Error('Jenis kelamin hanya L atau P.');
if (isDapukan995_(dapukan) && hasOther995InGroup_(kelompok, '')) throw new Error('Kelompok ' + kelompok + ' sudah memiliki Jamaah dengan dapukkan 995. Satu kelompok hanya boleh memiliki satu.');

const id = generateNextId_();
const sh = getSheet_(CONFIG.SHEET_JAMAAH);
const m = headerMap_(sh);
const row = new Array(sh.getLastColumn()).fill('');

row[m.ID_Jamaah] = id;
row[m.Nama_Lengkap] = nama;
row[m.Kelompok] = kelompok;
row[m.Dapukan] = dapukan;
row[m.Jenjang_Pengajian] = jenjang;

if (m.Jenis_Kelamin !== undefined) row[m.Jenis_Kelamin] = gender;
if (m.Tanggal_Lahir !== undefined) row[m.Tanggal_Lahir] = tanggalLahir;
if (m.Nomor_WhatsApp !== undefined) row[m.Nomor_WhatsApp] = whatsapp;
if (m.Status_Yatim_Piatu !== undefined) row[m.Status_Yatim_Piatu] = statusYatimPiatu ? 'YA' : 'TIDAK';

sh.appendRow(row);

const barisBaru = sh.getLastRow();
if (m.QR_Code !== undefined) {
buatQRJamaah_(sh, barisBaru, 1);
}

if (perbaruiLayout) {
perbaruiLayoutQR_();
}

return {
id,
nama,
jenjang,
jenisKelamin: gender
};
}

function buatQRJamaah_(sh, baris, kolomID) {
const m = headerMap_(sh);

if (m.ID_Jamaah === undefined || m.QR_Code === undefined) {
throw new Error('Kolom ID_Jamaah atau QR_Code tidak ditemukan.');
}

const kolomIDAktual = m.ID_Jamaah + 1;
const kolomQR = m.QR_Code + 1;
const selID = sh.getRange(baris, kolomIDAktual).getA1Notation();

const rumus =
'=IF(' + selID + '="";"";IMAGE("https://quickchart.io/qr?text="&ENCODEURL(' +
selID + ')&"&size=400"))';

sh.getRange(baris, kolomQR).setFormula(rumus);
}

function mintaOtorisasiArsip_(ui, judul) {
  const props = PropertiesService.getScriptProperties();
  const savedPin = String(props.getProperty(CONFIG.STAFF_PIN_PROPERTY) || '').trim();

  if (!savedPin) {
    ui.alert(
      'PIN Petugas Belum Diatur',
      'Atur PIN terlebih dahulu melalui menu ABSENSI PENGAJIAN > Atur PIN Petugas.',
      ui.ButtonSet.OK
    );
    return null;
  }

  const response = ui.prompt(
    judul,
    'Masukkan PIN Petugas untuk melanjutkan:',
    ui.ButtonSet.OK_CANCEL
  );
  if (response.getSelectedButton() !== ui.Button.OK) return null;

  const enteredPin = String(response.getResponseText() || '').trim();
  if (!enteredPin || enteredPin !== savedPin) {
    ui.alert('Akses Ditolak', 'PIN Petugas salah. Tidak ada perubahan data.', ui.ButtonSet.OK);
    return null;
  }
  return enteredPin;
}

function pastikanPINArsip_(pin) {
  const savedPin = String(
    PropertiesService.getScriptProperties().getProperty(CONFIG.STAFF_PIN_PROPERTY) || ''
  ).trim();

  if (!savedPin) throw new Error('PIN Petugas belum diatur. Atur melalui menu ABSENSI PENGAJIAN > Atur PIN Petugas.');
  if (String(pin || '').trim() !== savedPin) throw new Error('PIN Petugas salah. Akses arsip ditolak.');
}

function menuArsipJamaah() {
  const ui = SpreadsheetApp.getUi();
  const sh = SpreadsheetApp.getActiveSheet();

  try {
    if (!sh || sh.getName() !== CONFIG.SHEET_JAMAAH) {
      ui.alert('Arsip Jamaah', 'Buka sheet Jamaah_Tetap, lalu pilih satu baris jamaah.', ui.ButtonSet.OK);
      return;
    }

    const range = sh.getActiveRange();
    if (!range || range.getRow() < 2 || range.getNumRows() !== 1) {
      ui.alert('Arsip Jamaah', 'Pilih tepat satu baris data jamaah, bukan baris judul.', ui.ButtonSet.OK);
      return;
    }

    const headers = headerMap_(sh);
    if (headers.ID_Jamaah === undefined) throw new Error('Kolom ID_Jamaah tidak ditemukan.');

    const row = range.getRow();
    const id = String(sh.getRange(row, headers.ID_Jamaah + 1).getDisplayValue()).trim();
    if (!id) {
      ui.alert('Arsip Jamaah', 'Baris yang dipilih tidak memiliki ID_Jamaah.', ui.ButtonSet.OK);
      return;
    }

    const pin = mintaOtorisasiArsip_(ui, 'Verifikasi PIN — Arsipkan Jamaah');
    if (pin === null) return;

    const nama = headers.Nama_Lengkap === undefined
      ? ''
      : String(sh.getRange(row, headers.Nama_Lengkap + 1).getDisplayValue()).trim();

    const konfirmasi = ui.alert(
      'Konfirmasi Arsip Jamaah',
      'Arsipkan jamaah berikut?\n\n' + id + (nama ? ' — ' + nama : '') +
      '\n\nID dan QR Code tetap tersimpan untuk pemulihan.',
      ui.ButtonSet.YES_NO
    );
    if (konfirmasi !== ui.Button.YES) return;

    archiveJamaah_(id, pin);
    ui.alert('Arsip Jamaah', 'Jamaah ' + id + ' berhasil dipindahkan ke Arsip_Jamaah.', ui.ButtonSet.OK);
  } catch (err) {
    ui.alert('Arsip Jamaah Gagal', err && err.message ? err.message : String(err), ui.ButtonSet.OK);
  }
}

function archiveJamaah_(id, pin, adminAuthorized) {
  if (adminAuthorized !== true) pastikanPINArsip_(pin);

  const cleanId = String(id || '').trim();
  if (!cleanId) throw new Error('ID jamaah kosong.');

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sh = getSheet_(CONFIG.SHEET_JAMAAH);
    const ar = getSheet_(CONFIG.SHEET_ARSIP);
    if (!sh || !ar) throw new Error('Sheet Jamaah_Tetap atau Arsip_Jamaah tidak ditemukan.');

    const sourceMap = headerMap_(sh);
    if (sourceMap.ID_Jamaah === undefined) {
      throw new Error('Kolom ID_Jamaah tidak ditemukan pada Jamaah_Tetap.');
    }

    const lastRow = sh.getLastRow();
    if (lastRow < 2) throw new Error('Belum ada data jamaah untuk diarsipkan.');

    const ids = sh.getRange(2, sourceMap.ID_Jamaah + 1, lastRow - 1, 1).getDisplayValues();
    const sourceMatches = [];
    ids.forEach((r, i) => {
      if (String(r[0] || '').trim() === cleanId) sourceMatches.push(i + 2);
    });
    if (sourceMatches.length !== 1) {
      throw new Error(sourceMatches.length
        ? 'ID jamaah ditemukan lebih dari satu kali di Jamaah_Tetap.'
        : 'ID jamaah tidak ditemukan di Jamaah_Tetap.');
    }

    const sourceRow = sourceMatches[0];
    const sourceLastCol = sh.getLastColumn();
    const sourceValues = sh.getRange(sourceRow, 1, 1, sourceLastCol).getValues()[0];
    const sourceHeaders = sh.getRange(1, 1, 1, sourceLastCol)
      .getDisplayValues()[0].map(v => String(v || '').trim());

    // Arsip harus memiliki kolom QR_Code walaupun kolom itu belum ada pada sheet sumber.
    let archiveHeaders = ar.getRange(1, 1, 1, Math.max(ar.getLastColumn(), 1))
      .getDisplayValues()[0].map(v => String(v || '').trim());
    const requiredHeaders = sourceHeaders.concat(['QR_Code', 'Tanggal_Diarsipkan'])
      .filter((v, i, arr) => v && arr.indexOf(v) === i);
    const missingHeaders = requiredHeaders.filter(h => archiveHeaders.indexOf(h) === -1);
    if (missingHeaders.length) {
      const firstNewCol = Math.max(ar.getLastColumn(), 1) + 1;
      ar.getRange(1, firstNewCol, 1, missingHeaders.length).setValues([missingHeaders]);
    }

    const archiveMap = headerMap_(ar);
    if (archiveMap.ID_Jamaah === undefined ||
        archiveMap.QR_Code === undefined ||
        archiveMap.Tanggal_Diarsipkan === undefined) {
      throw new Error('Kolom ID_Jamaah, QR_Code, atau Tanggal_Diarsipkan tidak tersedia di Arsip_Jamaah.');
    }

    // Jika proses sebelumnya sudah sempat membuat baris arsip, gunakan baris itu.
    const archiveLastRow = ar.getLastRow();
    const archivedMatches = [];
    if (archiveLastRow >= 2) {
      ar.getRange(2, archiveMap.ID_Jamaah + 1, archiveLastRow - 1, 1)
        .getDisplayValues().forEach((r, i) => {
          if (String(r[0] || '').trim() === cleanId) archivedMatches.push(i + 2);
        });
    }
    if (archivedMatches.length > 1) {
      throw new Error('ID jamaah tercatat lebih dari satu kali di Arsip_Jamaah. Periksa duplikasi sebelum melanjutkan.');
    }

    const isExistingArchive = archivedMatches.length === 1;
    const targetRow = isExistingArchive ? archivedMatches[0] : Math.max(ar.getLastRow() + 1, 2);
    const output = new Array(ar.getLastColumn()).fill('');
    Object.keys(sourceMap).forEach(header => {
      if (header !== 'QR_Code' && archiveMap[header] !== undefined) {
        output[archiveMap[header]] = sourceValues[sourceMap[header]];
      }
    });
    // Jangan menimpa tanggal arsip pada percobaan ulang.
    if (isExistingArchive) {
      output[archiveMap.Tanggal_Diarsipkan] = ar.getRange(targetRow, archiveMap.Tanggal_Diarsipkan + 1).getValue();
    } else {
      output[archiveMap.Tanggal_Diarsipkan] = new Date();
    }

    ar.getRange(targetRow, 1, 1, output.length).setValues([output]);

    // Buat ulang QR dari ID di baris arsip, tidak bergantung pada rumus atau gambar sumber.
    const archiveIdCell = ar.getRange(targetRow, archiveMap.ID_Jamaah + 1).getA1Notation();
    const qrFormula = '=IF(' + archiveIdCell + '="";"";IMAGE("https://quickchart.io/qr?text="&ENCODEURL(' +
      archiveIdCell + ')&"&size=400"))';
    ar.getRange(targetRow, archiveMap.QR_Code + 1).setFormula(qrFormula);
    SpreadsheetApp.flush();

    const copiedId = String(ar.getRange(targetRow, archiveMap.ID_Jamaah + 1).getDisplayValue()).trim();
    const copiedQrFormula = ar.getRange(targetRow, archiveMap.QR_Code + 1).getFormula();
    if (copiedId !== cleanId) {
      throw new Error('Verifikasi arsip gagal. Data di Jamaah_Tetap tetap dipertahankan.');
    }
    if (!copiedQrFormula || copiedQrFormula.indexOf('IMAGE(') === -1) {
      throw new Error('Data arsip tersimpan, tetapi rumus QR_Code gagal dibuat. Data sumber tetap dipertahankan.');
    }

    // Kosongkan isi baris, bukan menghapus struktur baris (deleteRow).
    // Ini menghindari kegagalan operasi penghapusan baris pada layanan Spreadsheet.
    try {
      sh.getRange(sourceRow, 1, 1, sourceLastCol).clearContent();
      SpreadsheetApp.flush();
      const remainingId = String(sh.getRange(sourceRow, sourceMap.ID_Jamaah + 1).getDisplayValue()).trim();
      if (remainingId === cleanId) {
        throw new Error('ID masih terbaca setelah baris dikosongkan. Periksa perlindungan sheet/rentang Jamaah_Tetap.');
      }
    } catch (clearError) {
      throw new Error(
        'Data dan rumus QR sudah tersimpan di Arsip_Jamaah, tetapi isi baris di Jamaah_Tetap belum dapat dikosongkan. ' +
        'Periksa izin edit atau perlindungan sheet/rentang. Detail: ' +
        (clearError && clearError.message ? clearError.message : clearError)
      );
    }

    try {
      initializeCounter_();
    } catch (counterError) {
      console.warn('Arsip berhasil, tetapi counter ID belum diperbarui: ' + counterError.message);
    }
    return true;
  } finally {
    lock.releaseLock();
  }
}

function menuPulihkanJamaah() {
  const ui = SpreadsheetApp.getUi();
  const ar = SpreadsheetApp.getActiveSheet();

  try {
    if (!ar || ar.getName() !== CONFIG.SHEET_ARSIP) {
      ui.alert('Pulihkan Jamaah', 'Buka sheet Arsip_Jamaah, lalu pilih satu baris jamaah yang akan dipulihkan.', ui.ButtonSet.OK);
      return;
    }

    const range = ar.getActiveRange();
    if (!range || range.getRow() < 2 || range.getNumRows() !== 1) {
      ui.alert('Pulihkan Jamaah', 'Pilih tepat satu baris data arsip, bukan baris judul.', ui.ButtonSet.OK);
      return;
    }

    const headers = headerMap_(ar);
    if (headers.ID_Jamaah === undefined) throw new Error('Kolom ID_Jamaah tidak ditemukan pada Arsip_Jamaah.');

    const row = range.getRow();
    const id = String(ar.getRange(row, headers.ID_Jamaah + 1).getDisplayValue()).trim();
    if (!id) {
      ui.alert('Pulihkan Jamaah', 'Baris yang dipilih tidak memiliki ID_Jamaah.', ui.ButtonSet.OK);
      return;
    }

    const pin = mintaOtorisasiArsip_(ui, 'Verifikasi PIN — Pulihkan Jamaah');
    if (pin === null) return;

    const nama = headers.Nama_Lengkap === undefined
      ? ''
      : String(ar.getRange(row, headers.Nama_Lengkap + 1).getDisplayValue()).trim();

    const konfirmasi = ui.alert(
      'Konfirmasi Pemulihan Jamaah',
      'Pulihkan jamaah berikut ke Jamaah_Tetap?\n\n' + id + (nama ? ' — ' + nama : '') +
      '\n\nID Jamaah dan QR Code lama akan tetap digunakan. Riwayat kehadiran tidak diubah.',
      ui.ButtonSet.YES_NO
    );
    if (konfirmasi !== ui.Button.YES) return;

    restoreJamaah_(id, pin);
    ui.alert('Pulihkan Jamaah', 'Jamaah ' + id + ' berhasil dikembalikan ke Jamaah_Tetap.', ui.ButtonSet.OK);
  } catch (err) {
    ui.alert('Pemulihan Jamaah Gagal', err && err.message ? err.message : String(err), ui.ButtonSet.OK);
  }
}

function restoreJamaah_(id, pin, adminAuthorized) {
  if (adminAuthorized !== true) pastikanPINArsip_(pin);

  const cleanId = String(id || '').trim();
  if (!cleanId) throw new Error('ID jamaah kosong.');

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ar = getSheet_(CONFIG.SHEET_ARSIP);
    const sh = getSheet_(CONFIG.SHEET_JAMAAH);
    if (!ar || !sh) throw new Error('Sheet Arsip_Jamaah atau Jamaah_Tetap tidak ditemukan.');

    const archiveMap = headerMap_(ar);
    if (archiveMap.ID_Jamaah === undefined) throw new Error('Kolom ID_Jamaah tidak ditemukan pada Arsip_Jamaah.');

    const archiveLastRow = ar.getLastRow();
    if (archiveLastRow < 2) throw new Error('Belum ada jamaah yang tersimpan di Arsip_Jamaah.');

    const ids = ar.getRange(2, archiveMap.ID_Jamaah + 1, archiveLastRow - 1, 1).getDisplayValues();
    const matches = [];
    ids.forEach((r, i) => {
      if (String(r[0] || '').trim() === cleanId) matches.push(i + 2);
    });
    if (matches.length !== 1) {
      throw new Error(matches.length ? 'ID jamaah ditemukan lebih dari satu kali di arsip.' : 'ID jamaah tidak ditemukan di arsip.');
    }

    const activeMap = headerMap_(sh);
    if (activeMap.ID_Jamaah === undefined) throw new Error('Kolom ID_Jamaah tidak ditemukan pada Jamaah_Tetap.');

    const activeLastRow = sh.getLastRow();
    if (activeLastRow >= 2) {
      const activeIds = sh.getRange(2, activeMap.ID_Jamaah + 1, activeLastRow - 1, 1).getDisplayValues();
      if (activeIds.some(r => String(r[0] || '').trim() === cleanId)) {
        throw new Error('ID jamaah sudah ada di Jamaah_Tetap. Data arsip tidak dihapus.');
      }
    }

    // Tambahkan header arsip yang belum ada di Jamaah_Tetap, kecuali metadata tanggal arsip.
    const archiveHeaders = ar.getRange(1, 1, 1, Math.max(ar.getLastColumn(), 1))
      .getDisplayValues()[0].map(v => String(v || '').trim()).filter(Boolean);
    const activeHeaders = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1))
      .getDisplayValues()[0].map(v => String(v || '').trim());
    const missingHeaders = archiveHeaders
      .filter(h => h && h !== 'Tanggal_Diarsipkan' && activeHeaders.indexOf(h) === -1);

    if (missingHeaders.length) {
      sh.getRange(1, Math.max(sh.getLastColumn(), 1) + 1, 1, missingHeaders.length)
        .setValues([missingHeaders]);
    }

    const refreshedActiveMap = headerMap_(sh);
    const sourceRow = matches[0];
    const archiveValues = ar.getRange(sourceRow, 1, 1, ar.getLastColumn()).getValues()[0];
    const output = new Array(sh.getLastColumn()).fill('');

    Object.keys(archiveMap).forEach(header => {
      if (header !== 'Tanggal_Diarsipkan' && header !== 'QR_Code' && refreshedActiveMap[header] !== undefined) {
        output[refreshedActiveMap[header]] = archiveValues[archiveMap[header]];
      }
    });

    const targetRow = Math.max(sh.getLastRow() + 1, 2);
    sh.getRange(targetRow, 1, 1, output.length).setValues([output]);

    // Buat ulang QR pada baris aktif berdasarkan ID jamaah yang dipulihkan.
    if (refreshedActiveMap.QR_Code === undefined) {
      sh.getRange(1, sh.getLastColumn() + 1).setValue('QR_Code');
    }
    const finalActiveMap = headerMap_(sh);
    const activeIdCell = sh.getRange(targetRow, finalActiveMap.ID_Jamaah + 1).getA1Notation();
    const activeQrFormula = '=IF(' + activeIdCell + '="";"";IMAGE("https://quickchart.io/qr?text="&ENCODEURL(' +
      activeIdCell + ')&"&size=400"))';
    sh.getRange(targetRow, finalActiveMap.QR_Code + 1).setFormula(activeQrFormula);
    SpreadsheetApp.flush();

    const restoredId = String(sh.getRange(targetRow, finalActiveMap.ID_Jamaah + 1).getDisplayValue()).trim();
    const restoredQrFormula = sh.getRange(targetRow, finalActiveMap.QR_Code + 1).getFormula();
    if (restoredId !== cleanId || !restoredQrFormula || restoredQrFormula.indexOf('IMAGE(') === -1) {
      sh.getRange(targetRow, 1, 1, sh.getLastColumn()).clearContent();
      throw new Error('Verifikasi pemulihan atau QR gagal. Data arsip tetap dipertahankan.');
    }

    ar.deleteRow(sourceRow);
    initializeCounter_();
    return true;
  } finally {
    lock.releaseLock();
  }
}

function menuAturPIN() {
const ui = SpreadsheetApp.getUi();
const r = ui.prompt('Atur Password Administrator', 'Password administrator baru minimal 8 karakter. Password ini juga memperbarui kredensial PIN kompatibilitas untuk fungsi administrasi lama:', ui.ButtonSet.OK_CANCEL);
if (r.getSelectedButton() !== ui.Button.OK) return;
const password = r.getResponseText();
if (password.length < 8 || password.length > 128) {
ui.alert('Password harus 8–128 karakter.');
return;
}
const props = PropertiesService.getScriptProperties();
const salt = Utilities.getUuid();
props.setProperty('STAFF_PASSWORD_SALT', salt);
props.setProperty('STAFF_PASSWORD_HASH', staffPinHash_(password, salt));
// Properti lama dipertahankan karena masih dipakai alur arsip dan pembuatan API key.
props.setProperty(CONFIG.STAFF_PIN_PROPERTY, password);
ui.alert('Password administrator berhasil diperbarui. Akun dan sesi petugas lainnya tidak berubah.');
}

function menuAturPinPiket() {
const ui = SpreadsheetApp.getUi();
const r = ui.prompt('Atur PIN Piket', 'PIN piket baru minimal 6 karakter:', ui.ButtonSet.OK_CANCEL);
if (r.getSelectedButton() !== ui.Button.OK) return;
const pin = r.getResponseText().trim();
if (pin.length < 6) {
ui.alert('PIN piket minimal 6 karakter.');
return;
}
PropertiesService.getScriptProperties().setProperty(CONFIG.PIKET_PIN_PROPERTY, pin);
ui.alert('PIN piket berhasil disimpan.');
}

function menuPeriksaCounter() {
const n = initializeCounter_();
Logger.log('ID terakhir: ' + n + '\nBerikutnya: ' + CONFIG.ID_PREFIX + String(n + 1).padStart(4, '0'));
}

function menuIsiIdJamaahLama() {
const ui = SpreadsheetApp.getUi();
const sh = getSheet_(CONFIG.SHEET_JAMAAH);
const last = sh.getLastRow();
if (last < 2) {
ui.alert('Belum ada data.');
return;
}
const vals = sh.getRange(2, 1, last - 1, 2).getDisplayValues();
let n = initializeCounter_();
let count = 0;

vals.forEach((r, i) => {
if (!r[0] && r[1]) {
n++;
sh.getRange(i + 2, 1).setNumberFormat('@').setValue(CONFIG.ID_PREFIX + String(n).padStart(4, '0'));
count++;
}
});

PropertiesService.getScriptProperties().setProperty(CONFIG.COUNTER_PROPERTY, String(n));
ui.alert('ID diisi: ' + count);
}

function menuRapikanDataJamaah() {
const ui = SpreadsheetApp.getUi();
const sh = getSheet_(CONFIG.SHEET_JAMAAH);
const lastRow = sh.getLastRow();
if (lastRow < 2) {
ui.alert('Belum ada data jamaah untuk dirapikan.');
return;
}
const m = headerMap_(sh);
const required = ['ID_Jamaah', 'Nama_Lengkap', 'Kelompok', 'Jenjang_Pengajian'];
const missing = required.filter(k => m[k] === undefined);
if (missing.length) {
ui.alert('Tidak dapat mengurutkan. Kolom tidak ditemukan: ' + missing.join(', '));
return;
}
const confirm = ui.alert(
'Rapikan Data Jamaah',
'Baris jamaah akan diurutkan berdasarkan Kelompok, Jenjang Pengajian, lalu Nama. Seluruh kolom dalam setiap baris dipindahkan bersama-sama sehingga ID Jamaah dan QR tidak dipisahkan dari pemiliknya. Riwayat Kehadiran tidak diubah.',
ui.ButtonSet.YES_NO
);
if (confirm !== ui.Button.YES) return;
rapikanDataJamaah_();
ui.alert('Data Jamaah_Tetap berhasil diurutkan. ID dan QR tetap berada pada baris jamaah masing-masing.');
}

function rapikanDataJamaah_() {
const sh = getSheet_(CONFIG.SHEET_JAMAAH);
const lastRow = sh.getLastRow();
const lastCol = sh.getLastColumn();
if (lastRow < 2 || lastCol < 1) return 0;
const m = headerMap_(sh);
['Nama_Lengkap', 'Kelompok', 'Jenjang_Pengajian'].forEach(k => {
if (m[k] === undefined) throw new Error('Kolom ' + k + ' tidak ditemukan.');
});
// Sort seluruh rentang baris, bukan kolom terpisah: ID, QR, dan data jamaah tetap satu kesatuan.
sh.getRange(2, 1, lastRow - 1, lastCol).sort([
{ column: m.Kelompok + 1, ascending: true },
{ column: m.Jenjang_Pengajian + 1, ascending: true },
{ column: m.Nama_Lengkap + 1, ascending: true }
]);
sh.setFrozenRows(1);
sh.getRange(1, 1, 1, lastCol)
.setFontWeight('bold')
.setBackground('#064E3B')
.setFontColor('#FDE68A')
.setHorizontalAlignment('center')
.setVerticalAlignment('middle');
sh.setRowHeight(1, 34);
const widths = {
ID_Jamaah: 105,
Nama_Lengkap: 220,
Kelompok: 150,
Dapukan: 150,
Jenjang_Pengajian: 145,
Jenis_Kelamin: 110,
QR_Code: 130
};
Object.keys(widths).forEach(k => {
if (m[k] !== undefined) sh.setColumnWidth(m[k] + 1, widths[k]);
});
if (!sh.getFilter() && lastRow >= 2) sh.getRange(1, 1, lastRow, lastCol).createFilter();
SpreadsheetApp.flush();
return lastRow - 1;
}

function menuProsesBanyakJamaah() {
const ui = SpreadsheetApp.getUi();
let sh;

try {
sh = getSheet_('Input_Jamaah');
} catch (e) {
ui.alert('Sheet Input_Jamaah tidak ditemukan.');
return;
}

const last = sh.getLastRow();
if (last < 2) {
ui.alert('Tidak ada data input.');
return;
}

const rows = sh.getRange(2, 1, last - 1, 6).getDisplayValues();
let ok = 0;
let skip = 0;
let fail = 0;

rows.forEach((r, i) => {
const row = i + 2;
if (String(r[4]).startsWith('Berhasil')) {
skip++;
return;
}
if (!r[0] && !r[1]) return;

try {
const gender = r[5] || '';
const x = addJamaah_(r[0], r[1], r[2], r[3], gender, false);
sh.getRange(row, 5).setValue('Berhasil - ' + x.id);
ok++;
} catch (e) {
sh.getRange(row, 5).setValue('Gagal: ' + e.message);
fail++;
}
});

if (ok > 0) {
try {
perbaruiLayoutQR_();
} catch (e) {
ui.alert('Jamaah berhasil ditambahkan, tetapi Layout_QR gagal diperbarui: ' + e.message);
return;
}
}

ui.alert(
'Selesai. Berhasil: ' + ok +
'; dilewati: ' + skip +
'; gagal: ' + fail +
'. Kolom F Input_Jamaah untuk L/P.'
);
}

function getEventOptions() {
return {
kelompok: Object.keys(EVENT_GROUP),
desa: Object.keys(EVENT_VILLAGE),
desaAcara: EVENT_VILLAGE
};
}

function validateEvent_(p) {
const level = String((p && p.tingkatKegiatan) || '').trim();
const kind = String((p && p.jenisKegiatan) || '').trim();
const name = String((p && p.namaAcara) || '').trim();
let rule;

if (level === 'Kelompok') {
rule = EVENT_GROUP[name];
if (!rule) throw new Error('Pilihan kegiatan kelompok tidak valid.');
} else if (level === 'Desa') {
rule = EVENT_VILLAGE[kind] && EVENT_VILLAGE[kind][name];
if (!rule) throw new Error('Pilihan kegiatan desa tidak valid (' + (kind || '-') + ' - ' + (name || '-') + ').');
} else {
throw new Error('Tingkat kegiatan harus Kelompok atau Desa.');
}

return { tingkat: level, jenis: kind, nama: name, rule };
}

function isMuslimunParentRepresentative_(person,p,event,now,lookupCache) {
  if (!event || event.nama!=='MUSLIMUN') return false;
  const checkDate=(p && p.tanggal)?new Date(normalizeDate_(p.tanggal)+'T12:00:00+07:00'):(now||new Date());
  const schedule=findMatchingAttendanceSchedule_(p||{},event,person,checkDate,lookupCache);
  const parentIds = lookupCache && lookupCache.parentRepresentativeIdsBySchedule ? lookupCache.parentRepresentativeIdsBySchedule.get(String(schedule && schedule.Jadwal_ID || '').trim()) : null;
  if (schedule && parentIds) return parentIds.has(String(person.id || '').trim());
  if (schedule && lookupCache && lookupCache.parentRepresentativeIdsBySchedule) return false;
  const assignments = lookupCache && lookupCache.assignments ? lookupCache.assignments : readObjects_(CONFIG.SHEET_MUSLIMUN);
  return !!(schedule && assignments.some(x=>String(x.Jadwal_ID||'').trim()===String(schedule.Jadwal_ID||'').trim() && String(x.ID_Jamaah||'').trim()===String(person.id||'').trim() && String(x.Kriteria||'')==='Perwakilan Orang Tua'));
}
function isMuslimunParticipantAssigned_(person, p, event, now, lookupCache) {
  if (!event || event.nama !== 'MUSLIMUN') return true;
  const checkDate=(p && p.tanggal) ? new Date(normalizeDate_(p.tanggal)+'T12:00:00+07:00') : (now||new Date());
  const schedule=findMatchingAttendanceSchedule_(p||{},event,person,checkDate,lookupCache);
  if (!schedule) return false;
  const assignedIds = lookupCache && lookupCache.assignmentsBySchedule ? lookupCache.assignmentsBySchedule.get(String(schedule.Jadwal_ID || '').trim()) : null;
  if (assignedIds) return assignedIds.has(String(person.id || '').trim());
  const assignments = lookupCache && lookupCache.assignments ? lookupCache.assignments : readObjects_(CONFIG.SHEET_MUSLIMUN);
  return assignments.some(x=>String(x.Jadwal_ID||'').trim()===String(schedule.Jadwal_ID||'').trim() && String(x.ID_Jamaah||'').trim()===String(person.id||'').trim());
}
function isScheduledParticipantAssigned_(person,p,event,now,lookupCache) {
  const checkDate=(p && p.tanggal)?new Date(normalizeDate_(p.tanggal)+'T12:00:00+07:00'):(now||new Date());
  const schedule=findMatchingAttendanceSchedule_(p||{},event,person,checkDate,lookupCache);
  if(!schedule) return true;
  const assignedIds = lookupCache && lookupCache.assignmentsBySchedule ? lookupCache.assignmentsBySchedule.get(String(schedule.Jadwal_ID || '').trim()) : null;
  if (lookupCache && lookupCache.assignmentsBySchedule) {
    if (!assignedIds || !assignedIds.size) return true;
    return assignedIds.has(String(person.id || '').trim());
  }
  const assignments = lookupCache && lookupCache.assignments ? lookupCache.assignments : readObjects_(CONFIG.SHEET_MUSLIMUN);
  const rows=assignments.filter(x=>String(x.Jadwal_ID||'').trim()===String(schedule.Jadwal_ID||'').trim());
  if(!rows.length) return true;
  return rows.some(x=>String(x.ID_Jamaah||'').trim()===String(person.id||'').trim());
}

function validatePersonForEvent_(person, event, p) {
const r = event.rule;
if (event.nama === 'MUSLIMUN' && !isMuslimunParticipantAssigned_(person,p,event)) {
  throw new Error(person.nama + ' belum ditetapkan sebagai peserta wajib hadir MUSLIMUN untuk kelompok dan jadwal ini. Hubungi Administrator.');
}
if (event.nama !== 'MUSLIMUN' && !isScheduledParticipantAssigned_(person,p,event)) {
  throw new Error(person.nama + ' tidak termasuk daftar peserta wajib hadir yang ditetapkan untuk jadwal ini.');
}
const personLevel = String(person.jenjang || '').trim().toLocaleLowerCase('id');
const allowedLevels = (r.jenjang || []).map(x => String(x || '').trim().toLocaleLowerCase('id'));
if (!allowedLevels.includes(personLevel)) {
throw new Error(person.nama + ' tidak memenuhi syarat jenjang untuk acara ' + event.nama + '.');
}
if (!hasEligibleDapukanForEvent_(person, event)) {
throw new Error(person.nama + ' tidak memiliki dapukan yang memenuhi syarat untuk acara ' + event.nama + '.');
}
if (r.gender && String(person.jenisKelamin || '').toUpperCase() !== r.gender) {
throw new Error(
'Acara ' + event.nama + ' khusus peserta ' +
(r.gender === 'P' ? 'perempuan' : 'laki-laki') +
'. Data jenis kelamin jamaah perlu dilengkapi/perbaiki.'
);
}
}

/**
 * Validasi absensi wajib mengacu pada Jadwal_Amrin yang cocok.
 * Jendela absensi dibuka tepat 60 menit sebelum Waktu_Mulai.
 * Nilai permanen: In Time, On Time, atau Terlambat.
 */
function validateAttendanceTime_(p, ev, person, now) {
  now = now || new Date();
  const schedule = findMatchingAttendanceSchedule_(p || {}, ev, person, now);
  if (!schedule) {
    throw new Error("Jadwal resmi untuk acara " + ev.nama + " tidak ditemukan pada Jadwal Amrin Jami'. Pastikan tanggal, wilayah, tingkat, jenis kegiatan, dan nama acara sesuai.");
  }
  const start = normalizeClockTime_(schedule.Waktu_Mulai);
  if (!start) {
    throw new Error('Jadwal acara ' + ev.nama + ' ditemukan, tetapi Waktu_Mulai belum diatur. Lengkapi jadwal sebelum membuka absensi.');
  }
  const today = Utilities.formatDate(now, CONFIG.TIMEZONE, 'yyyy-MM-dd');
  const startAt = new Date(today + 'T' + start + ':00+07:00');
  const openAt = new Date(startAt.getTime() - 60 * 60 * 1000);
  if (now.getTime() < openAt.getTime()) {
    const openClock = Utilities.formatDate(openAt, CONFIG.TIMEZONE, 'HH:mm');
    throw new Error('Absensi acara ' + ev.nama + ' belum dibuka. Absensi dibuka pukul ' + openClock + ' WIB, tepat 1 jam sebelum acara dimulai pukul ' + start + ' WIB.');
  }
  return classifyAttendanceTiming_(Utilities.formatDate(now, CONFIG.TIMEZONE, 'HH:mm'), start);
}

function classifyAttendanceTiming_(attendanceClock, startClock) {
  const actual = clockMinutes_(attendanceClock);
  const start = clockMinutes_(startClock);
  if (!Number.isFinite(actual) || !Number.isFinite(start)) throw new Error('Waktu absensi atau waktu mulai jadwal tidak valid.');
  // Sebelum jam mulai tetap In Time. Jam mulai sampai 30 menit setelahnya
  // (inklusif) adalah On Time; lewat dari 30 menit menjadi Terlambat.
  if (actual < start) return 'In Time';
  if (actual <= start + 30) return 'On Time';
  return 'Terlambat';
}

function weekdayOccurrenceLabel_(isoDate) {
  const m = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return 'Pertemuan';
  const year = Number(m[1]), month = Number(m[2]), day = Number(m[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const ordinal = Math.floor((day - 1) / 7) + 1;
  return days[d.getUTCDay()] + ' ke-' + ordinal;
}

function formatAttendanceDateTime_(record) {
  record = record || {};
  const actualRaw = String(record.Waktu_Hadir_Sebenarnya || '').trim();
  const inputRaw = String(record.Timestamp || '').trim();
  const raw = actualRaw || inputRaw;
  let m = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  let date = '', clock = '';
  if (m) {
    date = m[3] + '-' + String(m[2]).padStart(2, '0') + '-' + String(m[1]).padStart(2, '0');
    clock = String(m[4]).padStart(2, '0') + ':' + m[5] + (m[6] ? ':' + m[6] : '');
  } else {
    m = raw.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (m) { date = m[1] + '-' + m[2] + '-' + m[3]; clock = String(m[4]).padStart(2, '0') + ':' + m[5] + (m[6] ? ':' + m[6] : ''); }
  }
  if (!date) date = normalizeDate_(record.Tanggal) || normalizeDate_(actualRaw) || normalizeDate_(inputRaw);
  if (!clock) clock = attendanceClockDisplay_(actualRaw) || attendanceClockDisplay_(inputRaw);
  if (!date) return clock ? clock + ' WIB' : '-';
  const parts = date.split('-').map(Number);
  const months = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
  return String(parts[2]).padStart(2, '0') + ' ' + months[parts[1] - 1] + ' ' + parts[0] + (clock ? ' • ' + clock + ' WIB' : '');
}

function clockMinutes_(clock) {
  const m = String(clock || '').match(/^(\d{2}):(\d{2})$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
}

function minutesClock_(minutes) {
  minutes = ((minutes % 1440) + 1440) % 1440;
  return String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0');
}

function buildManualEligibilityLookupCache_(p, ev, now) {
  const date = Utilities.formatDate(now || new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd');
  const allSchedules = readScheduleObjects_();
  const assignments = readObjects_(CONFIG.SHEET_MUSLIMUN);
  const schedulesById = new Map();
  const schedulesByRegion = new Map();
  const assignmentsBySchedule = new Map();
  const parentRepresentativeIdsBySchedule = new Map();
  const assignmentScheduleIdsByPerson = new Map();

  allSchedules.forEach(row => {
    const id = String(row.Jadwal_ID || '').trim();
    if (id) schedulesById.set(id, row);
    if (normalizeDate_(row.Tanggal) !== date ||
        String(row.Tingkat_Kegiatan || '').trim() !== String(ev.tingkat || '').trim() ||
        String(row.Jenis_Kegiatan || '').trim() !== String(ev.jenis || '').trim() ||
        String(row.Nama_Acara || '').trim() !== String(ev.nama || '').trim()) return;
    const region = String(row.Wilayah || '').trim();
    if (!schedulesByRegion.has(region)) schedulesByRegion.set(region, []);
    schedulesByRegion.get(region).push(row);
  });

  const byStartTime = (a, b) => String(normalizeClockTime_(a.Waktu_Mulai) || '')
    .localeCompare(String(normalizeClockTime_(b.Waktu_Mulai) || ''));
  schedulesByRegion.forEach(rows => rows.sort(byStartTime));

  assignments.forEach(row => {
    const scheduleId = String(row.Jadwal_ID || '').trim();
    const personId = String(row.ID_Jamaah || '').trim();
    if (scheduleId) {
      if (!assignmentsBySchedule.has(scheduleId)) assignmentsBySchedule.set(scheduleId, new Set());
      if (personId) assignmentsBySchedule.get(scheduleId).add(personId);
      if (personId && String(row.Kriteria || '') === 'Perwakilan Orang Tua') {
        if (!parentRepresentativeIdsBySchedule.has(scheduleId)) parentRepresentativeIdsBySchedule.set(scheduleId, new Set());
        parentRepresentativeIdsBySchedule.get(scheduleId).add(personId);
      }
    }
    if (personId) {
      if (!assignmentScheduleIdsByPerson.has(personId)) assignmentScheduleIdsByPerson.set(personId, new Set());
      if (scheduleId) assignmentScheduleIdsByPerson.get(personId).add(scheduleId);
    }
  });

  return { date, schedules: allSchedules, assignments, schedulesById, schedulesByRegion,
    assignmentsBySchedule, parentRepresentativeIdsBySchedule, assignmentScheduleIdsByPerson };
}

function findMatchingAttendanceSchedule_(p, ev, person, now, lookupCache) {
  if (!ev) return null;
  p = p || {};
  const date = Utilities.formatDate(now || new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd');
  const allRows = lookupCache && lookupCache.schedules ? lookupCache.schedules : readScheduleObjects_();
  const requestedId = String(p.jadwalId || '').trim();
  if (requestedId) {
    const requested = lookupCache && lookupCache.schedulesById
      ? lookupCache.schedulesById.get(requestedId)
      : allRows.find(row => String(row.Jadwal_ID || '').trim() === requestedId);
    return requested && normalizeDate_(requested.Tanggal) === date &&
      String(requested.Tingkat_Kegiatan || '').trim() === String(ev.tingkat || '').trim() &&
      String(requested.Jenis_Kegiatan || '').trim() === String(ev.jenis || '').trim() &&
      String(requested.Nama_Acara || '').trim() === String(ev.nama || '').trim() ? requested : null;
  }

  const sessionNo = Math.max(1, Number(p.sesiKe) || 1);
  if (ev.nama === 'MUSLIMUN' && person && person.id) {
    const assignedIds = lookupCache && lookupCache.assignmentScheduleIdsByPerson
      ? (lookupCache.assignmentScheduleIdsByPerson.get(String(person.id).trim()) || new Set())
      : new Set((lookupCache && lookupCache.assignments ? lookupCache.assignments : readObjects_(CONFIG.SHEET_MUSLIMUN))
        .filter(x => String(x.ID_Jamaah || '').trim() === String(person.id).trim())
        .map(x => String(x.Jadwal_ID || '').trim()));
    const assignedSchedules = allRows.filter(row => assignedIds.has(String(row.Jadwal_ID || '').trim()) &&
      normalizeDate_(row.Tanggal) === date &&
      String(row.Tingkat_Kegiatan || '').trim() === String(ev.tingkat || '').trim() &&
      String(row.Jenis_Kegiatan || '').trim() === String(ev.jenis || '').trim() &&
      String(row.Nama_Acara || '').trim() === String(ev.nama || '').trim())
      .sort((a, b) => String(normalizeClockTime_(a.Waktu_Mulai) || '').localeCompare(String(normalizeClockTime_(b.Waktu_Mulai) || '')));
    if (assignedSchedules.length) return assignedSchedules[sessionNo - 1] || assignedSchedules[0];
  }

  const region = ev.tingkat === 'Desa' ? 'Desa Indihiang' : String((person && person.kelompok) || p.kelompok || '').trim();
  if (!region) return null;
  if (lookupCache && lookupCache.schedulesByRegion) {
    const rows = lookupCache.schedulesByRegion.get(region) || [];
    return rows[sessionNo - 1] || null;
  }
  const rows = allRows.filter(row => normalizeDate_(row.Tanggal) === date &&
    String(row.Wilayah || '').trim() === region &&
    String(row.Tingkat_Kegiatan || '').trim() === String(ev.tingkat || '').trim() &&
    String(row.Jenis_Kegiatan || '').trim() === String(ev.jenis || '').trim() &&
    String(row.Nama_Acara || '').trim() === String(ev.nama || '').trim())
    .sort((a, b) => String(normalizeClockTime_(a.Waktu_Mulai) || '').localeCompare(String(normalizeClockTime_(b.Waktu_Mulai) || '')));
  return rows[sessionNo - 1] || null;
}

function getAttendanceSessionOptions(p) {
  p = p || {};
  validateAnySessionToken_(p.token, isPiketEvent_(p));
  const ev = validateEvent_(p);
  const today = Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd');
  const rows = readScheduleObjects_().filter(row => normalizeDate_(row.Tanggal) === today &&
    String(row.Tingkat_Kegiatan || '').trim() === ev.tingkat &&
    String(row.Jenis_Kegiatan || '').trim() === ev.jenis && String(row.Nama_Acara || '').trim() === ev.nama)
    .sort((a,b) => String(normalizeClockTime_(a.Waktu_Mulai)||'').localeCompare(String(normalizeClockTime_(b.Waktu_Mulai)||'')));
  const byRegion = {};
  rows.forEach(row => { const region=String(row.Wilayah||'').trim(); if(!byRegion[region]) byRegion[region]=[]; byRegion[region].push(row); });
  const maxSessions = Math.max(0, ...Object.values(byRegion).map(list=>list.length));
  return {tanggal:today, sessions:Array.from({length:maxSessions},(_,i)=>({sesiKe:i+1,label:'Sesi '+(i+1)})), hasSchedule:rows.length>0};
}

/**
 * Pembacaan khusus jadwal agar Waktu_Mulai/Waktu_Selesai tetap berupa
 * nilai asli Google Sheets (Date/angka), tidak hilang akibat format tampilan.
 */
function readScheduleObjects_() {
  const sh = getSheet_(CONFIG.SHEET_JADWAL);
  const lastRow = sh.getLastRow();
  const lastCol = sh.getLastColumn();
  if (lastRow < 2 || lastCol < 1) return [];

  const headers = sh.getRange(1, 1, 1, lastCol)
    .getDisplayValues()[0].map(value => String(value || '').trim());
  const values = sh.getRange(2, 1, lastRow - 1, lastCol).getValues();

  return values.map(row => {
    const obj = {};
    headers.forEach((header, index) => {
      if (header) obj[header] = row[index];
    });
    return obj;
  });
}

function ensureAttendanceColumns_(sheet) {
  const headers = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1))
    .getDisplayValues()[0].map(value => String(value).trim());
  ['Ketepatan_Waktu', 'Waktu_Hadir_Sebenarnya', 'Jenis_Input', 'Alasan_Absensi_Susulan', 'Metode_Kehadiran', 'Alasan_SDC', 'SDC_Request_ID', 'Diverifikasi_Oleh', 'Waktu_Verifikasi', 'Jadwal_ID'].forEach(name => {
    if (!headers.includes(name)) sheet.getRange(1, sheet.getLastColumn() + 1).setValue(name);
  });
  ensureOfficerColumn_(sheet);
}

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
    if (ev.nama !== 'MUSLIMUN' || !isMuslimunParentRepresentative_(person, p, ev, now, lookupCache)) {
      return 'Di luar wilayah tugas petugas';
    }
  }
  const personLevel = String(person.jenjang || '').trim().toLocaleLowerCase('id');
  const allowedLevels = (ev.rule.jenjang || []).map(x => String(x || '').trim().toLocaleLowerCase('id'));
  if (!allowedLevels.includes(personLevel)) return 'Jenjang tidak sesuai acara';
  if (!hasEligibleDapukanForEvent_(person, ev)) return 'Dapukan tidak memenuhi ketentuan acara';
  if (ev.rule.gender && String(person.jenisKelamin || '').trim().toUpperCase() !== ev.rule.gender) {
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
  const ev = validateEvent_(p);
  if (session.role === 'petugas' && session.scope !== 'Desa Indihiang' && (ev.tingkat !== 'Kelompok')) {
    throw new Error('Akun ini hanya boleh mengabsen kegiatan kelompoknya.');
  }
  const today = Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd');
  const now = new Date();
  const allPeople = getJamaahList();
  // Muat jadwal dan penetapan satu kali untuk seluruh evaluasi jamaah.
  // Ini menghindari pembacaan Google Sheets berulang di dalam loop peserta.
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
  const statusById = {};
  readObjectsByDate_(CONFIG.SHEET_ABSEN, today, 'Tanggal').forEach(row => {
    const id = String(row.ID_Jamaah || '').trim();
    if (!id || !eligibleIds.has(id)) return;
    if (normalizeDate_(row.Tanggal) !== today || String(row.Nama_Acara || '').trim() !== ev.nama) return;
    const person = eligibleById.get(id);
    const schedule = findMatchingAttendanceSchedule_(p, ev, person, now, lookupCache);
    const rowScheduleId = String(row.Jadwal_ID || '').trim();
    if (schedule && rowScheduleId && rowScheduleId !== String(schedule.Jadwal_ID || '').trim()) return;
    if (schedule && !rowScheduleId) {
      const sameRegion = lookupCache.schedules.filter(x => normalizeDate_(x.Tanggal) === today &&
        String(x.Wilayah || '').trim() === (ev.tingkat === 'Desa' ? 'Desa Indihiang' : String(person.kelompok || '').trim()) &&
        String(x.Nama_Acara || '').trim() === ev.nama);
      if (sameRegion.length > 1) return;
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

  const ids = Array.isArray(p.ids)
    ? p.ids.map(id => String(id || '').trim()).filter(Boolean)
    : [];
  if (!ids.length) throw new Error('Pilih minimal satu jamaah untuk dicatat.');
  if (ids.length > 300) throw new Error('Maksimal 300 jamaah dalam satu kali penyimpanan.');

  const uniqueIds = Array.from(new Set(ids));
  if (uniqueIds.length !== ids.length) throw new Error('Daftar pilihan memuat ID jamaah ganda.');

  if (CONFIG.ENABLE_GEOFENCE) validateLocation_(p.lat, p.lng);
  const ev = validateEvent_(p);

  const peopleById = new Map(getJamaahList().map(person => [person.id, person]));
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
function submitAttendanceMakeup(p) {
  p = p || {};
  const ev = validateEvent_(p);
  const session = validateAnySessionToken_(p.token, isPiketEvent_(p));
  const type = p.tipePeserta === 'tamu' ? 'tamu' : 'jamaah';
  const person = type === 'tamu' ? findTamu_(p.id) : findJamaah_(p.id);
  if (!person) throw new Error('Data peserta tidak ditemukan.');
  if (type === 'jamaah') {
    authorizeAttendanceScope_(session, p, person);
    validatePersonForEvent_(person, ev, p);
  } else {
    if (session.role === 'petugas' && session.scope !== 'Desa Indihiang') {
      throw new Error('Akun kelompok tidak dapat mencatat absensi susulan tamu.');
    }
    if (ev.rule.gender && String(person.jenisKelamin || '').toUpperCase() !== ev.rule.gender) {
      throw new Error('Tamu tidak memenuhi syarat jenis kelamin acara.');
    }
  }

  const date = String(p.tanggalHadir || '').trim();
  const clock = String(p.waktuHadir || '').trim();
  const reason = String(p.alasan || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Tanggal kehadiran sebenarnya wajib diisi dengan benar.');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(clock)) throw new Error('Waktu kehadiran sebenarnya wajib diisi dengan format HH:MM.');
  if (reason.length < 5) throw new Error('Alasan absensi susulan wajib diisi minimal 5 karakter.');
  if (reason.length > 500) throw new Error('Alasan absensi susulan maksimal 500 karakter.');

  const actual = new Date(date + 'T' + clock + ':00+07:00');
  const now = new Date();
  if (isNaN(actual.getTime()) || Utilities.formatDate(actual, CONFIG.TIMEZONE, 'yyyy-MM-dd') !== date) throw new Error('Tanggal atau waktu kehadiran tidak valid.');
  if (actual.getTime() > now.getTime()) throw new Error('Waktu hadir sebenarnya tidak boleh melebihi waktu sekarang.');

  const region = ev.tingkat === 'Desa'
    ? 'Desa Indihiang'
    : String((person && person.kelompok) || p.kelompok || '').trim();
  const matchingSchedules = readScheduleObjects_().filter(row =>
    normalizeDate_(row.Tanggal) === date && String(row.Wilayah || '').trim() === region &&
    String(row.Tingkat_Kegiatan || '').trim() === ev.tingkat && String(row.Jenis_Kegiatan || '').trim() === ev.jenis &&
    String(row.Nama_Acara || '').trim() === ev.nama
  ).sort((a,b)=>String(normalizeClockTime_(a.Waktu_Mulai)||'').localeCompare(String(normalizeClockTime_(b.Waktu_Mulai)||'')));
  const sessionNo = Math.max(1, Number(p.sesiKe) || 1);
  const schedule = matchingSchedules[sessionNo - 1] || null;
  if (!schedule) throw new Error('Absensi susulan ditolak. Jadwal Sesi ' + sessionNo + ' tidak ditemukan pada tanggal yang dipilih.');
  const makeupScheduleId = String(schedule.Jadwal_ID || '').trim();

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
      String(row.Nama_Acara || '').trim() === ev.nama && (String(row.Jadwal_ID || '').trim() === makeupScheduleId || (!row.Jadwal_ID && !makeupScheduleId))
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
if (CONFIG.ENABLE_GEOFENCE) validateLocation_(p.lat, p.lng);
const ev = validateEvent_(p);
const session = validateAnySessionToken_(p && p.token, isPiketEvent_(p));

if (type === 'jamaah') {
authorizeAttendanceScope_(session, p, person);
validatePersonForEvent_(person, ev, p);
} else if (ev.rule.gender && String(person.jenisKelamin || '').toUpperCase() !== ev.rule.gender) {
throw new Error('Tamu tidak memenuhi syarat jenis kelamin acara.');
}

const lock = LockService.getScriptLock();
lock.waitLock(30000);
try {
const now = new Date();
const today = Utilities.formatDate(now, CONFIG.TIMEZONE, 'yyyy-MM-dd');
const ketepatanWaktu = validateAttendanceTime_(p, ev, person, now);
const matchedSchedule = findMatchingAttendanceSchedule_(p, ev, person, now);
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

function appendObject_(sh, obj) {
const m = headerMap_(sh);
const row = new Array(sh.getLastColumn()).fill('');
let mapped = 0;
Object.keys(obj).forEach(k => {
if (m[k] !== undefined) {
row[m[k]] = obj[k];
mapped++;
}
});
if (!mapped) throw new Error('Tidak ada kolom yang cocok untuk menyimpan data pada sheet ' + sh.getName() + '.');
sh.appendRow(row);
return sh.getLastRow();
}

function submitPermission(p) {
  p = p || {};
  const source = String(p.source || 'mandiri') === 'petugas' ? 'petugas' : 'mandiri'; // UPDATE
  const accessType = String(p.accessType || 'menu') === 'link' ? 'link' : 'menu';
  let submitter = { name: 'Jamaah (Mandiri)', id: '' };

  // UPDATE: jalur Petugas memakai token login Admin/Petugas, bukan PIN Mandiri.
  if (source === 'petugas') {
    const session = validateAnySessionToken_(p.token, false);
    if (!['admin', 'petugas'].includes(String(session.role || ''))) throw new Error('Hanya Admin/Petugas yang boleh mengajukan melalui jalur Petugas.');
    submitter = { name: String(session.displayName || session.username || ''), id: String(session.username || '') };
  } else {
    // UPDATE: PIN hanya diminta ketika akses Mandiri sedang dikunci.
    const statusAkses = getPermissionAccessStatus(accessType);
    if (statusAkses.locked) validatePermissionSession_(p.permissionToken, accessType);
  }

  const j = findJamaah_(p.id);
  if (!j) throw new Error('Jamaah tidak ditemukan.');
  const status = String(p.status || '');
  if (!['Izin', 'Sakit'].includes(status)) throw new Error('Status hanya boleh Izin atau Sakit.');
  const reason = String(p.keterangan || '').trim();
  if (!reason || reason.length > 500) throw new Error('Keterangan wajib diisi, maksimal 500 karakter.');
  const donation = String(p.shodaqoh || '').trim();
  const method = String(p.caraPenyetoran || '').trim();
  if (donation && !['Titip ke Ulil Amri kelompok', 'Transfer ke rekening KU DESA'].includes(method)) throw new Error('Pilih cara penyetoran Shodaqoh yang valid.');
  if (!donation && method) throw new Error('Cara penyetoran hanya diisi jika Shodaqoh diisi.');

  const event = validateEvent_(p);
  const scheduleId = String(p.jadwalId || '').trim();
  if (!scheduleId) throw new Error('Jadwal resmi wajib dipilih.');
  const schedule = readObjects_(CONFIG.SHEET_JADWAL).find(row => String(row.Jadwal_ID || '').trim() === scheduleId);
  if (!schedule) throw new Error('Jadwal resmi tidak ditemukan. Muat ulang pilihan jadwal.');
  const region = event.tingkat === 'Desa' ? 'Desa Indihiang' : String(j.kelompok || '').trim();
  if (String(schedule.Wilayah || '').trim() !== region || String(schedule.Tingkat_Kegiatan || '').trim() !== event.tingkat || String(schedule.Jenis_Kegiatan || '').trim() !== event.jenis || String(schedule.Nama_Acara || '').trim() !== event.nama) {
    throw new Error('Jadwal yang dipilih tidak sesuai dengan jamaah dan acara. Pilih ulang jadwal resmi.');
  }
  const scheduleDate = normalizeDate_(schedule.Tanggal);
  if (!scheduleDate) throw new Error('Tanggal pada jadwal resmi belum valid.');
  // UPDATE: pakai seluruh aturan penetapan peserta yang juga dipakai absensi.
  validatePersonForEvent_(j, event, Object.assign({}, p, { tanggal: scheduleDate }));
  if (source === 'petugas') authorizeAttendanceScope_(validateAnySessionToken_(p.token, false), Object.assign({}, p, { tanggal: scheduleDate }), j);

  return savePermission_(j, status, reason, donation, method, Object.assign({}, p, {
    jadwalId: scheduleId, tanggalJadwal: scheduleDate, source, submitterName: submitter.name, submitterId: submitter.id
  }));
}

function savePermission_(j, status, reason, donation, method, extra) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sh = getSheet_(CONFIG.SHEET_ABSEN);
    const rows = readObjects_(CONFIG.SHEET_ABSEN);
    const scheduleId = String(extra && extra.jadwalId || '').trim();
    const tanggal = String(extra && extra.tanggalJadwal || '').trim();
    const namaAcara = String(extra && extra.namaAcara || '');
    const tingkatKegiatan = String(extra && extra.tingkatKegiatan || '');
    const jenisKegiatan = String(extra && extra.jenisKegiatan || '');
    if (!scheduleId || !tanggal) throw new Error('Jadwal resmi tidak lengkap. Pengajuan tidak disimpan.');

    // UPDATE: satu jamaah hanya boleh memiliki satu status untuk satu Jadwal_ID.
    const sameSchedule = rows.filter(x => String(x.ID_Jamaah || '').trim() === j.id && String(x.Jadwal_ID || '').trim() === scheduleId);
    if (sameSchedule.some(x => String(x.Status || '').trim() === 'Hadir')) throw new Error('Jamaah sudah tercatat Hadir pada jadwal ini. Izin/Sakit tidak dapat ditambahkan.');
    if (sameSchedule.some(x => ['Izin', 'Sakit'].includes(String(x.Status || '').trim()))) throw new Error('Perizinan jamaah untuk jadwal ini sudah tercatat.');

    appendObject_(sh, {
      Timestamp: new Date(),
      Tanggal: tanggal,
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
      Shodaqoh: donation,
      Cara_Penyetoran: method,
      Jadwal_ID: scheduleId, // UPDATE
      Sumber_Perizinan: extra.source === 'petugas' ? 'Petugas' : 'Mandiri', // UPDATE
      Diajukan_Oleh: String(extra.submitterName || 'Jamaah (Mandiri)'), // UPDATE
      ID_Pengaju: String(extra.submitterId || '') // UPDATE
    });

    return { success: true, message: 'Perizinan ' + status + ' berhasil dicatat.', id: j.id, nama: j.nama, jadwalId: scheduleId };
  } finally {
    lock.releaseLock();
  }
}

function normalizeClockTime_(value) {
  if (value === null || value === undefined || value === '') return '';

  // Nilai waktu Google Sheets dapat berupa objek Date.
  if (value instanceof Date && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, CONFIG.TIMEZONE, 'HH:mm');
  }

  // Beberapa sel waktu tersimpan sebagai pecahan satu hari (0 sampai kurang dari 1).
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (value >= 0 && value < 1) {
      const minutes = Math.round(value * 24 * 60) % (24 * 60);
      return String(Math.floor(minutes / 60)).padStart(2, '0') + ':' +
        String(minutes % 60).padStart(2, '0');
    }
    return '';
  }

  let s = String(value).trim().replace(/\u00a0/g, ' ').replace(/\s+/g, ' ');
  if (!s) return '';

  // Mendukung HH:mm, HH:mm:ss, HH.mm, serta format 12 jam AM/PM.
  const m = s.match(/^(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?\s*(AM|PM)?(?:\s*WIB)?$/i);
  if (!m) return '';

  let hour = Number(m[1]);
  const minute = Number(m[2]);
  const meridiem = String(m[4] || '').toUpperCase();

  if (minute > 59 || hour > (meridiem ? 12 : 23) || (meridiem && hour < 1)) return '';
  if (meridiem === 'AM') hour = hour === 12 ? 0 : hour;
  if (meridiem === 'PM') hour = hour === 12 ? 12 : hour + 12;

  return String(hour).padStart(2, '0') + ':' + String(minute).padStart(2, '0');
}

function attendanceScheduleStatus_(record, scheduleRows) {
  record = record || {};
  if (String(record.Jenis_Input || '').trim() === 'SDC' || String(record.Metode_Kehadiran || '').trim() === 'Hadir via SDC') return 'Via SDC';
  const stored = String(record.Ketepatan_Waktu || '').trim();

  const date = normalizeDate_(record.Tanggal);
  const level = String(record.Tingkat_Kegiatan || '').trim();
  const kind = String(record.Jenis_Kegiatan || '').trim();
  const name = String(record.Nama_Acara || '').trim();
  const region = level === 'Desa' ? 'Desa Indihiang' : String(record.Kelompok || '').trim();

  const schedule = (scheduleRows || []).find(x =>
    normalizeDate_(x.Tanggal) === date &&
    String(x.Wilayah || '').trim() === region &&
    String(x.Tingkat_Kegiatan || '').trim() === level &&
    String(x.Jenis_Kegiatan || '').trim() === kind &&
    String(x.Nama_Acara || '').trim() === name
  );

  if (!schedule) {
    return stored === 'Hadir Terlambat'
      ? 'Terlambat'
      : (stored === 'Hadir Tepat Waktu' ? 'On Time' : 'Jadwal belum tersinkron');
  }

  const start = normalizeClockTime_(schedule.Waktu_Mulai);
  if (!start) return 'Waktu mulai jadwal belum diatur';

  // Normalisasi waktu absensi ke format HH:mm sebelum dibandingkan.
  // Satu catatan dengan format waktu lama/tidak valid tidak boleh
  // menggagalkan seluruh rekap peserta.
  const attendanceRaw =
    attendanceClockDisplay_(record.Waktu_Hadir_Sebenarnya) ||
    attendanceClockDisplay_(record.Timestamp) ||
    record.Waktu_Hadir_Sebenarnya ||
    record.Timestamp;

  const attendanceTime = normalizeClockTime_(attendanceRaw);
  if (!attendanceTime) return 'Waktu absensi tidak terbaca';

  try {
    return classifyAttendanceTiming_(attendanceTime, start);
  } catch (err) {
    console.warn(
      'Ketepatan waktu tidak dapat dihitung untuk catatan ' +
      String(record.ID_Jamaah || record.ID_Tamu || '') +
      ' tanggal ' + String(record.Tanggal || '') +
      ': ' + (err && err.message ? err.message : err)
    );
    return 'Waktu absensi/jadwal tidak valid';
  }
}

function isScheduledEventElapsed_(row, today, nowClock) {
const date = normalizeDate_(row.Tanggal);
if (!date) return false;
if (date < today) return true;
if (date > today) return false;
const start = normalizeClockTime_(row.Waktu_Mulai);
return !!start && start <= nowClock;
}

function getDashboard(p) {
p = p || {};
const people = getJamaahList();
const now = new Date();
const today = Utilities.formatDate(now, CONFIG.TIMEZONE, 'yyyy-MM-dd');
const nowClock = Utilities.formatDate(now, CONFIG.TIMEZONE, 'HH:mm');
const scheduleRows = readObjects_(CONFIG.SHEET_JADWAL);
const jumlahAcaraBerjalan = scheduleRows.filter(x => isScheduledEventElapsed_(x, today, nowClock)).length;
const rows = readObjects_(CONFIG.SHEET_ABSEN).filter(
x => normalizeDate_(x.Tanggal) === today && String(x.Nama_Acara || '') !== 'Perizinan Mandiri'
);
const current = rows.reduce((a, x) => {
a[String(x.ID_Jamaah)] = x;
return a;
}, {});
const groups = {};
const levels = {};

JENJANG_URUTAN.forEach(j => {
levels[j] = blankStats_(j);
});

people.forEach(p => {
const g = p.kelompok || 'Belum Dikelompokkan';
const l = p.jenjang || 'Belum Ditentukan';
if (!groups[g]) groups[g] = blankStats_(g);
groups[g].total++;
if (!levels[l]) levels[l] = blankStats_(l);
levels[l].total++;
});

let h = 0;
let i = 0;
let s = 0;
let totalInTime = 0;
let totalOnTime = 0;
let totalHadirTerlambat = 0;
rows.forEach(x => {
if (String(x.Status || '') !== 'Hadir') return;
const timing = attendanceScheduleStatus_(x, scheduleRows);
if (timing === 'In Time') totalInTime++;
else if (timing === 'On Time' || timing === 'Hadir Tepat Waktu') totalOnTime++;
else if (timing === 'Terlambat' || timing === 'Hadir Terlambat') totalHadirTerlambat++;
});

people.forEach(p => {
const x = current[p.id];
const st = x && x.Status;
const g = groups[p.kelompok || 'Belum Dikelompokkan'];
const l = levels[p.jenjang || 'Belum Ditentukan'];

if (st === 'Hadir') {
g.hadir++;
l.hadir++;
h++;
} else if (st === 'Izin') {
g.izin++;
l.izin++;
i++;
} else if (st === 'Sakit') {
g.sakit++;
l.sakit++;
s++;
} else {
g.tanpaKeterangan++;
l.tanpaKeterangan++;
}
});

const total = people.length;
const fmt = x => ({ ...x, persentase: x.total ? +(x.hadir / x.total * 100).toFixed(2) : 0 });

return {
tanggal: Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'dd MMMM yyyy'),
totalJamaah: total,
totalHadir: h,
totalIzin: i,
totalSakit: s,
totalTanpaKeterangan: total - h - i - s,
jumlahAcaraBerjalan: jumlahAcaraBerjalan,
totalInTime: totalInTime,
totalOnTime: totalOnTime,
totalHadirTepatWaktu: totalInTime + totalOnTime,
totalHadirTerlambat: totalHadirTerlambat,
totalTercatat: h + i + s,
totalSemua: total,
persentase: total ? +(h / total * 100).toFixed(2) : 0,
jenjang: Object.values(levels).map(fmt),
kelompok: Object.values(groups).map(fmt)
};
}

function blankStats_(name) {
return { jenjang: name, kelompok: name, total: 0, hadir: 0, izin: 0, sakit: 0, tanpaKeterangan: 0 };
}

function timestampValue_(value) {
if (value instanceof Date && !isNaN(value.getTime())) return value.getTime();
const s = String(value || '').trim();
if (!s) return 0;
let m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
if (m) return new Date(+m[1], +m[2]-1, +m[3], +m[4], +m[5], +(m[6] || 0)).getTime();
m = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})(?:[ ,T]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
if (m) return new Date(+m[3], +m[2]-1, +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)).getTime();
const parsed = Date.parse(s);
return isNaN(parsed) ? 0 : parsed;
}

function attendanceClockDisplay_(value) {
  const s = String(value || '').trim();
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}:\d{2}(?::\d{2})?)/);
  if (m) return m[4];
  m = s.match(/(?:^|\s)(\d{1,2}:\d{2}(?::\d{2})?)(?:$|\s)/);
  return m ? m[1] : '';
}

function attendanceDateTimeValue_(record) {
  const actual = String(record && record.Waktu_Hadir_Sebenarnya || '').trim();
  if (actual) {
    const m = actual.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (m) return new Date(+m[3], +m[2] - 1, +m[1], +m[4], +m[5], +(m[6] || 0)).getTime();
    const parsed = timestampValue_(actual);
    if (parsed) return parsed;
  }
  return timestampValue_(record && record.Timestamp);
}

function getEventDashboard(p) {
p = p || {};
const ev = validateEvent_(p);
const mode = String(p.modeTanggal || 'tanggal').toLowerCase();
const value = String(p.nilaiTanggal || '').trim();
const today = Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd');
const filterValue = value || today;
let periodeLabel = '';

if (mode === 'tanggal') {
if (!/^\d{4}-\d{2}-\d{2}$/.test(filterValue)) throw new Error('Tanggal rekap tidak valid.');
const d = new Date(filterValue + 'T00:00:00');
if (isNaN(d.getTime()) || Utilities.formatDate(d, CONFIG.TIMEZONE, 'yyyy-MM-dd') !== filterValue) throw new Error('Tanggal rekap tidak valid.');
periodeLabel = Utilities.formatDate(d, CONFIG.TIMEZONE, 'dd MMMM yyyy');
} else if (mode === 'bulan') {
if (!/^\d{4}-\d{2}$/.test(filterValue)) throw new Error('Bulan rekap tidak valid.');
const parts = filterValue.split('-').map(Number);
if (parts[1] < 1 || parts[1] > 12) throw new Error('Bulan rekap tidak valid.');
periodeLabel = Utilities.formatDate(new Date(parts[0], parts[1] - 1, 1), CONFIG.TIMEZONE, 'MMMM yyyy');
} else if (mode === 'tahun') {
if (!/^\d{4}$/.test(filterValue) || Number(filterValue) < 2000 || Number(filterValue) > 2100) throw new Error('Tahun rekap tidak valid.');
periodeLabel = filterValue;
} else {
throw new Error('Jenis periode rekap tidak dikenal.');
}

const matchesPeriod = dateValue => {
const date = normalizeDate_(dateValue);
if (!date) return false;
if (mode === 'tanggal') return date === filterValue;
if (mode === 'bulan') return date.slice(0, 7) === filterValue;
return date.slice(0, 4) === filterValue;
};

// Populasi dasar tunggal: peserta aktif yang memenuhi seluruh syarat acara.
// Untuk kegiatan tingkat Kelompok, wilayah pada kartu jadwal menjadi filter kelompok.
const selectedGroup = ev.tingkat === 'Kelompok' ? String(p.kelompok || '').trim() : '';
if (ev.tingkat === 'Kelompok' && !selectedGroup) {
  throw new Error('Wilayah/kelompok pada jadwal kegiatan belum tersedia. Periksa data Jadwal Amrin Jami.');
}
const jamaahList = getJamaahList();
if (selectedGroup && !jamaahList.some(person => String(person.kelompok || '').trim() === selectedGroup)) {
  throw new Error('Nama kelompok tidak ditemukan pada data jamaah aktif. Muat ulang pilihan kelompok.');
}
let eligible = jamaahList.filter(person => {
  if (!ev.rule.jenjang.includes(person.jenjang)) return false;
  if (!hasEligibleDapukanForEvent_(person, ev)) return false;
  if (ev.rule.gender && String(person.jenisKelamin || '').trim().toUpperCase() !== ev.rule.gender) return false;
  if (selectedGroup && String(person.kelompok || '').trim() !== selectedGroup) return false;
  return true;
});
let muslimunScheduleIds = null;
if (ev.nama === 'MUSLIMUN') {
  const relevantSchedules=readScheduleObjects_().filter(x=>String(x.Nama_Acara||'').trim()==='MUSLIMUN' && String(x.Tingkat_Kegiatan||'').trim()==='Kelompok' && String(x.Wilayah||'').trim()===selectedGroup && matchesPeriod(x.Tanggal));
  muslimunScheduleIds=new Set(relevantSchedules.map(x=>String(x.Jadwal_ID||'').trim()).filter(Boolean));
  const assignedIds=new Set(readObjects_(CONFIG.SHEET_MUSLIMUN).filter(x=>muslimunScheduleIds.has(String(x.Jadwal_ID||'').trim())).map(x=>String(x.ID_Jamaah||'').trim()).filter(Boolean));
  eligible=jamaahList.filter(person=>assignedIds.has(person.id));
}

// Catatan status dibatasi ke acara dan kelompok yang sama agar peserta kelompok lain
// tidak ikut mengubah angka pada kartu kegiatan yang sedang dipilih.
const eventRecords = readObjects_(CONFIG.SHEET_ABSEN).filter(x =>
  matchesPeriod(x.Tanggal) &&
  String(x.Nama_Acara || '').trim() === ev.nama &&
  String(x.Tingkat_Kegiatan || '').trim() === ev.tingkat &&
  String(x.Jenis_Kegiatan || '').trim() === ev.jenis &&
  (ev.nama === 'MUSLIMUN' ? (muslimunScheduleIds && muslimunScheduleIds.has(String(x.Jadwal_ID||'').trim())) : (!selectedGroup || String(x.Kelompok || '').trim() === selectedGroup))
);

// Satu status per jamaah untuk periode yang dipilih: status terakhir dalam periode.
const latestById = {};
eventRecords.forEach(x => {
const id = String(x.ID_Jamaah || '').trim();
if (!id) return; // Tamu tetap masuk daftar hadir, bukan penyebut jamaah tetap.
const ts = timestampValue_(x.Timestamp);
if (!latestById[id] || ts >= latestById[id]._sortTime) {
latestById[id] = Object.assign({}, x, { _sortTime: ts });
}
});

const groupMap = {};
eligible.forEach(person => {
const group = ev.nama === 'MUSLIMUN' ? selectedGroup : (String(person.kelompok || 'Belum Dikelompokkan').trim() || 'Belum Dikelompokkan');
if (!groupMap[group]) groupMap[group] = {
kelompok: group, totalPeserta: 0, hadir: 0, izin: 0, sakit: 0, tanpaKeterangan: 0
};
const stat = groupMap[group];
stat.totalPeserta++;
const record = latestById[person.id];
const status = record ? String(record.Status || '').trim() : 'Tanpa Keterangan';
if (status === 'Hadir') stat.hadir++;
else if (status === 'Izin') stat.izin++;
else if (status === 'Sakit') stat.sakit++;
else stat.tanpaKeterangan++;
});

const withPercent = x => {
const total = x.totalPeserta || 0;
return Object.assign({}, x, {
persentaseHadir: total ? +(x.hadir / total * 100).toFixed(2) : 0,
persentaseIzin: total ? +(x.izin / total * 100).toFixed(2) : 0,
persentaseSakit: total ? +(x.sakit / total * 100).toFixed(2) : 0,
persentaseTanpaKeterangan: total ? +(x.tanpaKeterangan / total * 100).toFixed(2) : 0
});
};
const rekapKelompok = Object.keys(groupMap).sort((a, b) => a.localeCompare(b, 'id')).map(k => withPercent(groupMap[k]));

// Daftar hadir mencakup jamaah tetap dan tamu; status ketepatan waktu dicocokkan dengan jadwal tersinkron.
const scheduleRows = readObjects_(CONFIG.SHEET_JADWAL);
const now = new Date();
const todayForSchedule = Utilities.formatDate(now, CONFIG.TIMEZONE, 'yyyy-MM-dd');
const nowClockForSchedule = Utilities.formatDate(now, CONFIG.TIMEZONE, 'HH:mm');
const scheduleMatches = scheduleRows.filter(x => String(x.Tingkat_Kegiatan || '').trim() === ev.tingkat && String(x.Jenis_Kegiatan || '').trim() === ev.jenis && String(x.Nama_Acara || '').trim() === ev.nama && matchesPeriod(x.Tanggal));
const jumlahAcaraBerjalan = scheduleMatches.filter(x => isScheduledEventElapsed_(x, todayForSchedule, nowClockForSchedule)).length;
const hadir = eventRecords.filter(x => String(x.Status || '').trim() === 'Hadir').map(x => ({
id: x.ID_Jamaah || x.ID_Tamu || '',
nama: x.Nama_Lengkap || '',
kelompok: x.Kelompok || x.Asal_Desa || '',
jenisKelamin: (String(x.Jenis_Kelamin || '').trim().toUpperCase() === 'L' || String(x.Jenis_Kelamin || '').trim().toUpperCase() === 'LAKI-LAKI') ? 'L' : ((String(x.Jenis_Kelamin || '').trim().toUpperCase() === 'P' || String(x.Jenis_Kelamin || '').trim().toUpperCase() === 'PEREMPUAN') ? 'P' : ''),
status: x.Status || '',
tanggal: normalizeDate_(x.Tanggal),
waktu: attendanceClockDisplay_(x.Waktu_Hadir_Sebenarnya) || (String(x.Timestamp || '').match(/(\d{1,2}:\d{2}(?::\d{2})?)/) || [String(x.Timestamp || ''), String(x.Timestamp || '')])[1],
waktuInput: attendanceClockDisplay_(x.Timestamp) || '',
jenisInput: String(x.Jenis_Input || 'Normal/Lama'),
alasanSusulan: String(x.Alasan_Absensi_Susulan || ''),
ketepatanWaktu: attendanceScheduleStatus_(x, scheduleRows),
_sortTime: attendanceDateTimeValue_(x)
})).sort((a, b) => a._sortTime - b._sortTime || a.nama.localeCompare(b.nama, 'id') || a.kelompok.localeCompare(b.kelompok, 'id'));

// Rincian kartu memakai populasi eligible yang sama dengan penyebut ringkasan (Jamaah Tetap).
const detailByStatus = { Hadir: [], Izin: [], Sakit: [], 'Tanpa Keterangan': [] };
const jenjangMap = {};
eligible.forEach(person => {
  const record = latestById[person.id] || null;
  const rawStatus = record ? String(record.Status || '').trim() : '';
  const status = ['Hadir', 'Izin', 'Sakit'].includes(rawStatus) ? rawStatus : 'Tanpa Keterangan';
  const item = {
    id: String(person.id || ''),
    nama: String(person.nama || ''),
    kelompok: String(person.kelompok || ''),
    jenjang: String(person.jenjang || ''),
    status: status,
    keterangan: record ? String(record.Alasan_Absensi_Susulan || record.Keterangan || '').trim() : '',
    tanggal: record ? normalizeDate_(record.Tanggal) : '',
    waktu: record && status === 'Hadir' ? (attendanceClockDisplay_(record.Waktu_Hadir_Sebenarnya) || attendanceClockDisplay_(record.Timestamp) || '') : '',
    ketepatanWaktu: record && status === 'Hadir' ? attendanceScheduleStatus_(record, scheduleRows) : ''
  };
  detailByStatus[status].push(item);
  const level = item.jenjang || 'Belum Diatur';
  if (!jenjangMap[level]) jenjangMap[level] = 0;
  jenjangMap[level]++;
});
const detailSort = (a, b) => a.nama.localeCompare(b.nama, 'id') || a.kelompok.localeCompare(b.kelompok, 'id');
Object.keys(detailByStatus).forEach(key => detailByStatus[key].sort(detailSort));
const jenjangWajib = Object.keys(jenjangMap).sort((a, b) => JENJANG_URUTAN.indexOf(a) - JENJANG_URUTAN.indexOf(b) || a.localeCompare(b, 'id')).map(jenjang => ({ jenjang: jenjang, jumlah: jenjangMap[jenjang] }));

const total = eligible.length;
const totals = rekapKelompok.reduce((acc, x) => {
acc.hadir += x.hadir; acc.izin += x.izin; acc.sakit += x.sakit; acc.tanpaKeterangan += x.tanpaKeterangan;
return acc;
}, { hadir: 0, izin: 0, sakit: 0, tanpaKeterangan: 0 });
const totalHadirRows = hadir.length;
const genderOf = x => {
const g = String(x.Jenis_Kelamin || '').trim().toUpperCase();
return g === 'L' || g === 'LAKI-LAKI' ? 'L' : (g === 'P' || g === 'PEREMPUAN' ? 'P' : '');
};
const jamaahHadir = eventRecords.filter(x => String(x.Status || '').trim() === 'Hadir' && String(x.ID_Jamaah || '').trim());
const laki = jamaahHadir.filter(x => genderOf(x) === 'L').length;
const perempuan = jamaahHadir.filter(x => genderOf(x) === 'P').length;
const totalGender = laki + perempuan;
const perKelompokGender = {};
jamaahHadir.forEach(x => {
const group = String(x.Kelompok || 'Belum Dikelompokkan').trim() || 'Belum Dikelompokkan';
if (!perKelompokGender[group]) perKelompokGender[group] = { kelompok: group, totalHadir: 0, lakiLaki: 0, perempuan: 0, tanpaJenisKelamin: 0 };
perKelompokGender[group].totalHadir++;
const g = genderOf(x);
if (g === 'L') perKelompokGender[group].lakiLaki++;
else if (g === 'P') perKelompokGender[group].perempuan++;
else perKelompokGender[group].tanpaJenisKelamin++;
});
Object.keys(perKelompokGender).forEach(k => {
const x = perKelompokGender[k], known = x.lakiLaki + x.perempuan;
x.persentaseLakiLaki = known ? +(x.lakiLaki / known * 100).toFixed(2) : 0;
x.persentasePerempuan = known ? +(x.perempuan / known * 100).toFixed(2) : 0;
});

return {
modeTanggal: mode, nilaiTanggal: filterValue, periodeLabel: periodeLabel, tanggal: periodeLabel,
tingkat: ev.tingkat, jenis: ev.jenis, namaAcara: ev.nama, kelompok: selectedGroup,
cakupanRekap: selectedGroup ? 'Kelompok' : (ev.tingkat === 'Desa' ? 'Desa' : 'Semua Kelompok'),
jumlahAcaraBerjalan: jumlahAcaraBerjalan,
totalPeserta: total,
totalWajibHadir: total,
totalHadir: totals.hadir, totalIzin: totals.izin, totalSakit: totals.sakit,
totalTanpaKeterangan: totals.tanpaKeterangan,
persentaseHadir: total ? +(totals.hadir / total * 100).toFixed(2) : 0,
persentaseIzin: total ? +(totals.izin / total * 100).toFixed(2) : 0,
persentaseSakit: total ? +(totals.sakit / total * 100).toFixed(2) : 0,
persentaseTanpaKeterangan: total ? +(totals.tanpaKeterangan / total * 100).toFixed(2) : 0,
rekapKelompok: rekapKelompok,
perbandinganGender: !ev.rule.gender ? {
tersedia: true, totalTeridentifikasi: totalGender, lakiLaki: laki, perempuan: perempuan,
tanpaJenisKelamin: jamaahHadir.length - totalGender,
persentaseLakiLaki: totalGender ? +(laki / totalGender * 100).toFixed(2) : 0,
persentasePerempuan: totalGender ? +(perempuan / totalGender * 100).toFixed(2) : 0,
perKelompok: Object.values(perKelompokGender).sort((a, b) => a.kelompok.localeCompare(b.kelompok, 'id'))
} : { tersedia: false, alasan: 'Acara ini memiliki ketentuan jenis kelamin khusus.' },
hadir: hadir.map(x => ({ id: x.id, nama: x.nama, kelompok: x.kelompok, jenisKelamin: x.jenisKelamin, status: x.status, tanggal: x.tanggal, waktu: x.waktu, waktuInput: x.waktuInput, jenisInput: x.jenisInput, alasanSusulan: x.alasanSusulan, ketepatanWaktu: x.ketepatanWaktu })),
hadirJamaah: detailByStatus.Hadir,
izin: detailByStatus.Izin,
sakit: detailByStatus.Sakit,
tanpaKeterangan: detailByStatus['Tanpa Keterangan'],
jenjangWajib: jenjangWajib,
janokoStatus: ev.nama.indexOf('Piket Janoko') === 0 ? (totalHadirRows ? 'Ada' : 'Belum Ada') : null
};
}

/** Rekap laporan periode rentang tanggal dengan rincian semua peserta dan intensitas jadwal. */
function getDetailedRecapReport(p) {
  p = p || {};
  const start = String(p.tanggalMulai || '').trim();
  const end = String(p.tanggalSelesai || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || start > end || Utilities.formatDate(new Date(start+'T00:00:00'),CONFIG.TIMEZONE,'yyyy-MM-dd')!==start || Utilities.formatDate(new Date(end+'T00:00:00'),CONFIG.TIMEZONE,'yyyy-MM-dd')!==end) {
    throw new Error('Rentang tanggal tidak valid. Pastikan tanggal mulai tidak melewati tanggal selesai.');
  }
  const ev = validateEvent_(p);
  const inside = d => { const x = normalizeDate_(d); return !!x && x >= start && x <= end; };
  // Filter kelompok hanya berlaku untuk acara tingkat Kelompok. Jika parameter tidak dikirim,
  // perilaku lama (rekap seluruh kelompok) tetap dipertahankan untuk kompatibilitas API.
  const selectedGroup = ev.tingkat === 'Kelompok' ? String(p.kelompok || '').trim() : '';
  const jamaahList = getJamaahList();
  if (selectedGroup && !jamaahList.some(person => String(person.kelompok || '').trim() === selectedGroup)) {
    throw new Error('Nama kelompok tidak ditemukan pada data jamaah aktif. Muat ulang pilihan kelompok.');
  }
  const eligible = jamaahList.filter(person => ev.rule.jenjang.includes(person.jenjang) && hasEligibleDapukanForEvent_(person, ev) && (!ev.rule.gender || String(person.jenisKelamin || '').trim().toUpperCase() === ev.rule.gender) && (!selectedGroup || String(person.kelompok || '').trim() === selectedGroup));
  const allSchedules = readObjects_(CONFIG.SHEET_JADWAL);
  const schedules = allSchedules.filter(x => inside(x.Tanggal) && String(x.Tingkat_Kegiatan||'').trim()===ev.tingkat && String(x.Jenis_Kegiatan||'').trim()===ev.jenis && String(x.Nama_Acara||'').trim()===ev.nama && (!selectedGroup || String(x.Wilayah||'').trim()===selectedGroup));
  const allRecords = readObjects_(CONFIG.SHEET_ABSEN).concat(readObjects_(CONFIG.SHEET_ABSEN_TAMU));
  // Sumber data Jamaah Tetap dan Tamu dipisahkan sejak backend; tamu tidak masuk penyebut jamaah.
  const guestRecords = readObjects_(CONFIG.SHEET_ABSEN_TAMU).filter(x => inside(x.Tanggal) && String(x.Nama_Acara||'').trim()===ev.nama && String(x.Tingkat_Kegiatan||'').trim()===ev.tingkat && String(x.Jenis_Kegiatan||'').trim()===ev.jenis && String(x.ID_Tamu||'').trim() && (!selectedGroup || String(x.Kelompok||x.Asal_Desa||'').trim()===selectedGroup));
  // Utamakan Jadwal_ID sebagai penghubung utama. Sebagian catatan lama/SDC
  // mungkin tidak memiliki metadata acara lengkap, tetapi tetap terhubung ke jadwal.
  const scheduleById = new Map(schedules.filter(x => String(x.Jadwal_ID||'').trim()).map(x => [String(x.Jadwal_ID).trim(), x]));
  const records = readObjects_(CONFIG.SHEET_ABSEN).filter(x => {
    if (!inside(x.Tanggal) || !String(x.ID_Jamaah||'').trim()) return false;
    const id = String(x.Jadwal_ID||'').trim();
    if (id && scheduleById.has(id)) return true;
    return String(x.Nama_Acara||'').trim()===ev.nama &&
      String(x.Tingkat_Kegiatan||'').trim()===ev.tingkat &&
      String(x.Jenis_Kegiatan||'').trim()===ev.jenis &&
      (!selectedGroup || String(x.Kelompok||'').trim()===selectedGroup);
  });
  const sessionMap = {};
  const sessionKey = (date, region, jadwalId) => date + '|' + region + '|' + (jadwalId || 'LEGACY');
  const scheduleGroups = {};
  schedules.forEach(x => { const date=normalizeDate_(x.Tanggal), region=String(x.Wilayah||'').trim() || (ev.tingkat==='Desa'?'Desa Indihiang':''); const group=date+'|'+region; (scheduleGroups[group]||(scheduleGroups[group]=[])).push(x); });
  Object.keys(scheduleGroups).forEach(group => scheduleGroups[group].sort((a,b)=>String(normalizeClockTime_(a.Waktu_Mulai)||'').localeCompare(String(normalizeClockTime_(b.Waktu_Mulai)||''))));
  schedules.forEach(x => {
    const date=normalizeDate_(x.Tanggal), region=String(x.Wilayah||'').trim() || (ev.tingkat==='Desa'?'Desa Indihiang':'');
    const jadwalId=String(x.Jadwal_ID||'').trim();
    const key=sessionKey(date,region,jadwalId || ('LEGACY-'+String(normalizeClockTime_(x.Waktu_Mulai)||'')));
    const ordered=scheduleGroups[date+'|'+region]||[];
    if(!sessionMap[key]) sessionMap[key]={key,tanggal:date,label:weekdayOccurrenceLabel_(date),wilayah:region,materi:String(x.Materi||'').trim(),tempat:String(x.Tempat||'').trim(),jadwalId,waktuMulai:normalizeClockTime_(x.Waktu_Mulai),sesiKe:ordered.indexOf(x)+1,sumber:'Jadwal Amrin Jami\''};
  });
  const resolveRecordSessionKey = x => {
    const date=normalizeDate_(x.Tanggal), rowId=String(x.Jadwal_ID||'').trim();
    const linkedSchedule = rowId ? scheduleById.get(rowId) : null;
    const region=linkedSchedule ? String(linkedSchedule.Wilayah||'').trim() : (ev.tingkat==='Desa'?'Desa Indihiang':(String(x.Kelompok||'').trim()||'Belum Dikelompokkan'));
    if(rowId) return sessionKey(date,region,rowId);
    const candidates=scheduleGroups[date+'|'+region]||[];
    // Migrasi baca-saja untuk absensi lama tanpa Jadwal_ID: gunakan jam catatan
    // (Waktu_Hadir_Sebenarnya/Timestamp) untuk mencocokkan rentang waktu jadwal.
    if(candidates.length===1) return sessionKey(date,region,String(candidates[0].Jadwal_ID||'') || ('LEGACY-'+String(normalizeClockTime_(candidates[0].Waktu_Mulai)||'')));
    const rawTime = x.Waktu_Hadir_Sebenarnya || x.Timestamp;
    const ts = timestampValue_(rawTime);
    if(candidates.length>1 && ts) {
      const clock = Utilities.formatDate(new Date(ts), CONFIG.TIMEZONE, 'HH:mm');
      const minute = Number(clock.slice(0,2))*60 + Number(clock.slice(3,5));
      const matches = candidates.filter(item => {
        const from=normalizeClockTime_(item.Waktu_Mulai), to=normalizeClockTime_(item.Waktu_Selesai);
        if(!from) return false;
        const a=Number(from.slice(0,2))*60+Number(from.slice(3,5));
        const b=to?Number(to.slice(0,2))*60+Number(to.slice(3,5)):a+180;
        return minute>=a && minute<=b;
      });
      if(matches.length===1) return sessionKey(date,region,String(matches[0].Jadwal_ID||'') || ('LEGACY-'+String(normalizeClockTime_(matches[0].Waktu_Mulai)||'')));
    }
    return sessionKey(date,region,'LEGACY-UNASSIGNED');
  };
  records.forEach(x => {
    const key=resolveRecordSessionKey(x);
    if(!sessionMap[key] && key.endsWith('|LEGACY-UNASSIGNED')) {
      const date=normalizeDate_(x.Tanggal), region=ev.tingkat==='Desa'?'Desa Indihiang':(String(x.Kelompok||'').trim()||'Belum Dikelompokkan');
      const candidates=scheduleGroups[date+'|'+region]||[];
      // Fallback hanya bila tidak ada jadwal sama sekali. Jika ada beberapa sesi,
      // catatan lama tanpa Jadwal_ID dibiarkan tidak terpetakan agar tidak salah sesi.
      if(!candidates.length) sessionMap[key]={key,tanggal:date,label:weekdayOccurrenceLabel_(date),wilayah:region,materi:'',tempat:'',jadwalId:'',waktuMulai:'',sesiKe:1,sumber:'Catatan absensi (jadwal tidak ditemukan)'};
    }
  });
  const sessions=Object.values(sessionMap).sort((a,b)=>a.tanggal.localeCompare(b.tanggal)||a.wilayah.localeCompare(b.wilayah,'id')||(a.sesiKe||99)-(b.sesiKe||99));
  const latest={};
  records.forEach(x=>{
    const id=String(x.ID_Jamaah||'').trim();
    const key=resolveRecordSessionKey(x)+'|'+id;
    const ts=timestampValue_(x.Timestamp);
    if(!latest[key] || ts>=latest[key]._ts) latest[key]=Object.assign({},x,{_ts:ts});
  });
  const normGender = v => { const g=String(v||'').trim().toUpperCase(); return (g==='L'||g==='LAKI-LAKI')?'Laki-laki':((g==='P'||g==='PEREMPUAN')?'Perempuan':'Tidak diketahui'); };
  const participantRows=eligible.map(person=>{
    const perSession=[]; let inTime=0,onTime=0,hadirTerlambat=0,hadirSDC=0,izin=0,sakit=0,tk=0;
    const relevantSessions=sessions.filter(x=>x.sesiKe>0 && (ev.tingkat==='Desa'||x.wilayah===String(person.kelompok||'Belum Dikelompokkan').trim()));
    relevantSessions.forEach(session=>{
      const record=latest[session.key+'|'+person.id]||null;
      const status=record ? String(record.Status||'').trim() : 'Tanpa Keterangan';
      const timing=record && status==='Hadir' ? attendanceScheduleStatus_(record, allSchedules) : '';
      if(status==='Hadir') { if(timing==='Via SDC') hadirSDC++; else if(timing==='Terlambat'||timing==='Hadir Terlambat') hadirTerlambat++; else if(timing==='In Time') inTime++; else onTime++; }
      else if(status==='Izin') izin++;
      else if(status==='Sakit') sakit++;
      else if(status==='Tanpa Keterangan'||!status) tk++;
      const viaSDC = !!(record && (String(record.Jenis_Input||'').trim()==='SDC' || String(record.Metode_Kehadiran||'').trim()==='Hadir via SDC'));
      perSession.push({tanggal:session.tanggal,label:session.label,wilayah:session.wilayah,jadwalId:session.jadwalId,sesiKe:session.sesiKe,status:status||'Tanpa Keterangan',ketepatanWaktu:timing,metodeKehadiran:viaSDC?'Hadir via SDC':(record?String(record.Metode_Kehadiran||'Hadir Langsung'):'') ,alasanSDC:viaSDC?String(record.Alasan_SDC||record.Keterangan||''):'',diverifikasiOleh:viaSDC?String(record.Diverifikasi_Oleh||''):'',waktuHadir:record && status==='Hadir' ? formatAttendanceDateTime_(record) : ''});
    });
    const relevant=relevantSessions.length,hadir=inTime+onTime+hadirTerlambat+hadirSDC,hadirTepatWaktu=inTime+onTime;
    const pct=(n)=>relevant?+(n/relevant*100).toFixed(2):0;
    return {id:person.id,nama:person.nama,kelompok:person.kelompok||'Belum Dikelompokkan',jenjang:person.jenjang||'Belum Ditentukan',gender:normGender(person.jenisKelamin),hadir,inTime,onTime,hadirTepatWaktu,hadirTerlambat,hadirSDC,izin,sakit,tk,totalSesi:relevant,persentaseHadir:pct(hadir),persentaseTepatWaktu:pct(hadirTepatWaktu),persentaseTerlambat:pct(hadirTerlambat),persentaseIzin:pct(izin),persentaseSakit:pct(sakit),persentaseTK:pct(tk),aktif:relevant>0 && hadir>=Math.ceil(relevant*0.5),statusSesi:perSession};
  });
  const totalBySession=sessions.map(session=>{
    const scoped=participantRows.filter(x=>ev.tingkat==='Desa'||x.kelompok===session.wilayah);
    const attended=scoped.filter(x=>x.statusSesi.some(s=>s.tanggal===session.tanggal&&s.wilayah===session.wilayah&&s.jadwalId===session.jadwalId&&s.status==='Hadir')).length;
    const inTimeCount=scoped.filter(x=>x.statusSesi.some(s=>s.tanggal===session.tanggal&&s.wilayah===session.wilayah&&s.jadwalId===session.jadwalId&&s.ketepatanWaktu==='In Time')).length;
    const onTimeCount=scoped.filter(x=>x.statusSesi.some(s=>s.tanggal===session.tanggal&&s.wilayah===session.wilayah&&s.jadwalId===session.jadwalId&&s.ketepatanWaktu==='On Time')).length;
    const tepat=inTimeCount+onTimeCount;
    const terlambat=scoped.filter(x=>x.statusSesi.some(s=>s.tanggal===session.tanggal&&s.wilayah===session.wilayah&&s.jadwalId===session.jadwalId&&s.ketepatanWaktu==='Terlambat')).length;
    const sdcCount=scoped.filter(x=>x.statusSesi.some(s=>s.tanggal===session.tanggal&&s.wilayah===session.wilayah&&s.jadwalId===session.jadwalId&&s.metodeKehadiran==='Hadir via SDC')).length;
    return Object.assign({},session,{totalPeserta:scoped.length,hadir:attended,hadirSDC:sdcCount,inTime:inTimeCount,onTime:onTimeCount,hadirTepatWaktu:tepat,hadirTerlambat:terlambat,persentaseHadir:scoped.length?+(attended/scoped.length*100).toFixed(2):0,tercatat:scoped.some(person=>person.statusSesi.some(item=>item.tanggal===session.tanggal && item.wilayah===session.wilayah && item.jadwalId===session.jadwalId && item.status==='Hadir'))});
  });
  const avg=sessions.length?+(totalBySession.reduce((a,x)=>a+x.persentaseHadir,0)/sessions.length).toFixed(2):0;
  const summarize = rows => {
    const totalSesi=rows.reduce((n,x)=>n+x.totalSesi,0);
    const counts={inTime:rows.reduce((n,x)=>n+x.inTime,0),onTime:rows.reduce((n,x)=>n+x.onTime,0),hadirTepatWaktu:rows.reduce((n,x)=>n+x.hadirTepatWaktu,0),hadirTerlambat:rows.reduce((n,x)=>n+x.hadirTerlambat,0),hadirSDC:rows.reduce((n,x)=>n+(x.hadirSDC||0),0),izin:rows.reduce((n,x)=>n+x.izin,0),sakit:rows.reduce((n,x)=>n+x.sakit,0),tk:rows.reduce((n,x)=>n+x.tk,0)};
    counts.hadir=counts.hadirTepatWaktu+counts.hadirTerlambat+counts.hadirSDC;
    const pct={}; Object.keys(counts).forEach(k=>pct[k]=totalSesi?+(counts[k]/totalSesi*100).toFixed(2):0);
    return {jumlahJamaah:rows.length,totalKewajibanHadir:totalSesi,jumlah:counts,persentase:pct};
  };
  const groupKeys=[...new Set(participantRows.map(x=>x.kelompok))].sort((a,b)=>a.localeCompare(b,'id'));
  const groupSummary=groupKeys.map(k=>{const a=participantRows.filter(x=>x.kelompok===k);const z=summarize(a);return {kelompok:k,total:a.length,hadir:z.jumlah.hadir,hadirTepatWaktu:z.jumlah.hadirTepatWaktu,hadirTerlambat:z.jumlah.hadirTerlambat,izin:z.jumlah.izin,sakit:z.jumlah.sakit,tk:z.jumlah.tk,aktif:a.filter(x=>x.aktif).length};});
  const levelSummary=JENJANG_URUTAN.map(k=>{const a=participantRows.filter(x=>x.jenjang===k);const z=summarize(a);return {jenjang:k,total:a.length,hadir:z.jumlah.hadir,hadirTepatWaktu:z.jumlah.hadirTepatWaktu,hadirTerlambat:z.jumlah.hadirTerlambat,izin:z.jumlah.izin,sakit:z.jumlah.sakit,tk:z.jumlah.tk,aktif:a.filter(x=>x.aktif).length};}).filter(x=>x.total);
  const genderSummary=['Laki-laki','Perempuan','Tidak diketahui'].map(g=>{const a=participantRows.filter(x=>x.gender===g);return Object.assign({gender:g,persentaseJumlah:eligible.length?+(a.length/eligible.length*100).toFixed(2):0},summarize(a));});
  const overall=summarize(participantRows);
  const materialList=[...new Set(sessions.map(x=>x.materi).filter(Boolean))];
  const executed=totalBySession.filter(x=>x.tercatat).length;
  const guestLatest={};
  guestRecords.forEach(x=>{const id=String(x.ID_Tamu||'').trim();const key=normalizeDate_(x.Tanggal)+'|'+id;const ts=timestampValue_(x.Timestamp);if(!guestLatest[key]||ts>=guestLatest[key]._ts)guestLatest[key]=Object.assign({},x,{_ts:ts});});
  const guestAttendance=Object.values(guestLatest).filter(x=>String(x.Status||'').trim()==='Hadir').map(x=>({id:String(x.ID_Tamu||''),nama:String(x.Nama_Lengkap||''),asal:String(x.Asal_Desa||x.Kelompok||''),tanggal:normalizeDate_(x.Tanggal),waktu:formatAttendanceDateTime_(x),waktuInput:attendanceClockDisplay_(x.Timestamp)||'',jenisInput:String(x.Jenis_Input||'Normal/Lama')})).sort((a,b)=>a.tanggal.localeCompare(b.tanggal)||a.nama.localeCompare(b.nama,'id'));
  const dailyAttendanceSummary = [...new Set(records.map(x=>normalizeDate_(x.Tanggal)).filter(Boolean))].sort().map(date=>{
    const dayRecords=records.filter(x=>normalizeDate_(x.Tanggal)===date && String(x.Status||'').trim()==='Hadir');
    return {tanggal:date,jumlahHadirUnik:new Set(dayRecords.map(x=>String(x.ID_Jamaah||'').trim()).filter(Boolean)).size,jumlahKehadiranPerSesi:dayRecords.length};
  });
  const totalHadirUnik = new Set(records.filter(x=>String(x.Status||'').trim()==='Hadir').map(x=>String(x.ID_Jamaah||'').trim()).filter(Boolean)).size;
  const totalKehadiranPerSesi = totalBySession.reduce((n,x)=>n+x.hadir,0);
  return {tingkat:ev.tingkat,jenis:ev.jenis,namaAcara:ev.nama,kelompok:selectedGroup || '',cakupanRekap:selectedGroup?'Kelompok':(ev.tingkat==='Desa'?'Desa':'Semua Kelompok'),tanggalMulai:start,tanggalSelesai:end,periodeLabel:Utilities.formatDate(new Date(start+'T00:00:00'),CONFIG.TIMEZONE,'dd MMMM yyyy')+' - '+Utilities.formatDate(new Date(end+'T00:00:00'),CONFIG.TIMEZONE,'dd MMMM yyyy'),tanggalUnduh:Utilities.formatDate(new Date(),CONFIG.TIMEZONE,'dd MMMM yyyy HH:mm')+' WIB',totalJamaahTerdaftar:eligible.length,jumlahGender:{lakiLaki:participantRows.filter(x=>x.gender==='Laki-laki').length,perempuan:participantRows.filter(x=>x.gender==='Perempuan').length,tidakDiketahui:participantRows.filter(x=>x.gender==='Tidak diketahui').length},persentaseGender:{lakiLaki:eligible.length?+(participantRows.filter(x=>x.gender==='Laki-laki').length/eligible.length*100).toFixed(2):0,perempuan:eligible.length?+(participantRows.filter(x=>x.gender==='Perempuan').length/eligible.length*100).toFixed(2):0},totalStatus:overall.jumlah,persentaseStatus:overall.persentase,totalKewajibanHadir:overall.totalKewajibanHadir,ringkasanGender:genderSummary,jumlahSesi:sessions.length,jadwalTerdaftar:schedules.length,totalHadirUnik,totalKehadiranPerSesi,kehadiranHarian:dailyAttendanceSummary,jumlahTerlaksana:executed,jadwalTanpaCatatan:Math.max(0,schedules.length-executed),rataRataKehadiranPerSesi:avg,jumlahAktif:participantRows.filter(x=>x.aktif).length,definisiAktif:'Hadir pada minimal 50% sesi yang menjadi sasaran peserta',materi:materialList,sesi:totalBySession,ringkasanKelompok:groupSummary,ringkasanJenjang:levelSummary,totalTamuHadir:[...new Set(guestAttendance.map(x=>x.id))].length,jumlahCatatanTamuHadir:guestAttendance.length,daftarTamuHadir:guestAttendance,peserta:participantRows.sort((a,b)=>a.gender.localeCompare(b.gender)||JENJANG_URUTAN.indexOf(a.jenjang)-JENJANG_URUTAN.indexOf(b.jenjang)||a.kelompok.localeCompare(b.kelompok,'id')||a.nama.localeCompare(b.nama,'id'))};
}

/** Rekap seluruh catatan Izin dan Sakit; endpoint baca-saja, tidak mengubah data sumber. */
function getPermissionRecapReport(p) {
  p = p || {};
  const start = String(p.tanggalMulai || '').trim();
  const end = String(p.tanggalSelesai || '').trim();
  const validDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v) && Utilities.formatDate(new Date(v + 'T00:00:00'), CONFIG.TIMEZONE, 'yyyy-MM-dd') === v;
  if (!validDate(start) || !validDate(end) || start > end) {
    throw new Error('Rentang tanggal tidak valid. Periksa tanggal mulai dan tanggal selesai.');
  }
  const allowedTypes = ['semua', 'jamaah', 'tamu'];
  const allowedStatuses = ['semua', 'Izin', 'Sakit'];
  const type = String(p.jenisPeserta || 'semua').trim().toLowerCase();
  const statusFilter = String(p.status || 'semua').trim();
  if (!allowedTypes.includes(type)) throw new Error('Jenis peserta tidak valid.');
  if (!allowedStatuses.includes(statusFilter)) throw new Error('Filter status tidak valid.');
  const level = String(p.tingkat || '').trim();
  const group = String(p.kelompok || '').trim();
  const kind = String(p.jenisKegiatan || '').trim();
  const event = String(p.namaAcara || '').trim();
  const search = String(p.cari || '').trim().toLowerCase();
  const inside = d => { const x = normalizeDate_(d); return !!x && x >= start && x <= end; };
  const jamaahById = {};
  getJamaahList().forEach(x => jamaahById[String(x.id)] = x);
  const tamuById = {};
  getTamuList().forEach(x => tamuById[String(x.id)] = x);
  const rows = [];
  const appendRows = (records, isGuest) => records.forEach(x => {
    const status = String(x.Status || '').trim();
    if (status !== 'Izin' && status !== 'Sakit') return;
    if (statusFilter !== 'semua' && status !== statusFilter) return;
    const tanggal = normalizeDate_(x.Tanggal);
    if (!inside(tanggal)) return;
    const id = String(isGuest ? x.ID_Tamu || '' : x.ID_Jamaah || '').trim();
    if (!id) return;
    const person = (isGuest ? tamuById[id] : jamaahById[id]) || {};
    const nama = String(x.Nama_Lengkap || person.nama || '').trim();
    const kelompok = String(isGuest ? (x.Asal_Desa || x.Kelompok || person.asalDesa || '') : (x.Kelompok || person.kelompok || '')).trim();
    const tingkat = String(x.Tingkat_Kegiatan || '').trim();
    const jenisKegiatan = String(x.Jenis_Kegiatan || '').trim();
    const namaAcara = String(x.Nama_Acara || 'Perizinan lama').trim();
    if (level && tingkat !== level) return;
    if (group && kelompok !== group) return;
    if (kind && jenisKegiatan !== kind) return;
    if (event && namaAcara !== event) return;
    if (search && !(nama.toLowerCase().includes(search) || id.toLowerCase().includes(search))) return;
    rows.push({
      tanggal, id, nama, jenisPeserta: isGuest ? 'Tamu' : 'Jamaah Tetap',
      kelompok: kelompok || (isGuest ? 'Tidak diketahui' : 'Belum dikelompokkan'),
      tingkat: tingkat || 'Tidak tercatat', jenisKegiatan: jenisKegiatan || 'Tidak tercatat',
      acara: namaAcara, status,
      alasan: String(x.Keterangan || x.Alasan_Absensi_Susulan || '').trim(),
      keterangan: String(x.Keterangan || '').trim(),
      alasanSusulan: String(x.Alasan_Absensi_Susulan || '').trim(),
      waktuInput: attendanceClockDisplay_(x.Timestamp) || '',
      jenisInput: String(x.Jenis_Input || 'Normal/Lama'),
      _sort: timestampValue_(x.Timestamp)
    });
  });
  if (type !== 'tamu') appendRows(readObjects_(CONFIG.SHEET_ABSEN), false);
  if (type !== 'jamaah') appendRows(readObjects_(CONFIG.SHEET_ABSEN_TAMU), true);
  rows.sort((a,b) => b.tanggal.localeCompare(a.tanggal) || b._sort-a._sort || a.nama.localeCompare(b.nama, 'id'));
  rows.forEach(x => delete x._sort);
  const people = {};
  rows.forEach(x => {
    const key = x.jenisPeserta + '|' + x.id;
    if (!people[key]) people[key] = { id:x.id, nama:x.nama, jenisPeserta:x.jenisPeserta, kelompok:x.kelompok, totalIzin:0, totalSakit:0, catatan:[] };
    if (x.status === 'Izin') people[key].totalIzin++;
    if (x.status === 'Sakit') people[key].totalSakit++;
    people[key].catatan.push(x);
  });
  const personRows = Object.values(people).sort((a,b) => a.nama.localeCompare(b.nama, 'id'));
  return {
    tanggalMulai:start, tanggalSelesai:end,
    totalCatatan:rows.length,
    totalIzin:rows.filter(x=>x.status==='Izin').length,
    totalSakit:rows.filter(x=>x.status==='Sakit').length,
    totalPeserta:personRows.length,
    catatan:rows, perJamaah:personRows
  };
}

function getPersonalAttendance(type, id) {
const isGuest = type === 'tamu';
const person = isGuest ? findTamu_(id) : findJamaah_(id);
if (!person) throw new Error('Data peserta tidak ditemukan.');

const sh = isGuest ? CONFIG.SHEET_ABSEN_TAMU : CONFIG.SHEET_ABSEN;
const field = isGuest ? 'ID_Tamu' : 'ID_Jamaah';
const records = readObjects_(sh)
.filter(x => String(x[field]) === String(id))
.sort((a, b) => attendanceDateTimeValue_(b) - attendanceDateTimeValue_(a));
const scheduleRows = readObjects_(CONFIG.SHEET_JADWAL);

return {
peserta: { id: person.id, nama: person.nama },
totalHadir: records.filter(x => x.Status === 'Hadir').length,
totalIzin: records.filter(x => x.Status === 'Izin').length,
totalSakit: records.filter(x => x.Status === 'Sakit').length,
riwayat: records.map(x => ({
tanggal: normalizeDate_(x.Tanggal),
tingkat: String(x.Tingkat_Kegiatan || ''),
jenisKegiatan: String(x.Jenis_Kegiatan || ''),
kelompok: String(x.Kelompok || x.Asal_Desa || ''),
acara: x.Nama_Acara || 'Perizinan lama',
status: x.Status,
keterangan: x.Keterangan || '',
waktu: formatAttendanceDateTime_(x),
waktuJam: attendanceClockDisplay_(x.Waktu_Hadir_Sebenarnya) || attendanceClockDisplay_(x.Timestamp) || '',
waktuInput: attendanceClockDisplay_(x.Timestamp) || '',
jenisInput: String(x.Jenis_Input || 'Normal/Lama'),
alasanSusulan: String(x.Alasan_Absensi_Susulan || ''),
ketepatanWaktu: x.Status === 'Hadir' ? attendanceScheduleStatus_(x, scheduleRows) : ''
}))
};
}

/************************************************************
* FITUR JADWAL AMRIN JAMI' (MENU BARU)
************************************************************/
function ensureJadwalTempatColumn_() {
  const sh = getSheet_(CONFIG.SHEET_JADWAL);
  const m = headerMap_(sh);
  if (m.Tempat === undefined) {
    sh.getRange(1, sh.getLastColumn() + 1).setValue('Tempat');
  }
  return headerMap_(sh);
}

function ensureJadwalIds_() {
const sh = getSheet_(CONFIG.SHEET_JADWAL);
const m = headerMap_(sh);
if (m.Jadwal_ID === undefined || sh.getLastRow() < 2) return;
const range = sh.getRange(2, m.Jadwal_ID + 1, sh.getLastRow() - 1, 1);
const values = range.getDisplayValues();
let changed = false;
values.forEach(row => { if (!String(row[0] || '').trim()) { row[0] = 'JAD-' + Utilities.getUuid(); changed = true; } });
if (changed) range.setValues(values);
}

function verifyAmrinPin(wilayah, pin) {
const targetPin = AMRIN_PINS[String(wilayah || '').trim()];
if (!targetPin) throw new Error('Wilayah tidak valid.');
if (String(pin || '').trim() !== targetPin) throw new Error('PIN ' + wilayah + ' salah.');
return { success: true, message: 'PIN valid untuk pengelolaan jadwal ' + wilayah + '.' };
}

// Jadwal bersifat publik untuk dibaca. PIN hanya diwajibkan untuk mutasi data.
function getJadwalAmrin(wilayah) {
ensureJadwalTempatColumn_();
const valid = ['Desa Indihiang', 'Panyingkiran', 'Bungursari', 'Cihideung', 'Cilembang', 'Linggajaya', 'Cilamajang'];
const target = String(wilayah || '').trim();
if (target && valid.indexOf(target) < 0) throw new Error('Wilayah jadwal tidak valid.');
return readObjects_(CONFIG.SHEET_JADWAL)
.filter(row => !target || String(row.Wilayah || '').trim() === target)
.map(row => ({
id: String(row.Jadwal_ID || ''), tanggal: normalizeDate_(row.Tanggal),
wilayah: String(row.Wilayah || ''), tingkatKegiatan: String(row.Tingkat_Kegiatan || ''),
jenisKegiatan: String(row.Jenis_Kegiatan || ''), namaAcara: String(row.Nama_Acara || ''),
waktuMulai: normalizeClockTime_(row.Waktu_Mulai) || String(row.Waktu_Mulai || ''), waktuSelesai: normalizeClockTime_(row.Waktu_Selesai) || String(row.Waktu_Selesai || ''),
materi: String(row.Materi || ''), tempat: String(row.Tempat || ''), keterangan: String(row.Keterangan || '')
}))
.sort((a,b) => a.tanggal.localeCompare(b.tanggal) || a.waktuMulai.localeCompare(b.waktuMulai));
}

function validateAmrinMutation_(p) {
if (!p) throw new Error('Data jadwal tidak ditemukan.');
verifyAmrinPin(p.wilayah, p.pin);
const tanggal = normalizeDate_(p.tanggal);
if (!tanggal) throw new Error('Tanggal jadwal tidak valid.');
const wilayah = String(p.wilayah || '').trim();
const level = String(p.tingkatKegiatan || '').trim();
const jenis = String(p.jenisKegiatan || '').trim();
const nama = String(p.namaAcara || '').trim();
if (!nama || !['Desa','Kelompok'].includes(level)) throw new Error('Tingkat dan nama acara wajib dipilih.');
const ev = validateEvent_({tingkatKegiatan:level, jenisKegiatan:jenis, namaAcara:nama});
if (level === 'Desa' && wilayah !== 'Desa Indihiang') throw new Error('Jadwal Desa hanya dapat disimpan pada Desa Indihiang.');
if (level === 'Kelompok' && wilayah === 'Desa Indihiang') throw new Error('Jadwal Kelompok harus menggunakan wilayah kelompok.');
const mulai = String(p.waktuMulai || '').trim(), selesai = String(p.waktuSelesai || '').trim();
if ((mulai && !/^([01]\d|2[0-3]):[0-5]\d$/.test(mulai)) || (selesai && !/^([01]\d|2[0-3]):[0-5]\d$/.test(selesai))) throw new Error('Format waktu harus HH:MM.');
if (mulai && selesai && selesai <= mulai) throw new Error('Waktu selesai harus setelah waktu mulai.');
return {tanggal,wilayah,level,jenis,nama,mulai,selesai,materi:String(p.materi||'').trim(),tempat:String(p.tempat||'').trim(),keterangan:String(p.keterangan||'').trim()};
}

function saveJadwalAmrin(p) {
const d = validateAmrinMutation_(p);
const lock = LockService.getScriptLock(); lock.waitLock(30000);
try {
const sh = getSheet_(CONFIG.SHEET_JADWAL);
ensureJadwalTempatColumn_();
const id = 'JAD-' + Utilities.getUuid();
appendObject_(sh, {Timestamp:new Date(),Tanggal:d.tanggal,Wilayah:d.wilayah,Tingkat_Kegiatan:d.level,Jenis_Kegiatan:d.jenis,Nama_Acara:d.nama,Waktu_Mulai:d.mulai,Waktu_Selesai:d.selesai,Materi:d.materi,Keterangan:d.keterangan,Jadwal_ID:id,Tempat:d.tempat});
return {success:true,id,message:'Jadwal berhasil ditambahkan.'};
} finally { lock.releaseLock(); }
}

function saveJadwalAmrinBatch(p) {
if (!p || !Array.isArray(p.jadwal) || !p.jadwal.length) throw new Error('Daftar jadwal kosong.');
if (p.jadwal.length > 30) throw new Error('Maksimal 30 jadwal dalam satu kali penyimpanan.');
const prepared = p.jadwal.map((item, index) => {
const d = validateAmrinMutation_(Object.assign({}, item, { wilayah: p.wilayah, pin: p.pin, tanggal: p.tanggal }));
return d;
});
const lock = LockService.getScriptLock(); lock.waitLock(30000);
try {
const sh = getSheet_(CONFIG.SHEET_JADWAL);
ensureJadwalTempatColumn_();
const m = headerMap_(sh);
const lastCol = sh.getLastColumn();
const rows = prepared.map(d => {
const obj = {Timestamp:new Date(),Tanggal:d.tanggal,Wilayah:d.wilayah,Tingkat_Kegiatan:d.level,Jenis_Kegiatan:d.jenis,Nama_Acara:d.nama,Waktu_Mulai:d.mulai,Waktu_Selesai:d.selesai,Materi:d.materi,Keterangan:d.keterangan,Jadwal_ID:'JAD-'+Utilities.getUuid(),Tempat:d.tempat};
const row = new Array(lastCol).fill('');
Object.keys(obj).forEach(k => { if (m[k] !== undefined) row[m[k]] = obj[k]; });
return row;
});
const startRow = sh.getLastRow() + 1;
sh.getRange(startRow, 1, rows.length, lastCol).setValues(rows);
SpreadsheetApp.flush();
return {success:true,count:rows.length,message:rows.length+' jadwal berhasil ditambahkan sekaligus.'};
} finally { lock.releaseLock(); }
}

function getAmrinScheduleTemplates(wilayah) {
const region=String(wilayah||'').trim();
const valid=['Desa Indihiang','Panyingkiran','Bungursari','Cihideung','Cilembang','Linggajaya','Cilamajang'];
if(valid.indexOf(region)<0)throw new Error('Wilayah template tidak valid.');
return readObjects_('Template_Jadwal_Amrin').filter(x=>String(x.Wilayah||'').trim()===region).map(x=>({
 id:String(x.Template_ID||''),namaTemplate:String(x.Nama_Template||''),tingkatKegiatan:String(x.Tingkat_Kegiatan||''),jenisKegiatan:String(x.Jenis_Kegiatan||''),namaAcara:String(x.Nama_Acara||''),hariMinggu:String(x.Hari_Minggu||''),waktuMulai:normalizeClockTime_(x.Waktu_Mulai),waktuSelesai:normalizeClockTime_(x.Waktu_Selesai),materi:String(x.Materi||''),tempat:String(x.Tempat||''),keterangan:String(x.Keterangan||'')
})).sort((a,b)=>a.namaTemplate.localeCompare(b.namaTemplate,'id'));
}

function saveAmrinTemplate_(p, data) {
if(!p.simpanTemplate)return null;
const name=String(p.namaTemplate||'').trim();
if(!name)throw new Error('Nama template wajib diisi.');
if(name.length>80)throw new Error('Nama template maksimal 80 karakter.');
const sh=getSheet_('Template_Jadwal_Amrin'),m=headerMap_(sh);
const rows=readObjects_('Template_Jadwal_Amrin');
const existing=rows.findIndex(x=>String(x.Wilayah||'').trim()===data.wilayah && String(x.Nama_Template||'').trim().toLowerCase()===name.toLowerCase());
const id=existing>=0?String(rows[existing].Template_ID||'TPL-'+Utilities.getUuid()):'TPL-'+Utilities.getUuid();
const obj={Template_ID:id,Wilayah:data.wilayah,Nama_Template:name,Tingkat_Kegiatan:data.level,Jenis_Kegiatan:data.jenis,Nama_Acara:data.nama,Hari_Minggu:data.days.join(','),Waktu_Mulai:data.mulai,Waktu_Selesai:data.selesai,Materi:data.materi,Tempat:data.tempat,Keterangan:data.keterangan,Diubah_Pada:new Date()};
if(existing>=0){const row=existing+2;Object.keys(obj).forEach(k=>{if(m[k]!==undefined)sh.getRange(row,m[k]+1).setValue(obj[k]);});}
else appendObject_(sh,obj);
return id;
}

function saveJadwalAmrinRecurring(p) {
if(!p)throw new Error('Data generate jadwal tidak ditemukan.');
const wilayah=String(p.wilayah||'').trim();verifyAmrinPin(wilayah,p.pin);
const valid=['Desa Indihiang','Panyingkiran','Bungursari','Cihideung','Cilembang','Linggajaya','Cilamajang'];
if(valid.indexOf(wilayah)<0)throw new Error('Wilayah jadwal tidak valid.');
if(!Array.isArray(p.jadwal)||!p.jadwal.length)throw new Error('Preview jadwal kosong.');
if(p.jadwal.length>180)throw new Error('Maksimal 180 jadwal dalam satu kali generate.');
const first=normalizeDate_(p.jadwal[0].tanggal),last=normalizeDate_(p.jadwal[p.jadwal.length-1].tanggal);
if(!first||!last)throw new Error('Periode tanggal tidak valid.');
const level=wilayah==='Desa Indihiang'?'Desa':'Kelompok';
const prepared=p.jadwal.map((item,i)=>{
 const d=validateAmrinMutation_(Object.assign({},item,{wilayah,pin:p.pin}));
 if(d.level!==level)throw new Error('Tingkat kegiatan tidak sesuai dengan wilayah pada jadwal ke-'+(i+1)+'.');
 return d;
});
const days=Array.isArray(p.hariMinggu)?[...new Set(p.hariMinggu.map(Number))]:[];
if(!days.length||days.some(day=>!Number.isInteger(day)||day<0||day>6))throw new Error('Pola hari kegiatan tidak valid.');
prepared.forEach((d,i)=>{const dateParts=d.tanggal.split('-').map(Number);const check=new Date(Date.UTC(dateParts[0],dateParts[1]-1,dateParts[2]));if(check.getUTCFullYear()!==dateParts[0]||check.getUTCMonth()!==dateParts[1]-1||check.getUTCDate()!==dateParts[2])throw new Error('Tanggal tidak valid pada jadwal ke-'+(i+1)+'.');const weekday=check.getUTCDay();if(!days.includes(weekday))throw new Error('Tanggal pada preview tidak sesuai dengan pola hari kegiatan (baris '+(i+1)+').');});
const lock=LockService.getScriptLock();lock.waitLock(30000);
try{
 const sh=getSheet_(CONFIG.SHEET_JADWAL);ensureJadwalTempatColumn_();
 const existing=readObjects_(CONFIG.SHEET_JADWAL);
 const keys=new Set(existing.map(x=>[normalizeDate_(x.Tanggal),String(x.Wilayah||'').trim(),String(x.Tingkat_Kegiatan||''),String(x.Jenis_Kegiatan||''),String(x.Nama_Acara||''),normalizeClockTime_(x.Waktu_Mulai)].join('|')));
 const rowsToAdd=[];let skipped=0;
 prepared.forEach(d=>{
  const key=[d.tanggal,d.wilayah,d.level,d.jenis,d.nama,d.mulai].join('|');
  if(keys.has(key)){skipped++;return;}
  keys.add(key);
  rowsToAdd.push({Timestamp:new Date(),Tanggal:d.tanggal,Wilayah:d.wilayah,Tingkat_Kegiatan:d.level,Jenis_Kegiatan:d.jenis,Nama_Acara:d.nama,Waktu_Mulai:d.mulai,Waktu_Selesai:d.selesai,Materi:d.materi,Keterangan:d.keterangan,Jadwal_ID:'JAD-'+Utilities.getUuid(),Tempat:d.tempat});
 });
 if(rowsToAdd.length){
  const m=headerMap_(sh),lastCol=sh.getLastColumn();
  const values=rowsToAdd.map(obj=>{const row=new Array(lastCol).fill('');Object.keys(obj).forEach(k=>{if(m[k]!==undefined)row[m[k]]=obj[k];});return row;});
  sh.getRange(sh.getLastRow()+1,1,values.length,lastCol).setValues(values);
 }
 const templateId=saveAmrinTemplate_(p,{wilayah,level,jenis:prepared[0].jenis,nama:prepared[0].nama,days, mulai:prepared[0].mulai,selesai:prepared[0].selesai,materi:prepared[0].materi,tempat:prepared[0].tempat,keterangan:prepared[0].keterangan});
 SpreadsheetApp.flush();
 return {success:true,inserted:rowsToAdd.length,skipped,message:rowsToAdd.length+' jadwal berhasil dibuat; '+skipped+' jadwal duplikat dilewati.'+(templateId?' Template tersimpan.':'')};
}finally{lock.releaseLock();}
}

function updateJadwalAmrin(p) {
const d = validateAmrinMutation_(p);
const id = String(p.id || '').trim(); if (!id) throw new Error('ID jadwal tidak ditemukan.');
const lock = LockService.getScriptLock(); lock.waitLock(30000);
try {
ensureJadwalTempatColumn_();
const sh = getSheet_(CONFIG.SHEET_JADWAL), m = headerMap_(sh);
if (m.Jadwal_ID === undefined) throw new Error('Kolom Jadwal_ID belum tersedia. Jalankan setupDatabase().');
const rows = readObjects_(CONFIG.SHEET_JADWAL);
const ix = rows.findIndex(x => String(x.Jadwal_ID || '') === id && String(x.Wilayah || '') === d.wilayah);
if (ix < 0) throw new Error('Jadwal tidak ditemukan atau sudah dihapus.');
const row = ix + 2;
const values = {Timestamp:new Date(),Tanggal:d.tanggal,Tingkat_Kegiatan:d.level,Jenis_Kegiatan:d.jenis,Nama_Acara:d.nama,Waktu_Mulai:d.mulai,Waktu_Selesai:d.selesai,Materi:d.materi,Tempat:d.tempat,Keterangan:d.keterangan};
Object.keys(values).forEach(k => { if (m[k] !== undefined) sh.getRange(row,m[k]+1).setValue(values[k]); });
return {success:true,message:'Jadwal berhasil diperbarui.'};
} finally { lock.releaseLock(); }
}

function deleteJadwalAmrin(p) {
if (!p) throw new Error('Data penghapusan tidak valid.');
verifyAmrinPin(p.wilayah,p.pin);
const id = String(p.id || '').trim(); if (!id) throw new Error('ID jadwal tidak ditemukan.');
const lock = LockService.getScriptLock(); lock.waitLock(30000);
try {
ensureJadwalTempatColumn_();
const sh = getSheet_(CONFIG.SHEET_JADWAL), m = headerMap_(sh);
if (m.Jadwal_ID === undefined) throw new Error('Kolom Jadwal_ID belum tersedia. Jalankan setupDatabase().');
const rows = readObjects_(CONFIG.SHEET_JADWAL);
const ix = rows.findIndex(x => String(x.Jadwal_ID || '') === id && String(x.Wilayah || '') === String(p.wilayah));
if (ix < 0) throw new Error('Jadwal tidak ditemukan atau sudah dihapus.');
sh.deleteRow(ix + 2);
return {success:true,message:'Jadwal berhasil dihapus.'};
} finally { lock.releaseLock(); }
}

// Pemeriksaan awal sebelum absensi: memberi tahu jika pilihan berbeda dari jadwal hari ini.
function checkAttendanceSchedule(p) {
const ev = validateEvent_(p || {});
const today = Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd');
const region = ev.tingkat === 'Desa' ? 'Desa Indihiang' : String(p.kelompok || '').trim();
const all = readObjects_(CONFIG.SHEET_JADWAL).filter(x => normalizeDate_(x.Tanggal) === today && String(x.Wilayah || '').trim() === region);
if (!all.length) return {hasSchedule:false,warning:false};
const scheduled = all.filter(x => String(x.Tingkat_Kegiatan || '') === ev.tingkat);
const matches = scheduled.some(x => String(x.Nama_Acara || '').trim() === ev.nama);
if (matches) return {hasSchedule:true,warning:false};
const names = scheduled.map(x => String(x.Nama_Acara || '') + (x.Waktu_Mulai ? ' ('+x.Waktu_Mulai+(x.Waktu_Selesai?'–'+x.Waktu_Selesai:'')+')' : ''));
return {hasSchedule:true,warning:true,region,scheduled:names,message:'Perhatian! Saat ini Amrin Jami\' yang dijadwalkan adalah: '+(names.join(', ') || 'tidak ada acara dengan tingkat kegiatan ini')+'. Apakah Anda tidak salah memilih acara?'};
}

function normalizeDate_(v) {
if (v instanceof Date && !isNaN(v.getTime())) {
return Utilities.formatDate(v, CONFIG.TIMEZONE, 'yyyy-MM-dd');
}
const s = String(v || '').trim();
if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
let m = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})(?:\s.*)?$/);
if (m) {
  const day = Number(m[1]), month = Number(m[2]), year = Number(m[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === day) {
    return String(year).padStart(4, '0') + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0');
  }
  return '';
}
m = s.match(/^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})$/);
if (m) return m[1] + '-' + String(m[2]).padStart(2, '0') + '-' + String(m[3]).padStart(2, '0');
const d = new Date(s);
return isNaN(d.getTime()) ? '' : Utilities.formatDate(d, CONFIG.TIMEZONE, 'yyyy-MM-dd');
}

/** Opsi form publik SDC: hanya identitas minimum dari master Jamaah Tetap. */
function getSdcFormOptions() { return { events: getEventOptions() }; }

/** Pencarian publik dibatasi minimal 3 karakter dan hasil maksimum 25; tidak membocorkan seluruh master jamaah. */
function searchSdcJamaah(p) {
  const q = String(p && p.query || '').trim().toLowerCase();
  if (q.length < 3) return [];
  return getJamaahList().filter(x => x.nama.toLowerCase().includes(q) || x.id.toLowerCase().includes(q))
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
  const jamaahMaster = getJamaahList();
  const person = jamaahMaster.find(x => x.id === id);
  if (!person) throw new Error('Jamaah tidak ditemukan pada data Jamaah Tetap. Muat ulang form.');
  if (jenisPengaju === 'Peserta') { namaPengaju = person.nama; }
  if (jenisPengaju === 'Keluarga') {
    const family = jamaahMaster.find(x => x.id === idPengaju);
    if (!family) throw new Error('Nama pemohon keluarga tidak ditemukan pada master Jamaah Tetap.');
    namaPengaju = family.nama;
  }
  const ev = validateEvent_(p);
  const sdcSchedule = findMatchingAttendanceSchedule_({kelompok:person.kelompok, sesiKe:2}, ev, person, date);
  if (!sdcSchedule) throw new Error('Sesi 2 belum terjadwal untuk acara dan wilayah jamaah ini. Pengajuan SDC belum dapat dibuat.');
  validatePersonForEvent_(person, ev, {jadwalId:String(sdcSchedule.Jadwal_ID||'')});
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const sh = sdcRequestSheet_();
    const rows = readObjects_('SDC_Pengajuan');
    const duplicateRequest = rows.find(x => String(x.ID_Jamaah) === id && normalizeDate_(x.Tanggal) === tanggal && String(x.Nama_Acara) === ev.nama && ['Menunggu Konfirmasi','Disetujui'].includes(String(x.Status_Verifikasi)));
    if (duplicateRequest) throw new Error('Pengajuan untuk jamaah, tanggal, dan acara ini sudah ada (' + duplicateRequest.Status_Verifikasi + ').');
    const attendance = readObjects_(CONFIG.SHEET_ABSEN);
    const alreadyInSession2 = attendance.find(x => String(x.ID_Jamaah) === id && normalizeDate_(x.Tanggal) === tanggal && String(x.Nama_Acara || '') === ev.nama && String(x.Jadwal_ID || '').trim() === String(sdcSchedule.Jadwal_ID || '').trim());
    if (alreadyInSession2) throw new Error('Jamaah sudah tercatat pada Sesi 2. Pengajuan SDC tidak dapat dibuat.');
    const requestId = 'SDC-' + Utilities.getUuid().replace(/-/g,'').slice(0,16).toUpperCase();
    appendObject_(sh, { Request_ID:requestId, Timestamp_Pengajuan:new Date(), Tanggal:tanggal, ID_Jamaah:id, Nama_Lengkap:person.nama, Kelompok:person.kelompok, Jenjang_Pengajian:person.jenjang, Tingkat_Kegiatan:ev.tingkat, Jenis_Kegiatan:ev.jenis, Nama_Acara:ev.nama, Alasan:alasan, Jenis_Pengaju:jenisPengaju, Nama_Pengaju:namaPengaju, ID_Pengaju:idPengaju, Hubungan_Pengaju:hubungan, Keterangan:String(p.keterangan || '').trim().slice(0,500), Status_Verifikasi:'Menunggu Konfirmasi', Diajukan_Oleh:jenisPengaju, Jadwal_ID:String(sdcSchedule.Jadwal_ID||'') });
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
  return readObjects_('SDC_Pengajuan').filter(x => String(x.Status_Verifikasi) === 'Menunggu Konfirmasi').map(x => ({ requestId:x.Request_ID, tanggal:x.Tanggal, idJamaah:x.ID_Jamaah, nama:x.Nama_Lengkap, kelompok:x.Kelompok, jenjang:x.Jenjang_Pengajian, tingkatKegiatan:x.Tingkat_Kegiatan, jenisKegiatan:x.Jenis_Kegiatan, namaAcara:x.Nama_Acara, alasan:x.Alasan, jenisPengaju:x.Jenis_Pengaju, namaPengaju:x.Nama_Pengaju, hubunganPengaju:x.Hubungan_Pengaju, keterangan:x.Keterangan }));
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
      const person = getJamaahList().find(x => x.id === String(request.ID_Jamaah));
      if (!person) throw new Error('Data jamaah tidak ditemukan. Pengajuan tidak dapat disahkan.');
      const event = validateEvent_({ tingkatKegiatan:request.Tingkat_Kegiatan, jenisKegiatan:request.Jenis_Kegiatan, namaAcara:request.Nama_Acara });
      const sdcSchedule = findMatchingAttendanceSchedule_({kelompok:person.kelompok, sesiKe:2}, event, person, new Date(normalizeDate_(request.Tanggal)+'T12:00:00+07:00'));
      if (!sdcSchedule) throw new Error('Sesi 2 tidak ditemukan pada tanggal pengajuan. Pengajuan tidak dapat disahkan.');
      validatePersonForEvent_(person, event, {jadwalId:String(sdcSchedule.Jadwal_ID||'')});
      const attendance = getSheet_(CONFIG.SHEET_ABSEN); ensureAttendanceColumns_(attendance);
      const existing = readObjects_(CONFIG.SHEET_ABSEN).find(x => String(x.ID_Jamaah) === person.id && normalizeDate_(x.Tanggal) === normalizeDate_(request.Tanggal) && String(x.Nama_Acara || '') === event.nama && String(x.Jadwal_ID || '').trim() === String(sdcSchedule.Jadwal_ID || '').trim());
      if (existing) throw new Error('Jamaah sudah tercatat pada Sesi 2. Pengajuan SDC tidak dapat disahkan agar tidak terjadi hitung ganda.');
      appendObject_(attendance, { Timestamp:now, Tanggal:normalizeDate_(request.Tanggal), ID_Jamaah:person.id, Nama_Lengkap:person.nama, Kelompok:person.kelompok, Dapukan:person.dapukan, Status:'Hadir', Keterangan:'Hadir via SDC. Alasan: ' + String(request.Alasan), Petugas:session.displayName || session.username || 'Administrator', Jenjang_Pengajian:person.jenjang, Jenis_Kelamin:person.jenisKelamin, Tingkat_Kegiatan:event.tingkat, Jenis_Kegiatan:event.jenis, Nama_Acara:event.nama, Jadwal_ID:String(sdcSchedule.Jadwal_ID||''), Ketepatan_Waktu:'Via SDC', Waktu_Hadir_Sebenarnya:'', Jenis_Input:'SDC', Alasan_Absensi_Susulan:String(request.Alasan), Metode_Kehadiran:'Hadir via SDC', Alasan_SDC:String(request.Alasan), SDC_Request_ID:requestId, Diverifikasi_Oleh:session.displayName || session.username || 'Administrator', Waktu_Verifikasi:now });
    }
    sh.getRange(rowIndex, headers.Status_Verifikasi + 1).setValue(decision);
    sh.getRange(rowIndex, headers.Timestamp_Verifikasi + 1).setValue(now);
    sh.getRange(rowIndex, headers.Diverifikasi_Oleh + 1).setValue(session.displayName || session.username || 'Administrator');
    sh.getRange(rowIndex, headers.Catatan_Verifikasi + 1).setValue(note);
    SpreadsheetApp.flush();
    return { success:true, message:decision === 'Disetujui' ? 'Pengajuan disetujui dan dicatat sebagai Hadir via SDC.' : 'Pengajuan ditolak.', decision };
  } finally { lock.releaseLock(); }
}

function ensureHeaders_(sheet, requiredHeaders) {
  if (!sheet) throw new Error('Sheet tidak tersedia untuk pemeriksaan header.');
  const lastCol=Math.max(sheet.getLastColumn(),1);
  let headers=sheet.getRange(1,1,1,lastCol).getDisplayValues()[0].map(x=>String(x||'').trim());
  if (!headers.some(Boolean)) {
    sheet.getRange(1,1,1,requiredHeaders.length).setValues([requiredHeaders]);
    sheet.setFrozenRows(1);
    return;
  }
  const missing=(requiredHeaders||[]).filter(h=>h && !headers.includes(h));
  if(missing.length) sheet.getRange(1,lastCol+1,1,missing.length).setValues([missing]);
}

function getSheet_(name) {
const props = PropertiesService.getScriptProperties();
const id = props.getProperty('SPREADSHEET_ID');
let ss = null;

if (id) {
ss = SpreadsheetApp.openById(id);
} else {
ss = SpreadsheetApp.getActiveSpreadsheet();
if (ss) {
props.setProperty('SPREADSHEET_ID', ss.getId());
}
}

if (!ss) {
throw new Error('ID Spreadsheet belum tersimpan. Jalankan Inisialisasi Database.');
}

let sh = ss.getSheetByName(name);
if (!sh) {
if (BASE_HEADERS[name]) {
  // Multiple Setting RPCs may initialize the schema concurrently. Re-check after
  // a failed insert so an already-created sheet is reused instead of surfacing a race.
  try { sh = ss.insertSheet(name); }
  catch (insertError) { sh = ss.getSheetByName(name); if (!sh) throw insertError; }
  ensureHeaders_(sh, BASE_HEADERS[name]);
  if (sh.getLastRow() === 0) sh.setFrozenRows(1);
  sh.getRange(1, 1, 1, sh.getLastColumn()).setFontWeight('bold').setBackground('#064E3B').setFontColor('#FDE68A');
} else {
throw new Error('Sheet "' + name + '" tidak ditemukan. Jalankan Inisialisasi Database.');
}
}
return sh;
}

function aturTinggiBarisQRLayout_(sheet, baris, tinggi = 200) {
if (!sheet || baris < 1) return;
sheet.setRowHeight(baris, tinggi);
}

function sinkronkanCetakOtomatis_() {
const ss = getSheet_(CONFIG.SHEET_JAMAAH).getParent();
const jamaahSheet = ss.getSheetByName(CONFIG.SHEET_JAMAAH);
const cetakSheet = ss.getSheetByName('Cetak_Otomatis');

if (!jamaahSheet) {
throw new Error('Sheet ' + CONFIG.SHEET_JAMAAH + ' tidak ditemukan.');
}
if (!cetakSheet) {
return getJamaahList();
}

const daftar = getJamaahList();
const lastRow = cetakSheet.getLastRow();
if (lastRow >= 2) {
cetakSheet.getRange(2, 1, lastRow - 1, Math.max(cetakSheet.getLastColumn(), 4)).clearContent();
}

if (daftar.length > 0) {
const rows = daftar.map((item, idx) => {
const baris = idx + 2;
const rumusQR =
'=IMAGE("https://quickchart.io/qr?text="&ENCODEURL(A' +
baris +
')&"&size=400")';
return [item.id, item.nama, item.kelompok, rumusQR];
});

cetakSheet.getRange(2, 1, rows.length, 1).setNumberFormat('@');
cetakSheet.getRange(2, 1, rows.length, 4).setValues(rows);
}

return daftar;
}

function perbaruiLayoutQR_() {
sinkronkanCetakOtomatis_();

const ss = getSheet_(CONFIG.SHEET_JAMAAH).getParent();
const sumber = ss.getSheetByName('Cetak_Otomatis');
const tujuan = ss.getSheetByName('Layout_Cetak');

if (!sumber || !tujuan) {
throw new Error('Sheet Cetak_Otomatis atau Layout_Cetak tidak ditemukan.');
}

SpreadsheetApp.flush();

const lastRowSumber = sumber.getLastRow();
if (lastRowSumber < 2) return 0;

const rowsData = sumber.getRange(2, 1, lastRowSumber - 1, 3).getDisplayValues();
const daftarKartu = rowsData
.filter(r => String(r[0] || '').trim() !== '' || String(r[1] || '').trim() !== '')
.map(r => ({
id: String(r[0] || '').trim(),
nama: String(r[1] || '').trim(),
kelompok: String(r[2] || '').trim()
}));

const jumlahJamaah = daftarKartu.length;
if (jumlahJamaah === 0) return 0;

const jumlahHalaman = Math.ceil(jumlahJamaah / 4);
const tinggiHalaman = 15;
const barisTerakhirDibutuhkan = (jumlahHalaman - 1) * tinggiHalaman + 13;

if (tujuan.getMaxRows() < barisTerakhirDibutuhkan) {
tujuan.insertRowsAfter(tujuan.getMaxRows(), barisTerakhirDibutuhkan - tujuan.getMaxRows());
}

const kapasitas = jumlahHalaman * 4;

for (let i = 0; i < kapasitas; i++) {
const hal = Math.floor(i / 4);
const pos = i % 4;
const col = (pos % 2 === 0) ? 1 : 3;
const barisAwal = 2 + (hal * tinggiHalaman) + (pos >= 2 ? 7 : 0);

const barisLabelAtas = barisAwal - 1;
const barisID = barisAwal;
const barisNama = barisAwal + 1;
const barisKelompok = barisAwal + 2;
const barisQR = barisAwal + 3;
const barisLabelBawah = barisAwal + 4;

if (i < jumlahJamaah) {
const item = daftarKartu[i];

if (barisLabelAtas >= 1) {
tujuan.getRange(barisLabelAtas, col).setValue('DESA INDIHIANG');
}
tujuan.getRange(barisID, col).setValue(item.id);
tujuan.getRange(barisNama, col).setValue(item.nama);
tujuan.getRange(barisKelompok, col).setValue(item.kelompok);

if (item.id) {
tujuan.getRange(barisQR, col).setFormula(
'=IMAGE("https://quickchart.io/qr?text="&ENCODEURL("' +
item.id.replace(/"/g, '""') +
'")&"&size=400")'
);
aturTinggiBarisQRLayout_(tujuan, barisQR, 200);
} else {
tujuan.getRange(barisQR, col).clearContent();
}

tujuan.getRange(barisLabelBawah, col).setValue('KARTU IDENTITAS JAMAAH');
} else {
if (barisLabelAtas >= 1) {
tujuan.getRange(barisLabelAtas, col).clearContent();
}
tujuan.getRange(barisID, col, 5, 1).clearContent();
}
}

SpreadsheetApp.flush();
return jumlahJamaah;
}

function updateLayoutQR() {
return perbaruiLayoutQR_();
}

function menuAturPinIzin() {
const ui = SpreadsheetApp.getUi();
const r = ui.prompt('Atur PIN Izin', 'Masukkan PIN izin baru (minimal 4 karakter):', ui.ButtonSet.OK_CANCEL);
if (r.getSelectedButton() !== ui.Button.OK) return;
const pin = String(r.getResponseText() || '').trim();
if (pin.length < 4) {
ui.alert('PIN izin minimal 4 karakter.');
return;
}
PropertiesService.getScriptProperties().setProperty(CONFIG.IZIN_PIN_PROPERTY, pin);
setPermissionLock_(true);
ui.alert('PIN izin berhasil disimpan. Akses menu dan link perizinan otomatis DIKUNCI.');
}

// Menu internal dan tautan ?page=izin menggunakan satu status kunci server.
// Dengan demikian tidak ada jalur alternatif yang dapat melewati kunci melalui RPC.
function getPermissionAccessStatus(accessType) {
const props = PropertiesService.getScriptProperties();
const raw = props.getProperty(CONFIG.IZIN_LOCKED_PROPERTY);
const locked = raw !== 'false'; // fail-closed: selain nilai eksplisit false, akses dianggap terkunci
const hasPin = Boolean(String(props.getProperty(CONFIG.IZIN_PIN_PROPERTY) || '').trim());
return { locked, hasPin, accessType: accessType === 'link' ? 'link' : 'menu' };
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
const savedPin = String(props.getProperty(CONFIG.IZIN_PIN_PROPERTY) || '').trim();
if (!savedPin) throw new Error('PIN izin belum diatur. Atur melalui ABSENSI PENGAJIAN > Atur PIN Izin.');
if (String(pin || '').trim() !== savedPin) throw new Error('PIN izin salah.');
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

// UPDATE: Pemeriksaan sesi khusus Admin dan Petugas untuk Perizinan Petugas.
function checkPermissionStaffSession(token) {
  try {
    const session = validateAnySessionToken_(token, false);

    if (!['admin', 'petugas'].includes(String(session.role || ''))) {
      throw new Error('Perizinan Petugas hanya dapat diakses oleh Admin atau Petugas.');
    }

    return {
      valid: true,
      role: session.role,
      username: session.username || '',
      name: session.displayName || session.username || ''
    };
  } catch (err) {
    return {
      valid: false,
      message: err.message || 'Sesi petugas tidak valid.'
    };
  }
}

/** Status publik berbasis kode acak pengajuan; hanya mengembalikan data minimum. */
function getSdcRequestStatus(p) {
  const requestId = String((p && p.requestId) || '').trim().toUpperCase();
  if (!/^SDC-[A-F0-9]{16}$/.test(requestId)) throw new Error('Kode pelacakan tidak valid.');
  const row = readObjects_('SDC_Pengajuan').find(x => String(x.Request_ID || '').toUpperCase() === requestId);
  if (!row) throw new Error('Pengajuan tidak ditemukan. Periksa kembali kode pelacakan.');
  return {
    requestId: requestId,
    nama: String(row.Nama_Lengkap || ''),
    tanggal: normalizeDate_(row.Tanggal),
    acara: String(row.Nama_Acara || ''),
    status: String(row.Status_Verifikasi || 'Menunggu Konfirmasi'),
    catatan: String(row.Catatan_Verifikasi || ''),
    waktuVerifikasi: row.Timestamp_Verifikasi ? String(row.Timestamp_Verifikasi) : ''
  };
}


function getPermissionScheduleOptions(p) {
  p = p || {};
  const person = findJamaah_(p.id);
  if (!person) throw new Error('Pilih Jamaah Tetap yang valid terlebih dahulu.');
  const event = validateEvent_(p);
  const region = event.tingkat === 'Desa' ? 'Desa Indihiang' : String(person.kelompok || '').trim();
  if (!region) throw new Error('Kelompok jamaah belum terisi pada data master.');

  const schedules = readObjects_(CONFIG.SHEET_JADWAL)
    .filter(row => String(row.Wilayah || '').trim() === region &&
      String(row.Tingkat_Kegiatan || '').trim() === event.tingkat &&
      String(row.Jenis_Kegiatan || '').trim() === event.jenis &&
      String(row.Nama_Acara || '').trim() === event.nama &&
      normalizeDate_(row.Tanggal) && String(row.Jadwal_ID || '').trim())
    .filter(row => {
      try {
        validatePersonForEvent_(person, event, Object.assign({}, p, { tanggal: normalizeDate_(row.Tanggal) }));
        return true;
      } catch (err) { return false; }
    })
    .map(row => ({
      id: String(row.Jadwal_ID).trim(),
      tanggal: normalizeDate_(row.Tanggal),
      waktuMulai: normalizeClockTime_(row.Waktu_Mulai),
      waktuSelesai: normalizeClockTime_(row.Waktu_Selesai),
      wilayah: String(row.Wilayah || '').trim(),
      tingkatKegiatan: String(row.Tingkat_Kegiatan || '').trim(),
      jenisKegiatan: String(row.Jenis_Kegiatan || '').trim(),
      namaAcara: String(row.Nama_Acara || '').trim(),
      materi: String(row.Materi || '').trim(),
      tempat: String(row.Tempat || '').trim()
    }))
    .sort((a, b) => a.tanggal.localeCompare(b.tanggal) || String(a.waktuMulai || '').localeCompare(String(b.waktuMulai || '')));

  return { jadwal: schedules, total: schedules.length, wilayah: region,
    message: schedules.length ? 'Pilih jadwal resmi yang menjadi alasan Izin/Sakit.' : 'Belum ada jadwal resmi yang cocok dan memenuhi ketentuan peserta untuk jamaah ini.' };
}
