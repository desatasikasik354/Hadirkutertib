// Lapisan kompatibilitas RPC melalui API same-origin Vercel.
const gas = (() => {
  function invoke(action, args, success, failure) {
    const request = fetch('/api/gas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, args }),
      keepalive: action === 'logoutStaff'
    }).then(async response => {
      let payload;
      try { payload = await response.json(); }
      catch (_) { throw new Error('Respons server tidak dapat dibaca. Periksa konfigurasi Vercel dan Apps Script.'); }
      if (!response.ok || !payload || payload.ok !== true) {
        throw new Error((payload && payload.error) || 'Permintaan ke server gagal.');
      }
      return payload.result;
    });
    if (typeof success === 'function' || typeof failure === 'function') {
      request.then(value => { if (typeof success === 'function') success(value); })
        .catch(error => {
          if (typeof failure === 'function') failure({ message: error.message || String(error) });
          else console.error(error);
        });
    } else {
      request.catch(error => console.error('HADIRKUTERTIB API:', error));
    }
    return request;
  }
  function runner(success, failure) {
    return new Proxy({}, {
      get(_target, property) {
        if (property === 'withSuccessHandler') return callback => runner(callback, failure);
        if (property === 'withFailureHandler') return callback => runner(success, callback);
        if (property === 'then') return undefined;
        return (...args) => invoke(String(property), args, success, failure);
      }
    });
  }
  return { run: runner() };
})();

const INITIAL_PAGE = (new URLSearchParams(window.location.search).get('page') === 'izin') ? 'izin' : 'petugas', EXTERNAL_SCANNER_ORIGIN = 'https://desatasikasik354.github.io', EXTERNAL_SCANNER_URL = 'https://desatasikasik354.github.io/scanner-absensi-pengajian/', TIMEOUT = 10 * 60 * 1000;
const KEY = { TOKEN: 'hadirkutertib_staff_token', LAST: 'hadirkutertib_staff_last_active', ROLE: 'hadirkutertib_staff_role', USER: 'hadirkutertib_staff_user', DISPLAY: 'hadirkutertib_staff_display_name', SCOPE: 'hadirkutertib_staff_scope' };
let jamaahData = [], tamuData = [], selectedStaff = null, selectedPermission = null, scannerWindowRef = null, events = null, eventContext = null, sessionTimer = null, isProcessingScan = false;
let bulkEligibleIds = new Set(), bulkAttendanceStatuses = {}, selectedBulkIds = new Set(), isSavingBulkAttendance = false;
let izinUnlockedSession = '';
let makeupSelectedIds = new Set();
let exportCurrentHeaders = [];
let exportCurrentTable = null;
let izinAccessType = INITIAL_PAGE === 'izin' ? 'link' : 'menu';

// Variabel Pendukung Jadwal Amrin
let currentCalDate = new Date();
let amrinUnlockedRegion = '';
let amrinEventsData = [];

function $(id) { return document.getElementById(id); }
function flashNotification(el) { if (!el) return; el.classList.remove('notification-flash'); void el.offsetWidth; el.classList.add('notification-flash'); }
const NOTIFICATION_KEY = 'hadirkutertib_notification_history_v1';
let appToastTimer = null;
function readNotifications() { try { const data=JSON.parse(localStorage.getItem(NOTIFICATION_KEY)||'[]'); return Array.isArray(data)?data:[]; } catch (_) { return []; } }
function saveNotifications(items) { try { localStorage.setItem(NOTIFICATION_KEY,JSON.stringify(items.slice(0,30))); } catch (error) { console.warn('Riwayat notifikasi tidak dapat disimpan pada perangkat ini:', error); } updateNotificationBadge(); }
function safeNoticeText(value) { return String(value==null?'':value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function updateNotificationBadge() { const badge=$('notificationCount');if(!badge)return;const count=readNotifications().filter(x=>!x.read).length;badge.textContent=count>99?'99+':String(count);badge.classList.toggle('hidden',count===0); }
function addNotification(title,message,level='info') { const items=readNotifications();const cleanTitle=String(title||'Informasi'),cleanMessage=String(message||'');const now=Date.now();const duplicate=items.some(x=>x.title===cleanTitle&&x.message===cleanMessage&&now-new Date(x.createdAt).getTime()<60000);if(duplicate)return;items.unshift({id:String(now)+'_'+Math.random().toString(36).slice(2,7),title:cleanTitle,message:cleanMessage,level,createdAt:new Date(now).toISOString(),read:false});saveNotifications(items); }
function renderNotificationCenter() { const list=$('notificationList');if(!list)return;const items=readNotifications();if(!items.length){list.innerHTML='<div class="notification-empty"><i class="bi bi-bell-slash fs-3 d-block mb-2"></i>Belum ada riwayat notifikasi.</div>';return;}list.innerHTML=items.map(x=>{const icon=x.level==='success'?'bi-check-circle-fill':x.level==='danger'?'bi-exclamation-octagon-fill':x.level==='warning'?'bi-exclamation-triangle-fill':'bi-info-circle-fill';const date=new Date(x.createdAt).toLocaleString('id-ID',{dateStyle:'short',timeStyle:'short'});return `<div class="notification-item ${x.read?'':'unread'}"><i class="bi ${icon} notification-item-icon level-${safeNoticeText(x.level||'info')}"></i><div class="flex-grow-1"><strong>${safeNoticeText(x.title)}</strong><div class="small">${safeNoticeText(x.message)}</div><small>${safeNoticeText(date)}</small></div></div>`;}).join(''); }
function openNotificationCenter() { markNotificationsRead(false);renderNotificationCenter();const modal=$('notificationCenterModal');if(modal&&window.bootstrap)bootstrap.Modal.getOrCreateInstance(modal).show(); }
function markNotificationsRead(refresh=true) { saveNotifications(readNotifications().map(x=>({...x,read:true})));if(refresh)renderNotificationCenter(); }
function clearNotifications() { saveNotifications([]);renderNotificationCenter(); }
function showToast(title,message,level='success',duration=4200,record=false) { const box=$('appToast');if(!box)return;if(appToastTimer)clearTimeout(appToastTimer);const styles={success:['alert-success','bi-check-circle-fill'],danger:['alert-danger','bi-x-circle-fill'],warning:['alert-warning','bi-exclamation-triangle-fill'],info:['alert-info','bi-info-circle-fill']};const style=styles[level]||styles.info;box.className='app-toast alert '+style[0]+' shadow';$('appToastIcon').className='bi '+style[1]+' mt-1';$('appToastTitle').textContent=title||'Informasi';$('appToastBody').textContent=message||'';box.style.display='block';if(record)addNotification(title,message,level);appToastTimer=setTimeout(hideToast,duration); }
function hideToast() { const box=$('appToast');if(box)box.style.display='none';if(appToastTimer)clearTimeout(appToastTimer);appToastTimer=null; }
function showBanner(title,message,level='warning',record=true) { const box=$('appAlertBanner');if(!box)return;box.className='app-alert-banner'+(level==='danger'?' banner-danger':level==='info'?' banner-info':'');$('appAlertIcon').className='bi '+(level==='danger'?'bi-shield-exclamation':level==='info'?'bi-info-circle-fill':'bi-exclamation-triangle-fill')+' mt-1';$('appAlertTitle').textContent=title||'Informasi penting';$('appAlertBody').textContent=message||'';box.classList.remove('hidden');if(record)addNotification(title,message,level); }
function hideBanner() { const box=$('appAlertBanner');if(box)box.classList.add('hidden'); }
function msg(id, text, ok) { const e = $(id); if (!e) return; e.style.display = 'block'; e.className = 'status-message alert ' + (ok ? 'alert-success' : 'alert-danger'); e.textContent = text; flashNotification(e); }
function hide(id) { if($(id))$(id).style.display = 'none'; }
function clock() { const d = new Date(); $('tanggalJamRealtime').textContent = d.toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'full', timeStyle: 'medium' }) + ' WIB'; }
function token() { return sessionStorage.getItem(KEY.TOKEN) || localStorage.getItem(KEY.TOKEN) || ''; }
function expired() { const t = token(), last = +(sessionStorage.getItem(KEY.LAST) || localStorage.getItem(KEY.LAST) || 0); return !t || !last || Date.now() - last > TIMEOUT; }
function touch() { if (!token()) return; const n = String(Date.now()); sessionStorage.setItem(KEY.LAST, n); localStorage.setItem(KEY.LAST, n); }

function isCurrentEventPiket() {
return !!(eventContext && String(eventContext.jenisKegiatan || '').trim().toLowerCase() === 'piket');
}

function syncPinPromptUI() {
const piket = isCurrentEventPiket();
const titleEl = $('pinLockTitle');
const labelEl = $('pinInputLabel');
const inputEl = $('staffPinInput');
const btnEl = $('btnUnlockPin');
const hintEl = $('pinRoleHint');

if (titleEl) {
titleEl.innerHTML = piket
? '<i class="bi bi-shield-lock"></i> Akses Piket Terkunci'
: '<i class="bi bi-shield-lock"></i> Akses Petugas Terkunci';
}
if (labelEl) labelEl.innerHTML = '<i class="bi bi-shield-lock form-label-icon-mark" aria-hidden="true"></i> ' + (piket ? 'PIN Piket' : 'PIN Petugas / Administrator');
if (inputEl) inputEl.placeholder = piket ? 'Masukkan PIN Piket' : 'Masukkan PIN';
const userLabel = $('staffUsernameLabel'), userInput = $('staffUsernameInput');
if (userLabel) userLabel.classList.toggle('hidden', piket);
if (userInput) { userInput.classList.toggle('hidden', piket); userInput.placeholder = 'Username petugas atau admin'; }
if (btnEl) btnEl.textContent = piket ? 'BUKA AKSES PIKET' : 'BUKA AKSES PETUGAS';
if (hintEl) {
hintEl.textContent = piket
? 'Kegiatan Piket aktif: gunakan PIN khusus Piket.'
: 'Masukkan username dan PIN petugas. Administrator menggunakan username admin.';
}
}

function guardMenuAccess(event, role) {
  const locked = expired();
  const isAdmin = !locked && localStorage.getItem(KEY.ROLE) === 'admin';
  if (role === 'admin' && !isAdmin) {
    if (event) { event.preventDefault(); event.stopPropagation(); }
    const panel = $('headerLoginCard');
    if (locked && panel) panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
    else showToast('Akses terbatas', 'Menu Pengelolaan Petugas hanya dapat dibuka oleh Administrator.', 'warning');
    return false;
  }
  return true;
}

function renderLock() {
const locked = expired();
const isAdmin = !locked && localStorage.getItem(KEY.ROLE) === 'admin';
const role = locked ? '' : (localStorage.getItem(KEY.ROLE) || 'petugas');
const user = localStorage.getItem(KEY.USER) || '';
const displayName = locked ? '' : (localStorage.getItem(KEY.DISPLAY) || (role === 'piket' ? 'Petugas Piket' : (localStorage.getItem(KEY.USER) || (role === 'admin' ? 'Administrator' : 'Petugas'))));
const loginCard = $('headerLoginCard');
const sessionCard = $('headerSessionCard');
if (loginCard) loginCard.classList.toggle('hidden', !locked);
if (sessionCard) sessionCard.hidden = locked;
const welcomeName = $('headerWelcomeName');
if (welcomeName) welcomeName.textContent = displayName;
const attendanceLock = $('lockAttendanceMenu');
const adminLock = $('lockAdminMenu');
if (attendanceLock) attendanceLock.classList.toggle('hidden', !locked);
if (adminLock) adminLock.classList.toggle('hidden', isAdmin);
$('pinLockCard').classList.toggle('hidden', !locked);
$('staffWorkspaceCard').classList.toggle('hidden', locked);
const adminTab = $('navAdminManagement');
const adminCard = $('adminAccountsCard');
if (adminTab) adminTab.classList.remove('hidden');
if (adminCard) adminCard.classList.toggle('hidden', !isAdmin);
if (!isAdmin) {
  const activeAdminTab = document.querySelector('#mainTabs button[data-bs-target="#tabAdminManagement"]');
  if (activeAdminTab && activeAdminTab.classList.contains('active')) {
    const attendanceTab = document.querySelector('#mainTabs button[data-bs-target="#tabPetugas"]');
    if (attendanceTab && window.bootstrap) bootstrap.Tab.getOrCreateInstance(attendanceTab).show();
  }
}
syncPinPromptUI();
}

function lockStaffSession(reason, backend = true) { const t = token(); [KEY.TOKEN,KEY.LAST,KEY.ROLE,KEY.USER,KEY.DISPLAY,KEY.SCOPE].forEach(k=>{sessionStorage.removeItem(k);localStorage.removeItem(k);}); renderLock(); if (backend && t) gas.run.logoutStaff(t); if (reason) { if (/sesi.*berakhir|berakhir.*sesi|tidak aktif/i.test(reason)) showBanner('Sesi petugas berakhir', reason, 'warning', true); else msg('pinMessage', reason, false); } }

function unlockStaffSession() {
if (!eventContext) { msg('pinMessage', 'Pilih tingkat kegiatan dan nama acara terlebih dahulu.', false); return; }
const b = $('btnUnlockPin'), p = $('staffPinInput').value.trim(), piket = isCurrentEventPiket();
const username = piket ? '' : String($('staffUsernameInput').value || '').trim();
if (!p || (!piket && !username)) { msg('pinMessage', piket ? 'PIN wajib diisi.' : 'Username dan PIN wajib diisi.', false); return; }
const rpcName = piket ? 'verifyPiketPin' : 'verifyStaffCredentials';
b.disabled = true;
const done = r => {
 b.disabled = false; $('staffPinInput').value = '';
 sessionStorage.setItem(KEY.TOKEN, r.token); localStorage.setItem(KEY.TOKEN, r.token);
 sessionStorage.setItem(KEY.LAST, String(Date.now())); localStorage.setItem(KEY.LAST, String(Date.now()));
 sessionStorage.setItem(KEY.ROLE, r.role || 'petugas'); localStorage.setItem(KEY.ROLE, r.role || 'petugas');
 sessionStorage.setItem(KEY.USER, r.username || 'piket'); localStorage.setItem(KEY.USER, r.username || 'piket');
 const accountDisplayName = r.displayName || (piket ? 'Petugas Piket' : (r.role === 'admin' ? 'Administrator' : (r.username || 'Petugas')));
 sessionStorage.setItem(KEY.DISPLAY, accountDisplayName); localStorage.setItem(KEY.DISPLAY, accountDisplayName);
 sessionStorage.setItem(KEY.SCOPE, r.scope || 'ALL'); localStorage.setItem(KEY.SCOPE, r.scope || 'ALL');
 touch(); renderLock(); $('activeEventBadge').textContent = eventContext.namaAcara + (piket ? ' (PIKET)' : ' — ' + (r.displayName || r.username || 'petugas'));
 msg('staffMessage', piket ? 'Akses Piket Absensi Terbuka.' : 'Akses Absensi Terbuka sebagai ' + (r.role === 'admin' ? 'Administrator' : ((r.displayName || r.username) + ' (' + r.scope + ')')) + '. Sesi berakhir setelah 10 menit tidak aktif.', true);
 refreshBulkAttendanceData();
 if (r.role === 'admin') loadOfficerAccounts();
};
const fail = e => { b.disabled = false; msg('pinMessage', e.message, false); };
if (piket) gas.run.withSuccessHandler(done).withFailureHandler(fail)[rpcName](p);
else gas.run.withSuccessHandler(done).withFailureHandler(fail)[rpcName](username, p);
}

function loadOfficerAccounts() {
 if (localStorage.getItem(KEY.ROLE) !== 'admin' || !token()) return;
 gas.run.withSuccessHandler(items => {
  const el = $('accountList'); if (!el) return;
  el.innerHTML = '';
  if (!items.length) { el.textContent = 'Belum ada akun petugas. Tambahkan akun pertama.'; return; }
  items.forEach(a => {
   const row = document.createElement('div'); row.className = 'd-flex justify-content-between align-items-center border rounded p-2 mb-2 gap-2';
   const info = document.createElement('div'); info.textContent = a.name + ' — ' + a.username + ' — ' + a.scope + (a.active ? ' — Aktif' : ' — Nonaktif');
   const actions = document.createElement('div'); actions.className = 'd-flex gap-1';
   const edit = document.createElement('button'); edit.className = 'btn btn-sm btn-outline-primary'; edit.textContent = 'Edit'; edit.onclick = () => { $('accountUsername').value=a.username; $('accountName').value=a.name; $('accountScope').value=a.scope; $('accountPin').value=''; $('accountUsername').focus(); };
   const btn = document.createElement('button'); btn.className = 'btn btn-sm ' + (a.active ? 'btn-outline-danger' : 'btn-outline-success'); btn.textContent = a.active ? 'Nonaktifkan' : 'Aktifkan';
   btn.onclick = () => setOfficerAccountActive(a.username, !a.active); actions.append(edit,btn); row.append(info, actions); el.appendChild(row);
  });
 }).withFailureHandler(e => msg('accountMessage', e.message, false)).listStaffAccounts({ token: token() });
}
function saveOfficerAccount() {
 const button = document.querySelector('#adminAccountsCard button[onclick="saveOfficerAccount()"]');
 const p = { token: token(), username: $('accountUsername').value.trim().toLowerCase(), name: $('accountName').value.trim(), scope: $('accountScope').value, pin: $('accountPin').value.trim() };
 if (!p.username || !p.name) { msg('accountMessage', 'Username dan nama petugas wajib diisi.', false); return; }
 if (!p.token || localStorage.getItem(KEY.ROLE) !== 'admin' || expired()) { msg('accountMessage', 'Sesi administrator berakhir. Silakan login kembali.', false); return; }
 if (button) { button.disabled = true; button.textContent = 'MENYIMPAN...'; }
 gas.run.withSuccessHandler(r => {
   if (button) { button.disabled = false; button.textContent = 'SIMPAN AKUN'; }
   msg('accountMessage', r.message, true);
   $('accountPin').value = '';
   $('accountUsername').value = ''; $('accountName').value = '';
   loadOfficerAccounts();
 }).withFailureHandler(e => {
   if (button) { button.disabled = false; button.textContent = 'SIMPAN AKUN'; }
   msg('accountMessage', e.message, false);
 }).saveStaffAccount(p);
}
function setOfficerAccountActive(username, active) {
 gas.run.withSuccessHandler(r => { msg('accountMessage', r.message, true); loadOfficerAccounts(); }).withFailureHandler(e => msg('accountMessage', e.message, false)).setStaffAccountActive({ token: token(), username, active });
}

function loadEvents() { gas.run.withSuccessHandler(x => { events = x; updateEventKinds(); updateIzinKinds(); updateDashEvents(); }).withFailureHandler(e => msg('pinMessage', e.message, false)).getEventOptions(); }

function updateEventKinds() { if (!events) return; const level = $('eventLevel').value, wrap = $('eventKindWrap'), kind = $('eventKind'), name = $('eventName'); wrap.classList.toggle('hidden', level !== 'Desa'); kind.innerHTML = '<option value="">Pilih jenis kegiatan</option>'; name.innerHTML = '<option value="">Pilih nama acara</option>'; if (level === 'Kelompok') { Object.keys(events.kelompok.reduce((a, x) => (a[x] = 1, a), {})).forEach(x => name.add(new Option(x, x))); } else if (level === 'Desa') { events.desa.forEach(x => kind.add(new Option(x, x))); } eventContext = null; renderLock(); }
function updateEventNames() { if (!events) return; const k = $('eventKind').value, n = $('eventName'); n.innerHTML = '<option value="">Pilih nama acara</option>'; Object.keys((events.desaAcara || {})[k] || {}).forEach(x => n.add(new Option(x, x))); eventContext = null; }
function renderEventSelection() { const level = $('eventLevel').value, kind = level === 'Kelompok' ? 'Pengajian' : $('eventKind').value, name = $('eventName').value; if (!level || !name) { eventContext = null; $('eventHint').textContent = ''; syncPinPromptUI(); refreshBulkAttendanceData(); return; } eventContext = { tingkatKegiatan: level, jenisKegiatan: kind, namaAcara: name }; $('eventHint').textContent = 'Acara dipilih: ' + name + '. Kelayakan peserta akan divalidasi oleh server.'; renderLock();
if (token() && !expired()) refreshBulkAttendanceData(); }

/* --- SPESIFIKASI 1: FORM PERIZINAN DROPDOWN ACARA --- */
function updateIzinKinds() {
if (!events) return;
const level = $('izinLevel').value;
const wrap = $('izinKindWrap');
const kind = $('izinKind');
const name = $('izinEventName');

wrap.classList.toggle('hidden', level !== 'Desa');
kind.innerHTML = '<option value="">Pilih jenis kegiatan</option>';
name.innerHTML = '<option value="">Pilih nama acara</option>';

if (level === 'Kelompok') {
events.kelompok.forEach(x => name.add(new Option(x, x)));
} else if (level === 'Desa') {
events.desa.forEach(x => kind.add(new Option(x, x)));
}
}

function updateIzinNames() {
if (!events) return;
const k = $('izinKind').value;
const n = $('izinEventName');
n.innerHTML = '<option value="">Pilih nama acara</option>';
Object.keys((events.desaAcara || {})[k] || {}).forEach(x => n.add(new Option(x, x)));
}

/* --- PENGUNCIAN MENU DAN LINK IZIN/SAKIT --- */
function renderIzinAccess(locked, message) {
const lockBox = $('izinLockBox');
const formBox = $('izinFormContent');
const menuLock = $('lockIzinMenu');
if (menuLock) menuLock.style.visibility = locked ? 'visible' : 'hidden';
if (lockBox) lockBox.classList.toggle('hidden', !locked);
if (formBox) formBox.classList.toggle('hidden', !!locked);
if (locked) {
  if ($('izinPinInput')) $('izinPinInput').disabled = false;
  if (message) msg('izinLockMessage', message, false);
} else {
  if ($('izinPinInput')) $('izinPinInput').value = '';
  hide('izinLockMessage');
}
}

function checkIzinAccess() {
  // Selalu baca status terbaru dari Script Properties, baik dari menu maupun URL ?page=izin.
  gas.run
    .withSuccessHandler(status => {
      const locked = !status || status.locked !== false;
      if (!locked) {
        izinUnlockedSession = '';
        renderIzinAccess(false);
        return;
      }
      if (!status.hasPin) {
        izinUnlockedSession = '';
        renderIzinAccess(true, 'Akses sedang terkunci, tetapi PIN izin belum diatur. Atur PIN melalui menu ABSENSI PENGAJIAN di Spreadsheet.');
        return;
      }
      if (izinUnlockedSession) {
        gas.run
          .withSuccessHandler(result => {
            if (result && result.valid) renderIzinAccess(false);
            else {
              izinUnlockedSession = '';
              renderIzinAccess(true, 'Sesi izin berakhir. Masukkan PIN kembali.');
            }
          })
          .withFailureHandler(() => {
            izinUnlockedSession = '';
            renderIzinAccess(true, 'Sesi izin tidak dapat diverifikasi. Masukkan PIN kembali.');
          })
          .checkPermissionSession(izinUnlockedSession, izinAccessType);
      } else {
        renderIzinAccess(true);
      }
    })
    .withFailureHandler(err => {
      izinUnlockedSession = '';
      renderIzinAccess(true, 'Tidak dapat memeriksa status kunci: ' + (err.message || 'kesalahan server'));
    })
    .getPermissionAccessStatus(izinAccessType);
}

function unlockIzinTab() {
  const pin = String($('izinPinInput').value || '').trim();
  if (!pin) {
    msg('izinLockMessage', 'Masukkan PIN izin terlebih dahulu.', false);
    return;
  }
  const button = $('izinLockBox').querySelector('button');
  button.disabled = true;
  gas.run
    .withSuccessHandler(result => {
      button.disabled = false;
      $('izinPinInput').value = '';
      izinUnlockedSession = result.token || '';
      renderIzinAccess(false);
      msg('izinLockMessage', result.message || 'Akses izin berhasil dibuka.', true);
    })
    .withFailureHandler(err => {
      button.disabled = false;
      izinUnlockedSession = '';
      msg('izinLockMessage', err.message || 'PIN izin tidak benar.', false);
    })
    .unlockPermissionAccess(pin, izinAccessType);
}

function loadPeople() {
gas.run.withSuccessHandler(d => { jamaahData = d || []; fillList('jamaahOptions', jamaahData); updateParticipantList(); updateRecapOptions(); updateMakeupParticipantOptions(); }).getJamaahList();
gas.run.withSuccessHandler(d => { tamuData = d || []; updateParticipantList(); updateRecapOptions(); updateMakeupParticipantOptions(); }).getTamuList();
}

function fillList(id, data) { const l = $(id); if (!l) return; l.innerHTML = ''; data.forEach(p => l.add(new Option(p.id + ' - ' + p.nama, p.id + ' - ' + p.nama))); }
function findIn(data, v) { const s = String(v || '').trim().toLowerCase(); return data.find(p => p.id.toLowerCase() === s || p.nama.toLowerCase() === s || (p.id + ' - ' + p.nama).toLowerCase() === s) || null; }

/* --- SPESIFIKASI 2: PENEPATAN FIELD AUTOFILL PETUGAS --- */
function updateParticipantList() {
resetManualFields(true);
updateManualModeUI();
if ($('participantType') && $('participantType').value === 'jamaah') {
  refreshBulkAttendanceData();
}
}

function updateManualModeUI() {
const isJamaah = !$('participantType') || $('participantType').value === 'jamaah';
const bulkBox = $('bulkManualBox');
const singleBox = $('singleManualBox');
if (bulkBox) bulkBox.classList.toggle('hidden', !isJamaah);
if (singleBox) singleBox.classList.toggle('hidden', isJamaah);
}

function refreshBulkAttendanceData() {
if (!$('participantType') || $('participantType').value !== 'jamaah') return;
if (!eventContext || expired()) {
  bulkEligibleIds = new Set();
  bulkAttendanceStatuses = {};
  selectedBulkIds.clear();
  renderBulkParticipantList();
  return;
}
bulkEligibleIds = new Set();
bulkAttendanceStatuses = {};
selectedBulkIds.clear();
renderBulkParticipantList();
gas.run.withSuccessHandler(data => {
  bulkEligibleIds = new Set((data && data.eligibleIds) || []);
  bulkAttendanceStatuses = (data && data.statuses) || {};
  selectedBulkIds.clear();
  populateBulkFilters();
  renderBulkParticipantList();
}).withFailureHandler(error => {
  bulkEligibleIds = new Set();
  bulkAttendanceStatuses = {};
  selectedBulkIds.clear();
  renderBulkParticipantList();
  msg('staffMessage', error.message || 'Gagal memuat status kehadiran jamaah.', false);
}).getManualAttendanceData({ token: token(), ...eventContext });
}

function populateBulkFilters() {
const eligible = jamaahData.filter(person => bulkEligibleIds.has(person.id));
const group = $('bulkGroupFilter');
const level = $('bulkLevelFilter');
if (!group || !level) return;
const oldGroup = group.value, oldLevel = level.value;
group.innerHTML = '<option value="">Semua kelompok</option>';
level.innerHTML = '<option value="">Semua jenjang</option>';
Array.from(new Set(eligible.map(person => person.kelompok || 'Belum Dikelompokkan'))).sort((a,b) => a.localeCompare(b, 'id')).forEach(value => group.add(new Option(value, value)));
Array.from(new Set(eligible.map(person => person.jenjang || 'Belum Ditentukan'))).sort((a,b) => a.localeCompare(b, 'id')).forEach(value => level.add(new Option(value, value)));
if ([...group.options].some(option => option.value === oldGroup)) group.value = oldGroup;
if ([...level.options].some(option => option.value === oldLevel)) level.value = oldLevel;
}

function renderBulkParticipantList() {
const list = $('bulkParticipantList');
if (!list) return;
list.innerHTML = '';
const eligible = jamaahData.filter(person => bulkEligibleIds.has(person.id));
const query = String(($('bulkSearch') && $('bulkSearch').value) || '').trim().toLocaleLowerCase('id');
const group = $('bulkGroupFilter') ? $('bulkGroupFilter').value : '';
const level = $('bulkLevelFilter') ? $('bulkLevelFilter').value : '';
let filtered = eligible.filter(person =>
  (!group || (person.kelompok || 'Belum Dikelompokkan') === group) &&
  (!level || (person.jenjang || 'Belum Ditentukan') === level) &&
  (!query || String(person.nama || '').toLocaleLowerCase('id').includes(query))
);
const hint = $('bulkSearchHint');
if (query.length === 1) {
  if (hint) hint.textContent = 'Ketik minimal 2 huruf untuk mencari nama.';
  list.innerHTML = '<div class="small text-muted p-3">Ketik satu huruf lagi untuk menampilkan hasil pencarian.</div>';
  updateBulkCounts(eligible);
  return;
}
if (!query && !group && !level) filtered = filtered.slice(0, 100);
if (hint) hint.textContent = (!query && !group && !level && eligible.length > 100)
  ? 'Menampilkan 100 nama pertama. Ketik 2–3 huruf atau gunakan filter untuk mempersempit pencarian.'
  : (query.length >= 2 ? filtered.length + ' nama ditemukan.' : '');

if (!eligible.length) {
  list.innerHTML = '<div class="small text-muted p-3">Pilih acara dan buka akses PIN petugas untuk memuat jamaah yang memenuhi aturan acara.</div>';
  updateBulkCounts(eligible);
  return;
}
if (!filtered.length) {
  list.innerHTML = '<div class="small text-muted p-3">Tidak ada jamaah yang cocok dengan pencarian atau filter.</div>';
  updateBulkCounts(eligible);
  return;
}

filtered.forEach(person => {
  const status = String(bulkAttendanceStatuses[person.id] || '');
  const alreadyRecorded = !!status;
  const row = document.createElement('label');
  row.className = 'd-flex align-items-center gap-2 p-2 border-bottom mb-0';
  row.style.cursor = alreadyRecorded ? 'default' : 'pointer';
  row.style.background = status === 'Hadir' ? '#e8f7ed' : '#ffffff';

  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.className = 'form-check-input flex-shrink-0';
  checkbox.checked = selectedBulkIds.has(person.id);
  checkbox.disabled = alreadyRecorded || isSavingBulkAttendance;
  checkbox.addEventListener('change', () => {
    if (checkbox.checked) selectedBulkIds.add(person.id);
    else selectedBulkIds.delete(person.id);
    updateBulkCounts(eligible);
  });

  const details = document.createElement('span');
  details.className = 'flex-grow-1';
  const name = document.createElement('span');
  name.className = 'fw-semibold d-block';
  name.textContent = person.nama;
  const meta = document.createElement('small');
  meta.className = 'text-muted';
  meta.textContent = (person.kelompok || '-') + ' • ' + (person.jenjang || '-') + ' • ' + person.id;
  details.append(name, meta);

  const badge = document.createElement('span');
  badge.className = 'badge ' + (status === 'Hadir' ? 'text-bg-success' : (status === 'Izin' || status === 'Sakit' ? 'text-bg-warning' : 'text-bg-secondary'));
  badge.textContent = status || 'Belum hadir';
  row.append(checkbox, details, badge);
  list.appendChild(row);
});
updateBulkCounts(eligible);
}

function updateBulkCounts(eligible) {
const people = eligible || jamaahData.filter(person => bulkEligibleIds.has(person.id));
const hadir = people.filter(person => bulkAttendanceStatuses[person.id] === 'Hadir').length;
const belum = people.length - hadir;
if ($('bulkSelectedCount')) $('bulkSelectedCount').textContent = String(selectedBulkIds.size);
if ($('bulkPresentCount')) $('bulkPresentCount').textContent = String(hadir);
if ($('bulkNotPresentCount')) $('bulkNotPresentCount').textContent = String(belum);
const button = $('btnSubmitBulk');
if (button) button.disabled = selectedBulkIds.size === 0 || isSavingBulkAttendance || expired();
}

function submitBulkManualAttendance() {
if (expired()) { lockStaffSession('Sesi berakhir.'); return; }
if (!eventContext) { msg('staffMessage', 'Pilih acara terlebih dahulu.', false); return; }
const ids = Array.from(selectedBulkIds);
if (!ids.length) { msg('staffMessage', 'Pilih minimal satu jamaah.', false); return; }
const button = $('btnSubmitBulk');
isSavingBulkAttendance = true;
if (button) button.disabled = true;
renderBulkParticipantList();

function send(confirmWarning) {
  gas.run.withSuccessHandler(result => {
    if (result && result.warning) {
      isSavingBulkAttendance = false;
      if (confirm(result.message + '\n\nLanjutkan absensi dengan pilihan ini?')) {
        isSavingBulkAttendance = true;
        send(true);
      } else {
        renderBulkParticipantList();
      }
      return;
    }
    isSavingBulkAttendance = false;
    selectedBulkIds.clear();
    touch();
    msg('staffMessage', result.count + ' jamaah berhasil dicatat HADIR pada ' + result.acara + '.', true);
    renderBulkParticipantList();
    refreshBulkAttendanceData();
  }).withFailureHandler(error => {
    isSavingBulkAttendance = false;
    renderBulkParticipantList();
    msg('staffMessage', error.message || 'Gagal menyimpan absensi massal.', false);
    if (String(error.message || '').toLowerCase().includes('sesi')) lockStaffSession(error.message, false);
  }).submitAttendanceBulk({ token: token(), ids, ...eventContext, confirmScheduleWarning: !!confirmWarning });
}
send(false);
}

function filterParticipantByPrefix() {
const input = $('staffSearch');
const dropdown = $('staffSearchDropdown');
const prefix = input.value.trim().toLowerCase();
const dataSet = $('participantType').value === 'tamu' ? tamuData : jamaahData;

dropdown.innerHTML = '';
resetManualFields(false);

if (!prefix) {
dropdown.style.display = 'none';
return;
}

const matches = dataSet
.filter(item => String(item.nama || '').trim().toLowerCase().startsWith(prefix))
.slice(0, 10);

if (matches.length === 0) {
dropdown.style.display = 'none';
return;
}

matches.forEach(item => {
const row = document.createElement('div');
row.style.padding = '8px 12px';
row.style.cursor = 'pointer';
row.style.borderBottom = '1px solid #f1f5f9';
const detailKelompok = item.kelompok || item.asalDesa || '-';
row.textContent = `${item.nama} — ${detailKelompok} (${item.id})`;

row.addEventListener('mouseenter', function() { this.style.background = '#e2e8f0'; });
row.addEventListener('mouseleave', function() { this.style.background = '#ffffff'; });
row.addEventListener('click', function() {
selectParticipantItem(item);
});

dropdown.appendChild(row);
});

dropdown.style.display = 'block';
}

function selectParticipantItem(item) {
selectedStaff = item;
$('staffSearch').value = item.nama;
$('staffName').value = item.nama || '';
$('staffId').value = item.id || '';
$('staffGender').value = item.jenisKelamin || '-';
$('staffGroup').value = item.kelompok || item.asalDesa || '';
$('staffDapukan').value = item.dapukan || '-';

$('staffSearchDropdown').style.display = 'none';
$('btnSubmitManual').disabled = false;
}

function resetManualFields(clearSearchInput = true) {
selectedStaff = null;
if (clearSearchInput && $('staffSearch')) $('staffSearch').value = '';
if ($('staffName')) $('staffName').value = '';
if ($('staffId')) $('staffId').value = '';
if ($('staffGender')) $('staffGender').value = '';
if ($('staffGroup')) $('staffGroup').value = '';
if ($('staffDapukan')) $('staffDapukan').value = '';
if ($('btnSubmitManual')) $('btnSubmitManual').disabled = true;
const dropdown = $('staffSearchDropdown');
if (dropdown) dropdown.style.display = 'none';
}

/* --- SPESIFIKASI 1: AUTOCOMPLETE NAMA PADA FORM IZIN --- */
function filterIzinParticipantByPrefix() {
const input = $('izinSearch');
const dropdown = $('izinSearchDropdown');
const prefix = input.value.trim().toLowerCase();

dropdown.innerHTML = '';
resetIzinFields(false);

if (!prefix) {
dropdown.style.display = 'none';
return;
}

const matches = jamaahData
.filter(item => String(item.nama || '').trim().toLowerCase().startsWith(prefix))
.slice(0, 10);

if (matches.length === 0) {
dropdown.style.display = 'none';
return;
}

matches.forEach(item => {
const row = document.createElement('div');
row.style.padding = '8px 12px';
row.style.cursor = 'pointer';
row.style.borderBottom = '1px solid #f1f5f9';
row.textContent = `${item.nama} — ${item.kelompok || '-'} (${item.id})`;

row.addEventListener('mouseenter', function() { this.style.background = '#e2e8f0'; });
row.addEventListener('mouseleave', function() { this.style.background = '#ffffff'; });
row.addEventListener('click', function() {
selectIzinParticipantItem(item);
});

dropdown.appendChild(row);
});

dropdown.style.display = 'block';
}

function selectIzinParticipantItem(item) {
selectedPermission = item;
$('izinSearch').value = item.nama;
$('izinId').value = item.id || '';
$('izinName').value = item.nama || '';
$('izinGender').value = item.jenisKelamin || '-';
$('izinGroup').value = item.kelompok || '';
$('izinDapukan').value = item.dapukan || '-';

$('izinSearchDropdown').style.display = 'none';
}

function resetIzinFields(clearSearchInput = true) {
selectedPermission = null;
if (clearSearchInput && $('izinSearch')) $('izinSearch').value = '';
if ($('izinId')) $('izinId').value = '';
if ($('izinName')) $('izinName').value = '';
if ($('izinGender')) $('izinGender').value = '';
if ($('izinGroup')) $('izinGroup').value = '';
if ($('izinDapukan')) $('izinDapukan').value = '';
const dropdown = $('izinSearchDropdown');
if (dropdown) dropdown.style.display = 'none';
}

document.addEventListener('click', function(e) {
const sIn = $('staffSearch'), sDrop = $('staffSearchDropdown');
if (sIn && sDrop && !sIn.contains(e.target) && !sDrop.contains(e.target)) sDrop.style.display = 'none';

const iIn = $('izinSearch'), iDrop = $('izinSearchDropdown');
if (iIn && iDrop && !iIn.contains(e.target) && !iDrop.contains(e.target)) iDrop.style.display = 'none';
});

function openExternalQrScanner() {
  if (expired()) { lockStaffSession('Sesi berakhir. Masukkan PIN kembali.'); return; }
  if (!eventContext) { msg('staffMessage', 'Konteks acara tidak tersedia. Pilih acara kembali.', false); return; }
  touch();

  // Jika jendela scanner masih terbuka, gunakan kembali tanpa membuat jendela baru.
  if (scannerWindowRef && !scannerWindowRef.closed) {
    scannerWindowRef.focus();
    return;
  }

  scannerWindowRef = window.open(EXTERNAL_SCANNER_URL, '_blank');
  if (!scannerWindowRef) msg('staffMessage', 'Izinkan pop-up browser untuk membuka scanner.', false);
}
// Mengirim hasil pencatatan ke jendela scanner tanpa menutup kamera/jendelanya.
function returnToStaffPage(ok, title, detail) {
  if (scannerWindowRef && !scannerWindowRef.closed) {
    try {
      scannerWindowRef.postMessage({
        type: ok ? 'ABSENSI_HADIR_BERHASIL' : 'ABSENSI_HADIR_GAGAL',
        title: title,
        message: detail
      }, EXTERNAL_SCANNER_ORIGIN);
    } catch (err) {
      console.warn('Gagal mengirim konfirmasi ke scanner:', err);
    }
  }
  window.focus();
}
function processExternalScanAttendance(raw) {
  if (expired()) {
    const reason = 'Sesi berakhir. Masukkan PIN kembali.';
    lockStaffSession(reason);
    returnToStaffPage(false, 'Sesi Berakhir', reason);
    // Sesi berakhir: scanner memang harus ditutup.
    if (scannerWindowRef && !scannerWindowRef.closed) scannerWindowRef.close();
    scannerWindowRef = null;
    return;
  }
  if (!eventContext) {
    const reason = 'Pilih acara terlebih dahulu.';
    msg('staffMessage', reason, false);
    returnToStaffPage(false, 'Gagal', reason);
    return;
  }
  if (isProcessingScan) return;
  isProcessingScan = true;

  gas.run.withSuccessHandler(r => {
    isProcessingScan = false;
    touch();
    const detail = r.nama + ' (' + r.id + ') tercatat hadir di ' + r.acara + ' pukul ' + r.waktu + ' WIB.';
    msg('staffMessage', detail, true);
    returnToStaffPage(true, 'Berhasil Discan', detail);
  }).withFailureHandler(e => {
    isProcessingScan = false;
    const detail = e.message || 'Gagal mencatat kehadiran.';
    msg('staffMessage', detail, false);
    returnToStaffPage(false, 'Gagal Mencatat', detail);
    if (detail.toLowerCase().includes('sesi')) {
      lockStaffSession(detail, false);
      if (scannerWindowRef && !scannerWindowRef.closed) scannerWindowRef.close();
      scannerWindowRef = null;
    }
  }).submitAttendanceByScan({ token: token(), scannedId: raw, ...eventContext });
}
window.addEventListener('message', e => {
  if (e.origin !== EXTERNAL_SCANNER_ORIGIN || !e.data || e.data.type !== 'JAMAAH_QR_SCANNED') return;
  processExternalScanAttendance(e.data.id);
});

function submitManualAttendance() {
  if (expired()) { lockStaffSession('Sesi berakhir.'); return; }
  if (!selectedStaff) { msg('staffMessage', 'Pilih peserta terlebih dahulu.', false); return; }
  if (!eventContext) { msg('staffMessage', 'Pilih acara terlebih dahulu.', false); return; }

  const button = $('btnSubmitManual');
  const payload = {
    token: token(), id: selectedStaff.id,
    tipePeserta: $('participantType').value,
    kelompok: selectedStaff.kelompok || '', ...eventContext
  };
  button.disabled = true;

  function send(confirmWarning) {
    gas.run.withSuccessHandler(result => {
      if (result && result.warning) {
        if (confirm(result.message + '\n\nLanjutkan absensi dengan pilihan ini?')) send(true);
        else button.disabled = false;
        return;
      }
      msg('staffMessage', result.nama + ' berhasil dicatat HADIR pada ' + result.acara + '.', true);
      resetManualFields(true);
      touch();
    }).withFailureHandler(error => {
      button.disabled = false;
      msg('staffMessage', error.message || 'Gagal mencatat absensi.', false);
      if (String(error.message || '').toLowerCase().includes('sesi')) lockStaffSession(error.message, false);
    }).submitAttendanceFast({ ...payload, confirmScheduleWarning: !!confirmWarning });
  }
  send(false);
}

function updateMakeupParticipantOptions() {
  makeupSelectedIds = new Set();
  if ($('makeupSearch')) $('makeupSearch').value = '';
  renderMakeupParticipantList();
}

function renderMakeupParticipantList() {
  const list = $('makeupParticipantList');
  if (!list) return;
  const type = $('makeupParticipantType') ? $('makeupParticipantType').value : 'jamaah';
  const data = type === 'tamu' ? tamuData : jamaahData;
  const query = String($('makeupSearch')?.value || '').trim().toLocaleLowerCase('id-ID');
  const matches = data.filter(person => !query ||
    String(person.nama || '').toLocaleLowerCase('id-ID').includes(query) ||
    String(person.id || '').toLocaleLowerCase('id-ID').includes(query) ||
    String(person.kelompok || person.asalDesa || '').toLocaleLowerCase('id-ID').includes(query)
  ).slice(0, 100);
  list.innerHTML = '';
  if (!matches.length) {
    const empty = document.createElement('div'); empty.className = 'small text-muted p-2';
    empty.textContent = query ? 'Peserta tidak ditemukan.' : 'Belum ada data peserta.'; list.appendChild(empty);
  } else {
    matches.forEach(person => {
      const label = document.createElement('label'); label.className = 'makeup-person-option';
      const checkbox = document.createElement('input'); checkbox.type = 'checkbox'; checkbox.value = person.id;
      checkbox.checked = makeupSelectedIds.has(person.id);
      checkbox.addEventListener('change', () => {
        if (checkbox.checked) makeupSelectedIds.add(person.id); else makeupSelectedIds.delete(person.id);
        updateMakeupSelectedCount();
      });
      const text = document.createElement('span');
      text.textContent = `${person.nama} — ${person.kelompok || person.asalDesa || '-'} (${person.id})`;
      label.append(checkbox, text); list.appendChild(label);
    });
  }
  updateMakeupSelectedCount();
}

function updateMakeupSelectedCount() {
  const count = $('makeupSelectedCount');
  if (count) count.textContent = `${makeupSelectedIds.size} peserta dipilih`;
}

function selectVisibleMakeupParticipants() {
  document.querySelectorAll('#makeupParticipantList input[type="checkbox"]').forEach(input => {
    input.checked = true;
    makeupSelectedIds.add(input.value);
  });
  updateMakeupSelectedCount();
}

function clearMakeupSelection() {
  makeupSelectedIds.clear();
  renderMakeupParticipantList();
}

function submitMakeupAttendance() {
  if (expired()) { lockStaffSession('Sesi berakhir.'); return; }
  if (!eventContext) { msg('makeupMessage', 'Pilih acara terlebih dahulu pada bagian Pilih Kegiatan.', false); return; }
  const ids = Array.from(makeupSelectedIds);
  const tanggalHadir = $('makeupDate').value;
  const waktuHadir = $('makeupTime').value;
  const alasan = $('makeupReason').value.trim();
  if (!ids.length || !tanggalHadir || !waktuHadir || alasan.length < 5) {
    msg('makeupMessage', 'Pilih minimal satu peserta, lengkapi tanggal, waktu hadir sebenarnya, dan alasan minimal 5 karakter.', false);
    return;
  }
  const button = $('btnSubmitMakeup');
  button.disabled = true;
  const personType = $('makeupParticipantType').value;
  const data = personType === 'tamu' ? tamuData : jamaahData;
  const summary = { success: [], failed: [] };
  let index = 0;
  msg('makeupMessage', `Memproses absensi susulan 0 dari ${ids.length} peserta...`, true);
  const next = () => {
    if (index >= ids.length) {
      button.disabled = false;
      touch();
      const detail = `${summary.success.length} berhasil, ${summary.failed.length} gagal.` +
        (summary.failed.length ? ' Gagal: ' + summary.failed.map(x => x.nama + ' (' + x.reason + ')').join('; ') : '');
      msg('makeupMessage', detail, summary.failed.length === 0);
      if (summary.success.length) {
        makeupSelectedIds = new Set();
        if ($('makeupSearch')) $('makeupSearch').value = '';
        renderMakeupParticipantList();
        $('makeupReason').value = '';
        refreshBulkAttendanceData();
      }
      return;
    }
    const id = ids[index++];
    const person = data.find(x => String(x.id) === String(id));
    if (!person) {
      summary.failed.push({ nama: id, reason: 'Data peserta tidak ditemukan pada daftar saat ini.' });
      next(); return;
    }
    const payload = { token: token(), id, tipePeserta: personType, tanggalHadir, waktuHadir, alasan,
      kelompok: person.kelompok || '', ...eventContext };
    gas.run.withSuccessHandler(result => {
      summary.success.push(result.nama || person.nama);
      msg('makeupMessage', `Memproses absensi susulan ${index} dari ${ids.length} peserta...`, true);
      next();
    }).withFailureHandler(error => {
      const reason = error.message || 'Gagal menyimpan.';
      summary.failed.push({ nama: person.nama, reason });
      if (/sesi|token/i.test(reason)) {
        button.disabled = false;
        msg('makeupMessage', `Proses dihentikan karena sesi petugas berakhir. ${summary.success.length} berhasil, ${summary.failed.length} gagal.`, false);
        lockStaffSession(reason, false);
        return;
      }
      msg('makeupMessage', `Memproses absensi susulan ${index} dari ${ids.length} peserta...`, true);
      next();
    }).submitAttendanceMakeup(payload);
  };
  next();
}

function registerGuest() { if (expired()) { lockStaffSession('Sesi berakhir.'); return; } const p = { token: token(), nama: $('newGuestName').value, jenisKelamin: $('newGuestGender').value, asalDesa: $('newGuestVillage').value, keterangan: $('newGuestNote').value }; gas.run.withSuccessHandler(r => { msg('guestMessage', 'Tamu tersimpan: ' + r.nama + ' (' + r.id + ').', true); $('newGuestName').value = ''; $('newGuestGender').value = ''; $('newGuestVillage').value = ''; $('newGuestNote').value = ''; gas.run.withSuccessHandler(d => { tamuData = d || []; updateParticipantList(); updateRecapOptions(); updateMakeupParticipantOptions(); }).getTamuList(); }).withFailureHandler(e => msg('guestMessage', e.message, false)).addTamu(p); }

function submitPermission() {
if (!selectedPermission) { msg('izinMessage', 'Pilih jamaah dari rekomendasi nama terlebih dahulu.', false); return; }

const level = $('izinLevel').value;
const name = $('izinEventName').value;
if (!level || !name) { msg('izinMessage', 'Lengkapi Tingkat Kegiatan dan Nama Acara.', false); return; }

const p = {
id: selectedPermission.id,
status: $('izinStatus').value,
keterangan: $('izinReason').value.trim(),
shodaqoh: $('izinShodaqoh').value.trim(),
caraPenyetoran: $('izinCara').value,
tingkatKegiatan: level,
jenisKegiatan: level === 'Kelompok' ? 'Pengajian' : $('izinKind').value,
namaAcara: name,
permissionToken: izinUnlockedSession,
accessType: izinAccessType
};

gas.run.withSuccessHandler(r => {
msg('izinMessage', r.message + ' ' + r.nama, true);
resetIzinFields(true);
$('izinReason').value = '';
$('izinShodaqoh').value = '';
$('izinCara').value = '';
}).withFailureHandler(e => {
  msg('izinMessage', e.message || 'Gagal menyimpan perizinan.', false);
  const text = String(e.message || '').toLowerCase();
  if (text.includes('sesi izin') || text.includes('pin terlebih dahulu') || text.includes('sesi tidak valid')) {
    izinUnlockedSession = '';
    checkIzinAccess();
  }
}).submitPermission(p);
}

function renderRows(id, rows, key) { const b = $(id); b.innerHTML = ''; (rows || []).forEach(x => { const tr = document.createElement('tr'); [x[key], x.total, x.hadir, x.izin, x.sakit, x.tanpaKeterangan, x.persentase + '%'].forEach(v => { const td = document.createElement('td'); td.textContent = v; tr.appendChild(td); }); b.appendChild(tr); }); }
function loadDashboard() {
  const notice = $('dashboardMessage');
  if (notice) { notice.style.display = 'none'; notice.textContent = ''; }
  gas.run.withSuccessHandler(d => {
    if (!d || typeof d !== 'object') {
      if (notice) { notice.textContent = 'Data dashboard tidak dapat dibaca. Silakan coba Refresh.'; notice.style.display = 'block'; }
      return;
    }
    $('dashboardDate').textContent = 'Tanggal: ' + (d.tanggal || '-');
    $('mTotal').textContent = d.totalJamaah ?? 0;
    $('mHadir').textContent = d.totalHadir ?? 0;
    $('mIzin').textContent = d.totalIzin ?? 0;
    $('mSakit').textContent = d.totalSakit ?? 0;
    if ($('mAcaraBerjalan')) $('mAcaraBerjalan').textContent = d.jumlahAcaraBerjalan || 0;
    if ($('mTepatWaktu')) $('mTepatWaktu').textContent = d.totalHadirTepatWaktu || 0;
    if ($('mTerlambat')) $('mTerlambat').textContent = d.totalHadirTerlambat || 0;
    renderRows('jenjangTable', d.jenjang, 'jenjang');
    renderRows('groupTable', d.kelompok, 'kelompok');
    if ($('exportSource') && ['jenjang','kelompok'].includes($('exportSource').value)) updateExportColumns();
  }).withFailureHandler(e => {
    const message = e && e.message ? e.message : 'Gagal memuat Dashboard & Rekap.';
    if (notice) {
      notice.textContent = message;
      notice.style.display = 'block';
    } else {
      console.error('Dashboard:', message);
    }
  }).getDashboard({});
}

function populateDashEventOptions(kindValue) {
const n = $('dashEvent');
if (!n || !events) return;
n.innerHTML = '';
const listObj = (events.desaAcara && events.desaAcara[kindValue]) ? events.desaAcara[kindValue] : {};
Object.keys(listObj).forEach(x => {
n.add(new Option(x, x));
});
}

function updateDashEvents() {
if (!events) return;
const level = $('dashLevel').value;
const kindWrap = $('dashKindWrap');
const kind = $('dashKind');
const name = $('dashEvent');

name.innerHTML = '';

if (level === 'Kelompok') {
kindWrap.classList.add('hidden');
kind.innerHTML = '';
(events.kelompok || []).forEach(x => name.add(new Option(x, x)));
} else if (level === 'Desa') {
kindWrap.classList.remove('hidden');
const previousKind = kind.value;
kind.innerHTML = '';
(events.desa || []).forEach(x => kind.add(new Option(x, x)));

const selectedKind = (previousKind && events.desaAcara && events.desaAcara[previousKind])
? previousKind
: ((events.desa && events.desa[0]) || '');

kind.value = selectedKind;
populateDashEventOptions(selectedKind);
}
}

$('dashKind').addEventListener('change', () => {
populateDashEventOptions($('dashKind').value);
});

function updateDashDateInput() {
  const mode = $('dashDateMode').value;
  const wrap = $('dashDateInputWrap');
  const today = new Date();
  const iso = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
  if (mode === 'rentang') {
    wrap.innerHTML = '<div class="row g-2"><div class="col-6"><label class="form-label fw-semibold">Tanggal Mulai</label><input id="dashDateStart" type="date" class="form-control" value="'+iso+'"></div><div class="col-6"><label class="form-label fw-semibold">Tanggal Selesai</label><input id="dashDateEnd" type="date" class="form-control" value="'+iso+'"></div></div>';
    return;
  }
  const label = mode === 'bulan' ? 'Pilih Bulan' : (mode === 'tahun' ? 'Masukkan Tahun' : 'Pilih Tanggal');
  const type = mode === 'bulan' ? 'month' : (mode === 'tahun' ? 'number' : 'date');
  const value = mode === 'bulan' ? `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}` : (mode === 'tahun' ? String(today.getFullYear()) : iso);
  wrap.innerHTML = `<label class="form-label fw-semibold form-label-icon">${label}</label><input id="dashDateValue" type="${type}" class="form-control" value="${value}" ${mode === 'tahun' ? 'min="2000" max="2100" step="1"' : ''}>`;
}

let currentDetailedRecap = null;
function loadEventDashboard() {
  const level = $('dashLevel').value;
  const kind = level === 'Kelompok' ? 'Pengajian' : $('dashKind').value;
  const eventName = $('dashEvent').value;
  const mode = $('dashDateMode').value;
  let start='', end='';
  if (mode === 'rentang') { start=$('dashDateStart')?.value||''; end=$('dashDateEnd')?.value||''; }
  else {
    const value=$('dashDateValue')?.value||'';
    if (!value) { msg('eventDashboardResult','Pilih periode rekap terlebih dahulu.',false); return; }
    if (mode==='tanggal') start=end=value;
    else if (mode==='bulan') { start=value+'-01'; const [y,m]=value.split('-').map(Number); const last=new Date(y,m,0); end=`${last.getFullYear()}-${String(last.getMonth()+1).padStart(2,'0')}-${String(last.getDate()).padStart(2,'0')}`; }
    else if (mode==='tahun') { start=value+'-01-01'; end=value+'-12-31'; }
  }
  if (!level || !eventName) { msg('eventDashboardResult','Pilih tingkat dan acara terlebih dahulu.',false); return; }
  if (!start || !end || start>end) { msg('eventDashboardResult','Rentang tanggal tidak valid. Periksa tanggal mulai dan selesai.',false); return; }
  const p={tingkatKegiatan:level,jenisKegiatan:kind,namaAcara:eventName,tanggalMulai:start,tanggalSelesai:end};
  const el=$('eventDashboardResult'); el.innerHTML='<div class="text-center p-3"><span class="spinner-border spinner-border-sm"></span> Menyusun rekap peserta dan jadwal...</div>'; el.style.display='block';
  gas.run.withSuccessHandler(d=>{
    currentDetailedRecap=d;
    const fmt=n=>Number(n||0).toLocaleString('id-ID');
    const pct=n=>Number(n||0).toLocaleString('id-ID',{minimumFractionDigits:2,maximumFractionDigits:2})+'%';
    const stat=d.totalStatus||{}, ps=d.persentaseStatus||{}, jg=d.jumlahGender||{}, pg=d.persentaseGender||{};
    let html='<div class="d-flex flex-wrap justify-content-between gap-2"><div><b>'+esc(d.namaAcara)+'</b><div class="small text-muted">'+esc(d.tingkat)+' • '+esc(d.jenis)+'</div></div><div class="small text-muted">Periode: '+esc(d.periodeLabel)+'</div></div>';
    html+='<div class="row g-2 mt-2">';
    [['Total Jamaah Terdaftar',fmt(d.totalJamaahTerdaftar)],['Laki-laki',fmt(jg.lakiLaki)+' ('+pct(pg.lakiLaki)+')'],['Perempuan',fmt(jg.perempuan)+' ('+pct(pg.perempuan)+')'],['Rata-rata Hadir/Sesi',pct(d.rataRataKehadiranPerSesi)],['Jumlah Sesi',fmt(d.jumlahSesi)],['Jadwal Amrin Jami’',fmt(d.jadwalTerdaftar)],['Terlaksana',fmt(d.jumlahTerlaksana)],['Jadwal tanpa peserta hadir',fmt(d.jadwalTanpaCatatan)],['Jumlah Jamaah Aktif',fmt(d.jumlahAktif)]].forEach(x=>html+='<div class="col-6 col-md-4"><div class="border rounded p-2 h-100 bg-white"><div class="small text-muted">'+x[0]+'</div><b>'+x[1]+'</b></div></div>');
    html+='</div><h6 class="fw-bold mt-3">Rekapitulasi Keseluruhan</h6><div class="table-responsive"><table class="table table-sm table-bordered bg-white"><thead><tr><th>Status</th><th>Jumlah</th><th>Persentase dari seluruh kewajiban hadir</th></tr></thead><tbody>';
    [['Hadir tepat waktu',stat.hadirTepatWaktu,ps.hadirTepatWaktu],['Hadir terlambat',stat.hadirTerlambat,ps.hadirTerlambat],['Total hadir',stat.hadir,ps.hadir],['Izin',stat.izin,ps.izin],['Sakit',stat.sakit,ps.sakit],['Tanpa keterangan',stat.tk,ps.tk]].forEach(x=>html+='<tr><td>'+x[0]+'</td><td>'+fmt(x[1])+'</td><td>'+pct(x[2])+'</td></tr>');
    html+='<tr class="fw-bold"><td>Jumlah seluruh catatan/kewajiban</td><td>'+fmt(d.totalKewajibanHadir)+'</td><td>'+pct(d.totalKewajibanHadir?100:0)+'</td></tr></tbody></table></div>';
    html+='<h6 class="fw-bold mt-3">Jumlah Jamaah dan Persentase Jenis Kelamin</h6><div class="table-responsive"><table class="table table-sm table-bordered bg-white"><thead><tr><th>Jenis Kelamin</th><th>Jumlah Jamaah</th><th>Persentase dari keseluruhan</th><th>Hadir tepat waktu</th><th>Hadir terlambat</th><th>Total hadir</th><th>Izin</th><th>Sakit</th><th>TK</th></tr></thead><tbody>';
    (d.ringkasanGender||[]).forEach(g=>html+='<tr><td>'+esc(g.gender)+'</td><td>'+fmt(g.jumlahJamaah)+' ('+pct(g.persentaseJumlah)+')</td><td>'+pct(g.persentaseJumlah)+'</td><td>'+fmt(g.jumlah.hadirTepatWaktu)+' ('+pct(g.persentase.hadirTepatWaktu)+')</td><td>'+fmt(g.jumlah.hadirTerlambat)+' ('+pct(g.persentase.hadirTerlambat)+')</td><td>'+fmt(g.jumlah.hadir)+' ('+pct(g.persentase.hadir)+')</td><td>'+fmt(g.jumlah.izin)+' ('+pct(g.persentase.izin)+')</td><td>'+fmt(g.jumlah.sakit)+' ('+pct(g.persentase.sakit)+')</td><td>'+fmt(g.jumlah.tk)+' ('+pct(g.persentase.tk)+')</td></tr>');
    html+='</tbody></table></div>';
    html+='<h6 class="fw-bold mt-3">Intensitas Acara per Sesi</h6><div class="table-responsive"><table class="table table-sm table-bordered bg-white"><thead><tr><th>Tanggal</th><th>Wilayah/Kelompok</th><th>Materi</th><th>Peserta Sasaran</th><th>Tepat waktu</th><th>Terlambat</th><th>Total hadir</th><th>% Hadir</th><th>Status</th></tr></thead><tbody>';
    (d.sesi||[]).forEach(x=>html+='<tr><td>'+esc(x.tanggal)+'</td><td>'+esc(x.wilayah)+'</td><td>'+esc(x.materi||'-')+'</td><td>'+fmt(x.totalPeserta)+'</td><td>'+fmt(x.hadirTepatWaktu)+'</td><td>'+fmt(x.hadirTerlambat)+'</td><td>'+fmt(x.hadir)+'</td><td>'+pct(x.persentaseHadir)+'</td><td>'+(x.tercatat?'<span class="text-success">Ada catatan</span>':'<span class="text-secondary">Belum ada catatan</span>')+'</td></tr>');
    if(!(d.sesi||[]).length)html+='<tr><td colspan="9" class="text-center text-muted">Belum ada jadwal atau catatan acara pada periode ini.</td></tr>';
    html+='</tbody></table></div><h6 class="fw-bold mt-3">Rincian Semua Peserta per Jenis Kelamin, Kelompok, dan Jenjang</h6>';
    ['Laki-laki','Perempuan','Tidak diketahui'].forEach(g=>{
      const people=(d.peserta||[]).filter(x=>x.gender===g); if(!people.length)return;
      html+='<h6 class="mt-3 mb-2">'+g+' ('+people.length+' jamaah)</h6>';
      ['Caberawit','APR/AR','Usman','Dewasa'].forEach(levelName=>{
        const lp=people.filter(x=>x.jenjang===levelName); if(!lp.length)return;
        html+='<div class="fw-semibold small mt-2">Jenjang '+levelName+'</div>';
        [...new Set(lp.map(x=>x.kelompok))].sort((a,b)=>a.localeCompare(b,'id')).forEach(group=>{
          const rows=lp.filter(x=>x.kelompok===group);
          html+='<div class="small fw-semibold mt-2">Kelompok '+esc(group)+'</div><div class="table-responsive"><table class="table table-sm table-bordered bg-white align-middle"><thead><tr><th>No.</th><th>ID</th><th>Nama Jamaah</th><th>Tepat waktu</th><th>Terlambat</th><th>Total hadir</th><th>Izin</th><th>Sakit</th><th>TK</th><th>% Hadir</th></tr></thead><tbody>';
          rows.forEach((x,i)=>html+='<tr><td>'+(i+1)+'</td><td>'+esc(x.id)+'</td><td>'+esc(x.nama)+'</td><td>'+x.hadirTepatWaktu+'</td><td>'+x.hadirTerlambat+'</td><td>'+x.hadir+'</td><td>'+x.izin+'</td><td>'+x.sakit+'</td><td>'+x.tk+'</td><td>'+pct(x.persentaseHadir)+'</td></tr>');
          html+='</tbody></table></div>';
        });
      });
    });
    if(!(d.peserta||[]).length)html+='<div class="alert alert-secondary">Belum ada jamaah terdaftar yang memenuhi ketentuan acara ini.</div>';
    el.className='mt-3 p-3 border rounded bg-light';el.innerHTML=html;
    if($('reportExportContext'))$('reportExportContext').textContent='Laporan: '+d.namaAcara+' • '+d.periodeLabel+' • '+d.peserta.length+' jamaah.';
    if($('exportMessage'))$('exportMessage').textContent='Laporan siap diunduh dalam PDF atau Excel.';
  }).withFailureHandler(e=>{currentDetailedRecap=null;el.innerHTML='<div class="alert alert-danger mb-0">'+esc(e.message||'Gagal memuat rekap.')+'</div>';}).getDetailedRecapReport(p);
}

function getRecapPeriodTitle(d) {
  const a=String(d.tanggalMulai||'').split('-').map(Number), b=String(d.tanggalSelesai||'').split('-').map(Number);
  if(a.length!==3||b.length!==3)return 'Rentang Tanggal';
  const start=Date.UTC(a[0],a[1]-1,a[2]), end=Date.UTC(b[0],b[1]-1,b[2]);
  const days=Math.round((end-start)/86400000)+1;
  const first=new Date(Date.UTC(a[0],a[1]-1,1));
  const last=new Date(Date.UTC(a[0],a[1],0));
  if(a[0]===b[0]&&a[1]===b[1]&&a[2]===1&&b[2]===last.getUTCDate())return 'Bulanan';
  if(days===7)return 'Mingguan';
  if(days===1)return 'Harian';
  return 'Rentang Tanggal';
}
function buildDetailedReportHTML() {
  const d=currentDetailedRecap; if(!d)throw new Error('Tampilkan rekap acara terlebih dahulu.');
  const e=s=>esc(s==null?'':s), n=v=>Number(v||0).toLocaleString('id-ID'), pct=v=>Number(v||0).toLocaleString('id-ID',{minimumFractionDigits:2,maximumFractionDigits:2})+'%';
  const st=d.totalStatus||{}, ps=d.persentaseStatus||{}, jg=d.jumlahGender||{}, pg=d.persentaseGender||{};
  let html=`<div class="report-head"><h2>DAFTAR HADIR PENGAJIAN DESA INDIHIANG</h2><h3>${e(d.namaAcara)} — ${e(d.jenis)}</h3><p>Tingkat: ${e(d.tingkat)} | Periode: ${e(d.periodeLabel)} | Tanggal dokumen: ${e(d.tanggalUnduh)}</p><p>Materi/Kitab: ${e((d.materi||[]).join('; ')||'Tidak tercatat')}</p></div>`;
  html+='<h3>Ringkasan Jamaah</h3><table><thead><tr><th>Jenis Kelamin</th><th>Jumlah</th><th>Persentase dari keseluruhan</th></tr></thead><tbody>';
  html+='<tr><td>Laki-laki</td><td>'+n(jg.lakiLaki)+'</td><td>'+pct(pg.lakiLaki)+'</td></tr><tr><td>Perempuan</td><td>'+n(jg.perempuan)+'</td><td>'+pct(pg.perempuan)+'</td></tr><tr><th>Keseluruhan</th><th>'+n(d.totalJamaahTerdaftar)+'</th><th>'+pct(d.totalJamaahTerdaftar?100:0)+'</th></tr></tbody></table>';
  html+='<h3>Rekapitulasi Kehadiran Keseluruhan</h3><table><thead><tr><th>Status</th><th>Jumlah</th><th>Persentase dari seluruh kewajiban hadir</th></tr></thead><tbody>';
  [['Hadir tepat waktu',st.hadirTepatWaktu,ps.hadirTepatWaktu],['Hadir terlambat',st.hadirTerlambat,ps.hadirTerlambat],['Total hadir',st.hadir,ps.hadir],['Izin',st.izin,ps.izin],['Sakit',st.sakit,ps.sakit],['Tanpa keterangan',st.tk,ps.tk]].forEach(x=>html+='<tr><td>'+x[0]+'</td><td>'+n(x[1])+'</td><td>'+pct(x[2])+'</td></tr>');
  html+='<tr><th>Total kewajiban hadir</th><th>'+n(d.totalKewajibanHadir)+'</th><th>'+pct(d.totalKewajibanHadir?100:0)+'</th></tr></tbody></table>';
  html+='<h3>Rincian Status Berdasarkan Jenis Kelamin</h3><table><thead><tr><th>Jenis Kelamin</th><th>Jumlah Jamaah</th><th>% dari keseluruhan jamaah</th><th>Tepat waktu</th><th>Terlambat</th><th>Total hadir</th><th>Izin</th><th>Sakit</th><th>TK</th></tr></thead><tbody>';
  (d.ringkasanGender||[]).forEach(g=>html+='<tr><td>'+e(g.gender)+'</td><td>'+n(g.jumlahJamaah)+'</td><td>'+pct(g.persentaseJumlah)+'</td><td>'+n(g.jumlah.hadirTepatWaktu)+' ('+pct(g.persentase.hadirTepatWaktu)+')</td><td>'+n(g.jumlah.hadirTerlambat)+' ('+pct(g.persentase.hadirTerlambat)+')</td><td>'+n(g.jumlah.hadir)+' ('+pct(g.persentase.hadir)+')</td><td>'+n(g.jumlah.izin)+' ('+pct(g.persentase.izin)+')</td><td>'+n(g.jumlah.sakit)+' ('+pct(g.persentase.sakit)+')</td><td>'+n(g.jumlah.tk)+' ('+pct(g.persentase.tk)+')</td></tr>');
  html+='</tbody></table>';
  html+='<h3>Informasi Jadwal dan Intensitas Acara</h3><table><thead><tr><th>Informasi</th><th>Jumlah</th></tr></thead><tbody>'+[['Jumlah sesi',d.jumlahSesi],['Jadwal Amrin Jami’',d.jadwalTerdaftar],['Acara terlaksana',d.jumlahTerlaksana],['Jadwal belum ada peserta hadir',d.jadwalTanpaCatatan],['Rata-rata kehadiran per sesi',pct(d.rataRataKehadiranPerSesi)],['Jamaah aktif',d.jumlahAktif]].map(x=>'<tr><td>'+e(x[0])+'</td><td>'+e(x[1])+'</td></tr>').join('')+'</tbody></table>';
  html+='<h3>Intensitas Acara per Sesi</h3><table><thead><tr><th>Tanggal</th><th>Wilayah/Kelompok</th><th>Materi</th><th>Sasaran</th><th>Tepat waktu</th><th>Terlambat</th><th>Total hadir</th><th>% Hadir</th><th>Keterangan</th></tr></thead><tbody>'+(d.sesi||[]).map(x=>'<tr><td>'+e(x.tanggal)+'</td><td>'+e(x.wilayah)+'</td><td>'+e(x.materi||'-')+'</td><td>'+n(x.totalPeserta)+'</td><td>'+n(x.hadirTepatWaktu)+'</td><td>'+n(x.hadirTerlambat)+'</td><td>'+n(x.hadir)+'</td><td>'+pct(x.persentaseHadir)+'</td><td>'+(x.tercatat?'Terlaksana: ada peserta hadir':'Belum ada peserta hadir')+'</td></tr>').join('')+'</tbody></table>';
  ['Laki-laki','Perempuan','Tidak diketahui'].forEach(g=>{const people=(d.peserta||[]).filter(x=>x.gender===g);if(!people.length)return;html+='<h3>Daftar Jamaah '+e(g)+'</h3>';['Caberawit','APR/AR','Usman','Dewasa'].forEach(level=>{const rows=people.filter(x=>x.jenjang===level);if(!rows.length)return;html+='<h4>Jenjang '+e(level)+'</h4>';[...new Set(rows.map(x=>x.kelompok))].sort((a,b)=>a.localeCompare(b,'id')).forEach(group=>{const groupRows=rows.filter(x=>x.kelompok===group);html+='<h4>Kelompok '+e(group)+'</h4><table><thead><tr><th>No.</th><th>ID Jamaah</th><th>Nama</th><th>Tepat waktu</th><th>Terlambat</th><th>Total hadir</th><th>Izin</th><th>Sakit</th><th>TK</th><th>% Hadir</th></tr></thead><tbody>'+groupRows.map((x,i)=>'<tr><td>'+(i+1)+'</td><td>'+e(x.id)+'</td><td>'+e(x.nama)+'</td><td>'+n(x.hadirTepatWaktu)+'</td><td>'+n(x.hadirTerlambat)+'</td><td>'+n(x.hadir)+'</td><td>'+n(x.izin)+'</td><td>'+n(x.sakit)+'</td><td>'+n(x.tk)+'</td><td>'+pct(x.persentaseHadir)+'</td></tr>').join('')+'</tbody></table>';});});});
  html+='<div class="signatures"><div>Mengetahui,<br><b>995 / 994</b><br><br><br><br>(_____________________)</div><div>Mubaligh,<br><br><br><br><br>(_____________________)</div></div>';
  return html;
}

function downloadDetailedRecapPDF(){
  try{const d=currentDetailedRecap;const content=buildDetailedReportHTML();const w=window.open('','_blank');if(!w)throw new Error('Pop-up diblokir. Izinkan pop-up untuk mengunduh PDF.');w.document.write('<!doctype html><html><head><meta charset="utf-8"><title>Laporan HADIRKUTERTIB</title><style>@page{size:A4 landscape;margin:12mm}body{font:10px Arial,sans-serif;color:#222}.report-head{text-align:center;margin-bottom:14px}.report-head h2{font-size:18px;margin:0 0 5px}.report-head h3{font-size:14px;margin:4px}.summary-grid{display:grid;grid-template-columns:repeat(6,1fr);gap:6px;margin:12px 0}.summary-grid div{border:1px solid #888;padding:7px;break-inside:avoid}.summary-grid b,.summary-grid strong{display:block}.summary-grid strong{font-size:14px;margin-top:4px}h3{font-size:13px;margin:14px 0 6px}h4{font-size:11px;margin:9px 0 4px}table{width:100%;border-collapse:collapse;margin:4px 0 10px;table-layout:auto}th,td{border:1px solid #777;padding:4px 5px;text-align:left;vertical-align:top}th{background:#e9eef0}tr{break-inside:avoid;page-break-inside:avoid}thead{display:table-header-group}.signatures{display:flex;justify-content:flex-end;gap:80px;margin:38px 35px 10px;break-inside:avoid}.signatures>div{width:190px;text-align:center;line-height:1.5}@media print{h3,h4{break-after:avoid}}</style></head><body>'+content+'<script>window.onload=()=>setTimeout(()=>window.print(),400)<\/script></body></html>');w.document.close();if($('exportMessage'))$('exportMessage').textContent='Jendela cetak PDF dibuka. Pilih Simpan sebagai PDF.';}catch(e){if($('exportMessage'))$('exportMessage').textContent=e.message;}
}
function autoFitExcelColumns(sheet, rows) {
  const width=[];
  (rows||[]).forEach(row=>(row||[]).forEach((value,index)=>{
    const text=typeof value==='object'&&value&&value.f?'SUM':' '+String(value==null?'':value);
    width[index]=Math.min(48,Math.max(width[index]||10,text.length+2));
  }));
  sheet['!cols']=width.map(w=>({wch:w}));
}
function downloadDetailedRecapExcel(){
  try{
    const d=currentDetailedRecap;if(!d)throw new Error('Tampilkan rekap acara terlebih dahulu.');if(!window.XLSX)throw new Error('Pustaka Excel belum termuat. Periksa koneksi internet lalu muat ulang halaman.');
    const wb=XLSX.utils.book_new(), st=d.totalStatus||{}, ps=d.persentaseStatus||{}, jg=d.jumlahGender||{}, pg=d.persentaseGender||{};
    const summary=[['DAFTAR HADIR PENGAJIAN DESA INDIHIANG'],['Nama Acara',d.namaAcara],['Kegiatan',d.jenis],['Tingkat',d.tingkat],['Periode',d.periodeLabel],['Tanggal Dokumen',d.tanggalUnduh],['Nama Kitab/Materi',(d.materi||[]).join('; ')||'Tidak tercatat'],[],['RINGKASAN JUMLAH JAMAAH'],['Jenis Kelamin','Jumlah','Persentase dari keseluruhan'],['Laki-laki',jg.lakiLaki,(pg.lakiLaki||0)/100],['Perempuan',jg.perempuan,(pg.perempuan||0)/100],['Keseluruhan',d.totalJamaahTerdaftar,d.totalJamaahTerdaftar?1:0],[],['REKAP KEHADIRAN KESELURUHAN'],['Status','Jumlah','Persentase dari seluruh kewajiban hadir'],['Hadir tepat waktu',st.hadirTepatWaktu,(ps.hadirTepatWaktu||0)/100],['Hadir terlambat',st.hadirTerlambat,(ps.hadirTerlambat||0)/100],['Total hadir',st.hadir,(ps.hadir||0)/100],['Izin',st.izin,(ps.izin||0)/100],['Sakit',st.sakit,(ps.sakit||0)/100],['Tanpa keterangan',st.tk,(ps.tk||0)/100],['Total kewajiban hadir',d.totalKewajibanHadir,d.totalKewajibanHadir?1:0],[],['Jumlah Sesi',d.jumlahSesi],['Jumlah Jadwal Amrin Jami’',d.jadwalTerdaftar],['Acara Terlaksana',d.jumlahTerlaksana],['Jadwal Belum Ada Peserta Hadir',d.jadwalTanpaCatatan],['Rata-rata Kehadiran per Sesi (%)',d.rataRataKehadiranPerSesi],['Jamaah Aktif',d.jumlahAktif],[],['Definisi Jamaah Aktif',d.definisiAktif]];
    const ws0=XLSX.utils.aoa_to_sheet(summary);autoFitExcelColumns(ws0,summary);['C11','C12','C13','C17','C18','C19','C20','C21','C22','C23'].forEach(a=>{if(ws0[a])ws0[a].z='0.00%';});XLSX.utils.book_append_sheet(wb,ws0,'Ringkasan');
    const gender=[['Jenis Kelamin','Jumlah Jamaah','% dari keseluruhan jamaah','Tepat waktu','% tepat waktu','Terlambat','% terlambat','Total hadir','% hadir','Izin','% izin','Sakit','% sakit','TK','% TK']];(d.ringkasanGender||[]).forEach(g=>gender.push([g.gender,g.jumlahJamaah,g.persentaseJumlah/100,g.jumlah.hadirTepatWaktu,g.persentase.hadirTepatWaktu/100,g.jumlah.hadirTerlambat,g.persentase.hadirTerlambat/100,g.jumlah.hadir,g.persentase.hadir/100,g.jumlah.izin,g.persentase.izin/100,g.jumlah.sakit,g.persentase.sakit/100,g.jumlah.tk,g.persentase.tk/100]));
    const wsg=XLSX.utils.aoa_to_sheet(gender);autoFitExcelColumns(wsg,gender);for(let c=3;c<=15;c+=2)for(let r=2;r<=gender.length;r++)wsg[XLSX.utils.encode_cell({r:r-1,c:c-1})].z='0.00%';XLSX.utils.book_append_sheet(wb,wsg,'Rekap Gender');
    const sess=[['Tanggal','Wilayah/Kelompok','Materi','Peserta Sasaran','Hadir Tepat Waktu','Hadir Terlambat','Total Hadir','Persentase Hadir','Status Catatan']];(d.sesi||[]).forEach(x=>sess.push([x.tanggal,x.wilayah,x.materi||'',x.totalPeserta,x.hadirTepatWaktu,x.hadirTerlambat,x.hadir,x.persentaseHadir/100,x.tercatat?'Ada catatan':'Belum ada catatan']));
    const ws1=XLSX.utils.aoa_to_sheet(sess);autoFitExcelColumns(ws1,sess);if(sess.length>1)for(let r=2;r<=sess.length;r++)ws1['H'+r].z='0.00%';XLSX.utils.book_append_sheet(wb,ws1,'Intensitas Acara');
    const detail=[['Jenis Kelamin','Jenjang','ID Jamaah','Nama Jamaah','Kelompok','Hadir Tepat Waktu','Hadir Terlambat','Total Hadir','Izin','Sakit','Tanpa Keterangan','Total Kewajiban','% Hadir','% Tepat Waktu','% Terlambat','% Izin','% Sakit','% TK','Status Aktif']];(d.peserta||[]).forEach(x=>detail.push([x.gender,x.jenjang,x.id,x.nama,x.kelompok,x.hadirTepatWaktu,x.hadirTerlambat,x.hadir,x.izin,x.sakit,x.tk,x.totalSesi,x.persentaseHadir/100,x.persentaseTepatWaktu/100,x.persentaseTerlambat/100,x.persentaseIzin/100,x.persentaseSakit/100,x.persentaseTK/100,x.aktif?'Aktif':'Belum aktif']));
    const ws2=XLSX.utils.aoa_to_sheet(detail);autoFitExcelColumns(ws2,detail);if(detail.length>1){const last=detail.length,totalRow=last+1;ws2['A'+totalRow]={v:'TOTAL',t:'s'};['F','G','H','I','J','K','L'].forEach(col=>ws2[col+totalRow]={f:`SUM(${col}2:${col}${last})`});[['M','H'],['N','F'],['O','G'],['P','I'],['Q','J'],['R','K']].forEach(pair=>ws2[pair[0]+totalRow]={f:`IFERROR(${pair[1]}${totalRow}/L${totalRow},0)`,z:'0.00%'});}
    for(let r=2;r<=detail.length;r++)['M','N','O','P','Q','R'].forEach(col=>{if(ws2[col+r])ws2[col+r].z='0.00%';});XLSX.utils.book_append_sheet(wb,ws2,'Rincian Peserta');
    const groupRows=[['Kelompok','Total Jamaah','Hadir Tepat Waktu','Hadir Terlambat','Total Hadir','Izin','Sakit','TK','Jamaah Aktif']];(d.ringkasanKelompok||[]).forEach(x=>groupRows.push([x.kelompok,x.total,x.hadirTepatWaktu,x.hadirTerlambat,x.hadir,x.izin,x.sakit,x.tk,x.aktif]));const ws3=XLSX.utils.aoa_to_sheet(groupRows);autoFitExcelColumns(ws3,groupRows);XLSX.utils.book_append_sheet(wb,ws3,'Rekap Kelompok');
    const levelRows=[['Jenjang','Total Jamaah','Hadir Tepat Waktu','Hadir Terlambat','Total Hadir','Izin','Sakit','TK','Jamaah Aktif']];(d.ringkasanJenjang||[]).forEach(x=>levelRows.push([x.jenjang,x.total,x.hadirTepatWaktu,x.hadirTerlambat,x.hadir,x.izin,x.sakit,x.tk,x.aktif]));const ws4=XLSX.utils.aoa_to_sheet(levelRows);autoFitExcelColumns(ws4,levelRows);XLSX.utils.book_append_sheet(wb,ws4,'Rekap Jenjang');
    const filename='HADIRKUTERTIB-Rekap-'+String(d.namaAcara).replace(/[^a-z0-9]+/gi,'-')+'-'+d.tanggalMulai+'-'+d.tanggalSelesai+'.xlsx';XLSX.writeFile(wb,filename);if($('exportMessage'))$('exportMessage').textContent='File Excel berhasil dibuat. Jumlah, persentase keseluruhan, gender, dan seluruh status telah disertakan.';
  }catch(e){if($('exportMessage'))$('exportMessage').textContent=e.message;}
}

function toggleEventGroupDetail(index) {
  const row = $('eventGroupDetail' + index);
  if (!row) return;
  row.style.display = row.style.display === 'none' ? 'table-row' : 'none';
}

function esc(s) { return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
let selectedRecapPerson = null;
function updateRecapOptions() {
selectedRecapPerson = null;
if ($('recapSearch')) $('recapSearch').value = '';
if ($('recapSearchDropdown')) { $('recapSearchDropdown').innerHTML = ''; $('recapSearchDropdown').style.display = 'none'; }
}

function filterRecapParticipants() {
const input = $('recapSearch');
const dropdown = $('recapSearchDropdown');
const query = String(input.value || '').trim().toLowerCase();
const data = $('recapType').value === 'tamu' ? tamuData : jamaahData;
selectedRecapPerson = null;
$('personalRecapResult').innerHTML = '';
dropdown.innerHTML = '';
if (query.length < 1) { dropdown.style.display = 'none'; return; }
const matches = data.filter(person =>
String(person.nama || '').toLowerCase().includes(query) ||
String(person.id || '').toLowerCase().includes(query)
).slice(0, 15);
if (!matches.length) {
const empty = document.createElement('div'); empty.className = 'list-group-item small text-muted'; empty.textContent = 'Nama atau ID tidak ditemukan.'; dropdown.appendChild(empty);
} else {
matches.forEach(person => {
const option = document.createElement('button'); option.type = 'button'; option.className = 'list-group-item list-group-item-action';
option.textContent = `${person.nama} — ${person.id}${person.kelompok ? ' • ' + person.kelompok : (person.asalDesa ? ' • ' + person.asalDesa : '')}`;
option.addEventListener('click', () => {
selectedRecapPerson = person;
input.value = person.nama + ' — ' + person.id;
dropdown.style.display = 'none';
});
dropdown.appendChild(option);
});
}
dropdown.style.display = 'block';
}

function loadPersonalRecap() {
const type = $('recapType').value;
const typed = String($('recapSearch').value || '').trim();
const data = type === 'tamu' ? tamuData : jamaahData;
const person = selectedRecapPerson || findIn(data, typed);
if (!person) { msg('personalRecapResult', 'Ketik beberapa huruf lalu pilih peserta dari daftar saran.', false); return; }
selectedRecapPerson = person;
gas.run.withSuccessHandler(r => {
let h = '<b>' + esc(r.peserta.nama) + ' (' + esc(r.peserta.id) + ')</b><p>Hadir: ' + r.totalHadir + ' | Izin: ' + r.totalIzin + ' | Sakit: ' + r.totalSakit + '</p><div class="table-responsive"><table class="table table-sm"><thead><tr><th>Tanggal</th><th>Acara</th><th>Status</th><th>Waktu Hadir</th><th>Waktu Input</th><th>Jenis Input / Alasan</th><th>Ketepatan Waktu</th><th>Keterangan</th></tr></thead><tbody>';
r.riwayat.forEach(x => h += '<tr><td>' + esc(x.tanggal) + '</td><td>' + esc(x.acara) + '</td><td>' + esc(x.status) + '</td><td>' + esc(x.waktu || '-') + '</td><td>' + esc(x.waktuInput || '-') + '</td><td>' + esc(x.jenisInput || 'Normal/Lama') + (x.alasanSusulan ? '<br><small>' + esc(x.alasanSusulan) + '</small>' : '') + '</td><td>' + esc(x.ketepatanWaktu || '-') + '</td><td>' + esc(x.keterangan) + '</td></tr>');
h += '</tbody></table></div>';
$('personalRecapResult').innerHTML = h;
if ($('exportSource') && $('exportSource').value === 'perorangan') updateExportColumns();
}).withFailureHandler(e => msg('personalRecapResult', e.message, false)).getPersonalAttendance(type, person.id);
}


/* --- UNDUH REKAP YANG DAPAT DISESUAIKAN --- */
function getExportTable() {
  const source = $('exportSource')?.value || 'jenjang';
  const map = { jenjang: 'jenjangTable', kelompok: 'groupTable', acara: 'eventDashboardResult', perorangan: 'personalRecapResult' };
  const root = $(map[source]);
  return root ? (root.tagName === 'TABLE' ? root : (root.closest('table') || root.querySelector('table'))) : null;
}

function updateExportColumns() {
  const table = getExportTable();
  const wrap = $('exportColumnOptions');
  if (!wrap) return;
  exportCurrentTable = table;
  exportCurrentHeaders = table ? Array.from(table.querySelectorAll('thead th')).map(th => th.textContent.trim()) : [];
  wrap.innerHTML = '';
  if (!table || !exportCurrentHeaders.length) {
    wrap.textContent = 'Rekap belum tersedia. Tampilkan rekap terlebih dahulu.';
    return;
  }
  exportCurrentHeaders.forEach((header, index) => {
    const label = document.createElement('label'); label.className = 'export-column-option';
    const input = document.createElement('input'); input.type = 'checkbox'; input.checked = true; input.value = String(index);
    const text = document.createElement('span'); text.textContent = header || `Kolom ${index + 1}`;
    label.append(input, text); wrap.appendChild(label);
  });
}

function toggleExportColumns(checked) {
  document.querySelectorAll('#exportColumnOptions input[type="checkbox"]').forEach(input => { input.checked = checked; });
}

function downloadCustomRecap() {
  const table = getExportTable();
  const message = $('exportMessage');
  if (!table) {
    if (message) { message.className = 'small mt-2 text-danger'; message.textContent = 'Rekap belum ditampilkan. Tampilkan rekap yang ingin diunduh terlebih dahulu.'; }
    return;
  }
  const selected = Array.from(document.querySelectorAll('#exportColumnOptions input[type="checkbox"]:checked')).map(x => Number(x.value));
  if (!selected.length) {
    if (message) { message.className = 'small mt-2 text-danger'; message.textContent = 'Pilih minimal satu kolom untuk diunduh.'; }
    return;
  }
  const headerRow = table.querySelector(':scope > thead > tr');
  const bodyRows = Array.from(table.querySelectorAll(':scope > tbody > tr')).filter(row => !(row.children.length === 1 && row.children[0].colSpan > 1));
  const rows = [headerRow, ...bodyRows].filter(Boolean).map(row => Array.from(row.children).map(cell => cell.innerText.replace(/\s+/g, ' ').trim()));
  const csv = rows.map(row => selected.map(index => {
    const value = row[index] == null ? '' : String(row[index]);
    return '"' + value.replace(/"/g, '""') + '"';
  }).join(';')).join('\r\n');
  const source = $('exportSource').value;
  const labels = { jenjang: 'rekap-per-jenjang', kelompok: 'rekap-per-kelompok', acara: 'rekap-acara', perorangan: 'rekap-perorangan' };
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = `hadirkutertib-${labels[source] || 'rekap'}-${new Date().toISOString().slice(0,10)}.csv`;
  document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url);
  if (message) { message.className = 'small mt-2 text-success'; message.textContent = 'File rekap berhasil disiapkan. Kolom mengikuti pilihan Anda.'; }
}

/* --- KALENDER AMRIN JAMI': PUBLIK BACA, PIN UNTUK MUTASI --- */
function onAmrinRegionChange() {
  const region = $('amrinRegionSelect').value;
  amrinUnlockedRegion = region;
  $('amrinCalendarCard').classList.toggle('hidden', !region);
  if (!region) return;
  $('amrinActiveRegionTitle').textContent = 'Jadwal: ' + region;
  fetchAndRenderCalendar();
}
function unlockAmrinRegion() { onAmrinRegionChange(); }
function fetchAndRenderCalendar() {
  if (!amrinUnlockedRegion) return;
  gas.run.withSuccessHandler(data => { amrinEventsData = data || []; renderCalendar(); })
    .withFailureHandler(e => showToast('Jadwal gagal dimuat', e.message || 'Periksa koneksi lalu coba kembali.', 'danger')).getJadwalAmrin(amrinUnlockedRegion);
}
function changeMonth(offset) { currentCalDate.setMonth(currentCalDate.getMonth() + offset); renderCalendar(); }
function renderCalendar() {
  const year=currentCalDate.getFullYear(), month=currentCalDate.getMonth();
  const firstDay=new Date(year,month,1).getDay(), daysInMonth=new Date(year,month+1,0).getDate();
  const monthNames=['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
  $('calendarMonthYear').textContent=monthNames[month]+' '+year;
  const body=$('calendarDays'); body.innerHTML='';
  for(let i=0;i<firstDay;i++){const d=document.createElement('div');d.className='calendar-day bg-light border-0';body.appendChild(d);}
  for(let day=1;day<=daysInMonth;day++){
    const dateStr=`${year}-${String(month+1).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
    const cell=document.createElement('div');cell.className='calendar-day';
    const num=document.createElement('div');num.className='day-num';num.textContent=day;cell.appendChild(num);
    const dayEvents=amrinEventsData.filter(e=>e.tanggal===dateStr);
    dayEvents.forEach(ev=>{const badge=document.createElement('span');badge.className='calendar-event-badge';badge.textContent=ev.namaAcara;cell.appendChild(badge);});
    cell.addEventListener('click',()=>openAmrinModal(dateStr,dayEvents));body.appendChild(cell);
  }
}
function openAmrinModal(dateStr, dayEvents) {
  $('amrinBatchRows').innerHTML=''; toggleAmrinBatchMode(false);
  $('amrinModalSelectedDate').value=dateStr; $('amrinModalScheduleId').value='';
  $('amrinModalTitle').textContent='Jadwal '+amrinUnlockedRegion+' ('+dateStr+')';
  let html='';
  if(!dayEvents.length) html='<p class="small text-muted">Belum ada agenda pada tanggal ini.</p>';
  else dayEvents.forEach(e=>{
    html+=`<div class="border rounded p-2 mb-2"><div class="fw-bold">${esc(e.namaAcara)}</div><div class="small text-muted">${esc(e.tingkatKegiatan)} • ${esc(e.waktuMulai||'Waktu belum diatur')}${e.waktuSelesai?' – '+esc(e.waktuSelesai):''}</div><div class="small">Materi: ${esc(e.materi||'-')}</div><div class="small">Tempat: ${esc(e.tempat||'Belum ditentukan')}</div><div class="small">Keterangan: ${esc(e.keterangan||'-')}</div><div class="mt-2 d-flex gap-2"><button class="btn btn-sm btn-outline-primary" onclick="editAmrinSchedule('${esc(e.id)}')">Edit</button><button class="btn btn-sm btn-outline-danger" onclick="deleteAmrinSchedule('${esc(e.id)}')">Hapus</button></div></div>`;
  });
  $('amrinExistingEvents').innerHTML=html;
  $('amrinFormHeading').textContent='Tambah Jadwal Baru';
  $('amrinModalLevel').value=amrinUnlockedRegion==='Desa Indihiang'?'Desa':'Kelompok';
  updateAmrinModalEvents();
  $('amrinModalStart').value='';$('amrinModalEnd').value='';$('amrinModalMateri').value='';$('amrinModalPlace').value='';$('amrinModalNote').value='';
  refreshAmrinSuggestions();$('amrinCancelEdit').style.display='none';$('amrinSaveButton').textContent='Simpan Jadwal';
  bootstrap.Modal.getOrCreateInstance($('amrinScheduleModal')).show();
}
function refreshAmrinPlaceOptions() {
  const list = $('amrinPlaceOptions');
  if (!list) return;
  const places = [...new Set((amrinEventsData || []).map(e => String(e.tempat || '').trim()).filter(Boolean))]
    .sort((a,b) => a.localeCompare(b, 'id'));
  list.innerHTML = places.map(v => `<option value="${esc(v)}"></option>`).join('');
}
function refreshAmrinMateriOptions() {
  const list = $('amrinMateriOptions');
  if (!list) return;
  const materials = [...new Set((amrinEventsData || []).map(e => String(e.materi || '').trim()).filter(Boolean))]
    .sort((a,b) => a.localeCompare(b, 'id'));
  list.innerHTML = materials.map(v => `<option value="${esc(v)}"></option>`).join('');
}
function refreshAmrinSuggestions() {
  refreshAmrinPlaceOptions();
  refreshAmrinMateriOptions();
}
function resetAmrinForm() {
  $('amrinModalScheduleId').value='';
  $('amrinModalLevel').value=amrinUnlockedRegion==='Desa Indihiang'?'Desa':'Kelompok';
  updateAmrinModalEvents();
  $('amrinModalStart').value=''; $('amrinModalEnd').value=''; $('amrinModalMateri').value='';
  $('amrinModalPlace').value=''; $('amrinModalNote').value='';
  $('amrinFormHeading').textContent='Tambah Jadwal Baru';
  $('amrinSaveButton').textContent='Simpan Jadwal'; $('amrinCancelEdit').style.display='none';
  refreshAmrinSuggestions();
}

function updateAmrinModalEvents() {
  if (!events) return;
  const level = $('amrinModalLevel').value;
  const kindWrap = $('amrinModalKindWrap');
  const kind = $('amrinModalKind');
  kindWrap.classList.toggle('hidden', level !== 'Desa');
  if (level === 'Kelompok') {
    kind.innerHTML = '';
    populateAmrinModalNames();
    return;
  }
  const previousKind = kind.value;
  kind.innerHTML = '<option value="">Pilih jenis kegiatan</option>';
  (events.desa || []).forEach(v => kind.add(new Option(v, v)));
  if (previousKind && (events.desa || []).includes(previousKind)) kind.value = previousKind;
  $('amrinModalEvent').innerHTML = '<option value="">Pilih nama acara</option>';
  if (kind.value) populateAmrinModalNames();
}
function populateAmrinModalNames() {
  if (!events) return;
  const level = $('amrinModalLevel').value;
  const name = $('amrinModalEvent');
  name.innerHTML = '<option value="">Pilih nama acara</option>';
  if (level === 'Kelompok') {
    (events.kelompok || []).forEach(v => name.add(new Option(v, v)));
    return;
  }
  const selectedKind = $('amrinModalKind').value;
  Object.keys((events.desaAcara || {})[selectedKind] || {}).forEach(v => name.add(new Option(v, v)));
}
let amrinBatchMode = false;
function toggleAmrinBatchMode(force) {
  amrinBatchMode = typeof force === 'boolean' ? force : !amrinBatchMode;
  $('amrinSingleForm').classList.toggle('hidden', amrinBatchMode);
  $('amrinBatchForm').classList.toggle('hidden', !amrinBatchMode);
  $('amrinBatchModeBtn').innerHTML = amrinBatchMode ? '<i class="bi bi-pencil-square"></i> Kembali ke Satu Jadwal' : '<i class="bi bi-calendar-plus"></i> Tambah Banyak Jadwal';
  $('amrinSaveButton').textContent = amrinBatchMode ? 'Simpan Semua Jadwal' : ($('amrinModalScheduleId').value ? 'Simpan Perubahan' : 'Simpan Jadwal');
  if (amrinBatchMode && !$('amrinBatchRows').children.length) addAmrinBatchRow();
}
function addAmrinBatchRow() {
  if (!events) { showToast('Data acara belum siap', 'Coba beberapa saat lagi.', 'warning'); return; }
  const row = document.createElement('div'); row.className = 'amrin-batch-row border rounded p-3 mb-2';
  const village = amrinUnlockedRegion === 'Desa Indihiang';
  let kindHtml = '';
  if (village) {
    const kinds = (events.desa || []).map(v => '<option value="' + esc(v) + '">' + esc(v) + '</option>').join('');
    kindHtml = '<label class="form-label small">Jenis Kegiatan</label><select class="form-select form-select-sm batch-kind mb-2" onchange="updateBatchEventOptions(this)"><option value="">Pilih jenis</option>' + kinds + '</select>';
  }
  const eventOptions = village ? '<option value="">Pilih jenis terlebih dahulu</option>' : '<option value="">Pilih nama acara</option>' + (events.kelompok || []).map(v => '<option value="' + esc(v) + '">' + esc(v) + '</option>').join('');
  row.innerHTML = '<div class="d-flex justify-content-between align-items-center mb-2"><b>Jadwal ' + ($('amrinBatchRows').children.length + 1) + '</b><button type="button" class="btn btn-sm btn-outline-danger" onclick="this.closest(\'.amrin-batch-row\').remove();renumberAmrinBatchRows()">Hapus</button></div>' + kindHtml + '<label class="form-label small">Nama Acara</label><select class="form-select form-select-sm batch-event mb-2">' + eventOptions + '</select><div class="row g-2"><div class="col-6"><label class="form-label small">Mulai</label><input type="time" class="form-control form-control-sm batch-start"></div><div class="col-6"><label class="form-label small">Selesai</label><input type="time" class="form-control form-control-sm batch-end"></div></div><label class="form-label small mt-2">Materi</label><input class="form-control form-control-sm batch-materi mb-2" placeholder="Materi kegiatan"><label class="form-label small">Tempat</label><input class="form-control form-control-sm batch-tempat mb-2" placeholder="Tempat kegiatan"><label class="form-label small">Keterangan</label><textarea class="form-control form-control-sm batch-note" rows="2" placeholder="Keterangan tambahan"></textarea>';
  $('amrinBatchRows').appendChild(row);
}
function updateBatchEventOptions(kindSelect) {
  const row = kindSelect.closest('.amrin-batch-row'); const target = row.querySelector('.batch-event');
  const kind = kindSelect.value; target.innerHTML = '<option value="">Pilih nama acara</option>';
  Object.keys((events.desaAcara || {})[kind] || {}).forEach(v => target.add(new Option(v, v)));
}
function renumberAmrinBatchRows() { [...$('amrinBatchRows').children].forEach((row,i)=>{const b=row.querySelector('b');if(b)b.textContent='Jadwal '+(i+1);}); }
function collectAmrinBatchPayload(pin) {
  const rows = [...$('amrinBatchRows').querySelectorAll('.amrin-batch-row')];
  if (!rows.length) throw new Error('Tambahkan minimal satu baris jadwal.');
  if (rows.length > 30) throw new Error('Maksimal 30 jadwal dalam satu kali penyimpanan.');
  const level = amrinUnlockedRegion === 'Desa Indihiang' ? 'Desa' : 'Kelompok';
  const jadwal = rows.map((row,i) => ({
    tingkatKegiatan: level,
    jenisKegiatan: level === 'Desa' ? row.querySelector('.batch-kind').value : 'Pengajian',
    namaAcara: row.querySelector('.batch-event').value,
    waktuMulai: row.querySelector('.batch-start').value,
    waktuSelesai: row.querySelector('.batch-end').value,
    materi: row.querySelector('.batch-materi').value,
    tempat: row.querySelector('.batch-tempat').value,
    keterangan: row.querySelector('.batch-note').value
  }));
  jadwal.forEach((x,i)=>{if(!x.namaAcara)throw new Error('Pilih nama acara pada Jadwal '+(i+1)+'.'); if(level==='Desa'&&!x.jenisKegiatan)throw new Error('Pilih jenis kegiatan pada Jadwal '+(i+1)+'.');});
  return {pin,wilayah:amrinUnlockedRegion,tanggal:$('amrinModalSelectedDate').value,jadwal};
}
function getAmrinPin(){const pin=prompt('Masukkan PIN pengelola jadwal '+amrinUnlockedRegion+':');return pin===null?'':pin.trim();}
function schedulePayload(pin){const level=$('amrinModalLevel').value;return {pin,wilayah:amrinUnlockedRegion,tanggal:$('amrinModalSelectedDate').value,tingkatKegiatan:level,jenisKegiatan:level==='Kelompok'?'Pengajian':$('amrinModalKind').value,namaAcara:$('amrinModalEvent').value,waktuMulai:$('amrinModalStart').value,waktuSelesai:$('amrinModalEnd').value,materi:$('amrinModalMateri').value,tempat:$('amrinModalPlace').value,keterangan:$('amrinModalNote').value};}
function saveAmrinSchedule(){
  const pin=getAmrinPin();if(!pin)return;
  const runner=gas.run.withSuccessHandler(r=>{showToast('Jadwal tersimpan',r.message||'Jadwal berhasil disimpan.','success',4200,true);bootstrap.Modal.getOrCreateInstance($('amrinScheduleModal')).hide();$('amrinBatchRows').innerHTML='';toggleAmrinBatchMode(false);fetchAndRenderCalendar();}).withFailureHandler(e=>showToast('Jadwal gagal disimpan',e.message||'Gagal menyimpan jadwal.','danger'));
  if (amrinBatchMode) { try { runner.saveJadwalAmrinBatch(collectAmrinBatchPayload(pin)); } catch(e) { showToast('Jadwal belum lengkap',e.message,'warning'); } return; }
  const p=schedulePayload(pin);if(!p.namaAcara){showToast('Form jadwal belum lengkap','Pilih nama acara terlebih dahulu.','warning');return;}
  const id=$('amrinModalScheduleId').value;
  if(id) runner.updateJadwalAmrin({...p,id}); else runner.saveJadwalAmrin(p);
}
function editAmrinSchedule(id){
  toggleAmrinBatchMode(false);
  const e=amrinEventsData.find(x=>x.id===id);if(!e)return;
  $('amrinModalScheduleId').value=e.id;$('amrinModalSelectedDate').value=e.tanggal;
  $('amrinModalLevel').value=e.tingkatKegiatan;updateAmrinModalEvents();
  if(e.tingkatKegiatan==='Desa'){$('amrinModalKind').value=e.jenisKegiatan;populateAmrinModalNames();}
  $('amrinModalEvent').value=e.namaAcara;$('amrinModalStart').value=e.waktuMulai||'';$('amrinModalEnd').value=e.waktuSelesai||'';$('amrinModalMateri').value=e.materi||'';$('amrinModalNote').value=e.keterangan||'';
  $('amrinModalPlace').value=e.tempat||'';$('amrinFormHeading').innerHTML='<i class="bi bi-pencil-square"></i> Edit Jadwal';$('amrinModalTitle').textContent='Ubah Jadwal '+e.tanggal;
  $('amrinSaveButton').textContent='Simpan Perubahan';$('amrinCancelEdit').style.display='inline-block';refreshAmrinSuggestions();
  $('amrinExistingEvents').scrollIntoView({behavior:'smooth',block:'nearest'});
}
function deleteAmrinSchedule(id){
  if(!confirm('Yakin ingin menghapus jadwal ini?'))return;const pin=getAmrinPin();if(!pin)return;
  gas.run.withSuccessHandler(r=>{showToast('Jadwal dihapus',r.message||'Jadwal berhasil dihapus.','success',4200,true);fetchAndRenderCalendar();bootstrap.Modal.getOrCreateInstance($('amrinScheduleModal')).hide();}).withFailureHandler(e=>showToast('Jadwal gagal dihapus',e.message||'Gagal menghapus jadwal.','danger')).deleteJadwalAmrin({id,wilayah:amrinUnlockedRegion,pin});
}

window.addEventListener('click', () => { if (token() && !expired()) touch(); });
window.addEventListener('keydown', () => { if (token() && !expired()) touch(); });
window.addEventListener('pagehide', () => { /* Sesi disimpan per token; tidak logout otomatis saat tab berpindah/ditutup. */ });

document.addEventListener('DOMContentLoaded', () => {
  updateNotificationBadge();
  updateExportColumns();
  window.addEventListener('storage', e => { if(e.key===NOTIFICATION_KEY) updateNotificationBadge(); });
  if ($('makeupDate')) $('makeupDate').value = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
  if ($('makeupTime')) $('makeupTime').value = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' });
updateDashDateInput();
clock();
setInterval(clock, 1000);
loadEvents();
loadPeople();
renderLock();
checkIzinAccess();

const izinTabBtn = document.querySelector('#mainTabs button[data-bs-target="#tabIzin"]');
if (izinTabBtn) {
izinTabBtn.addEventListener('click', () => {
  izinAccessType = INITIAL_PAGE === 'izin' ? 'link' : 'menu';
  checkIzinAccess();
});
}
window.addEventListener('focus', () => checkIzinAccess());
document.addEventListener('shown.bs.tab', event => { if (event.target && event.target.getAttribute('data-bs-target') === '#tabIzin') checkIzinAccess(); });

sessionTimer = setInterval(() => {
if (token() && expired()) lockStaffSession('Sesi berakhir karena 10 menit tidak aktif.');
if (localStorage.getItem(KEY.ROLE) === 'admin' && token() && !expired()) loadOfficerAccounts();
}, 15000);
if (INITIAL_PAGE === 'izin') {
document.querySelector('#mainTabs button[data-bs-target="#tabIzin"]').click();
}
});
