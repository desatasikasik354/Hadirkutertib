/** Throttle server-side berbasis Script Cache; gagal fechado saat batas tercapai. */
function enforcePublicThrottle_(name, limit, windowSeconds) {
  const cache = CacheService.getScriptCache();
  const key = 'HK_THROTTLE_' + String(name).replace(/[^A-Z0-9_]/gi, '_');
  const lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    const current = Number(cache.get(key) || 0);
    if (current >= limit) throw new Error('Terlalu banyak permintaan. Silakan coba kembali beberapa saat lagi.');
    cache.put(key, String(current + 1), windowSeconds);
  } finally { lock.releaseLock(); }
}
function enforceLoginFailureThrottle_(name) {
  const cache = CacheService.getScriptCache();
  const key = 'HK_LOGIN_FAIL_' + String(name).toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0,60);
  const current = Number(cache.get(key) || 0);
  if (current >= 5) throw new Error('Terlalu banyak percobaan login gagal. Tunggu 15 menit sebelum mencoba kembali.');
  cache.put(key, String(current + 1), 900);
}
function clearLoginFailureThrottle_(name) {
  CacheService.getScriptCache().remove('HK_LOGIN_FAIL_' + String(name).toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0,60));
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
      if (adminHash !== staffPinHash_(entered, adminSalt)) { enforceLoginFailureThrottle_('staff_admin'); throw new Error('Username atau password administrator salah.'); }
    } else {
      // Kompatibilitas: administrator yang belum migrasi tetap dapat memakai PIN lama.
      const legacyAdminPin = String(props.getProperty(CONFIG.STAFF_PIN_PROPERTY) || '').trim();
      if (!legacyAdminPin || entered !== legacyAdminPin) { enforceLoginFailureThrottle_('staff_admin'); throw new Error('Username atau password administrator salah.'); }
    }
    clearLoginFailureThrottle_('staff_admin');
    return newSession_('admin', 'admin', 'ALL', 'Administrator');
  }

  const account = staffAccounts_().find(a => String(a.username || '').toLowerCase() === u && a.active !== false);
  if (!account) { enforceLoginFailureThrottle_('staff_' + u); throw new Error('Username atau password petugas salah, atau akun tidak aktif.'); }

  // Password hash baru diprioritaskan. Akun lama tetap menggunakan pinHash sampai admin
  // menetapkan password baru melalui Pengelolaan Petugas.
  let valid = false;
  if (account.passwordHash && account.passwordSalt) {
    valid = account.passwordHash === staffPinHash_(entered, account.passwordSalt);
  } else if (account.pinHash && account.pinSalt) {
    valid = account.pinHash === staffPinHash_(entered, account.pinSalt);
  }
  if (!valid) { enforceLoginFailureThrottle_('staff_' + u); throw new Error('Username atau password petugas salah, atau akun tidak aktif.'); }
  clearLoginFailureThrottle_('staff_' + u);
  return newSession_('petugas', account.username, account.scope, account.name);
}
// Kompatibilitas untuk frontend lama: PIN lama tetap masuk sebagai administrator.
function verifyStaffPin(pin) { return verifyStaffCredentials('admin', pin); }
function verifyPiketPin(pin) {
  const props = PropertiesService.getScriptProperties();
  const entered = String(pin || '').trim();
  const salt = String(props.getProperty('PIKET_PIN_SALT') || '');
  const savedHash = String(props.getProperty('PIKET_PIN_HASH') || '');
  const legacy = String(props.getProperty(CONFIG.PIKET_PIN_PROPERTY) || '');
  let valid = !!(salt && savedHash && savedHash === staffPinHash_(entered, salt));
  if (!salt || !savedHash) {
    valid = !!legacy && entered === legacy;
    if (valid) {
      const newSalt = Utilities.getUuid();
      props.setProperty('PIKET_PIN_SALT', newSalt);
      props.setProperty('PIKET_PIN_HASH', staffPinHash_(entered, newSalt));
      props.deleteProperty(CONFIG.PIKET_PIN_PROPERTY);
    }
  }
  if (!valid) { enforceLoginFailureThrottle_('piket'); throw new Error('PIN piket salah.'); }
  clearLoginFailureThrottle_('piket');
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
  // UPDATE: semua orang tua/wali yang terkait dengan jamaah kelompok ini boleh dicatat hadir.
  const parentRepresentative = !!(ev && isAnyActiveParentForSchedule_(person,Object.assign({},p,{kelompok:expected}),ev,(p&&p.tanggal)?new Date(normalizeDate_(p.tanggal)+'T12:00:00+07:00'):new Date()));
  if (String(p && p.tingkatKegiatan || '') !== 'Kelompok' || (actual !== expected && !parentRepresentative)) {
    throw new Error('Akun ini hanya boleh mengabsen peserta ' + session.scope + '.');
  }
  return true;
}
