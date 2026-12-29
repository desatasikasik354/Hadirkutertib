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

// UPDATE: Indikator proses bersama untuk operasi yang menunggu respons server.
function setActionLoading(button, loading, label) {
  if (!button) return;
  if (loading) {
    if (!button.dataset.originalHtml) { button.dataset.originalHtml = button.innerHTML; button.dataset.originalDisabled = String(button.disabled); }
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.innerHTML = '<span class="spinner-border spinner-border-sm me-2" role="status" aria-hidden="true"></span>' + (label || 'Memproses...');
  } else {
    if (button.dataset.originalHtml) button.innerHTML = button.dataset.originalHtml;
    delete button.dataset.originalHtml;
    if (button.dataset.originalDisabled !== undefined) { button.disabled = button.dataset.originalDisabled === 'true'; delete button.dataset.originalDisabled; }
    button.removeAttribute('aria-busy');
  }
}

function showOperationLoading(message) {
  let overlay = document.getElementById('hkOperationLoading');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'hkOperationLoading';
    overlay.className = 'hk-operation-loading';
    overlay.setAttribute('role', 'status');
    overlay.setAttribute('aria-live', 'polite');
    overlay.innerHTML = '<div class="hk-operation-loading-card"><span class="spinner-border text-success" aria-hidden="true"></span><div class="hk-operation-loading-text"></div></div>';
    document.body.appendChild(overlay);
  }
  overlay.querySelector('.hk-operation-loading-text').textContent = message || 'Sedang memproses...';
  overlay.classList.add('is-visible');
  return () => overlay.classList.remove('is-visible');
}

const PAGE_PARAM = new URLSearchParams(window.location.search).get('page'), IS_DEDICATED_PAGE = PAGE_PARAM === 'petugas' || PAGE_PARAM === 'izin', INITIAL_PAGE = PAGE_PARAM === 'izin' ? 'izin' : 'petugas', EXTERNAL_SCANNER_ORIGIN = 'https://desatasikasik354.github.io', EXTERNAL_SCANNER_URL = 'https://desatasikasik354.github.io/scanner-absensi-pengajian/', TIMEOUT = 10 * 60 * 1000;
const KEY = { TOKEN: 'hadirkutertib_staff_token', LAST: 'hadirkutertib_staff_last_active', ROLE: 'hadirkutertib_staff_role', USER: 'hadirkutertib_staff_user', DISPLAY: 'hadirkutertib_staff_display_name', SCOPE: 'hadirkutertib_staff_scope' };
let pendingAttendanceSchedule = null, previousAttendanceRoute = 'beranda', staffAccessModalOpen = false;
let jamaahData = [], tamuData = [], selectedStaff = null, selectedPermission = null, scannerWindowRef = null, events = null, eventContext = null, sessionTimer = null, isProcessingScan = false;
let bulkEligibleIds = new Set(), bulkAttendanceStatuses = {}, bulkEligibilityReasons = {}, selectedBulkIds = new Set(), isSavingBulkAttendance = false;
let bulkEligibilityLoading = false, bulkEligibilityRequestId = 0, eventSelectionRequestId = 0;
let izinUnlockedSession = '';
let izinSubmissionSource = 'mandiri';
let izinScheduleRequestId = 0;
let izinSourceRequestId = 0;
let makeupSelectedIds = new Set(), makeupEventContext = null;
let makeupStatusesById = {}, makeupStatusRequestId = 0;
let exportCurrentHeaders = [];
let exportCurrentTable = null;
let izinAccessType = INITIAL_PAGE === 'izin' ? 'link' : 'menu';
let dashboardGroups = [];
let dashboardGroupsLoaded = false;
let dashboardGroupsLoading = false;
let attendanceGraphChart = null;
let lastGraphReport = null;
let graphPageInitialized = false;

// Variabel Pendukung Jadwal Amrin
let currentCalDate = new Date();
let amrinUnlockedRegion = '';
let amrinEventsData = [];
// UPDATE: tanggal aktif pada panel agenda kalender.
let selectedAmrinDate = '';
// UPDATE: mencegah respons jadwal lama menimpa permintaan terbaru.
let amrinCalendarRequestId = 0;

function $(id) { return document.getElementById(id); }

// Bunyi konfirmasi absensi: scan QR = "tudd", input manual = "ting".
// Audio dibuat langsung di browser sehingga tidak membutuhkan file audio tambahan.
let attendanceAudioContext = null;

function unlockAttendanceAudio() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!attendanceAudioContext) attendanceAudioContext = new AudioCtx();
    if (attendanceAudioContext.state === 'suspended') {
      attendanceAudioContext.resume().catch(error => console.warn('Audio belum aktif:', error));
    }
    return attendanceAudioContext;
  } catch (error) {
    console.warn('Audio browser tidak tersedia:', error);
    return null;
  }
}

// Bunyi diputar setelah server mengonfirmasi absensi berhasil.
async function playAttendanceSound(mode) {
  try {
    const ctx = unlockAttendanceAudio();
    if (!ctx) return;
    if (ctx.state === 'suspended') await ctx.resume();

    const now = ctx.currentTime;
    const playTone = (frequency, start, duration, volume, type = 'sine') => {
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.type = type;
      oscillator.frequency.setValueAtTime(frequency, now + start);
      gain.gain.setValueAtTime(0.0001, now + start);
      gain.gain.exponentialRampToValueAtTime(volume, now + start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + start + duration);
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start(now + start);
      oscillator.stop(now + start + duration + 0.03);
    };

    if (mode === 'scan') {
      // Dua nada pendek dan rendah: "tudd".
      playTone(620, 0, 0.12, 0.18, 'triangle');
      playTone(470, 0.13, 0.17, 0.16, 'triangle');
    } else {
      // Nada tinggi jernih: "ting".
      playTone(1320, 0, 0.38, 0.17, 'sine');
      playTone(1980, 0, 0.29, 0.055, 'sine');
    }
  } catch (error) {
    console.warn('Bunyi konfirmasi absensi tidak dapat diputar:', error);
  }
}

// Browser mengizinkan audio setelah interaksi pertama pengguna.
document.addEventListener('pointerdown', unlockAttendanceAudio, { once: true });
function flashNotification(el) {
  if (!el) return;
  if (!document.getElementById('hkAttendanceFlashStyle')) {
    const style = document.createElement('style');
    style.id = 'hkAttendanceFlashStyle';
    style.textContent = `
      @keyframes hkAttendanceFlash {
        0%, 100% { box-shadow: 0 0 0 0 rgba(25,135,84,0); }
        25%, 75% { box-shadow: 0 0 0 5px rgba(25,135,84,.22); }
        50% { box-shadow: 0 0 0 9px rgba(25,135,84,.10); }
      }
      .notification-flash {
        animation: hkAttendanceFlash .65s ease-in-out 3 !important;
        border-radius: 8px;
      }
      .hk-manual-success-flash {
        outline: 2px solid rgba(25,135,84,.35);
        animation: hkAttendanceFlash .65s ease-in-out 3 !important;
      }
    `;
    document.head.appendChild(style);
  }
  el.classList.remove('notification-flash', 'hk-manual-success-flash');
  void el.offsetWidth;
  el.classList.add('notification-flash');
}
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
// UPDATE: Semua notifikasi aplikasi dipusatkan di dialog tengah dengan backdrop blur.
function showToast(title,message,level='success',duration=4200,record=false) {
  if(appToastTimer)clearTimeout(appToastTimer);
  const overlay=$('hkNoticeOverlay'),dialog=$('hkNoticeDialog');
  const styles={success:'bi-check-circle-fill',danger:'bi-x-circle-fill',warning:'bi-exclamation-triangle-fill',info:'bi-info-circle-fill'};
  const safeLevel=styles[level]?level:'info';
  if(overlay&&dialog){
    dialog.dataset.level=safeLevel;
    $('hkNoticeIcon').innerHTML='<i class="bi '+styles[safeLevel]+'"></i>';
    $('hkNoticeTitle').textContent=title||'Informasi';
    $('hkNoticeBody').textContent=message||'';
    overlay.classList.add('is-open');overlay.setAttribute('aria-hidden','false');
    document.body.classList.add('hk-notice-locked');
    setTimeout(()=>{$('hkNoticeClose')?.focus();},0);
  }
  if(record)addNotification(title,message,level);
}
function hideToast() {
  const overlay=$('hkNoticeOverlay');
  if(overlay){overlay.classList.remove('is-open');overlay.setAttribute('aria-hidden','true');}
  document.body.classList.remove('hk-notice-locked');
  if(appToastTimer)clearTimeout(appToastTimer);appToastTimer=null;
}
function showBanner(title,message,level='warning',record=true) { showToast(title,message,level,0,record); }
function hideBanner() { hideToast(); }
// UPDATE: status-message lama tidak lagi membuat bar inline ganda.
// Pesan kosong hanya membersihkan status; pesan nyata tampil satu kali di dialog pusat.
function msg(id, text, ok) {
  const e = $(id);
  const cleanText = String(text == null ? '' : text).trim();
  if (e) {
    e.textContent = '';
    e.style.display = 'none';
    e.classList.remove('alert-success', 'alert-danger', 'alert-warning', 'alert-info');
  }
  if (!cleanText) return;
  showToast(ok ? 'Berhasil' : 'Terjadi kesalahan', cleanText, ok ? 'success' : 'danger');
}
// UPDATE: alert native diarahkan ke notifikasi terpusat; confirm/prompt tetap native
// karena pemanggil lama membutuhkan hasil sinkron untuk menjaga alur keputusan.
window.alert = function(message) { showToast('Perhatian',String(message||''),'warning'); };
function hide(id) { if($(id))$(id).style.display = 'none'; }
function clock() { const d = new Date(); $('tanggalJamRealtime').textContent = d.toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'full', timeStyle: 'medium' }) + ' WIB'; }
function refreshFieldMarquee(control) {
  if (!control || !control.matches('input:not([type=hidden]):not([type=date]):not([type=time]):not([type=number]), select')) return;
  const parent = control.parentElement; if (!parent) return;
  const old = parent.querySelector(':scope > .hk-field-marquee[data-for="' + control.id + '"]');
  if (old) old.remove();
  control.classList.remove('hk-marquee-source');
  if (document.activeElement === control) return;
  const value = control.tagName === 'SELECT' ? (control.selectedOptions[0]?.textContent || '') : (control.value || control.placeholder || '');
  if (!value || control.clientWidth < 90) return;
  const measure = document.createElement('span');
  measure.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;font:' + getComputedStyle(control).font + ';';
  measure.textContent = value; document.body.appendChild(measure);
  const textWidth = measure.getBoundingClientRect().width; measure.remove();
  if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
  const leftPad = parseFloat(getComputedStyle(control).paddingLeft) || 12;
  const rightPad = (parseFloat(getComputedStyle(control).paddingRight) || 12) + (control.tagName === 'SELECT' ? 26 : 8);
  const available = control.clientWidth - leftPad - rightPad;
  if (textWidth <= available + 2) return;
  if (!control.id) control.id = 'hk-field-' + Math.random().toString(36).slice(2,9);
  const marquee = document.createElement('span'); marquee.className = 'hk-field-marquee'; marquee.dataset.for = control.id;
  marquee.style.left = (control.offsetLeft + leftPad) + 'px'; marquee.style.top = control.offsetTop + 'px';
  marquee.style.width = Math.max(20, available) + 'px'; marquee.style.height = control.offsetHeight + 'px';
  marquee.style.setProperty('--hk-overflow', Math.max(0, textWidth - available) + 'px');
  marquee.style.setProperty('--hk-duration', Math.max(7, textWidth / 22) + 's');
  const text = document.createElement('span'); text.textContent = value; marquee.appendChild(text);
  parent.appendChild(marquee); control.classList.add('hk-marquee-source');
  if (!control.dataset.hkMarqueeFocusBound) {
    control.addEventListener('focus', () => { const active = control.parentElement?.querySelector(':scope > .hk-field-marquee[data-for="' + control.id + '"]'); if (active) active.remove(); control.classList.remove('hk-marquee-source'); });
    control.dataset.hkMarqueeFocusBound = '1';
  }
}
function initOverflowMarquees(root=document) {
  const selector = 'input:not([type=hidden]):not([type=date]):not([type=time]):not([type=number]), select';
  const controls = [];
  if (root && root.matches && root.matches(selector)) controls.push(root);
  if (root && root.querySelectorAll) controls.push(...root.querySelectorAll(selector));
  controls.forEach(control => {
    if (control.dataset.hkMarqueeReady) { refreshFieldMarquee(control); return; }
    control.dataset.hkMarqueeReady = '1';
    control.addEventListener('change', () => refreshFieldMarquee(control));
    control.addEventListener('blur', () => refreshFieldMarquee(control));
    control.addEventListener('input', () => refreshFieldMarquee(control));
    refreshFieldMarquee(control);
  });
}

function token() { return sessionStorage.getItem(KEY.TOKEN) || localStorage.getItem(KEY.TOKEN) || ''; }
function expired() { const t = token(), last = +(sessionStorage.getItem(KEY.LAST) || localStorage.getItem(KEY.LAST) || 0); return !t || !last || Date.now() - last > TIMEOUT; }
function touch() { if (!token()) return; const n = String(Date.now()); sessionStorage.setItem(KEY.LAST, n); localStorage.setItem(KEY.LAST, n); }

function isCurrentEventPiket() {
return !!(eventContext && String(eventContext.jenisKegiatan || '').trim().toLowerCase() === 'piket');
}

function syncPinPromptUI() {
 const titleEl=$('pinLockTitle'), labelEl=$('pinInputLabel'), inputEl=$('staffPinInput'), btnEl=$('btnUnlockPin'), hintEl=$('pinRoleHint');
 if(titleEl) titleEl.innerHTML='<i class="bi bi-shield-lock-fill"></i> Akses Petugas';
 if(labelEl) labelEl.textContent='Password';
 if(inputEl) inputEl.placeholder='Masukkan password';
 if(btnEl) btnEl.textContent='MASUK KE ABSENSI';
 if(hintEl) hintEl.textContent='Masukkan username dan password untuk membuka menu absensi.';
}
function openStaffAccess(pendingSchedule=null) {
 pendingAttendanceSchedule = pendingSchedule || null;
 const modal=$('staffAccessModal'); if(!modal)return;
 staffAccessModalOpen=true; modal.classList.add('show'); modal.setAttribute('aria-hidden','false'); document.body.classList.add('hk-access-open');
 $('staffUsernameInput').value=''; $('staffPinInput').value=''; msg('pinMessage','',true);
 setTimeout(()=> $('staffUsernameInput')?.focus(),80);
}
function cancelStaffAccess() {
 const modal=$('staffAccessModal'); if(modal){modal.classList.remove('show');modal.setAttribute('aria-hidden','true');}
 document.body.classList.remove('hk-access-open'); staffAccessModalOpen=false; pendingAttendanceSchedule=null;
}
function openAttendanceMenu() {
 if(expired()){openStaffAccess();return false;}
 const btn=document.querySelector('#mainTabs button[data-bs-target="#tabPetugas"]');
 if(btn&&window.bootstrap) bootstrap.Tab.getOrCreateInstance(btn).show();
 return true;
}

function guardMenuAccess(event, role) {
  const locked = expired();
  const isAdmin = !locked && localStorage.getItem(KEY.ROLE) === 'admin';
  if (role === 'admin' && !isAdmin) {
    if (event) { event.preventDefault(); event.stopPropagation(); }
    const panel = $('headerLoginCard');
    if (locked && panel) panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
    else showToast('Akses terbatas', 'Menu ini hanya dapat dibuka oleh Administrator.', 'warning');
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
if (loginCard) loginCard.classList.add('hidden');
if (sessionCard) sessionCard.hidden = locked;
const welcomeName = $('headerWelcomeName');
if (welcomeName) welcomeName.textContent = displayName;
const attendanceLock = $('lockAttendanceMenu');
const adminLock = $('lockAdminMenu');
const settingsLock = $('lockSettingsMenu');
const izinMenuLock = $('lockIzinMenu'); // UPDATE: sinkronkan ikon Izin/Sakit dengan sesi login petugas.
if (izinMenuLock && !locked && izinSubmissionSource === 'petugas') izinMenuLock.classList.add('hidden');
if (attendanceLock) attendanceLock.classList.toggle('hidden', !locked);
if (adminLock) adminLock.classList.toggle('hidden', isAdmin);
if (settingsLock) settingsLock.classList.toggle('hidden', isAdmin || !locked || !!document.querySelector('#tabSettingsManagement.show.active'));

$('staffWorkspaceCard').classList.toggle('hidden', locked);
const eventCard=$('eventCard'); if(eventCard) eventCard.classList.toggle('hidden',locked);
const makeupContent = $('makeupSessionContent');
const makeupLocked = $('makeupSessionLocked');
if (makeupContent) makeupContent.classList.toggle('hidden', locked);
if (makeupLocked) makeupLocked.classList.toggle('hidden', !locked);
const makeupEventLabel = $('makeupActiveEventLabel');
if (makeupEventLabel) makeupEventLabel.textContent = makeupEventContext ? (makeupEventContext.namaAcara + ' — ' + makeupEventContext.tingkatKegiatan + (makeupEventContext.jenisKegiatan ? ' / ' + makeupEventContext.jenisKegiatan : '')) : 'Belum dipilih';

const adminTab = $('navAdminManagement');
const settingsTab = $('navSettingsManagement');
const adminCard = $('adminAccountsCard');
if (adminTab) adminTab.classList.remove('hidden');
if (settingsTab) settingsTab.classList.remove('hidden');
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
const b = $('btnUnlockPin'), p = $('staffPinInput').value.trim(), piket = false;
const username = piket ? '' : String($('staffUsernameInput').value || '').trim();
if (!p || !username) { msg('pinMessage', 'Username dan password wajib diisi.', false); return; }
const rpcName = piket ? 'verifyPiketPin' : 'verifyStaffCredentials';
b.disabled = true;
const done = r => {
 b.disabled = false; $('staffPinInput').value = '';
 const scheduleToApply = pendingAttendanceSchedule;
 sessionStorage.setItem(KEY.TOKEN, r.token); localStorage.setItem(KEY.TOKEN, r.token);
 sessionStorage.setItem(KEY.LAST, String(Date.now())); localStorage.setItem(KEY.LAST, String(Date.now()));
 sessionStorage.setItem(KEY.ROLE, r.role || 'petugas'); localStorage.setItem(KEY.ROLE, r.role || 'petugas');
 sessionStorage.setItem(KEY.USER, r.username || 'piket'); localStorage.setItem(KEY.USER, r.username || 'piket');
 const accountDisplayName = r.displayName || (piket ? 'Petugas Piket' : (r.role === 'admin' ? 'Administrator' : (r.username || 'Petugas')));
 sessionStorage.setItem(KEY.DISPLAY, accountDisplayName); localStorage.setItem(KEY.DISPLAY, accountDisplayName);
 sessionStorage.setItem(KEY.SCOPE, r.scope || 'ALL'); localStorage.setItem(KEY.SCOPE, r.scope || 'ALL');
 touch(); cancelStaffAccess(); renderLock(); refreshSdcNavIndicator();
 // Setelah login berhasil, muat ulang master Jamaah dengan token sesi yang baru.
 // loadPeople() saat startup dapat berjalan sebelum login dan ditolak oleh endpoint
 // yang sekarang dilindungi autentikasi; tanpa pemanggilan ulang, filter kelompok kosong.
 loadPeople();
 loadDashboardGroups();
 if(scheduleToApply) applyAttendanceSchedule(scheduleToApply);
 const attendanceBtn=document.querySelector('#mainTabs button[data-bs-target="#tabPetugas"]'); if(attendanceBtn&&window.bootstrap) bootstrap.Tab.getOrCreateInstance(attendanceBtn).show();
 $('activeEventBadge').textContent = (eventContext?.namaAcara || 'Pilih acara') + ' — ' + (r.displayName || r.username || 'petugas');
 msg('staffMessage', 'Akses Absensi Terbuka sebagai ' + (r.role === 'admin' ? 'Administrator' : ((r.displayName || r.username) + ' (' + r.scope + ')')) + '. Sesi berakhir setelah 10 menit tidak aktif.', true);
 refreshBulkAttendanceData();
 if (r.role === 'admin') loadOfficerAccounts();
};
const fail = e => { b.disabled = false; msg('pinMessage', e.message, false); };
if (piket) gas.run.withSuccessHandler(done).withFailureHandler(fail)[rpcName](p);
else gas.run.withSuccessHandler(done).withFailureHandler(fail)[rpcName](username, p);
}

// ==================== SETTING & MASTER JAMAAH ====================
let settingJamaahCache = [], settingArchiveCache = [], settingGuardianCache = [];
let muslimunSettingData = null, muslimunSettingRows = [];
let eligibilityCriteriaCache = [], eligibilityDefaultCriteria = [];

function settingAdminReady() { return !!(token() && !expired() && localStorage.getItem(KEY.ROLE)==='admin'); }
document.addEventListener('shown.bs.tab', ev => { if (ev.target?.getAttribute('data-bs-target') === '#tabSettingsManagement') { const lock=$('lockSettingsMenu'); if(lock) lock.classList.add('hidden'); } });
function loadSettingManagement() {
 if (!settingAdminReady()) { showToast('Akses terbatas','Menu Setting hanya dapat dibuka oleh Administrator.','warning'); return; }
 gas.run.withSuccessHandler(data=>{
  settingJamaahCache=data.active||[]; settingArchiveCache=data.archived||[];
  const warningBox=$('settingDataIntegrityWarnings'); if(warningBox){warningBox.replaceChildren();(data.integrityWarnings||[]).forEach(t=>{const a=document.createElement('div');a.className='alert alert-warning small py-2 mb-2';a.textContent=t;warningBox.append(a);});}
  renderSettingJamaahList(); renderSettingArchiveList(); populateSettingGuardianSelects();
 }).withFailureHandler(e=>msg('settingJamaahMessage',e.message,false)).getSettingJamaahData({token:token()});
 gas.run.withSuccessHandler(data=>{muslimunSettingData=data||{};const sel=$('settingMuslimunSchedule');if(sel){sel.replaceChildren(new Option('Pilih Jadwal Amrin Jami',''));const today=getTodayJakartaDate();const schedules=(data.schedules||[]).slice().sort((a,b)=>{const da=String(a.tanggal||'').slice(0,10),db=String(b.tanggal||'').slice(0,10);const rank=d=>d===today?0:(d>today?1:2);const ra=rank(da),rb=rank(db);if(ra!==rb)return ra-rb;if(ra===1)return da.localeCompare(db);return db.localeCompare(da);});schedules.forEach(x=>sel.add(new Option(x.tanggal+' — '+x.tingkatKegiatan+' — '+x.namaAcara+' — '+x.kelompok,x.id)));}}).withFailureHandler(e=>msg('settingMuslimunMessage',e.message,false)).getMuslimunAssignmentData({token:token()});
 gas.run.withSuccessHandler(items=>{settingGuardianCache=items||[];renderSettingGuardianList();}).withFailureHandler(e=>msg('settingGuardianMessage',e.message,false)).getGuardianRelations({token:token()});
 gas.run.withSuccessHandler(data=>{eligibilityCriteriaCache=data.criteria||[];eligibilityDefaultCriteria=data.defaults||[];renderEligibilityCriteria();}).withFailureHandler(e=>msg('settingEligibilityMessage',e.message,false)).getEligibilityCriteria({token:token()});
 loadEligibilityOverview();
 loadAdminEventRules(); // UPDATE: muat aturan kegiatan yang dapat dikelola Admin.
}

// UPDATE: editor aturan kelayakan kegiatan. Data disimpan sebagai satu konfigurasi tervalidasi.
let adminEventRulesCache = null;
function loadAdminEventRules(){
 if(!settingAdminReady())return;
 const list=$('adminEventRulesList');if(list)list.textContent='Memuat aturan kegiatan...';
 gas.run.withSuccessHandler(data=>{adminEventRulesCache=JSON.parse(JSON.stringify(data.rules||{}));renderAdminEventRules();renderAdminEventRulesHistory(data.history||[]);})
 .withFailureHandler(e=>{if(list)list.textContent=e.message||'Gagal memuat aturan.';msg('adminEventRulesMessage',e.message,false);})
 .getAdminEventRules({token:token()});
}
function renderAdminEventRules(){
 const root=$('adminEventRulesList');if(!root||!adminEventRulesCache)return;root.replaceChildren();
 const groups=[{title:'Kegiatan Tingkat Kelompok',key:'kelompok',kind:''},...Object.keys(adminEventRulesCache.desa||{}).map(kind=>({title:kind+' Tingkat Desa',key:'desa',kind}))];
 const levels=['Caberawit','APR/AR','Usman','Dewasa'];
 groups.forEach(group=>{
  const entries=group.key==='kelompok'?adminEventRulesCache.kelompok:(adminEventRulesCache.desa[group.kind]||{});
  const card=document.createElement('div');card.className='app-card mb-3';const title=document.createElement('h6');title.className='fw-bold mb-3';title.textContent=group.title;card.append(title);
  Object.keys(entries||{}).forEach(name=>{
   const rule=entries[name],box=document.createElement('div');box.className='border rounded-3 p-3 mb-3';
   const head=document.createElement('div');head.className='d-flex justify-content-between align-items-center gap-2 mb-2';const nm=document.createElement('strong');nm.textContent=name;const active=document.createElement('div');active.className='form-check form-switch';const toggle=document.createElement('input');toggle.type='checkbox';toggle.className='form-check-input';toggle.checked=rule.active!==false;toggle.id='eventRuleActive_'+group.key+'_'+group.kind+'_'+name;toggle.addEventListener('change',()=>rule.active=toggle.checked);const lab=document.createElement('label');lab.className='form-check-label small';lab.htmlFor=toggle.id;lab.textContent='Aktif';active.append(toggle,lab);head.append(nm,active);box.append(head);
   const lwrap=document.createElement('div');lwrap.className='mb-2';const ll=document.createElement('label');ll.className='form-label small fw-semibold';ll.textContent='Jenjang yang memenuhi syarat';lwrap.append(ll);const checks=document.createElement('div');checks.className='d-flex flex-wrap gap-3';levels.forEach(level=>{const id='lvl_'+group.key+'_'+group.kind+'_'+name+'_'+level;const w=document.createElement('div');w.className='form-check';const cb=document.createElement('input');cb.type='checkbox';cb.className='form-check-input';cb.id=id;cb.checked=(rule.jenjang||[]).includes(level);cb.addEventListener('change',()=>{rule.jenjang=levels.filter(x=>{const el=checks.querySelector('[data-level="'+x+'"]');return el&&el.checked;});});cb.dataset.level=level;const label=document.createElement('label');label.className='form-check-label small';label.htmlFor=id;label.textContent=level;w.append(cb,label);checks.append(w);});lwrap.append(checks);box.append(lwrap);
   const row=document.createElement('div');row.className='row g-2';const genderCol=document.createElement('div');genderCol.className='col-md-4';const gl=document.createElement('label');gl.className='form-label small fw-semibold';gl.textContent='Jenis kelamin';const gs=document.createElement('select');gs.className='form-select form-select-sm';[['','Semua'],['L','Laki-laki'],['P','Perempuan']].forEach(([v,t])=>gs.add(new Option(t,v)));gs.value=rule.gender||'';gs.addEventListener('change',()=>rule.gender=gs.value);genderCol.append(gl,gs);
   const roleCol=document.createElement('div');roleCol.className='col-md-8';const rl=document.createElement('label');rl.className='form-label small fw-semibold';rl.textContent='Dapukan yang diizinkan (pisahkan dengan koma; kosong berarti semua dapukan)';const rt=document.createElement('textarea');rt.className='form-control form-control-sm';rt.rows=2;rt.value=(rule.dapukanAny||[]).join(', ');rt.placeholder='Contoh: 995, Wakil 995, Mubaligh Desa';rt.addEventListener('change',()=>rule.dapukanAny=rt.value.split(/[,;\n]+/).map(x=>x.trim()).filter(Boolean));roleCol.append(rl,rt);row.append(genderCol,roleCol);box.append(row);card.append(box);
  });root.append(card);
 });
}
function renderAdminEventRulesHistory(history){const el=$('adminEventRulesHistory');if(!el)return;el.replaceChildren();if(!history.length){el.textContent='Belum ada perubahan yang disimpan melalui modul ini.';return;}history.forEach(item=>{const row=document.createElement('div');row.className='border-bottom py-2';const strong=document.createElement('strong');strong.textContent='Versi '+item.version+' — '+(item.note||'Pembaruan aturan');const meta=document.createElement('div');meta.className='text-muted';meta.textContent=(item.changedAt?new Date(item.changedAt).toLocaleString('id-ID'):'Waktu tidak tersedia')+' · '+(item.changedBy||'Administrator');row.append(strong,meta);el.append(row);});}
function addAdminEventRule(){
 if(!settingAdminReady()||!adminEventRulesCache)return;
 const level=prompt('Tingkat kegiatan baru: ketik Kelompok atau Desa','Kelompok');if(!level)return;
 if(!['Kelompok','Desa'].includes(level.trim())){alert('Tingkat harus Kelompok atau Desa.');return;}
 let kind='';if(level.trim()==='Desa'){kind=prompt('Kategori kegiatan Desa (contoh: Pengajian atau Forum Musyawaroh)','Pengajian');if(!kind)return;kind=kind.trim();if(kind==='Piket'){alert('Kategori Piket dikelola oleh konfigurasi sistem.');return;}adminEventRulesCache.desa[kind]=adminEventRulesCache.desa[kind]||{};}
 const name=(prompt('Nama kegiatan baru:')||'').trim();if(!name)return;
 const target=level.trim()==='Kelompok'?adminEventRulesCache.kelompok:adminEventRulesCache.desa[kind];
 if(target[name]){alert('Nama kegiatan sudah tersedia.');return;}
 target[name]={jenjang:['Caberawit','APR/AR','Usman','Dewasa'],gender:'',dapukanAny:[],active:true};renderAdminEventRules();
}
function saveAdminEventRules(){
 if(!settingAdminReady()||!adminEventRulesCache)return;
 // Sinkronkan nilai checkbox jenjang terakhir sebelum dikirim.
 const root=$('adminEventRulesList');root.querySelectorAll('.form-check-input[data-level]').forEach(cb=>{const parts=cb.id.split('_');const level=cb.dataset.level;const group=parts[1],kind=parts[2];const name=parts.slice(3,-1).join('_');const target=group==='kelompok'?adminEventRulesCache.kelompok[name]:adminEventRulesCache.desa[kind][name];if(target){target.jenjang=target.jenjang||[];if(cb.checked&&!target.jenjang.includes(level))target.jenjang.push(level);if(!cb.checked)target.jenjang=target.jenjang.filter(x=>x!==level);}});
 root.querySelectorAll('textarea').forEach((ta,i)=>{const names=[];Object.keys(adminEventRulesCache.kelompok).forEach(n=>names.push(['kelompok','',n,adminEventRulesCache.kelompok[n]]));Object.keys(adminEventRulesCache.desa).forEach(k=>Object.keys(adminEventRulesCache.desa[k]||{}).forEach(n=>names.push(['desa',k,n,adminEventRulesCache.desa[k][n]])));if(names[i])names[i][3].dapukanAny=ta.value.split(/[,;\n]+/).map(x=>x.trim()).filter(Boolean);});
 if(!confirm('Simpan seluruh perubahan aturan kelayakan? Pastikan jenjang, gender, dan dapukan sudah diperiksa.'))return;
 const btn=root.closest('.tab-pane')?.querySelector('.btn-main');if(btn){btn.disabled=true;btn.textContent='MENYIMPAN...';}
 gas.run.withSuccessHandler(r=>{if(btn){btn.disabled=false;btn.textContent='SIMPAN SEMUA ATURAN';}msg('adminEventRulesMessage',r.message,true);loadAdminEventRules();loadEvents();})
 .withFailureHandler(e=>{if(btn){btn.disabled=false;btn.textContent='SIMPAN SEMUA ATURAN';}msg('adminEventRulesMessage',e.message,false);})
 .saveAdminEventRules({token:token(),rules:adminEventRulesCache,note:$('adminEventRulesNote')?.value||''});
}

function renderEligibilityCriteria(){
 const el=$('settingEligibilityCriteriaList');if(!el)return;el.replaceChildren();
 eligibilityCriteriaCache.forEach((name,index)=>{const row=document.createElement('div');row.className='d-flex align-items-center gap-2 border-bottom py-2';const input=document.createElement('input');input.className='form-control form-control-sm';input.maxLength=80;input.value=name;input.disabled=eligibilityDefaultCriteria.includes(name);input.addEventListener('change',()=>{const value=input.value.trim();if(!value||eligibilityCriteriaCache.some((x,i)=>i!==index&&x.toLowerCase()===value.toLowerCase())){input.value=name;showToast('Kriteria tidak valid','Nama kriteria kosong atau sudah digunakan.','warning');return;}eligibilityCriteriaCache[index]=value;});const note=document.createElement('span');note.className='small text-muted text-nowrap';note.textContent=AUTO_DAPUKAN_CRITERIA_UI_.some(x=>x.toLowerCase()===name.toLowerCase())?'Otomatis dari dapukan':(eligibilityDefaultCriteria.includes(name)?'Manual bawaan':'Manual tambahan');const del=document.createElement('button');del.type='button';del.className='btn btn-sm btn-outline-danger';del.textContent='Hapus';del.disabled=eligibilityDefaultCriteria.includes(name);del.onclick=()=>{eligibilityCriteriaCache.splice(index,1);renderEligibilityCriteria();};row.append(input,note,del);el.append(row);});
}
function addEligibilityCriterion(){const name=(prompt('Nama kriteria manual baru (tanpa dapukan):')||'').trim();if(!name)return;if(name.length>80||eligibilityCriteriaCache.some(x=>x.toLowerCase()===name.toLowerCase())){showToast('Kriteria tidak valid','Nama terlalu panjang atau sudah ada.','warning');return;}if(AUTO_DAPUKAN_CRITERIA_UI_.some(x=>x.toLowerCase()===name.toLowerCase())){showToast('Kriteria otomatis','Kriteria berdapukan diambil otomatis dari Data Jamaah Tetap.','warning');return;}eligibilityCriteriaCache.push(name);renderEligibilityCriteria();}
function saveEligibilityCriteria(){if(!settingAdminReady())return;gas.run.withSuccessHandler(r=>{eligibilityCriteriaCache=r.criteria||eligibilityCriteriaCache;renderEligibilityCriteria();msg('settingEligibilityMessage',r.message,true);}).withFailureHandler(e=>msg('settingEligibilityMessage',e.message,false)).saveEligibilityCriteria({token:token(),criteria:eligibilityCriteriaCache});}

// UPDATE: muat snapshot otomatis dan daftar kriteria manual secara terpisah.
function loadMuslimunAssignment(){
 const scheduleId=$('settingMuslimunSchedule')?.value;if(!scheduleId)return;
 gas.run.withSuccessHandler(data=>{
  muslimunSettingData=data||{};
  muslimunSettingRows=(data.assignments||[]).map(x=>({criteria:x.criteria,id:x.id,nama:x.nama}));
  const dl=$('settingMuslimunNameOptions');if(dl){dl.replaceChildren();(data.people||[]).forEach(x=>dl.append(new Option(x.nama+' — '+x.id)));}
  const notices=[];
  if(data.copiedFromPrevious)notices.push('Kriteria manual dari jadwal sebelumnya dimuat sebagai saran. Periksa kembali sebelum menyimpan.');
  if(data.legacySnapshot)notices.push('Jadwal ini memiliki penetapan versi lama. Daftar tersimpan dipertahankan sebagai snapshot sampai Admin menyimpan penyesuaian baru.');
  $('settingMuslimunCopyNotice').textContent=notices.join(' ');
  renderMuslimunAssignmentRows();
 }).withFailureHandler(e=>msg('settingMuslimunMessage',e.message,false)).getMuslimunAssignmentData({token:token(),jadwalId:scheduleId});
}
// UPDATE: tampilkan peserta otomatis read-only dan peserta tanpa dapukan dalam editor manual.
function renderMuslimunAssignmentRows(){
 const el=$('settingMuslimunAssignments');if(!el)return;el.replaceChildren();
 if(!muslimunSettingData){el.textContent='Pilih jadwal untuk mulai mengatur peserta.';return;}
 const auto=muslimunSettingData.autoAssignments||[];
 const uniqueAuto=new Map(auto.map(x=>[x.id,x]));
 const autoCard=document.createElement('div');autoCard.className='border rounded-3 p-3 mb-3';
 const autoHead=document.createElement('div');autoHead.className='d-flex justify-content-between align-items-center flex-wrap gap-2 mb-2';
 const autoTitle=document.createElement('strong');autoTitle.textContent=muslimunSettingData.legacySnapshot?'A. Peserta dari penetapan lama (snapshot)':'A. Peserta otomatis dari aturan kelayakan dan dapukan';
 const autoCount=document.createElement('span');autoCount.className='badge bg-success';autoCount.textContent=uniqueAuto.size+' jamaah';autoHead.append(autoTitle,autoCount);autoCard.append(autoHead);
 const autoHelp=document.createElement('p');autoHelp.className='small text-muted mb-2';autoHelp.textContent=muslimunSettingData.legacySnapshot?'Daftar lama ditampilkan apa adanya untuk menjaga riwayat. Jadwal baru akan memakai hasil otomatis dari aturan kegiatan.':'Daftar ini dibuat dari jenjang, gender, wilayah, dan dapukan sesuai aturan kegiatan. Tidak perlu memasukkan nama yang sama secara manual.';autoCard.append(autoHelp);
 if(!uniqueAuto.size){const empty=document.createElement('div');empty.className='small text-muted';empty.textContent='Belum ada jamaah yang memenuhi aturan otomatis pada jadwal ini.';autoCard.append(empty);}
 else{
  const list=document.createElement('div');list.className='table-responsive';const table=document.createElement('table');table.className='table table-sm align-middle mb-0';
  const thead=document.createElement('thead');thead.innerHTML='<tr><th>Nama Jamaah</th><th>Kelompok</th><th>Dapukan</th></tr>';table.append(thead);
  const tbody=document.createElement('tbody');
  Array.from(uniqueAuto.values()).sort((a,b)=>(a.nama||'').localeCompare(b.nama||'')).forEach(person=>{const tr=document.createElement('tr');[person.nama,person.kelompok||muslimunSettingData.group||'-',person.dapukan||'Tanpa dapukan'].forEach(value=>{const td=document.createElement('td');td.textContent=value;tr.append(td);});tbody.append(tr);});
  table.append(tbody);list.append(table);autoCard.append(list);
 }
 el.append(autoCard);
 const manualCard=document.createElement('div');manualCard.className='border rounded-3 p-3';
 const manualTitle=document.createElement('strong');manualTitle.textContent='B. Peserta manual dari Master Kriteria';manualCard.append(manualTitle);
 const manualHelp=document.createElement('p');manualHelp.className='small text-muted mt-1';manualHelp.textContent='Gunakan bagian ini hanya untuk kriteria yang tidak berasal dari dapukan, seperti Pakar Pendidik, BK Kelompok, BK Desa, atau Perwakilan Orang Tua.';manualCard.append(manualHelp);
 const criteriaList=muslimunSettingData.manualCriteria||muslimunSettingData.criteria||[];
 if(!criteriaList.length){const empty=document.createElement('div');empty.className='small text-muted';empty.textContent='Belum ada kriteria manual. Tambahkan melalui Master Kriteria Peserta.';manualCard.append(empty);}
 criteriaList.forEach(criteria=>{
  const wrap=document.createElement('div');wrap.className='border rounded p-2 mb-2';
  const head=document.createElement('div');head.className='d-flex justify-content-between align-items-center mb-2';
  const label=document.createElement('strong');label.className='small';label.textContent=criteria;head.append(label);
  const rows=muslimunSettingRows.filter(x=>x.criteria===criteria);
  const add=document.createElement('button');add.type='button';add.className='btn btn-sm btn-outline-secondary';add.textContent='+ Nama';add.onclick=()=>{muslimunSettingRows.push({criteria,id:'',nama:''});renderMuslimunAssignmentRows();};head.append(add);wrap.append(head);
  rows.forEach(entry=>{
   const row=document.createElement('div');row.className='d-flex gap-2 mb-2';
   const input=document.createElement('input');input.className='form-control form-control-sm';input.setAttribute('list','settingMuslimunNameOptions');input.placeholder='Ketik nama Jamaah...';input.value=entry.nama?entry.nama+' — '+entry.id:'';
   input.addEventListener('change',()=>{const match=(muslimunSettingData.people||[]).find(x=>(x.nama+' — '+x.id)===input.value);entry.id=match?match.id:'';entry.nama=match?match.nama:'';});
   input.addEventListener('input',()=>{const match=(muslimunSettingData.people||[]).find(x=>(x.nama+' — '+x.id)===input.value);entry.id=match?match.id:'';entry.nama=match?match.nama:'';});
   const remove=document.createElement('button');remove.type='button';remove.className='btn btn-sm btn-outline-danger';remove.textContent='Hapus';remove.onclick=()=>{muslimunSettingRows=muslimunSettingRows.filter(x=>x!==entry);renderMuslimunAssignmentRows();};
   row.append(input,remove);wrap.append(row);
  });
  manualCard.append(wrap);
 });
 if(criteriaList.includes('Perwakilan Orang Tua')){
  const parentNote=document.createElement('div');parentNote.className='alert alert-info small mb-0';parentNote.textContent='MUSLIMUN: hanya satu orang tua/wali ditetapkan untuk memenuhi kewajiban seluruh orang tua. Jika orang tua lain hadir, Petugas tetap boleh mencatat semuanya; kehadiran nyata tetap tercatat.';manualCard.append(parentNote);
 }
 el.append(manualCard);
}

// UPDATE: kriteria tambahan hanya boleh berupa kriteria manual, bukan dapukan.
function addMuslimunCriterion(){
 const name=(prompt('Nama kriteria manual baru (tanpa dapukan):')||'').trim();if(!name)return;
 if(name.length>80){alert('Maksimal 80 karakter.');return;}
 if(AUTO_DAPUKAN_CRITERIA_UI_.some(x=>x.toLowerCase()===name.toLowerCase())){alert('Kriteria berdapukan dikelola otomatis dari Data Jamaah Tetap.');return;}
 if(!muslimunSettingData)muslimunSettingData={manualCriteria:[],people:[],autoAssignments:[]};
 if(!eligibilityCriteriaCache.some(x=>x.toLowerCase()===name.toLowerCase()))eligibilityCriteriaCache.push(name);
 if(!muslimunSettingData.manualCriteria.includes(name))muslimunSettingData.manualCriteria.push(name);
 renderMuslimunAssignmentRows();
}
// UPDATE: daftar dapukan yang ditangani otomatis di frontend.
const AUTO_DAPUKAN_CRITERIA_UI_=['993','Wakil 993','994','Wakil 994','995','Wakil 995','Penerobos Desa','Mubaligh Desa','Agnia Desa','KU Desa','Penulis KU Desa','Penerobos Kelompok','Mubaligh Kelompok','Mubalighot Kelompok','Agnia Kelompok','KU Kelompok','Penulis KU Kelompok','KMM Desa','Wakil KMM Desa','KMM Kelompok'];
function saveMuslimunAssignment(){
 if(!settingAdminReady())return;const jadwalId=$('settingMuslimunSchedule')?.value;if(!jadwalId){msg('settingMuslimunMessage','Pilih jadwal kegiatan terlebih dahulu.',false);return;}
 const assignments=muslimunSettingRows.filter(x=>x.id).map(x=>({criteria:x.criteria,id:x.id}));
 gas.run.withSuccessHandler(()=>{gas.run.withSuccessHandler(r=>{msg('settingMuslimunMessage',r.message,true);loadMuslimunAssignment();}).withFailureHandler(e=>msg('settingMuslimunMessage',e.message,false)).saveMuslimunAssignments({token:token(),jadwalId,assignments,criteria:muslimunSettingData?.criteria||[]});}).withFailureHandler(e=>msg('settingMuslimunMessage',e.message,false)).saveEligibilityCriteria({token:token(),criteria:eligibilityCriteriaCache});
}

let eligibilityOverviewData={rows:[],schedules:[],total:0};
function loadEligibilityOverview(){
 const body=$('eligibilityOverviewRows'); if(body) body.innerHTML='<tr><td colspan="5" class="text-muted">Memuat rekap kelayakan...</td></tr>';
 gas.run.withSuccessHandler(data=>{eligibilityOverviewData=data||{rows:[],schedules:[],total:0};renderEligibilityOverview();})
 .withFailureHandler(e=>{if(body){body.replaceChildren();const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=5;td.className='text-danger';td.textContent=e.message||'Gagal memuat rekap';tr.append(td);body.append(tr);}})
 .getEligibilityOverview({token:token()});
}
function renderEligibilityOverview(){
 const body=$('eligibilityOverviewRows'); if(!body)return; body.replaceChildren();
 const q=String($('eligibilityOverviewSearch')?.value||'').trim().toLowerCase();
 const level=String($('eligibilityOverviewLevel')?.value||''); const status=String($('eligibilityOverviewStatus')?.value||'');
 const rows=(eligibilityOverviewData.rows||[]).filter(x=>(!level||x.tingkat===level)&&(!status||x.statusJamaah===status)&&(!q||[x.tanggal,x.namaAcara,x.jenisKegiatan,x.kelompok,x.kriteria,x.nama,x.id].join(' ').toLowerCase().includes(q)));
 const summary=$('eligibilityOverviewSummary'); if(summary)summary.textContent=rows.length+' baris penetapan ditampilkan ('+new Set(rows.map(x=>x.jadwalId+'|'+x.id)).size+' jamaah unik) dari '+(eligibilityOverviewData.total||0)+' baris tersimpan pada '+(eligibilityOverviewData.schedules||[]).length+' jadwal.';
 if(!rows.length){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=5;td.className='text-muted text-center py-3';td.textContent='Belum ada penetapan yang sesuai filter.';tr.append(td);body.append(tr);return;}
 rows.sort((a,b)=>(b.tanggal||'').localeCompare(a.tanggal||'')||a.namaAcara.localeCompare(b.namaAcara));
 rows.forEach(x=>{const tr=document.createElement('tr');[`${x.tanggal||'-'} · ${x.namaAcara||x.jenisKegiatan||'Acara'}`,`${x.tingkat||'-'}${x.kelompok?' · '+x.kelompok:''}`,x.kriteria,`${x.nama} (${x.id})`,x.statusJamaah].forEach((v,i)=>{const td=document.createElement('td');td.textContent=v; if(i===4)td.className=x.statusJamaah==='Aktif'?'text-success small':'text-warning small';tr.append(td);});body.append(tr);});
}

function resetSettingJamaahForm(){['settingJamaahId','settingJamaahName','settingJamaahGroup','settingJamaahRole','settingJamaahDob','settingJamaahWa'].forEach(id=>$(id).value='');$('settingJamaahLevel').value='';$('settingJamaahGender').value='';$('settingJamaahOrphan').checked=false;previewSettingAutomaticGuardian();}
function previewSettingAutomaticGuardian(){const out=$('settingJamaahAutomaticGuardian');if(!out)return;const orphan=$('settingJamaahOrphan').checked,group=$('settingJamaahGroup').value.trim();if(!orphan){out.textContent='';return;}const wali=settingJamaahCache.find(x=>x.id!==$('settingJamaahId').value && String(x.kelompok||'').trim().toLowerCase()===group.toLowerCase() && String(x.dapukan||'').split(/[;,|\n\r]+/).some(v=>v.trim()==='995'));out.textContent=wali?'Wali otomatis: '+wali.nama+' ('+wali.id+')':'Wali dapukkan 995 belum ditemukan pada kelompok ini. Pastikan data penanggung jawab kelompok sudah terdaftar.';out.className='small mt-1 '+(wali?'text-success':'text-danger');}
function saveSettingJamaah(){
 if(!settingAdminReady())return;
 const p={token:token(),id:$('settingJamaahId').value.trim(),nama:$('settingJamaahName').value.trim(),kelompok:$('settingJamaahGroup').value.trim(),jenjang:$('settingJamaahLevel').value,dapukan:$('settingJamaahRole').value.trim(),jenisKelamin:$('settingJamaahGender').value,tanggalLahir:$('settingJamaahDob').value,whatsapp:$('settingJamaahWa').value.trim(),statusYatimPiatu:$('settingJamaahOrphan').checked};
 gas.run.withSuccessHandler(r=>{msg('settingJamaahMessage',r.message,true);resetSettingJamaahForm();loadSettingManagement();}).withFailureHandler(e=>msg('settingJamaahMessage',e.message,false)).saveSettingJamaah(p);
}
function renderSettingJamaahList(){
 const el=$('settingJamaahList');if(!el)return;const q=String($('settingJamaahSearch')?.value||'').toLowerCase();const gender=$('settingJamaahGenderFilter')?.value||'';const rows=settingJamaahCache.filter(x=>hkGenderMatches(x,gender)&&(x.id+' '+x.nama+' '+x.kelompok).toLowerCase().includes(q));el.replaceChildren();
 if(!rows.length){el.textContent='Tidak ada data Jamaah yang cocok.';return;}
 rows.forEach(x=>{const row=document.createElement('div');row.className='d-flex flex-wrap justify-content-between align-items-center gap-2 border rounded p-2 mb-2';const info=document.createElement('div');info.className='small';info.textContent=x.id+' — '+x.nama+' | '+x.kelompok+' | '+x.jenjang+(x.whatsapp?' | WA '+x.whatsapp:'')+(x.statusYatimPiatu?' | YATIM PIATU | Wali: '+(x.waliOtomatis?x.waliOtomatis.nama+' ('+x.waliOtomatis.id+')':'BELUM DITEMUKAN'):'');const actions=document.createElement('div');actions.className='d-flex gap-1';const edit=document.createElement('button');edit.className='btn btn-sm btn-outline-primary';edit.textContent='Edit';edit.onclick=()=>{ $('settingJamaahId').value=x.id;$('settingJamaahName').value=x.nama;$('settingJamaahGroup').value=x.kelompok;$('settingJamaahRole').value=x.dapukan;$('settingJamaahLevel').value=x.jenjang;$('settingJamaahGender').value=x.jenisKelamin;$('settingJamaahDob').value=x.tanggalLahir;$('settingJamaahWa').value=x.whatsapp;$('settingJamaahOrphan').checked=!!x.statusYatimPiatu;previewSettingAutomaticGuardian();document.querySelector('#settingInnerTabs button[data-bs-target="#settingJamaah"]').click();$('settingJamaahName').focus();};const arch=document.createElement('button');arch.className='btn btn-sm btn-outline-danger';arch.textContent='Arsipkan';arch.onclick=()=>{if(confirm('Arsipkan '+x.nama+' ('+x.id+')? Riwayat kehadiran tidak dihapus.'))changeSettingArchive(x.id,true);};actions.append(edit,arch);row.append(info,actions);el.append(row);});
}
function renderSettingArchiveList(){const el=$('settingArchiveList');if(!el)return;el.replaceChildren();if(!settingArchiveCache.length){el.textContent='Belum ada Jamaah yang diarsipkan.';return;}settingArchiveCache.forEach(x=>{const row=document.createElement('div');row.className='d-flex justify-content-between align-items-center border rounded p-2 mb-2 gap-2';const info=document.createElement('div');info.className='small';info.textContent=x.id+' — '+x.nama+' | '+x.kelompok+(x.statusYatimPiatu?' | YATIM PIATU':'')+' | Diarsipkan: '+(x.tanggalArsip||'-');const b=document.createElement('button');b.className='btn btn-sm btn-outline-success';b.textContent='Aktifkan kembali';b.onclick=()=>{if(confirm('Aktifkan kembali '+x.nama+'?'))changeSettingArchive(x.id,false);};row.append(info,b);el.append(row);});}
function changeSettingArchive(id,archived){gas.run.withSuccessHandler(r=>{msg(archived?'settingJamaahMessage':'settingGuardianMessage',r.message,true);loadSettingManagement();}).withFailureHandler(e=>msg('settingJamaahMessage',e.message,false)).setJamaahArchiveStatus({token:token(),id,archived});}
let settingGuardianSelectedChildren = [];
function populateSettingGuardianSelects(){ /* Autocomplete uses the active Jamaah cache; no full-list dropdown is rendered. */ }
function searchSettingGuardian(kind, query){
 const box=$('settingGuardian'+(kind==='father'?'Father':kind==='mother'?'Mother':'Child')+'Suggestions'); if(!box)return;
 box.replaceChildren(); const q=String(query||'').trim().toLocaleLowerCase('id');
 if(q.length<1){box.classList.remove('show');return;}
 const selected=kind==='father'?$('settingGuardianFatherId').value:kind==='mother'?$('settingGuardianMotherId').value:'';
 const gender=$('settingGuardian'+(kind==='father'?'Father':kind==='mother'?'Mother':'Child')+'GenderFilter')?.value||'';
 const matches=settingJamaahCache.filter(x=>hkGenderMatches(x,gender)).filter(x=>!x.statusYatimPiatu || kind!=='child').filter(x=>String(x.nama||'').toLocaleLowerCase('id').includes(q)||String(x.id||'').toLowerCase().includes(q)).filter(x=>kind!=='child'||!settingGuardianSelectedChildren.some(c=>c.id===x.id)).slice(0,8);
 if(!matches.length){const empty=document.createElement('div');empty.className='setting-autocomplete-empty';empty.textContent='Tidak ada Jamaah aktif yang cocok.';box.append(empty);box.classList.add('show');return;}
 matches.forEach(x=>{const b=document.createElement('button');b.type='button';b.className='setting-autocomplete-option';const name=document.createElement('strong');name.textContent=x.nama;const meta=document.createElement('small');meta.textContent=(x.id||'')+' · '+(x.kelompok||'Tanpa kelompok');b.append(name,meta);b.addEventListener('click',()=>selectSettingGuardian(kind,x));box.append(b);});box.classList.add('show');
}
function selectSettingGuardian(kind, person){
 const cap=kind==='father'?'Father':kind==='mother'?'Mother':'Child'; const box=$('settingGuardian'+cap+'Suggestions'); if(box){box.replaceChildren();box.classList.remove('show');}
 if(kind==='child'){
  if(settingGuardianSelectedChildren.some(x=>x.id===person.id))return;
  settingGuardianSelectedChildren.push(person);$('settingGuardianChildSearch').value='';renderSettingGuardianChildChips();
 }else{
  $('settingGuardian'+cap+'Id').value=person.id;$('settingGuardian'+cap+'Search').value=person.nama;$('settingGuardian'+cap+'Selected').textContent='Terpilih: '+person.nama+' ('+person.id+')';
 }
}
function renderSettingGuardianChildChips(){const el=$('settingGuardianChildSelected');if(!el)return;el.replaceChildren();settingGuardianSelectedChildren.forEach(person=>{const chip=document.createElement('span');chip.className='badge rounded-pill text-bg-success d-inline-flex align-items-center gap-2 p-2';const label=document.createElement('span');label.textContent=person.nama+' ('+person.id+')';const remove=document.createElement('button');remove.type='button';remove.className='btn-close btn-close-white';remove.setAttribute('aria-label','Hapus '+person.nama);remove.style.fontSize='9px';remove.addEventListener('click',()=>{settingGuardianSelectedChildren=settingGuardianSelectedChildren.filter(x=>x.id!==person.id);renderSettingGuardianChildChips();});chip.append(label,remove);el.append(chip);});}
function resetSettingGuardianForm(){['Father','Mother'].forEach(k=>{$('settingGuardian'+k+'Search').value='';$('settingGuardian'+k+'Id').value='';$('settingGuardian'+k+'Selected').textContent='';$('settingGuardian'+k+'Suggestions').replaceChildren();$('settingGuardian'+k+'Suggestions').classList.remove('show');});$('settingGuardianChildSearch').value='';$('settingGuardianChildSuggestions').replaceChildren();$('settingGuardianChildSuggestions').classList.remove('show');settingGuardianSelectedChildren=[];renderSettingGuardianChildChips();}
function saveSettingGuardian(){
 const parents=[{id:$('settingGuardianFatherId').value,relationship:'Ayah'},{id:$('settingGuardianMotherId').value,relationship:'Ibu'}].filter(x=>x.id);
 if(!parents.length||!settingGuardianSelectedChildren.length){msg('settingGuardianMessage','Pilih minimal satu orang tua dan satu anak.',false);return;}
 const pairs=[];settingGuardianSelectedChildren.forEach(child=>parents.forEach(parent=>{if(!settingGuardianCache.some(r=>r.parentId===parent.id&&r.childId===child.id))pairs.push({parentId:parent.id,childId:child.id,relationship:parent.relationship});}));
 if(!pairs.length){msg('settingGuardianMessage','Semua relasi yang dipilih sudah tercatat.',false);return;}
 const btn=document.querySelector('#settingGuardians .btn-main');if(btn){btn.disabled=true;btn.textContent='MENYIMPAN...';}
 let i=0,failed=[];const next=()=>{if(i>=pairs.length){if(btn){btn.disabled=false;btn.textContent='SIMPAN RELASI';}if(failed.length){msg('settingGuardianMessage','Sebagian relasi gagal disimpan: '+failed.join('; '),false);}else{msg('settingGuardianMessage',pairs.length+' relasi berhasil disimpan.',true);resetSettingGuardianForm();}gas.run.withSuccessHandler(items=>{settingGuardianCache=items||[];renderSettingGuardianList();}).withFailureHandler(e=>msg('settingGuardianMessage',e.message,false)).getGuardianRelations({token:token()});return;}const pair=pairs[i++];gas.run.withSuccessHandler(()=>next()).withFailureHandler(e=>{failed.push(pair.relationship+' → '+pair.childId+': '+e.message);next();}).saveGuardianRelations({token:token(),...pair});};next();
}
function renderSettingGuardianList(){const el=$('settingGuardianList');if(!el)return;el.replaceChildren();if(!settingGuardianCache.length){el.textContent='Belum ada relasi orang tua dan anak.';return;}const byId=new Map(settingJamaahCache.map(x=>[x.id,x.nama]));settingGuardianCache.forEach(x=>{const row=document.createElement('div');row.className='border rounded p-2 mb-2 small';row.textContent=(byId.get(x.parentId)||x.parentId)+' ('+x.parentId+') — '+x.relationship+' dari — '+(byId.get(x.childId)||x.childId)+' ('+x.childId+')';el.append(row);});}

function loadOfficerAccounts() {
 if (localStorage.getItem(KEY.ROLE) !== 'admin' || !token()) return;
 gas.run.withSuccessHandler(items => {
  const el = $('accountList'); if (!el) return;
  el.innerHTML = '';
  if (!items.length) { el.textContent = 'Belum ada akun petugas. Tambahkan akun pertama.'; return; }
  items.forEach(a => {
   const row = document.createElement('div'); row.className = 'd-flex justify-content-between align-items-center border rounded p-2 mb-2 gap-2';
   const info = document.createElement('div'); info.textContent = a.name + ' — ' + a.username + ' — ' + a.scope + (a.active ? ' — Aktif' : ' — Nonaktif') + (a.hasPassword ? ' — Password aktif' : ' — Masih memakai PIN lama') + (a.sdcApprove ? ' — Verifikator SDC' : '');
   const actions = document.createElement('div'); actions.className = 'd-flex gap-1';
   const edit = document.createElement('button'); edit.className = 'btn btn-sm btn-outline-primary'; edit.textContent = 'Edit'; edit.onclick = () => { $('accountUsername').value=a.username; $('accountName').value=a.name; $('accountScope').value=a.scope; $('accountPassword').value=''; $('accountSdcApprove').checked=!!a.sdcApprove; $('accountUsername').focus(); };
   const btn = document.createElement('button'); btn.className = 'btn btn-sm ' + (a.active ? 'btn-outline-danger' : 'btn-outline-success'); btn.textContent = a.active ? 'Nonaktifkan' : 'Aktifkan';
   btn.onclick = () => setOfficerAccountActive(a.username, !a.active); actions.append(edit,btn); row.append(info, actions); el.appendChild(row);
  });
 }).withFailureHandler(e => msg('accountMessage', e.message, false)).listStaffAccounts({ token: token() });
}
function saveOfficerAccount() {
 const button = document.querySelector('#adminAccountsCard button[onclick="saveOfficerAccount()"]');
 const p = { token: token(), username: $('accountUsername').value.trim().toLowerCase(), name: $('accountName').value.trim(), scope: $('accountScope').value, password: $('accountPassword').value, sdcApprove: $('accountSdcApprove').checked };
 if (!p.username || !p.name) { msg('accountMessage', 'Username dan nama petugas wajib diisi.', false); return; }
 if (!p.token || localStorage.getItem(KEY.ROLE) !== 'admin' || expired()) { msg('accountMessage', 'Sesi administrator berakhir. Silakan login kembali.', false); return; }
 if (button) { button.disabled = true; button.textContent = 'MENYIMPAN...'; }
 gas.run.withSuccessHandler(r => {
   if (button) { button.disabled = false; button.textContent = 'SIMPAN AKUN'; }
   msg('accountMessage', r.message, true);
   $('accountPassword').value = '';
   $('accountUsername').value = ''; $('accountName').value = ''; $('accountSdcApprove').checked = false;
   loadOfficerAccounts();
 }).withFailureHandler(e => {
   if (button) { button.disabled = false; button.textContent = 'SIMPAN AKUN'; }
   msg('accountMessage', e.message, false);
 }).saveStaffAccount(p);
}
function setOfficerAccountActive(username, active) {
 gas.run.withSuccessHandler(r => { msg('accountMessage', r.message, true); loadOfficerAccounts(); }).withFailureHandler(e => msg('accountMessage', e.message, false)).setStaffAccountActive({ token: token(), username, active });
}

let sdcKnownRequestIds = null;
function enableSdcNotifications() {
 if (!('Notification' in window)) { msg('sdcReviewMessage', 'Browser ini tidak mendukung notifikasi desktop.', false); return; }
 Notification.requestPermission().then(permission => msg('sdcReviewMessage', permission === 'granted' ? 'Notifikasi pengajuan SDC diaktifkan. Biarkan HADIRKUTERTIB terbuka agar pemberitahuan masuk.' : 'Izin notifikasi tidak diberikan. Pengajuan tetap dapat dilihat melalui menu Verifikasi SDC.', permission === 'granted'));
}
function setSdcNavIndicator(count) { const dot = $('sdcNavDot'); if (dot) { dot.hidden = !(Number(count) > 0); dot.title = Number(count) > 0 ? count + ' pengajuan SDC menunggu verifikasi' : 'Tidak ada pengajuan SDC menunggu'; } }
function refreshSdcNavIndicator() {
 if (!token() || expired()) { setSdcNavIndicator(0); return; }
 gas.run.withSuccessHandler(items => setSdcNavIndicator((items || []).length)).withFailureHandler(() => setSdcNavIndicator(0)).listSdcRequests({ token: token() });
}
function loadSdcRequests(silent = false) {
 const target = $('sdcPendingList'); if (!target) return;
 if (!token() || expired()) { target.textContent = 'Silakan login terlebih dahulu melalui menu Absensi.'; return; }
 if (!silent) target.textContent = 'Memuat pengajuan...';
 gas.run.withSuccessHandler(items => {
  const ids = (items || []).map(x => x.requestId);
  const badge = $('sdcPendingBadge'); if (badge) { badge.textContent = ids.length + ' pengajuan menunggu'; badge.classList.toggle('d-none', !ids.length); }
  setSdcNavIndicator(ids.length);
  if (sdcKnownRequestIds && 'Notification' in window && Notification.permission === 'granted') { const added = (items || []).filter(x => !sdcKnownRequestIds.includes(x.requestId)); added.forEach(x => { try { new Notification('Pengajuan SDC baru', { body: x.nama + ' — ' + x.tanggal + ' menunggu verifikasi.' }); } catch (_) {} }); }
  sdcKnownRequestIds = ids;
  target.innerHTML = '';
  if (!items || !items.length) { target.textContent = 'Tidak ada pengajuan SDC yang menunggu konfirmasi.'; return; }
  items.forEach(item => {
   const card = document.createElement('article'); card.className = 'border rounded p-3 mb-3';
   const title = document.createElement('h6'); title.className = 'fw-bold'; title.textContent = item.nama + ' — ' + item.tanggal;
   const detail = document.createElement('div'); detail.className = 'small';
   detail.textContent = [item.kelompok, item.jenjang, item.tingkatKegiatan, item.jenisKegiatan, item.namaAcara].filter(Boolean).join(' • ');
   const reason = document.createElement('p'); reason.className = 'mt-2 mb-1'; reason.textContent = 'Alasan: ' + item.alasan;
   const submitter = document.createElement('div'); submitter.className = 'small text-muted'; submitter.textContent = 'Diajukan oleh: ' + item.jenisPengaju + ' — ' + item.namaPengaju + (item.hubunganPengaju ? ' (' + item.hubunganPengaju + ')' : '') + (item.keterangan ? ' • ' + item.keterangan : '');
   const actions = document.createElement('div'); actions.className = 'd-flex gap-2 mt-3';
   const yes = document.createElement('button'); yes.className = 'btn btn-success btn-sm'; yes.textContent = 'Setujui — Hadir via SDC'; yes.onclick = () => reviewSdcRequest(item.requestId, 'Disetujui');
   const no = document.createElement('button'); no.className = 'btn btn-outline-danger btn-sm'; no.textContent = 'Tolak'; no.onclick = () => reviewSdcRequest(item.requestId, 'Ditolak');
   actions.append(yes,no); card.append(title,detail,reason,submitter,actions); target.appendChild(card);
  });
 }).withFailureHandler(e => { if (!silent) target.textContent = e.message || 'Tidak dapat memuat pengajuan SDC.'; }).listSdcRequests({token:token()});
}
refreshSdcNavIndicator();
setInterval(() => { if (token() && !expired()) { if ($('tabSdcReview')?.classList.contains('active')) loadSdcRequests(true); else refreshSdcNavIndicator(); } else setSdcNavIndicator(0); }, 30000);
function reviewSdcRequest(requestId, decision) {
 const note = decision === 'Ditolak' ? (prompt('Catatan penolakan (wajib):') || '').trim() : (prompt('Catatan verifikasi (opsional):') || '').trim();
 if (decision === 'Ditolak' && !note) { alert('Catatan penolakan wajib diisi.'); return; }
 if (!confirm(decision === 'Disetujui' ? 'Pastikan peserta benar-benar hadir melalui SDC. Setujui pengajuan ini?' : 'Tolak pengajuan SDC ini?')) return;
 gas.run.withSuccessHandler(r => { msg('sdcReviewMessage', r.message, true); loadSdcRequests(); }).withFailureHandler(e => msg('sdcReviewMessage', e.message, false)).reviewSdcRequest({token:token(), requestId, decision, note});
}

function loadEvents() { gas.run.withSuccessHandler(x => { events = x; updateEventKinds(); updateMakeupEventKinds(); updateIzinKinds(); updateDashEvents(); updateGraphEvents(); updatePersonalRecapFilterOptions(); initPermissionRecapFilters(); if ($('tabGrafik')?.classList.contains('active')) loadGraphPage(); }).withFailureHandler(e => msg('pinMessage', e.message, false)).getEventOptions(); }

function updateEventKinds() { eventSelectionRequestId++; if (!events) return; const level = $('eventLevel').value, wrap = $('eventKindWrap'), kind = $('eventKind'), name = $('eventName'); wrap.classList.toggle('hidden', level !== 'Desa'); kind.innerHTML = '<option value="">Pilih jenis kegiatan</option>'; name.innerHTML = '<option value="">Pilih nama acara</option>'; if (level === 'Kelompok') { Object.keys(events.kelompok.reduce((a, x) => (a[x] = 1, a), {})).forEach(x => name.add(new Option(x, x))); } else if (level === 'Desa') { events.desa.forEach(x => kind.add(new Option(x, x))); } eventContext = null; $('eventHint').textContent=''; $('attendanceSessionWrap')?.remove(); populateBulkFilters(); renderBulkParticipantList(); renderLock(); }
function updateEventNames() { eventSelectionRequestId++; if (!events) return; const k = $('eventKind').value, n = $('eventName'); n.innerHTML = '<option value="">Pilih nama acara</option>'; Object.keys((events.desaAcara || {})[k] || {}).forEach(x => n.add(new Option(x, x))); eventContext = null; $('eventHint').textContent=''; $('attendanceSessionWrap')?.remove(); populateBulkFilters(); renderBulkParticipantList(); }
function renderEventSelection() {
 const selectionRequestId = ++eventSelectionRequestId;
 const level = $('eventLevel').value, kind = level === 'Kelompok' ? 'Pengajian' : $('eventKind').value, name = $('eventName').value;
 if (!level || !name) { eventContext = null; $('eventHint').textContent = ''; const old=$('attendanceSessionWrap'); if(old) old.remove(); syncPinPromptUI(); refreshBulkAttendanceData(); return; }
 const selectedSession = Number($('attendanceSessionSelect')?.value || 1);
 eventContext = { tingkatKegiatan: level, jenisKegiatan: kind, namaAcara: name, sesiKe:selectedSession };
 $('eventHint').textContent = 'Acara dipilih: ' + name + '. Pilih sesi sesuai jadwal; status kehadiran dihitung terpisah per sesi.';
 let wrap=$('attendanceSessionWrap');
 if(!wrap){ wrap=document.createElement('div'); wrap.id='attendanceSessionWrap'; wrap.className='mt-2 mb-3'; const label=document.createElement('label'); label.className='form-label fw-semibold'; label.textContent='Sesi Absensi'; const select=document.createElement('select'); select.id='attendanceSessionSelect'; select.className='form-select'; select.addEventListener('change',()=>{ eventContext.sesiKe=Number(select.value)||1; selectedBulkIds.clear(); refreshBulkAttendanceData(); }); wrap.append(label,select); $('eventHint').insertAdjacentElement('afterend',wrap); }
 const select=$('attendanceSessionSelect');
 if(token() && !expired()){
   gas.run.withSuccessHandler(result=>{
     if (selectionRequestId !== eventSelectionRequestId || !eventContext || eventContext.tingkatKegiatan !== level || eventContext.jenisKegiatan !== kind || eventContext.namaAcara !== name) return;
     const current=Number(select.value||selectedSession||1); select.innerHTML='';
     (result.sessions||[]).forEach(item=>select.add(new Option(item.label,String(item.sesiKe))));
     if(!result.sessions?.length) select.add(new Option('Sesi belum dijadwalkan','1'));
     select.value=String(Math.min(current,Math.max(1,(result.sessions||[]).length)));
     if(!select.value) select.value='1';
     eventContext.sesiKe=Number(select.value)||1;
     select.disabled=!(result.sessions||[]).length;
     if(!result.hasSchedule) $('eventHint').textContent='Jadwal acara hari ini belum tersedia. Absensi tidak dapat disimpan sebelum jadwal dibuat.';
     refreshBulkAttendanceData();
   }).withFailureHandler(e=>{ if (selectionRequestId !== eventSelectionRequestId) return; select.innerHTML='<option value="1">Sesi 1</option>'; $('eventHint').textContent=e.message||'Gagal memuat sesi jadwal.'; }).getAttendanceSessionOptions({token:token(),tingkatKegiatan:level,jenisKegiatan:kind,namaAcara:name});
 }
 renderLock();
}

/* --- SPESIFIKASI 1: FORM PERIZINAN DROPDOWN ACARA --- */
function updateIzinKinds() {
resetIzinScheduleOptions();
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
resetIzinScheduleOptions();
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
if (menuLock) menuLock.classList.toggle('hidden', !locked || (izinSubmissionSource === 'petugas' && !expired())); // UPDATE: ikon gembok mengikuti akses aktual, bukan visibility saja.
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
  // Pemeriksaan Mandiri dan Petugas harus terpisah. Jangan biarkan pemeriksaan
  // PIN Mandiri menimpa status sesi Admin/Petugas saat mode Petugas aktif.
  if (izinSubmissionSource === 'petugas') {
    checkPermissionStaffAccess();
    return;
  }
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
gas.run.withSuccessHandler(d => {
  jamaahData = Array.isArray(d) ? d : [];
  fillList('jamaahOptions', jamaahData);
  // Filter dan saran pencarian selalu bersumber dari master Jamaah Tetap aktif.
  populateBulkFilters();
  renderBulkParticipantList();
  updateParticipantList();
  updateRecapOptions();
  updatePersonalRecapFilterOptions();
  initPermissionRecapFilters();
  updateMakeupParticipantOptions();
}).withFailureHandler(err => {
  jamaahData = [];
  populateBulkFilters();
  renderBulkParticipantList();
  msg('staffMessage', err.message || 'Gagal memuat master Jamaah Tetap.', false);
}).getJamaahList({token:token()});
gas.run.withSuccessHandler(d => { tamuData = Array.isArray(d) ? d : []; updateParticipantList(); updateRecapOptions(); updateMakeupParticipantOptions(); }).getTamuList({token:token()});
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
// Invalidasi permintaan sebelumnya agar hasil acara lama tidak menimpa pilihan terbaru.
const requestId = ++bulkEligibilityRequestId;
if (!eventContext || expired()) {
  bulkEligibilityLoading = false;
  bulkEligibleIds = new Set();
  bulkEligibilityReasons = {};
  bulkAttendanceStatuses = {};
  selectedBulkIds.clear();
  populateBulkFilters();
  renderBulkParticipantList();
  return;
}
const requestedContext = { ...eventContext };
bulkEligibilityLoading = true;
bulkEligibleIds = new Set();
bulkAttendanceStatuses = {};
bulkEligibilityReasons = {};
selectedBulkIds.clear();
renderBulkParticipantList();
gas.run.withSuccessHandler(data => {
  if (requestId !== bulkEligibilityRequestId || !eventContext ||
      requestedContext.tingkatKegiatan !== eventContext.tingkatKegiatan ||
      requestedContext.jenisKegiatan !== eventContext.jenisKegiatan ||
      requestedContext.namaAcara !== eventContext.namaAcara ||
      Number(requestedContext.sesiKe || 1) !== Number(eventContext.sesiKe || 1)) return;
  bulkEligibleIds = new Set((data && data.eligibleIds) || []);
  bulkAttendanceStatuses = (data && data.statuses) || {};
  bulkEligibilityReasons = (data && data.eligibilityReasons) || {};
  bulkEligibilityLoading = false;
  selectedBulkIds.clear();
  populateBulkFilters();
  renderBulkParticipantList();
}).withFailureHandler(error => {
  if (requestId !== bulkEligibilityRequestId) return;
  bulkEligibilityLoading = false;
  bulkEligibleIds = new Set();
  bulkAttendanceStatuses = {};
  bulkEligibilityReasons = {};
  selectedBulkIds.clear();
  renderBulkParticipantList();
  msg('staffMessage', error.message || 'Gagal memuat status kehadiran jamaah.', false);
}).getManualAttendanceData({ token: token(), ...requestedContext });
}

function populateBulkFilters() {
// Filter berasal dari seluruh master Jamaah Tetap aktif, bukan dari hasil kelayakan acara.
const group = $('bulkGroupFilter');
const level = $('bulkLevelFilter');
if (!group || !level) return;
const oldGroup = group.value, oldLevel = level.value;
group.innerHTML = '<option value="">Semua kelompok</option>';
level.innerHTML = '<option value="">Semua jenjang</option>';
const groups = [...new Set(jamaahData.map(person => String(person.kelompok || 'Belum Dikelompokkan').trim()).filter(Boolean))].sort((a,b) => a.localeCompare(b, 'id'));
const levels = [...new Set(jamaahData.map(person => String(person.jenjang || 'Belum Ditentukan').trim()).filter(Boolean))].sort((a,b) => a.localeCompare(b, 'id'));
groups.forEach(value => group.add(new Option(value, value)));
levels.forEach(value => level.add(new Option(value, value)));
if ([...group.options].some(option => option.value === oldGroup)) group.value = oldGroup;
if ([...level.options].some(option => option.value === oldLevel)) level.value = oldLevel;
}

function handleBulkSearchInput() {
  const input = $('bulkSearch');
  const query = String(input && input.value || '').trim();
  // Pencarian nama dimulai dari seluruh master Jamaah. Filter kelompok/jenjang
  // yang tersisa dari pencarian sebelumnya dilepas agar tidak menyembunyikan hasil.
  if (query.length >= 2) {
    const group = $('bulkGroupFilter');
    const level = $('bulkLevelFilter');
    if (group && group.value) group.value = '';
    if (level && level.value) level.value = '';
  }
  renderBulkParticipantList();
}

// UPDATE: Normalisasi jenis kelamin agar filter konsisten untuk nilai L/P maupun label lengkap.
function hkGenderMatches(person, selected) {
  if (!selected) return true;
  const raw=String(person?.jenisKelamin||person?.jenis_kelamin||person?.gender||'').trim().toLowerCase();
  const normalized=(raw==='l'||raw==='laki-laki'||raw==='laki laki'||raw==='male')?'L':
    (raw==='p'||raw==='perempuan'||raw==='female')?'P':raw.toUpperCase();
  return normalized===selected;
}
function renderBulkParticipantList() {
const list = $('bulkParticipantList');
if (!list) return;
list.innerHTML = '';
const query = String(($('bulkSearch') && $('bulkSearch').value) || '').trim().toLocaleLowerCase('id');
const group = $('bulkGroupFilter') ? $('bulkGroupFilter').value : '';
const level = $('bulkLevelFilter') ? $('bulkLevelFilter').value : '';
const masterMatches = jamaahData.filter(person => {
  const name = String(person.nama || '').toLocaleLowerCase('id');
  const id = String(person.id || '').toLocaleLowerCase('id');
  return (!group || (person.kelompok || 'Belum Dikelompokkan') === group) &&
    (!level || (person.jenjang || 'Belum Ditentukan') === level) &&
    hkGenderMatches(person,$('bulkGenderFilter')?.value||'') &&
    (!query || name.includes(query) || id.includes(query));
});
const eligible = masterMatches.filter(person => bulkEligibleIds.has(person.id));
const hint = $('bulkSearchHint');
if (query.length === 1) {
  if (hint) hint.textContent = 'Ketik minimal 2 huruf untuk mencari nama atau ID Jamaah.';
  list.innerHTML = '<div class="small text-muted p-3">Ketik satu huruf lagi untuk menampilkan saran pencarian.</div>';
  updateBulkCounts(jamaahData.filter(person => bulkEligibleIds.has(person.id)));
  return;
}
if (!query && !group && !level) {
  // Tampilan awal tetap dibatasi agar tidak merender seluruh master sekaligus.
  masterMatches.splice(100);
}
if (hint) hint.textContent = bulkEligibilityLoading ? 'Sedang memeriksa kelayakan jamaah untuk acara dan sesi yang dipilih…' :
  (query.length >= 2 ? masterMatches.length + ' nama/ID ditemukan.' :
  'Cari dari master Jamaah Tetap. Hanya Jamaah yang memenuhi kelayakan acara dan sesi aktif yang dapat dipilih.');
if (!masterMatches.length) {
  list.innerHTML = '<div class="small text-muted p-3">Tidak ada Jamaah yang cocok dengan pencarian atau filter.</div>';
  updateBulkCounts(jamaahData.filter(person => bulkEligibleIds.has(person.id)));
  return;
}
masterMatches.forEach(person => {
  const status = String(bulkAttendanceStatuses[person.id] || '');
  const isEligible = bulkEligibleIds.has(person.id);
  const hasEvent = !!eventContext;
  const canSelect = hasEvent && !expired() && !bulkEligibilityLoading && isEligible && !status && !isSavingBulkAttendance;
  const row = document.createElement('label');
  row.className = 'd-flex align-items-center gap-2 p-2 border-bottom mb-0';
  row.style.cursor = canSelect ? 'pointer' : 'default';
  row.style.background = status === 'Hadir' ? '#e8f7ed' : '#ffffff';
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.className = 'form-check-input flex-shrink-0';
  checkbox.checked = selectedBulkIds.has(person.id);
  checkbox.disabled = !canSelect;
  checkbox.addEventListener('change', () => {
    if (checkbox.checked) selectedBulkIds.add(person.id);
    else selectedBulkIds.delete(person.id);
    updateBulkCounts(jamaahData.filter(item => bulkEligibleIds.has(item.id)));
  });
  const details = document.createElement('span');
  details.className = 'flex-grow-1';
  const name = document.createElement('span');
  name.className = 'fw-semibold d-block';
  name.textContent = person.nama || '(Tanpa nama)';
  const meta = document.createElement('small');
  meta.className = 'text-muted';
  meta.textContent = (person.kelompok || '-') + ' • ' + (person.jenjang || '-') + ' • ' + (person.id || '-');
  details.append(name, meta);
  const badge = document.createElement('span');
  if (status) {
    badge.className = 'badge ' + (status === 'Hadir' ? 'text-bg-success' : 'text-bg-warning');
    badge.textContent = status;
  } else if (!hasEvent || expired()) {
    badge.className = 'badge text-bg-secondary';
    badge.textContent = 'Pilih acara / buka akses';
  } else if (bulkEligibilityLoading) {
    badge.className = 'badge text-bg-info';
    badge.textContent = 'Memuat kelayakan…';
  } else if (!isEligible) {
    badge.className = 'badge text-bg-secondary';
    badge.textContent = bulkEligibilityReasons[person.id] || 'Tidak memenuhi kriteria';
    badge.title = badge.textContent;
  } else {
    badge.className = 'badge text-bg-success';
    badge.textContent = 'Memenuhi syarat';
  }
  row.append(checkbox, details, badge);
  list.appendChild(row);
});
updateBulkCounts(jamaahData.filter(person => bulkEligibleIds.has(person.id)));
}

function updateBulkCounts(eligible) {
const people = eligible || jamaahData.filter(person => bulkEligibleIds.has(person.id));
const hadir = people.filter(person => bulkAttendanceStatuses[person.id] === 'Hadir').length;
const belum = people.length - hadir;
if ($('bulkSelectedCount')) $('bulkSelectedCount').textContent = String(selectedBulkIds.size);
if ($('bulkPresentCount')) $('bulkPresentCount').textContent = String(hadir);
if ($('bulkNotPresentCount')) $('bulkNotPresentCount').textContent = String(belum);
const button = $('btnSubmitBulk');
if (button) button.disabled = selectedBulkIds.size === 0 || isSavingBulkAttendance || expired() || !eventContext;
}

function submitBulkManualAttendance() {
if (expired()) { lockStaffSession('Sesi berakhir.'); return; }
if (!eventContext) { msg('staffMessage', 'Pilih acara terlebih dahulu.', false); return; }
const ids = Array.from(selectedBulkIds);
if (!ids.length) { msg('staffMessage', 'Pilih minimal satu jamaah.', false); return; }
const button = $('btnSubmitBulk');
isSavingBulkAttendance = true;
setActionLoading(button, true, 'Menyimpan absensi...');
renderBulkParticipantList();

function send(confirmWarning) {
  gas.run.withSuccessHandler(result => {
    if (result && result.warning) {
      isSavingBulkAttendance = false;
      setActionLoading(button, false);
      if (confirm(result.message + '\n\nLanjutkan absensi dengan pilihan ini?')) {
        isSavingBulkAttendance = true;
        setActionLoading(button, true, 'Menyimpan absensi...');
        send(true);
      } else {
        renderBulkParticipantList();
      }
      return;
    }
    isSavingBulkAttendance = false;
    setActionLoading(button, false);
    selectedBulkIds.clear();
    touch();
    msg('staffMessage', result.count + ' jamaah berhasil dicatat HADIR pada ' + result.acara + '.', true);
    renderBulkParticipantList();
    refreshBulkAttendanceData();
  }).withFailureHandler(error => {
    isSavingBulkAttendance = false;
    setActionLoading(button, false);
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

const genderFilter=$('staffGenderFilter')?.value||'';
const matches = dataSet
.filter(item => hkGenderMatches(item,genderFilter))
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
loadIzinScheduleOptions();
}

function resetIzinFields(clearSearchInput = true) {
resetIzinScheduleOptions();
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
    // UPDATE: satu dialog terpusat dengan judul spesifik; hindari notifikasi ganda.
    showToast('Absensi QR Berhasil', detail, 'success', 3500, true);
    playAttendanceSound('scan');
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
  unlockAttendanceAudio(); // Aktifkan audio saat tombol manual disentuh/diklik.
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
      const successText = result.nama + ' berhasil dicatat HADIR pada ' + result.acara + '.';
      // UPDATE: satu dialog terpusat dengan judul spesifik; hindari notifikasi ganda.
      showToast('Absensi Manual Berhasil', successText, 'success', 4500, true);
      playAttendanceSound('manual');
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

function updateMakeupEventKinds() {
  if (!events || !$('makeupEventLevel')) return;
  const level = $('makeupEventLevel').value;
  const wrap = $('makeupEventKindWrap'), kind = $('makeupEventKind'), name = $('makeupEventName');
  wrap.classList.toggle('hidden', level !== 'Desa');
  kind.innerHTML = '<option value="">Pilih jenis kegiatan</option>';
  name.innerHTML = '<option value="">Pilih nama acara</option>';
  if (level === 'Kelompok') {
    Array.from(new Set(events.kelompok || [])).forEach(x => name.add(new Option(x, x)));
  } else if (level === 'Desa') {
    (events.desa || []).forEach(x => kind.add(new Option(x, x)));
  }
  makeupEventContext = null;
  makeupSelectedIds.clear();
  $('makeupEventHint').textContent = 'Pilih acara untuk melanjutkan absensi susulan.';
  renderMakeupParticipantList();
  renderLock();
}

function updateMakeupEventNames() {
  if (!events) return;
  const kind = $('makeupEventKind').value, name = $('makeupEventName');
  name.innerHTML = '<option value="">Pilih nama acara</option>';
  Object.keys((events.desaAcara || {})[kind] || {}).forEach(x => name.add(new Option(x, x)));
  makeupEventContext = null;
  makeupSelectedIds.clear();
  $('makeupEventHint').textContent = 'Pilih nama acara.';
  renderMakeupParticipantList();
}

function updateMakeupEventContext() {
  const level = $('makeupEventLevel')?.value || '';
  const kind = level === 'Kelompok' ? 'Pengajian' : ($('makeupEventKind')?.value || '');
  const name = $('makeupEventName')?.value || '';
  makeupEventContext = level && name ? { tingkatKegiatan: level, jenisKegiatan: kind, namaAcara: name, sesiKe:Number($('makeupSessionSelect')?.value||1) } : null;
  makeupSelectedIds.clear();
  $('makeupEventHint').textContent = makeupEventContext
    ? `Acara terpilih: ${name}. Pastikan konteks kegiatan sudah benar.`
    : 'Pilih tingkat kegiatan, jenis kegiatan (untuk Desa), dan acara.';
  updateMakeupParticipantOptions();
  loadMakeupAttendanceStatuses();
  renderLock();
}

function populateMakeupParticipantFilters() {
  const group = $('makeupGroupFilter'), age = $('makeupAgeFilter');
  if (!group || !age) return;
  const oldGroup = group.value, oldAge = age.value;
  group.innerHTML = '<option value="">Semua kelompok</option>';
  age.innerHTML = '<option value="">Semua jenjang usia</option>';
  const data = jamaahData || [];
  [...new Set(data.map(p => p.kelompok || 'Belum Dikelompokkan'))].sort((a,b)=>a.localeCompare(b,'id')).forEach(v=>group.add(new Option(v,v)));
  [...new Set(data.map(p => p.jenjang || 'Belum Ditentukan'))].sort((a,b)=>a.localeCompare(b,'id')).forEach(v=>age.add(new Option(v,v)));
  if ([...group.options].some(o=>o.value===oldGroup)) group.value=oldGroup;
  if ([...age.options].some(o=>o.value===oldAge)) age.value=oldAge;
}

function updateMakeupParticipantOptions() {
  makeupSelectedIds = new Set();
  if ($('makeupSearch')) $('makeupSearch').value = '';
  const jamaah = $('makeupParticipantType')?.value !== 'tamu';
  $('makeupParticipantFilters')?.classList.toggle('hidden', !jamaah);
  if (jamaah) populateMakeupParticipantFilters();
  loadMakeupAttendanceStatuses();
  renderMakeupParticipantList();
}

function loadMakeupAttendanceStatuses() {
  const requestId = ++makeupStatusRequestId;
  makeupStatusesById = {};
  if (!makeupEventContext || !$('makeupDate')?.value) {
    renderMakeupParticipantList();
    return;
  }
  const payload = {
    token: token(),
    tanggal: $('makeupDate').value,
    tipePeserta: $('makeupParticipantType')?.value || 'jamaah',
    ...makeupEventContext
  };
  const list = $('makeupParticipantList');
  if (list) list.innerHTML = '<div class="small text-muted p-2">Memuat status kehadiran sesuai tanggal dan sesi...</div>';
  gas.run.withSuccessHandler(result => {
    if (requestId !== makeupStatusRequestId) return;
    makeupStatusesById = result?.statuses || {};
    renderMakeupParticipantList();
  }).withFailureHandler(error => {
    if (requestId !== makeupStatusRequestId) return;
    makeupStatusesById = {};
    renderMakeupParticipantList();
    if (list) {
      const note = document.createElement('div');
      note.className = 'small text-danger px-2 pb-2';
      note.textContent = 'Status belum dapat dimuat: ' + (error.message || 'Periksa koneksi.');
      list.prepend(note);
    }
  }).getMakeupAttendanceStatuses(payload);
}

function renderMakeupParticipantList() {
  const list = $('makeupParticipantList');
  if (!list) return;
  const type = $('makeupParticipantType') ? $('makeupParticipantType').value : 'jamaah';
  const data = type === 'tamu' ? tamuData : jamaahData;
  const query = String($('makeupSearch')?.value || '').trim().toLocaleLowerCase('id-ID');
  const group = type === 'jamaah' ? ($('makeupGroupFilter')?.value || '') : '';
  const age = type === 'jamaah' ? ($('makeupAgeFilter')?.value || '') : '';
  const matches = data.filter(person =>
    (!group || (person.kelompok || 'Belum Dikelompokkan') === group) &&
    (!age || (person.jenjang || 'Belum Ditentukan') === age) &&
    hkGenderMatches(person,$('makeupGenderFilter')?.value||'') &&
    (!query || String(person.nama || '').toLocaleLowerCase('id-ID').includes(query) ||
      String(person.id || '').toLocaleLowerCase('id-ID').includes(query) ||
      String(person.kelompok || person.asalDesa || '').toLocaleLowerCase('id-ID').includes(query))
  ).slice(0, 100);
  list.innerHTML = '';
  if (!makeupEventContext) {
    const empty = document.createElement('div'); empty.className = 'small text-muted p-2';
    empty.textContent = 'Pilih tingkat kegiatan dan acara terlebih dahulu.'; list.appendChild(empty);
  } else if (!$('makeupDate')?.value) {
    const empty = document.createElement('div'); empty.className = 'small text-muted p-2';
    empty.textContent = 'Pilih tanggal kegiatan untuk menampilkan status Sesi 1 dan Sesi 2.'; list.appendChild(empty);
  } else if (!matches.length) {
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
      const text = document.createElement('span'); text.className = 'makeup-person-main';
      text.textContent = `${person.nama} — ${person.kelompok || person.asalDesa || '-'}${person.jenjang ? ' • ' + person.jenjang : ''} (${person.id})`;
      const statusWrap = document.createElement('span'); statusWrap.className = 'makeup-session-statuses';
      const statuses = makeupStatusesById[String(person.id)] || [];
      [1, 2].forEach(sessionNo => {
        const status = statuses.find(item => Number(item.sesi) === sessionNo);
        if (!status) return;
        const badge = document.createElement('span');
        badge.className = 'makeup-status-badge status-' + (status.tone || 'other');
        badge.textContent = 'S' + sessionNo + ': ' + status.status;
        statusWrap.appendChild(badge);
      });
      label.append(checkbox, text, statusWrap); list.appendChild(label);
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
  if (!makeupEventContext) { msg('makeupMessage', 'Pilih Tingkat Kegiatan, Jenis Kegiatan (untuk Desa), dan Acara pada form Absensi Susulan.', false); return; }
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
        loadMakeupAttendanceStatuses();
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
      kelompok: person.kelompok || '', ...makeupEventContext };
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

// UPDATE: Editor status dipakai bersama dari tab Absensi dan Absensi Susulan.
function openAttendanceStatusEditor() {
  if (expired()) { openStaffAccess(); return; }
  const modal = $('attendanceStatusEditModal');
  if (modal && window.bootstrap) bootstrap.Modal.getOrCreateInstance(modal).show();
}
function submitAttendanceStatusEdit() {
  if (expired()) { msg('attendanceStatusEditMessage','Sesi petugas berakhir. Login kembali melalui menu Absensi.',false); return; }
  const payload = {token:token(), id:$('editStatusJamaahId').value.trim(), jadwalId:$('editStatusJadwalId').value.trim(), editPin:$('editStatusPin').value, status:$('editStatusNew').value, alasan:$('editStatusReason').value.trim()};
  const button=$('btnSaveAttendanceStatusEdit'); if(button) button.disabled=true;
  gas.run.withSuccessHandler(result=>{if(button)button.disabled=false;msg('attendanceStatusEditMessage',result.message||'Status berhasil diperbarui.',true);$('editStatusPin').value='';$('editStatusReason').value='';})
    .withFailureHandler(error=>{if(button)button.disabled=false;msg('attendanceStatusEditMessage',error.message||'Gagal mengubah status.',false);})
    .editAttendanceStatus(payload);
}

function registerGuest() { if (expired()) { lockStaffSession('Sesi berakhir.'); return; } const p = { token: token(), nama: $('newGuestName').value, jenisKelamin: $('newGuestGender').value, asalDesa: $('newGuestVillage').value, keterangan: $('newGuestNote').value }; gas.run.withSuccessHandler(r => { msg('guestMessage', 'Tamu tersimpan: ' + r.nama + ' (' + r.id + ').', true); $('newGuestName').value = ''; $('newGuestGender').value = ''; $('newGuestVillage').value = ''; $('newGuestNote').value = ''; gas.run.withSuccessHandler(d => { tamuData = d || []; updateParticipantList(); updateRecapOptions(); updateMakeupParticipantOptions(); }).getTamuList({token:token()}); }).withFailureHandler(e => msg('guestMessage', e.message, false)).addTamu(p); }

function resetIzinScheduleOptions() {
  izinScheduleRequestId++;
  const select = $('izinScheduleId');
  if (select) {
    select.innerHTML = '<option value="">Pilih jamaah dan acara terlebih dahulu</option>';
    select.disabled = true;
  }
  const hint = $('izinScheduleHint');
  if (hint) { hint.textContent = ''; hint.classList.add('hidden'); }
}

function loadIzinScheduleOptions() {
  resetIzinScheduleOptions();
  const requestId = izinScheduleRequestId;
  const select = $('izinScheduleId');
  if (!selectedPermission || !$('izinLevel')?.value || !$('izinEventName')?.value || !select) return;
  const payload = {
    id: selectedPermission.id,
    tingkatKegiatan: $('izinLevel').value,
    jenisKegiatan: $('izinLevel').value === 'Kelompok' ? 'Pengajian' : $('izinKind').value,
    namaAcara: $('izinEventName').value,
    source: izinSubmissionSource, token: izinSubmissionSource === 'petugas' ? token() : '' // UPDATE: backend membedakan jadwal hari ini dan koreksi TK lampau.
  };
  select.innerHTML = '<option value="">Memuat jadwal resmi...</option>';
  select.disabled = true;
  const hint = $('izinScheduleHint');
  if (hint) { hint.textContent = 'Mengambil jadwal resmi...'; hint.classList.remove('hidden'); }
  gas.run.withSuccessHandler(result => {
    if (requestId !== izinScheduleRequestId) return;
    const schedules = Array.isArray(result?.jadwal) ? result.jadwal : [];
    select.innerHTML = '<option value="">Pilih jadwal resmi</option>';
    schedules.forEach(item => {
      const label = `${item.pastTk ? 'KOREKSI TK LAMPAU • ' : 'HARI INI • '}${item.tanggal}${item.waktuMulai ? ' • ' + item.waktuMulai : ''}${item.waktuSelesai ? '–' + item.waktuSelesai : ''} • ${item.namaAcara}${item.sesiKe ? ' • Sesi ' + item.sesiKe : ''}${item.tempat ? ' • ' + item.tempat : ''}`; // UPDATE: label jadwal hari ini/koreksi TK lampau.
      const option = new Option(label, item.id);
      option.dataset.tanggal = item.tanggal || '';
      option.dataset.namaAcara = item.namaAcara || payload.namaAcara; // UPDATE: hilangkan referensi variabel name yang tidak didefinisikan.
      select.add(option);
    });
    select.disabled = schedules.length === 0;
    select.classList.toggle('hk-permission-today-pulse', schedules.some(x => !x.pastTk)); // UPDATE: indikator hijau berkedip untuk jadwal hari ini.
    if (hint) { hint.textContent = result?.message || (schedules.length ? 'Pilih jadwal resmi.' : 'Belum ada jadwal yang cocok.'); hint.classList.remove('hidden'); }
  }).withFailureHandler(error => {
    if (requestId !== izinScheduleRequestId) return;
    select.innerHTML = '<option value="">Jadwal tidak tersedia</option>';
    select.disabled = true;
    if (hint) { hint.textContent = error.message || 'Gagal memuat jadwal resmi.'; hint.classList.remove('hidden'); }
  }).getPermissionScheduleOptions(payload);
}

function setIzinSubmissionSource(source) {
  izinSubmissionSource = source === 'petugas' ? 'petugas' : 'mandiri';
  const requestId = ++izinSourceRequestId;
  const mandiri = izinSubmissionSource === 'mandiri';
  $('izinSourceMandiri')?.classList.toggle('active', mandiri);
  $('izinSourcePetugas')?.classList.toggle('active', !mandiri);
  const title = $('izinFormTitle');
  if (title) title.textContent = mandiri ? 'Form Perizinan Mandiri' : 'Form Perizinan Petugas';
  const note = $('izinSourceNote');
  if (note) note.textContent = mandiri
    ? 'Jamaah mengajukan izin/sakit untuk dirinya sendiri. Akses mengikuti pengaturan Admin.'
    : 'Admin/Petugas mengajukan izin/sakit atas nama jamaah menggunakan sesi login petugas.';
  $('izinLockBox')?.classList.add('hidden');
  $('izinStaffLoginButton')?.classList.toggle('hidden', mandiri);
  hide('izinMessage');
  if (mandiri) checkIzinAccess();
  else checkPermissionStaffAccess(requestId);
}

function checkPermissionStaffAccess(requestId = izinSourceRequestId) {
  const content = $('izinFormContent');
  const loginButton = $('izinStaffLoginButton');
  if (izinSubmissionSource !== 'petugas' || requestId !== izinSourceRequestId) return;
  if (expired()) {
    content?.classList.add('hidden');
    loginButton?.classList.remove('hidden');
    msg('izinMessage', 'Perizinan Petugas memerlukan login Admin/Petugas. Buka menu Absensi dan login terlebih dahulu.', false);
    return;
  }
  gas.run.withSuccessHandler(result => {
    if (requestId !== izinSourceRequestId || izinSubmissionSource !== 'petugas') return;
    if (result && result.valid) {
      content?.classList.remove('hidden');
      loginButton?.classList.add('hidden');
      msg('izinMessage', 'Mode Petugas aktif: ' + (result.name || result.username || result.role), true);
    } else {
      content?.classList.add('hidden');
      loginButton?.classList.remove('hidden');
      msg('izinMessage', result?.message || 'Sesi Admin/Petugas tidak valid. Silakan login kembali.', false);
    }
  }).withFailureHandler(error => {
    if (requestId !== izinSourceRequestId || izinSubmissionSource !== 'petugas') return;
    content?.classList.add('hidden');
    loginButton?.classList.remove('hidden');
    msg('izinMessage', error.message || 'Sesi petugas tidak dapat diverifikasi.', false);
  }).checkPermissionStaffSession(token());
}

function submitPermission() {
if (!selectedPermission) { msg('izinMessage', 'Pilih jamaah dari rekomendasi nama terlebih dahulu.', false); return; }
const level = $('izinLevel').value;
const name = $('izinEventName').value;
const jadwalId = $('izinScheduleId')?.value || '';
if (!level || !name) { msg('izinMessage', 'Lengkapi Tingkat Kegiatan dan Nama Acara.', false); return; }
if (!jadwalId) { msg('izinMessage', 'Pilih jadwal resmi yang menjadi alasan Izin/Sakit.', false); return; }
if (izinSubmissionSource === 'petugas' && expired()) { checkPermissionStaffAccess(); return; }
const p = {
  id: selectedPermission.id,
  status: $('izinStatus').value,
  keterangan: $('izinReason').value.trim(),
  shodaqoh: $('izinShodaqoh').value.trim(),
  caraPenyetoran: $('izinCara').value,
  tingkatKegiatan: level,
  jenisKegiatan: level === 'Kelompok' ? 'Pengajian' : $('izinKind').value,
  namaAcara: name,
  jadwalId,
  token: izinSubmissionSource === 'petugas' ? token() : '',
  permissionToken: izinSubmissionSource === 'mandiri' ? izinUnlockedSession : '',
  accessType: izinSubmissionSource === 'petugas' ? 'menu' : 'link'
};
const button = document.querySelector('#izinFormContent button[onclick="submitPermission()"]');
if (button) button.disabled = true;
gas.run.withSuccessHandler(r => {
  if (button) button.disabled = false;
  // Hanya tampilkan modal jika backend mengembalikan konfirmasi sukses secara eksplisit.
  if (!r || r.success !== true) {
    msg('izinMessage', (r && r.message) || 'Pengajuan belum dapat dikonfirmasi tersimpan. Silakan periksa kembali.', false);
    return;
  }
  const submittedStatus = p.status === 'Sakit' ? 'Sakit' : 'Izin';
  const submittedName = r.nama || $('izinName')?.value || '';
  const selectedSchedule = $('izinScheduleId')?.selectedOptions?.[0];
  const submittedEvent = selectedSchedule?.dataset?.namaAcara || p.namaAcara || '';
  const submittedDate = selectedSchedule?.dataset?.tanggal || '';
  const successText = `Pengajuan ${submittedStatus.toLowerCase()}${submittedName ? ' atas nama ' + submittedName : ''}${submittedEvent ? ' untuk kegiatan ' + submittedEvent : ''}${submittedDate ? ' pada ' + submittedDate : ''} berhasil dicatat.`;
  const successMessage = $('izinSuccessMessage');
  if (successMessage) successMessage.textContent = successText;
  const successBlessing = $('izinSuccessBlessing');
  if (successBlessing) successBlessing.textContent = submittedStatus === 'Sakit'
    ? 'Semoga lekas sembuh. Allah bersama Anda.'
    : 'Semoga segala urusannya dimudahkan Allah.';
  const successIcon = $('izinSuccessIcon');
  if (successIcon) successIcon.className = submittedStatus === 'Sakit'
    ? 'bi bi-heart-pulse-fill'
    : 'bi bi-check2-all';
  const inlineMessage = $('izinMessage');
  if (inlineMessage) { inlineMessage.textContent = ''; inlineMessage.className = 'status-message'; }
  resetIzinFields(true);
  $('izinReason').value = '';
  $('izinShodaqoh').value = '';
  $('izinCara').value = '';
  const modalElement = $('izinSuccessModal');
  if (modalElement && window.bootstrap) bootstrap.Modal.getOrCreateInstance(modalElement).show();
  else msg('izinMessage', successText, true);
}).withFailureHandler(e => {
  if (button) button.disabled = false;
  msg('izinMessage', e.message || 'Gagal menyimpan perizinan.', false);
  const text = String(e.message || '').toLowerCase();
  if (izinSubmissionSource === 'mandiri' && (text.includes('sesi izin') || text.includes('pin terlebih dahulu') || text.includes('sesi tidak valid'))) {
    izinUnlockedSession = '';
    checkIzinAccess();
  } else if (izinSubmissionSource === 'petugas' && (text.includes('sesi') || text.includes('login'))) {
    checkPermissionStaffAccess();
  }
}).submitPermission(p);
}

function renderRows(id, rows, key) { const b = $(id); b.innerHTML = ''; (rows || []).forEach(x => { const tr = document.createElement('tr'); [x[key], x.total, x.hadir, x.izin, x.sakit, x.tanpaKeterangan, x.persentase + '%'].forEach(v => { const td = document.createElement('td'); td.textContent = v; tr.appendChild(td); }); b.appendChild(tr); }); }
function navigateToTab(target) {
  const button = document.querySelector('#mainTabs button[data-bs-target="' + target + '"]');
  if (button && window.bootstrap) bootstrap.Tab.getOrCreateInstance(button).show();
  else {
    const pane = $(String(target || '').replace(/^#/, ''));
    if (pane) { document.querySelectorAll('.tab-content > .tab-pane').forEach(x => x.classList.remove('show', 'active')); pane.classList.add('show', 'active'); }
  }
}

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
  }).getDashboard({token:token()});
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

function loadDashboardGroups() {
  if (dashboardGroupsLoaded || dashboardGroupsLoading) { renderDashboardGroups(); return; }
  dashboardGroupsLoading = true;
  gas.run.withSuccessHandler(rows => {
    dashboardGroups = [...new Set((rows || []).map(x => String(x.kelompok || '').trim()).filter(Boolean))].sort((a,b) => a.localeCompare(b, 'id'));
    dashboardGroupsLoaded = true;
    dashboardGroupsLoading = false;
    renderDashboardGroups();
  }).withFailureHandler(error => {
    dashboardGroupsLoading = false;
    const select = $('dashGroup');
    if (select) select.innerHTML = '<option value="">Kelompok gagal dimuat</option>';
    console.error('Daftar kelompok dashboard:', error && error.message ? error.message : error);
  }).getJamaahList({token:token()});
}
function renderDashboardGroups() {
  ['dashGroup', 'graphGroup'].forEach(id => {
    const select = $(id);
    if (!select) return;
    const selected = select.value;
    select.innerHTML = '<option value="">Pilih nama kelompok</option>';
    dashboardGroups.forEach(group => select.add(new Option(group, group)));
    if (dashboardGroups.includes(selected)) select.value = selected;
    if (!dashboardGroups.length && dashboardGroupsLoaded) select.innerHTML = '<option value="">Belum ada data kelompok</option>';
  });
}
function scrollToAttendanceChart() {
  navigateToTab('#tabGrafik');
  loadGraphPage();
}
function updateDashEvents() {
if (!events) return;
const level = $('dashLevel').value;
const kindWrap = $('dashKindWrap');
const kind = $('dashKind');
const name = $('dashEvent');
const groupWrap = $('dashGroupWrap');

name.innerHTML = '';
if (groupWrap) groupWrap.classList.toggle('hidden', level !== 'Kelompok');
if (level === 'Kelompok') loadDashboardGroups();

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
if ($('graphKind')) $('graphKind').addEventListener('change', () => populateGraphEventOptions($('graphKind').value));
if ($('graphType')) $('graphType').addEventListener('change', () => { if (lastGraphReport) renderAttendanceGraph(lastGraphReport); });
if ($('graphMetric')) $('graphMetric').addEventListener('change', () => { if (lastGraphReport) renderAttendanceGraph(lastGraphReport); });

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
  wrap.innerHTML = `<label class="form-label field-bullet" for="dashDateValue">${label}</label><input id="dashDateValue" type="${type}" class="form-control" value="${value}" ${mode === 'tahun' ? 'min="2000" max="2100" step="1"' : ''}>`;
}

function updateGraphEvents() {
  if (!events) return;
  const level = $('graphLevel').value;
  const kindWrap = $('graphKindWrap'), kind = $('graphKind'), name = $('graphEvent');
  name.innerHTML = '';
  $('graphGroupWrap').classList.toggle('hidden', level !== 'Kelompok');
  if (level === 'Kelompok') {
    kindWrap.classList.add('hidden'); kind.innerHTML = '';
    (events.kelompok || []).forEach(x => name.add(new Option(x, x)));
    loadDashboardGroups();
  } else {
    kindWrap.classList.remove('hidden');
    const previous = kind.value; kind.innerHTML = '';
    (events.desa || []).forEach(x => kind.add(new Option(x, x)));
    const selected = previous && events.desaAcara && events.desaAcara[previous] ? previous : ((events.desa || [])[0] || '');
    kind.value = selected;
    populateGraphEventOptions(selected);
  }
}
function populateGraphEventOptions(kindValue) {
  const select = $('graphEvent'); if (!select || !events) return;
  select.innerHTML = '';
  const names = (events.desaAcara && events.desaAcara[kindValue]) || {};
  Object.keys(names).forEach(name => select.add(new Option(name, name)));
}
function updateGraphDateInput() {
  const mode = $('graphDateMode').value, wrap = $('graphDateInputWrap'), today = new Date();
  const iso = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
  if (mode === 'rentang') {
    wrap.innerHTML = `<div class="row g-2"><div class="col-6"><label class="form-label field-bullet">Tanggal Mulai</label><input id="graphDateStart" type="date" class="form-control" value="${iso}"></div><div class="col-6"><label class="form-label field-bullet">Tanggal Selesai</label><input id="graphDateEnd" type="date" class="form-control" value="${iso}"></div></div>`;
    return;
  }
  const label = mode === 'bulan' ? 'Pilih Bulan' : (mode === 'tahun' ? 'Masukkan Tahun' : 'Pilih Tanggal');
  const type = mode === 'bulan' ? 'month' : (mode === 'tahun' ? 'number' : 'date');
  const value = mode === 'bulan' ? `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}` : (mode === 'tahun' ? String(today.getFullYear()) : iso);
  wrap.innerHTML = `<label class="form-label field-bullet" for="graphDateValue">${label}</label><input id="graphDateValue" type="${type}" class="form-control" value="${value}" ${mode === 'tahun' ? 'min="2000" max="2100" step="1"' : ''}>`;
}
function loadGraphPage() {
  if (!events) return;
  if (!graphPageInitialized) { updateGraphEvents(); updateGraphDateInput(); graphPageInitialized = true; }
  loadDashboardGroups();
}
function graphPeriodValues() {
  const mode = $('graphDateMode').value;
  if (mode === 'rentang') return {start:$('graphDateStart')?.value || '', end:$('graphDateEnd')?.value || ''};
  const value = $('graphDateValue')?.value || '';
  if (!value) return {start:'',end:''};
  if (mode === 'tanggal') return {start:value,end:value};
  if (mode === 'bulan') {
    const [year,month] = value.split('-').map(Number), last = new Date(year,month,0);
    return {start:value+'-01',end:`${last.getFullYear()}-${String(last.getMonth()+1).padStart(2,'0')}-${String(last.getDate()).padStart(2,'0')}`};
  }
  if (!/^\d{4}$/.test(value)) return {start:'',end:''};
  return {start:value+'-01-01',end:value+'-12-31'};
}
function loadGraphData() {
  const level = $('graphLevel').value, kind = level === 'Kelompok' ? 'Pengajian' : $('graphKind').value;
  const eventName = $('graphEvent').value, period = graphPeriodValues();
  const group = level === 'Kelompok' ? String($('graphGroup').value || '').trim() : '';
  if (!eventName) { msg('graphMessage','Pilih nama acara terlebih dahulu.',false); return; }
  if (level === 'Kelompok' && !group) { msg('graphMessage','Pilih nama kelompok terlebih dahulu.',false); return; }
  if (!period.start || !period.end || period.start > period.end) { msg('graphMessage','Periode grafik tidak valid.',false); return; }
  const p = {token:token(),tingkatKegiatan:level,jenisKegiatan:kind,namaAcara:eventName,tanggalMulai:period.start,tanggalSelesai:period.end};
  if (group) p.kelompok = group;
  $('graphMessage').style.display = 'none';
  $('graphEmptyState').innerHTML = '<span class="spinner-border spinner-border-sm"></span><strong>Menyusun grafik...</strong><span>Mengambil data rekap dari server.</span>';
  $('graphEmptyState').classList.remove('hidden');
  gas.run.withSuccessHandler(data => {
    lastGraphReport = data;
    $('graphEmptyState').classList.add('hidden');
    renderAttendanceGraph(data);
  }).withFailureHandler(error => {
    $('graphEmptyState').classList.remove('hidden');
    $('graphEmptyState').innerHTML = '<i class="bi bi-exclamation-circle"></i><strong>Grafik tidak dapat dimuat</strong><span>' + esc(error.message || 'Terjadi kesalahan saat mengambil data.') + '</span>';
    msg('graphMessage',error.message || 'Gagal memuat grafik.',false);
  }).getDetailedRecapReport(p);
}
function renderAttendanceGraph(data) {
  if (!window.Chart) { msg('graphMessage','Pustaka diagram belum termuat. Periksa koneksi internet lalu muat ulang halaman.',false); return; }
  const metric = $('graphMetric').value, type = $('graphType').value;
  let labels = [], values = [], title = '', suffix = '';
  if (metric === 'status') {
    const s = data.totalStatus || {};
    labels = ['In Time','On Time','Terlambat','Izin','Sakit','Tidak Hadir'];
    values = [Number(s.inTime||0),Number(s.onTime||0),Number(s.hadirTerlambat||0),Number(s.izin||0),Number(s.sakit||0),Number(s.tk||0)];
    title = 'Distribusi Status Kehadiran';
  } else if (metric === 'gender' || metric === 'genderHadir') {
    const rows = (data.ringkasanGender || []).filter(x => ['Laki-laki','Perempuan','Tidak diketahui'].includes(x.gender));
    labels = rows.map(x => x.gender);
    values = rows.map(x => Number(metric === 'genderHadir' ? (x.jumlah?.hadir||0) : (x.jumlahJamaah||0)));
    title = metric === 'genderHadir' ? 'Jumlah Kehadiran Menurut Gender' : 'Jumlah Peserta Menurut Gender';
  } else {
    const rows = data.sesi || [];
    labels = rows.map(x => (x.label || x.tanggal) + (x.wilayah ? ' • ' + x.wilayah : ''));
    values = rows.map(x => Number(x.persentaseHadir||0));
    title = 'Persentase Kehadiran per Pertemuan'; suffix = '%';
  }
  if (attendanceGraphChart) { attendanceGraphChart.destroy(); attendanceGraphChart = null; }
  const ctx = $('attendanceGraphCanvas').getContext('2d');
  const palette = ['#16804d','#2b7bc1','#d28b12','#d74b40','#8b65b5','#8b9690'];
  const isCircular = type === 'pie' || type === 'doughnut';
  attendanceGraphChart = new Chart(ctx, {
    type,
    data: {labels,datasets:[{label:title,data:values,backgroundColor:isCircular?palette:palette[0],borderColor:isCircular?'#ffffff':'#0b6842',borderWidth:isCircular?2:1,borderRadius:type==='bar'?7:0,tension:.3,fill:false,pointRadius:type==='line'?4:0}]},
    options: {responsive:true,maintainAspectRatio:false,plugins:{legend:{display:isCircular,position:'bottom'},title:{display:false},tooltip:{callbacks:{label:context=>`${context.dataset.label}: ${Number(context.raw||0).toLocaleString('id-ID')}${suffix}`}}},scales:isCircular?{}:{y:{beginAtZero:true, ...(suffix==='%'?{max:100}:{})},x:{ticks:{autoSkip:false,maxRotation:45,minRotation:0}}}}
  });
  $('graphChartTitle').textContent = title;
  $('graphChartSubtitle').textContent = `${data.namaAcara} • ${data.periodeLabel}${data.kelompok ? ' • '+data.kelompok : ''}`;
  $('graphChartTypeLabel').textContent = ({bar:'Diagram Batang',line:'Diagram Garis',pie:'Diagram Lingkaran',doughnut:'Diagram Donat'})[type] || type;
  $('graphDataSummary').textContent = 'Total peserta layak: ' + Number(data.totalJamaahTerdaftar||0).toLocaleString('id-ID') + ' • Jumlah pertemuan: ' + Number(data.jumlahSesi||0).toLocaleString('id-ID') + ' • Rata-rata kehadiran: ' + Number(data.rataRataKehadiranPerSesi||0).toLocaleString('id-ID') + '%';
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
  const selectedGroup = level === 'Kelompok' ? String($('dashGroup')?.value || '').trim() : '';
  if (level === 'Kelompok' && !selectedGroup) { msg('eventDashboardResult','Pilih Nama Kelompok terlebih dahulu agar rekap dan persentasenya sesuai kelompok.',false); return; }
  if (!start || !end || start>end) { msg('eventDashboardResult','Rentang tanggal tidak valid. Periksa tanggal mulai dan selesai.',false); return; }
  const p={token:token(),tingkatKegiatan:level,jenisKegiatan:kind,namaAcara:eventName,tanggalMulai:start,tanggalSelesai:end,jenisPeserta:$('dashParticipantType')?.value||'semua'};
  if (selectedGroup) p.kelompok = selectedGroup;
  const el=$('eventDashboardResult'); el.innerHTML='<div class="dash-empty-state"><span class="spinner-border spinner-border-sm"></span><strong>Menyusun rekap...</strong><span>Memeriksa data dan kelayakan peserta dari server.</span></div>';
  gas.run.withSuccessHandler(d=>{
    currentDetailedRecap=d;
    const fmt=n=>Number(n||0).toLocaleString('id-ID');
    const pct=n=>Number(n||0).toLocaleString('id-ID',{minimumFractionDigits:1,maximumFractionDigits:1})+'%';
    const st=d.totalStatus||{}; const eligible=Number(d.totalJamaahTerdaftar||0); const hadir=Number(st.hadir||0); const absent=Number(st.izin||0)+Number(st.sakit||0)+Number(st.tk||0);
    const overallPct=Number(d.persentaseStatus?.hadir ?? (d.totalKewajibanHadir?hadir/d.totalKewajibanHadir*100:0));
    const genderRows=(d.ringkasanGender||[]).filter(x=>x.gender==='Laki-laki'||x.gender==='Perempuan');
    const genderHtml=genderRows.map(g=>{
      const male=g.gender==='Laki-laki', count=Number(g.jumlahJamaah||0), attend=Number(g.jumlah?.hadir||0), obligations=Number(g.totalKewajibanHadir||0), rate=obligations?attend/obligations*100:0;
      const share=eligible?count/eligible*100:0;
      return `<div class="dash-gender-row ${male?'':'female'}"><div class="dash-gender-icon"><i class="bi ${male?'bi-person-fill':'bi-person-standing-dress'}"></i></div><div><div class="dash-gender-top"><span>${g.gender}</span><strong>${fmt(count)} orang (${pct(share)})</strong></div><div class="dash-progress"><span style="width:${Math.max(0,Math.min(100,share))}%"></span></div><div class="dash-gender-meta">Hadir: ${fmt(attend)} (${pct(rate)})</div></div></div>`;
    }).join('');
    const totalObligations=Number(d.totalKewajibanHadir||0);
    const late=Number(st.hadirTerlambat||0);
    const latePct=totalObligations?late/totalObligations*100:0;
    const inTimeCount=Number(st.inTime||0), onTimeCount=Number(st.onTime||0);
    const inTimePct=totalObligations?inTimeCount/totalObligations*100:0, onTimePct=totalObligations?onTimeCount/totalObligations*100:0;
    const sessions=d.sesi||[]; const people=d.peserta||[];
    const sessionHeads=sessions.map(x=>`<th>${esc(x.label||x.tanggal||'-')}<br><small>${esc(x.tanggal||'-')}</small><br><small>${esc(x.wilayah||'')}</small></th>`).join('');
    const personRows=people.map((x,i)=>{
      const map={};(x.statusSesi||[]).forEach(s=>{map[s.jadwalId ? 'JAD:'+s.jadwalId : s.tanggal+'|'+s.wilayah]=s;});
      const cells=sessions.map(s=>{
        if(level==='Kelompok' && s.wilayah!==x.kelompok) return '<td><span class="dash-status status-dash" title="Bukan kelompok peserta ini">—</span></td>';
        const item=map[s.jadwalId ? 'JAD:'+s.jadwalId : s.tanggal+'|'+s.wilayah];
        // UPDATE: sesi tanpa item berarti peserta bukan sasaran jadwal tersebut,
        // bukan otomatis Tanpa Keterangan.
        if(!item) return '<td><span class="dash-status status-dash" title="Tidak termasuk peserta wajib pada jadwal ini">—</span></td>';
        const status=item.status||'Tanpa Keterangan';
        let code='TK', label='Tanpa Keterangan', cls='status-T';
        if(status==='Hadir') { code='H'; label=item.metodeKehadiran==='Hadir via SDC'?'Hadir via SDC':(item.ketepatanWaktu||'On Time'); cls=label==='Terlambat'?'status-TK':'status-H'; }
        else if(status==='Izin') { code='I'; label='Izin'; cls='status-I'; }
        else if(status==='Sakit') { code='S'; label='Sakit'; cls='status-S'; }
        const detail=status==='Hadir' && item.metodeKehadiran==='Hadir via SDC' ? `<small class="dash-cell-time" title="${esc(item.alasanSDC||'')}">Via SDC${item.alasanSDC?' · '+esc(item.alasanSDC):''}${item.diverifikasiOleh?' · Disetujui: '+esc(item.diverifikasiOleh):''}</small>` : (status==='Hadir' && item.waktuHadir ? `<small class="dash-cell-time">${esc(item.waktuHadir)}</small>` : '');
        return `<td><span class="dash-status ${cls}" title="${esc(label)}">${code}${status==='Hadir'?' · '+esc(label):''}</span>${detail}</td>`;
      }).join('');
      return `<tr><td>${i+1}</td><td>${x.gender==='Laki-laki'?'L':x.gender==='Perempuan'?'P':'-'}</td><td class="name-cell">${esc(x.nama)}</td><td>${esc(x.kelompok||'-')}</td>${cells}<td>${fmt(x.hadir)}</td><td>${pct(x.persentaseHadir)}</td></tr>`;
    }).join('');
    const summaryRows=[['In Time',Number(st.inTime||0),pct(d.persentaseStatus?.inTime)],['On Time',Number(st.onTime||0),pct(d.persentaseStatus?.onTime)],['Terlambat',late,pct(d.persentaseStatus?.hadirTerlambat)],['Hadir via SDC (bagian dari Hadir)',Number(st.hadirSDC||0),pct(d.persentaseStatus?.hadirSDC)],['Izin',st.izin,pct(d.persentaseStatus?.izin)],['Sakit',st.sakit,pct(d.persentaseStatus?.sakit)],['TK — Tanpa Keterangan',st.tk,pct(d.persentaseStatus?.tk)]];
    const summaryHtml=summaryRows.map(x=>`<tr><td>${esc(x[0])}</td><td>${fmt(x[1])}</td><td>${x[2]}</td></tr>`).join('');
    const targetLevels=(d.sasaranJenjang||[]).map(esc).join(', ')||'Tidak ada data jenjang';
    const info=`<div class="dash-info-line"><span><i class="bi bi-calendar3 me-1"></i> Periode</span><strong>${esc(d.periodeLabel||'-')}</strong></div><div class="dash-info-line"><span><i class="bi bi-diagram-3 me-1"></i> Tingkat</span><strong>${esc(d.tingkat||'-')}</strong></div>${d.kelompok?`<div class="dash-info-line"><span><i class="bi bi-people me-1"></i> Nama Kelompok</span><strong>${esc(d.kelompok)}</strong></div>`:''}<div class="dash-info-line"><span><i class="bi bi-mortarboard me-1"></i> Sasaran Jenjang Usia</span><strong>${targetLevels}</strong></div><div class="dash-info-line"><span><i class="bi bi-people me-1"></i> Peserta unik yang ditetapkan</span><strong>${fmt(eligible)}</strong></div><div class="dash-info-line"><span><i class="bi bi-calendar-check me-1"></i> Jumlah sesi</span><strong>${fmt(d.jumlahSesi)}</strong></div><div class="dash-info-line"><span><i class="bi bi-person-check me-1"></i> Jamaah aktif</span><strong>${fmt(d.jumlahAktif)}</strong></div><div class="dash-info-note"><i class="bi bi-info-circle-fill me-1"></i> Kewajiban dan persentase dihitung dari penetapan peserta pada masing-masing jadwal.</div>`;
    const ageRows=(d.ringkasanJenjang||[]).map(x=>`<tr><td>${esc(x.jenjang)}</td><td class="text-end">${fmt(x.wajibHadir||0)}</td><td class="text-end">${fmt(x.hadir||0)}</td><td class="text-end">${fmt(x.izin||0)}</td><td class="text-end">${fmt(x.sakit||0)}</td><td class="text-end">${fmt(x.tk||0)}</td><td class="text-end fw-semibold">${pct(x.persentaseHadir||0)}</td></tr>`).join('');
    const agePanel=`<section class="dash-panel dash-age-panel"><div class="dash-panel-head"><i class="bi bi-mortarboard-fill"></i> Rekap Kehadiran per Jenjang Usia</div><div class="dash-panel-body"><div class="dash-table-wrap"><table class="dash-table dash-age-table"><thead><tr><th>Jenjang Usia</th><th>Wajib Hadir</th><th>Hadir</th><th>Izin</th><th>Sakit</th><th>TK</th><th>Persentase Kehadiran</th></tr></thead><tbody>${ageRows||'<tr><td colspan="7" class="text-center text-muted">Belum ada data kelayakan pada periode ini.</td></tr>'}</tbody></table></div><div class="small text-muted mt-2">Wajib Hadir adalah total kewajiban per sesi, bukan jumlah jamaah unik. Persentase = Hadir ÷ Wajib Hadir × 100%.</div></div></section>`;
    const statusChartRows=[['Hadir',Number(st.hadir||0),'#16804d'],['Izin',Number(st.izin||0),'#2877ca'],['Sakit',Number(st.sakit||0),'#d28b12'],['Tanpa Keterangan',Number(st.tk||0),'#d74b40']];
    const statusChartHtml=statusChartRows.map(([label,count,color])=>{const percent=totalObligations?count/totalObligations*100:0;return `<div class="dash-chart-row"><div class="dash-chart-label"><span>${label}</span><strong>${fmt(count)} <small>(${pct(percent)})</small></strong></div><div class="dash-chart-track"><span style="width:${Math.max(0,Math.min(100,percent))}%;background:${color}"></span></div></div>`;}).join('');
    const genderChartHtml=genderRows.map(g=>{const attend=Number(g.jumlah?.hadir||0), obligations=Number(g.totalKewajibanHadir||0), rate=obligations?attend/obligations*100:0;return `<div class="dash-chart-row"><div class="dash-chart-label"><span>${esc(g.gender)}</span><strong>${fmt(attend)} / ${fmt(g.jumlahJamaah||0)} <small>(${pct(rate)} dari kewajiban)</small></strong></div><div class="dash-chart-track"><span style="width:${Math.max(0,Math.min(100,rate))}%;background:${g.gender==='Laki-laki'?'#2877ca':'#d84e83'}"></span></div></div>`;}).join('') || '<div class="small text-muted">Data gender belum tersedia untuk acara ini.</div>';
    const sessionChartHtml=sessions.length?sessions.map(x=>`<div class="dash-session-chart-row"><div><b>${esc(x.tanggal||'-')}</b><small>${esc(x.wilayah||'')}</small></div><div class="dash-chart-track"><span style="width:${Math.max(0,Math.min(100,Number(x.persentaseHadir||0)))}%"></span></div><strong>${pct(x.persentaseHadir)}</strong></div>`).join(''):'<div class="small text-muted">Belum ada sesi pada periode ini.</div>';
    const chartHtml=`<section class="dash-panel dash-chart-panel" id="attendanceChartPanel"><div class="dash-panel-head"><i class="bi bi-bar-chart-line-fill"></i> Grafik Kehadiran</div><div class="dash-panel-body"><div class="dash-chart-grid"><div><h6>Distribusi Status Kehadiran</h6>${statusChartHtml}<small class="text-muted">Persentase dihitung dari seluruh kewajiban hadir.</small></div><div><h6>Kehadiran Menurut Jenis Kelamin</h6>${genderChartHtml}<small class="text-muted">Persentase dihitung dari kewajiban masing-masing kelompok gender.</small></div></div><div class="dash-session-chart"><h6>Persentase Kehadiran per Sesi</h6>${sessionChartHtml}</div></div></section>`;
    el.innerHTML=`<div class="dash-kpi-grid">
      <div class="dash-kpi"><div class="dash-kpi-icon"><i class="bi bi-people-fill"></i></div><div><div class="dash-kpi-value">${pct(overallPct)}</div><div class="dash-kpi-label">Persentase Hadir</div><div class="dash-kpi-note">${fmt(hadir)} dari ${fmt(totalObligations)} kewajiban</div></div></div>
      <div class="dash-kpi"><div class="dash-kpi-icon"><i class="bi bi-person-check-fill"></i></div><div><div class="dash-kpi-value">${fmt(eligible)}</div><div class="dash-kpi-label">Peserta Layak</div><div class="dash-kpi-note">${fmt(d.jumlahGender?.lakiLaki)} Laki-laki • ${fmt(d.jumlahGender?.perempuan)} Perempuan</div></div></div>
      <div class="dash-kpi"><div class="dash-kpi-icon"><i class="bi bi-check-circle-fill"></i></div><div><div class="dash-kpi-value">${fmt(hadir)}</div><div class="dash-kpi-label">Total Hadir</div><div class="dash-kpi-note">${fmt(st.inTime||0)} In Time • ${fmt(st.onTime||0)} On Time • ${fmt(late)} Terlambat</div></div></div>
      <div class="dash-kpi"><div class="dash-kpi-icon"><i class="bi bi-x-circle-fill"></i></div><div><div class="dash-kpi-value">${fmt(absent)}</div><div class="dash-kpi-label">Tidak Hadir</div><div class="dash-kpi-note">${fmt(st.izin)} Izin • ${fmt(st.sakit)} Sakit • ${fmt(st.tk)} TK</div></div></div>
    </div>
    ${agePanel}
    <div class="dash-main-grid">
      <section class="dash-panel"><div class="dash-panel-head"><i class="bi bi-list-ul"></i> Rincian Kehadiran Per Jamaah <span class="ms-auto small fw-normal">H (In Time / On Time / Terlambat) • I • S • TK • —</span></div><div class="dash-panel-body"><div class="dash-table-wrap"><table class="dash-table dash-person-table"><thead><tr><th>No.</th><th>L/P</th><th>Nama Jamaah</th><th>Kelompok</th>${sessionHeads}<th>Hadir</th><th>%</th></tr></thead><tbody>${personRows||`<tr><td colspan="${6+sessions.length}" class="text-muted">Belum ada peserta yang memenuhi ketentuan.</td></tr>`}</tbody></table></div><div class="small text-muted mt-2">H = Hadir (langsung atau via SDC), I = Izin, S = Sakit, TK = Tanpa Keterangan, — = bukan sasaran kegiatan. Hadir via SDC ditampilkan sebagai metode kehadiran tersendiri; alasannya dapat dilihat pada sel sesi terkait. Waktu pada sel menunjukkan tanggal lengkap dan jam hadir.</div></div></section>
      <section class="dash-panel"><div class="dash-panel-head"><i class="bi bi-people-fill"></i> Rekapitulasi Gender</div><div class="dash-panel-body">${genderHtml}<div class="dash-gender-row total"><div class="dash-gender-icon"><i class="bi bi-people-fill"></i></div><div><div class="dash-gender-top"><strong>Keseluruhan</strong><strong>${fmt(eligible)} orang (100%)</strong></div><div class="dash-progress"><span style="width:100%"></span></div><div class="dash-gender-meta">Hadir: ${fmt(hadir)} (${pct(overallPct)})</div></div></div></div></section>
    </div>
    <div class="dash-lower-grid">
      <section class="dash-panel"><div class="dash-panel-head"><i class="bi bi-clock-history"></i> Ketepatan Waktu</div><div class="dash-panel-body"><div class="dash-donut-wrap"><div class="dash-donut" style="background:conic-gradient(#1687d8 0 ${Math.max(0,Math.min(100,inTimePct))}%,#26a269 ${Math.max(0,Math.min(100,inTimePct))}% ${Math.max(0,Math.min(100,inTimePct+onTimePct))}%,#ef9826 ${Math.max(0,Math.min(100,inTimePct+onTimePct))}% ${Math.max(0,Math.min(100,inTimePct+onTimePct+latePct))}%,#d7dfe5 ${Math.max(0,Math.min(100,inTimePct+onTimePct+latePct))}% 100%)"><strong>${pct(overallPct)}</strong></div><div class="dash-legend"><div><i style="background:#1687d8"></i>In Time ${pct(inTimePct)} (${fmt(inTimeCount)})</div><div><i style="background:#26a269"></i>On Time ${pct(onTimePct)} (${fmt(onTimeCount)})</div><div><i style="background:#ef9826"></i>Terlambat ${pct(latePct)} (${fmt(late)})</div><div><i style="background:#d7dfe5"></i>Tidak Hadir ${pct(totalObligations?absent/totalObligations*100:0)} (${fmt(absent)})</div></div></div></div></section>
      <section class="dash-panel"><div class="dash-panel-head"><i class="bi bi-bar-chart-steps"></i> Rekapitulasi Kehadiran</div><div class="dash-panel-body"><div class="dash-table-wrap"><table class="dash-table dash-summary-table"><thead><tr><th>Keterangan</th><th>Jumlah</th><th>Persentase</th></tr></thead><tbody>${summaryHtml}<tr><td>Total Kewajiban</td><td>${fmt(totalObligations)}</td><td>100%</td></tr></tbody></table></div></div></section>
      <section class="dash-panel"><div class="dash-panel-head"><i class="bi bi-file-earmark-text"></i> Informasi Tambahan</div><div class="dash-panel-body">${info}</div></section>
    </div>`;
    const participantMode=$('dashParticipantType')?.value||'semua';
    const guestRows=(d.daftarTamuHadir||[]).map((x,i)=>`<tr><td>${i+1}</td><td>${esc(x.id||'-')}</td><td>${esc(x.nama||'-')}</td><td>${esc(x.asal||'-')}</td><td>${esc(x.tanggal||'-')}</td><td>${esc(x.waktu||'-')}</td></tr>`).join('');
    const guestPanel=`<section class="dash-panel guest-recap-panel mt-3"><div class="dash-panel-head"><i class="bi bi-person-plus-fill"></i> Rekap Tamu (Terpisah dari Jamaah Tetap)</div><div class="dash-panel-body"><div class="dash-kpi-note mb-2">Jumlah tamu unik hadir: <strong>${fmt(d.totalTamuHadir||0)}</strong> • Catatan kehadiran: ${fmt(d.jumlahCatatanTamuHadir||0)}. Tidak dihitung sebagai peserta wajib hadir dan tidak memengaruhi persentase Jamaah Tetap.</div><div class="dash-table-wrap"><table class="dash-table"><thead><tr><th>No.</th><th>ID Tamu</th><th>Nama Tamu</th><th>Asal</th><th>Tanggal</th><th>Waktu</th></tr></thead><tbody>${guestRows||'<tr><td colspan="6" class="text-muted text-center">Belum ada tamu hadir pada periode ini.</td></tr>'}</tbody></table></div></div></section>`;
    if(participantMode==='tamu') el.innerHTML=guestPanel;
    else if(participantMode==='semua') el.insertAdjacentHTML('beforeend',guestPanel);
    if($('reportExportContext'))$('reportExportContext').textContent='Laporan: '+d.namaAcara+(d.kelompok?' • '+d.kelompok:'')+' • '+d.periodeLabel+' • '+people.length+' peserta layak.';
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
  const e= s=>esc(s==null?'':s); const genders=['Laki-laki','Perempuan','Tidak diketahui'];
  let html=`<div class="report-head"><h2>Laporan Rekapitulasi Kehadiran Jamaah — ${e(getRecapPeriodTitle(d))}</h2><h3>${e(d.namaAcara)} — ${e(d.jenis)}</h3><p>Tingkat: ${e(d.tingkat)}${d.kelompok?' | Kelompok: '+e(d.kelompok):''} | Periode: ${e(d.periodeLabel)} | Tanggal dokumen: ${e(d.tanggalUnduh)}</p><p>Materi/Kitab: ${e((d.materi||[]).join('; ')||'Tidak tercatat')}</p></div>`;
  html+='<div class="summary-grid">'+[['Total Jamaah Terdaftar',d.totalJamaahTerdaftar],['Rata-rata Persentase Kehadiran per Sesi',d.rataRataKehadiranPerSesi+'%'],['Jumlah Jamaah Aktif/Sering Hadir',d.jumlahAktif],['Jumlah Sesi',d.jumlahSesi],['Jumlah Jadwal Amrin Jami’',d.jadwalTerdaftar],['Acara Terlaksana (ada peserta hadir)',d.jumlahTerlaksana],['Jadwal Belum Ada Peserta Hadir',d.jadwalTanpaCatatan],['Total In Time',d.totalStatus.inTime||0],['Total On Time',d.totalStatus.onTime||0],['Total Terlambat',d.totalStatus.hadirTerlambat||0],['Hadir via SDC (termasuk dalam Total Hadir)',d.totalStatus.hadirSDC||0],['Total Hadir',d.totalStatus.hadir],['Total Izin',d.totalStatus.izin],['Total Sakit',d.totalStatus.sakit],['Total TK — Tanpa Keterangan',d.totalStatus.tk]].map(x=>'<div><b>'+e(x[0])+'</b><strong>'+e(x[1])+'</strong></div>').join('')+'</div>';
  html+='<h3>Rekap Menurut Jenis Kelamin</h3><table><thead><tr><th>Jenis Kelamin</th><th>Peserta Layak</th><th>% dari Peserta</th><th>Total Kewajiban</th><th>Hadir</th><th>% Hadir</th></tr></thead><tbody>'+(d.ringkasanGender||[]).map(g=>'<tr><td>'+e(g.gender)+'</td><td>'+e(g.jumlahJamaah)+'</td><td>'+e(g.persentaseJumlah)+'%</td><td>'+e(g.totalKewajibanHadir)+'</td><td>'+e(g.jumlah&&g.jumlah.hadir||0)+'</td><td>'+e(g.persentase&&g.persentase.hadir||0)+'%</td></tr>').join('')+'</tbody></table>';
  html+='<h3>Rekap Kehadiran per Jenjang Usia</h3><table><thead><tr><th>Jenjang Usia</th><th>Wajib Hadir (per sesi)</th><th>Hadir</th><th>Izin</th><th>Sakit</th><th>TK</th><th>Persentase Kehadiran</th></tr></thead><tbody>'+(d.ringkasanJenjang||[]).map(x=>'<tr><td>'+e(x.jenjang)+'</td><td>'+e(x.wajibHadir||0)+'</td><td>'+e(x.hadir||0)+'</td><td>'+e(x.izin||0)+'</td><td>'+e(x.sakit||0)+'</td><td>'+e(x.tk||0)+'</td><td>'+e(x.persentaseHadir||0)+'%</td></tr>').join('')+'</tbody></table>';
  html+='<h3>Intensitas Acara</h3><table><thead><tr><th>Pertemuan</th><th>Tanggal</th><th>Waktu Mulai</th><th>Wilayah/Kelompok</th><th>Materi</th><th>Sasaran</th><th>Hadir</th><th>In Time</th><th>On Time</th><th>Terlambat</th><th>% Hadir</th><th>Keterangan</th></tr></thead><tbody>'+(d.sesi||[]).map(x=>'<tr><td>'+e(x.label||'-')+'</td><td>'+e(x.tanggal)+'</td><td>'+e(x.waktuMulai||'-')+'</td><td>'+e(x.wilayah)+'</td><td>'+e(x.materi||'-')+'</td><td>'+x.totalPeserta+'</td><td>'+x.hadir+'</td><td>'+(x.inTime||0)+'</td><td>'+(x.onTime||0)+'</td><td>'+x.hadirTerlambat+'</td><td>'+x.persentaseHadir+'%</td><td>'+(x.tercatat?'Terlaksana: ada peserta hadir':'Belum ada peserta hadir')+'</td></tr>').join('')+'</tbody></table>';
  const matrixSessions=d.sesi||[];
  if(matrixSessions.length){
    html+='<h3>Rincian Kehadiran Jamaah per Pertemuan</h3><table style="font-size:7px"><thead><tr><th>No.</th><th>Jenis Kelamin</th><th>Nama Jamaah</th><th>Kelompok</th>'+matrixSessions.map(x=>'<th>'+e(x.label||x.tanggal)+'<br>'+e(x.tanggal)+'</th>').join('')+'<th>Hadir</th><th>% Hadir</th></tr></thead><tbody>';
    (d.peserta||[]).forEach((person,index)=>{
      const bySession={};(person.statusSesi||[]).forEach(x=>bySession[x.jadwalId ? 'JAD:'+x.jadwalId : x.tanggal+'|'+x.wilayah]=x);
      const cells=matrixSessions.map(session=>{
        if(d.tingkat==='Kelompok' && session.wilayah!==person.kelompok)return '<td>—</td>';
        const item=bySession[session.jadwalId ? 'JAD:'+session.jadwalId : session.tanggal+'|'+session.wilayah];
        if(!item)return '<td>—</td>';
        if(item.status==='Hadir')return '<td>H — '+e(item.ketepatanWaktu||'On Time')+(item.waktuHadir?'<br>'+e(item.waktuHadir):'')+'</td>';
        if(item.status==='Izin')return '<td>I — Izin</td>';
        if(item.status==='Sakit')return '<td>S — Sakit</td>';
        return '<td>TK — Tanpa Keterangan</td>';
      }).join('');
      html+='<tr><td>'+(index+1)+'</td><td>'+e(person.gender)+'</td><td>'+e(person.nama)+'</td><td>'+e(person.kelompok)+'</td>'+cells+'<td>'+person.hadir+'</td><td>'+person.persentaseHadir+'%</td></tr>';
    });
    html+='</tbody></table>';
  }
  genders.forEach(g=>{const people=(d.peserta||[]).filter(x=>x.gender===g);if(!people.length)return;html+='<h3>Daftar Jamaah '+e(g)+'</h3>';['Caberawit','APR/AR','Usman','Dewasa'].forEach(level=>{const rows=people.filter(x=>x.jenjang===level);if(!rows.length)return;html+='<h4>Jenjang '+e(level)+'</h4>';[...new Set(rows.map(x=>x.kelompok))].sort((a,b)=>a.localeCompare(b,'id')).forEach(group=>{const groupRows=rows.filter(x=>x.kelompok===group);html+='<h4>Kelompok '+e(group)+'</h4><table><thead><tr><th>No.</th><th>ID Jamaah</th><th>Nama</th><th>Hadir</th><th>In Time</th><th>On Time</th><th>Terlambat</th><th>Izin</th><th>Sakit</th><th>Tidak Hadir</th><th>% Hadir</th><th>Aktif</th></tr></thead><tbody>'+groupRows.map((x,i)=>'<tr><td>'+(i+1)+'</td><td>'+e(x.id)+'</td><td>'+e(x.nama)+'</td><td>'+x.hadir+'</td><td>'+(x.inTime||0)+'</td><td>'+(x.onTime||0)+'</td><td>'+x.hadirTerlambat+'</td><td>'+x.izin+'</td><td>'+x.sakit+'</td><td>'+x.tk+'</td><td>'+x.persentaseHadir+'%</td><td>'+(x.aktif?'Ya':'Tidak')+'</td></tr>').join('')+'</tbody></table>';});});});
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
  try{const d=currentDetailedRecap;if(!d)throw new Error('Tampilkan rekap acara terlebih dahulu.');if(!window.XLSX)throw new Error('Pustaka Excel belum termuat. Periksa koneksi internet lalu muat ulang halaman.');
    const wb=XLSX.utils.book_new();
    const summary=[['LAPORAN REKAPITULASI KEHADIRAN JAMAAH — '+getRecapPeriodTitle(d)],['Nama Acara',d.namaAcara],['Kegiatan',d.jenis],['Tingkat',d.tingkat],...(d.kelompok?[['Nama Kelompok',d.kelompok]]:[]),['Periode',d.periodeLabel],['Tanggal Dokumen',d.tanggalUnduh],['Nama Kitab/Materi',(d.materi||[]).join('; ')||'Tidak tercatat'],[],['Ringkasan','Jumlah'],['Total Jamaah Terdaftar',d.totalJamaahTerdaftar],['Rata-rata Kehadiran per Sesi (%)',d.rataRataKehadiranPerSesi],['Jamaah Aktif/Sering Hadir',d.jumlahAktif],['Jumlah Sesi',d.jumlahSesi],['Jumlah Jadwal Amrin Jami’',d.jadwalTerdaftar],['Acara Terlaksana (ada peserta hadir)',d.jumlahTerlaksana],['Jadwal Belum Ada Peserta Hadir',d.jadwalTanpaCatatan],['Total In Time',d.totalStatus.inTime||0],['Total On Time',d.totalStatus.onTime||0],['Total Terlambat',d.totalStatus.hadirTerlambat||0],['Hadir via SDC (termasuk dalam Total Hadir)',d.totalStatus.hadirSDC||0],['Total Hadir',d.totalStatus.hadir],['Total Izin',d.totalStatus.izin],['Total Sakit',d.totalStatus.sakit],['Total TK — Tanpa Keterangan',d.totalStatus.tk],[],['Rekap Gender','Peserta Layak','% Peserta','Kewajiban','Hadir','% Hadir'],...(d.ringkasanGender||[]).map(g=>[g.gender,g.jumlahJamaah,g.persentaseJumlah/100,g.totalKewajibanHadir,g.jumlah?.hadir||0,(g.persentase?.hadir||0)/100]),[],['Definisi Jamaah Aktif',d.definisiAktif]];
    const ws0=XLSX.utils.aoa_to_sheet(summary);autoFitExcelColumns(ws0,summary);const genderHeaderRow=summary.findIndex(row=>row[0]==='Rekap Gender')+1;if(genderHeaderRow>0){for(let r=genderHeaderRow+1;r<=genderHeaderRow+3;r++){if(ws0['C'+r])ws0['C'+r].z='0.00%';if(ws0['F'+r])ws0['F'+r].z='0.00%';}}XLSX.utils.book_append_sheet(wb,ws0,'Ringkasan');
    const sess=[['Nama Pertemuan','Tanggal','Waktu Mulai','Wilayah/Kelompok','Materi','Peserta Sasaran','Hadir','In Time','On Time','Terlambat','Persentase Hadir','Status Catatan']];(d.sesi||[]).forEach(x=>sess.push([x.label||'',x.tanggal,x.waktuMulai||'',x.wilayah,x.materi||'',x.totalPeserta,x.hadir,x.inTime||0,x.onTime||0,x.hadirTerlambat,x.persentaseHadir/100,x.tercatat?'Ada catatan':'Belum ada catatan']));
    const ws1=XLSX.utils.aoa_to_sheet(sess);autoFitExcelColumns(ws1,sess);if(sess.length>1)for(let r=2;r<=sess.length;r++)ws1['K'+r].z='0.00%';XLSX.utils.book_append_sheet(wb,ws1,'Intensitas Acara');
    const detail=[['Gender','Jenjang','ID Jamaah','Nama Jamaah','Kelompok','Hadir','In Time','On Time','Terlambat','Izin','Sakit','Tidak Hadir','Total Catatan','% Hadir','Status Aktif']];(d.peserta||[]).forEach(x=>detail.push([x.gender,x.jenjang,x.id,x.nama,x.kelompok,x.hadir,x.inTime||0,x.onTime||0,x.hadirTerlambat,x.izin,x.sakit,x.tk,{f:`SUM(F${detail.length+1},J${detail.length+1}:L${detail.length+1})`},x.persentaseHadir/100,x.aktif?'Aktif':'Belum aktif']));
    const ws2=XLSX.utils.aoa_to_sheet(detail);autoFitExcelColumns(ws2,detail);
    if(detail.length>1){const last=detail.length;const totalRow=last+1;ws2['A'+totalRow]={v:'TOTAL',t:'s'};['F','G','H','I','J','K','L','M'].forEach(col=>ws2[col+totalRow]={f:`SUM(${col}2:${col}${last})`});ws2['N'+totalRow]={f:`IFERROR(SUM(F2:F${last})/SUM(M2:M${last}),0)`,z:'0.00%'};}
    for(let r=2;r<=detail.length;r++)ws2['N'+r].z='0.00%';XLSX.utils.book_append_sheet(wb,ws2,'Rincian Peserta');
    const matrixSessions=d.sesi||[];
    const matrixHeaders=['No.','Jenis Kelamin','ID Jamaah','Nama Jamaah','Kelompok',...matrixSessions.map(x=>(x.label||'Pertemuan')+' ('+x.tanggal+')'),'Total Hadir','In Time','On Time','Terlambat','Izin','Sakit','Tidak Hadir','% Hadir'];
    const matrix=[matrixHeaders];
    (d.peserta||[]).forEach((person,index)=>{
      const bySession={};(person.statusSesi||[]).forEach(x=>bySession[x.jadwalId ? 'JAD:'+x.jadwalId : x.tanggal+'|'+x.wilayah]=x);
      const cells=matrixSessions.map(session=>{
        if(d.tingkat==='Kelompok'&&session.wilayah!==person.kelompok)return '—';
        const item=bySession[session.jadwalId ? 'JAD:'+session.jadwalId : session.tanggal+'|'+session.wilayah];
        if(!item)return '—';
        if(item.status==='Hadir')return 'H • '+(item.ketepatanWaktu||'On Time')+(item.waktuHadir?'\n'+item.waktuHadir:'');
        if(item.status==='Izin')return 'I';
        if(item.status==='Sakit')return 'S';
        return 'TK';
      });
      matrix.push([index+1,person.gender,person.id,person.nama,person.kelompok,...cells,person.hadir,person.inTime||0,person.onTime||0,person.hadirTerlambat,person.izin,person.sakit,person.tk,person.persentaseHadir/100]);
    });
    const wsMatrix=XLSX.utils.aoa_to_sheet(matrix);autoFitExcelColumns(wsMatrix,matrix);if(matrix.length>1){const matrixPctCol=XLSX.utils.encode_col(matrixHeaders.length-1);for(let r=2;r<=matrix.length;r++)if(wsMatrix[matrixPctCol+r])wsMatrix[matrixPctCol+r].z='0.00%';}
    XLSX.utils.book_append_sheet(wb,wsMatrix,'Matriks Kehadiran');
    const groupRows=[['Kelompok','Total Jamaah','Hadir','Izin','Sakit','Tidak Hadir','Jamaah Aktif']];(d.ringkasanKelompok||[]).forEach(x=>groupRows.push([x.kelompok,x.total,x.hadir,x.izin,x.sakit,x.tk,x.aktif]));const ws3=XLSX.utils.aoa_to_sheet(groupRows);autoFitExcelColumns(ws3,groupRows);XLSX.utils.book_append_sheet(wb,ws3,'Rekap Kelompok');
    const levelRows=[['Jenjang Usia','Peserta Unik','Wajib Hadir (per sesi)','Hadir','Izin','Sakit','TK','Persentase Kehadiran','Jamaah Aktif']];(d.ringkasanJenjang||[]).forEach(x=>levelRows.push([x.jenjang,x.total,x.wajibHadir||0,x.hadir,x.izin,x.sakit,x.tk,(x.persentaseHadir||0)/100,x.aktif]));const ws4=XLSX.utils.aoa_to_sheet(levelRows);autoFitExcelColumns(ws4,levelRows);for(let r=2;r<=levelRows.length;r++)if(ws4['H'+r])ws4['H'+r].z='0.00%';XLSX.utils.book_append_sheet(wb,ws4,'Rekap Jenjang');
    const filename='HADIRKUTERTIB-Rekap-'+String(d.namaAcara).replace(/[^a-z0-9]+/gi,'-')+'-'+d.tanggalMulai+'-'+d.tanggalSelesai+'.xlsx';XLSX.writeFile(wb,filename);if($('exportMessage'))$('exportMessage').textContent='File Excel berhasil dibuat dengan lebar kolom otomatis dan rumus total.';
  }catch(e){if($('exportMessage'))$('exportMessage').textContent=e.message;}
}

function toggleEventGroupDetail(index) {
  const row = $('eventGroupDetail' + index);
  if (!row) return;
  row.style.display = row.style.display === 'none' ? 'table-row' : 'none';
}

function esc(s) { return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
let selectedRecapPerson = null; // kompatibilitas dengan alur lama
let selectedRecapPeople = [];

function updateRecapOptions() {
selectedRecapPerson = null;
selectedRecapPeople = [];
if ($('recapSearch')) $('recapSearch').value = '';
if ($('recapSearchDropdown')) { $('recapSearchDropdown').innerHTML = ''; $('recapSearchDropdown').style.display = 'none'; }
renderSelectedRecapPeople();
$('personalRecapResult').innerHTML = '';
}

function renderSelectedRecapPeople() {
const wrap = $('selectedRecapPeople');
if (!wrap) return;
wrap.innerHTML = '';
selectedRecapPeople.forEach((person, index) => {
  const chip = document.createElement('span');
  chip.className = 'badge rounded-pill text-bg-success d-inline-flex align-items-center gap-2 py-2 px-3';
  const label = document.createElement('span');
  label.textContent = `${person.nama} • ${person.id}`;
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'btn-close btn-close-white';
  remove.setAttribute('aria-label', `Hapus ${person.nama} dari pilihan`);
  remove.style.fontSize = '.62rem';
  remove.addEventListener('click', () => {
    selectedRecapPeople.splice(index, 1);
    renderSelectedRecapPeople();
  });
  chip.append(label, remove);
  wrap.appendChild(chip);
});
}

function addRecapPerson(person) {
if (!person) return;
const exists = selectedRecapPeople.some(x => String(x.id) === String(person.id));
if (!exists) selectedRecapPeople.push(person);
selectedRecapPerson = person;
if ($('recapSearch')) $('recapSearch').value = '';
if ($('recapSearchDropdown')) { $('recapSearchDropdown').innerHTML = ''; $('recapSearchDropdown').style.display = 'none'; }
renderSelectedRecapPeople();
}

function filterRecapParticipants() {
const input = $('recapSearch');
const dropdown = $('recapSearchDropdown');
const query = String(input.value || '').trim().toLowerCase();
selectedRecapPerson = null;
const data = $('recapType').value === 'tamu' ? tamuData : jamaahData;
dropdown.innerHTML = '';
if (query.length < 1) { dropdown.style.display = 'none'; return; }
const genderFilter=$('recapGenderFilter')?.value||'';
const matches = data.filter(person => hkGenderMatches(person,genderFilter) && (
String(person.nama || '').toLowerCase().includes(query) ||
String(person.id || '').toLowerCase().includes(query)
)).slice(0, 20);
if (!matches.length) {
const empty = document.createElement('div'); empty.className = 'list-group-item small text-muted'; empty.textContent = 'Nama atau ID tidak ditemukan.'; dropdown.appendChild(empty);
} else {
matches.forEach(person => {
const option = document.createElement('button'); option.type = 'button'; option.className = 'list-group-item list-group-item-action';
const alreadyAdded = selectedRecapPeople.some(x => String(x.id) === String(person.id));
option.textContent = `${person.nama} — ${person.id}${person.kelompok ? ' • ' + person.kelompok : (person.asalDesa ? ' • ' + person.asalDesa : '')}${alreadyAdded ? ' ✓ Dipilih' : ' + Tambahkan'}`;
option.disabled = alreadyAdded;
option.addEventListener('click', () => addRecapPerson(person));
dropdown.appendChild(option);
});
}
dropdown.style.display = 'block';
}

function updatePersonalRecapPeriodInput() {
  const mode = $('recapPeriod')?.value || 'semua';
  const wrap = $('recapPeriodInput'); if (!wrap) return;
  if (mode === 'bulan') {
    const now = new Date(); const month = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`;
    wrap.innerHTML = `<input id="recapPeriodValue" type="month" class="form-control" value="${month}" aria-label="Pilih bulan">`;
  } else if (mode === 'tahun') {
    const year = new Date().getFullYear();
    const options = Array.from({length: 16}, (_, i) => year - i).map(y => `<option value="${y}" ${y===year?'selected':''}>${y}</option>`).join('');
    wrap.innerHTML = `<select id="recapPeriodValue" class="form-select" aria-label="Pilih tahun"><option value="">Pilih tahun</option>${options}</select>`;
  } else if (mode === 'rentang') {
    wrap.innerHTML = '<div class="recap-date-range"><input id="recapDateStart" type="date" class="form-control" aria-label="Tanggal mulai"><input id="recapDateEnd" type="date" class="form-control" aria-label="Tanggal selesai"></div>';
  } else wrap.innerHTML = '';
}
function updatePersonalRecapFilterOptions() {
  const group = $('recapGroup'), kind = $('recapKind'), event = $('recapEvent');
  const oldGroup=group?.value||'', oldKind=kind?.value||'', oldEvent=event?.value||'';
  const groups = [...new Set((jamaahData||[]).map(x=>String(x.kelompok||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'id'));
  if (group) {
    group.innerHTML='<option value="">Semua Kelompok</option>'+groups.map(x=>`<option value="${esc(x)}">${esc(x)}</option>`).join('');
    if(groups.includes(oldGroup)) group.value=oldGroup;
  }
  const kinds = [...new Set(['Pengajian', ...(events?.desa||[]).map(x=>String(x||'').trim()).filter(Boolean)])].sort((a,b)=>a.localeCompare(b,'id'));
  if (kind) {
    kind.innerHTML='<option value="">Semua Jenis Kegiatan</option>'+kinds.map(x=>`<option value="${esc(x)}">${esc(x)}</option>`).join('');
    if(kinds.includes(oldKind)) kind.value=oldKind;
  }
  const names = new Set((events?.kelompok||[]).map(x=>String(x||'').trim()).filter(Boolean));
  Object.values(events?.desaAcara||{}).forEach(obj=>Object.keys(obj||{}).forEach(x=>names.add(String(x).trim())));
  const eventNames=[...names].filter(Boolean).sort((a,b)=>a.localeCompare(b,'id'));
  if (event) {
    event.innerHTML='<option value="">Semua Acara</option>'+eventNames.map(x=>`<option value="${esc(x)}">${esc(x)}</option>`).join('');
    if(eventNames.includes(oldEvent)) event.value=oldEvent;
  }
}
function filterPersonalRecapRows(rows) {
  const level=$('recapLevel')?.value||'', group=$('recapGroup')?.value||'', kind=$('recapKind')?.value||'', event=$('recapEvent')?.value||'';
  const mode=$('recapPeriod')?.value||'semua';
  let start='',end='',value=$('recapPeriodValue')?.value||'';
  if(mode==='bulan' && value){start=value+'-01';const [y,m]=value.split('-').map(Number);const last=new Date(y,m,0);end=`${last.getFullYear()}-${String(last.getMonth()+1).padStart(2,'0')}-${String(last.getDate()).padStart(2,'0')}`;}
  else if(mode==='tahun' && value){start=value+'-01-01';end=value+'-12-31';}
  else if(mode==='rentang'){start=$('recapDateStart')?.value||'';end=$('recapDateEnd')?.value||'';}
  return rows.filter(x=>{
    if(level && x.tingkat!==level)return false;
    if(group && String(x.kelompok||'')!==group)return false;
    if(kind && String(x.jenisKegiatan||'')!==kind)return false;
    if(event && String(x.acara||'')!==event)return false;
    if(mode!=='semua'){
      if(!start||!end||start>end)return false;
      if(!x.tanggal||x.tanggal<start||x.tanggal>end)return false;
    }
    return true;
  });
}
function loadPersonalRecap() {
  const type = $('recapType').value;
  const typed = String($('recapSearch').value || '').trim();
  const data = type === 'tamu' ? tamuData : jamaahData;
  if (typed) { const person = selectedRecapPerson || findIn(data, typed); if (person) addRecapPerson(person); }
  if (!selectedRecapPeople.length) { msg('personalRecapResult', 'Cari nama peserta, lalu pilih satu atau beberapa orang dari daftar saran.', false); return; }
  const result = $('personalRecapResult');
  result.innerHTML = '<div class="small text-muted mb-2">Memuat rekap ' + selectedRecapPeople.length + ' peserta...</div>';
  const people = selectedRecapPeople.slice();
  const all = []; let completed = 0;
  people.forEach((person) => {
    gas.run.withSuccessHandler(r => {
      all.push({person, data:r}); completed++;
      if(completed===people.length){
        const allRows=all.flatMap(x=>x.data.riwayat||[]);
        result.innerHTML='';
        all.forEach(({person,data:r})=>{
          const filtered=filterPersonalRecapRows(r.riwayat||[]);
          const counts={Hadir:0,Izin:0,Sakit:0}; filtered.forEach(x=>{if(counts[x.status]!==undefined)counts[x.status]++;});
          const card=document.createElement('div'); card.className='border rounded-3 p-3 mb-3 bg-body';
          let h='<div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2"><b>'+esc(r.peserta.nama)+' ('+esc(r.peserta.id)+')</b><span class="small">Hadir: '+counts.Hadir+' | Izin: '+counts.Izin+' | Sakit: '+counts.Sakit+'</span></div>';
          h+='<div class="table-responsive"><table class="table table-sm table-striped align-middle"><thead><tr><th>Tanggal</th><th>Tingkat</th><th>Kelompok</th><th>Jenis Kegiatan</th><th>Acara</th><th>Status</th><th>Waktu Hadir</th><th>Waktu Input</th><th>Jenis Input / Alasan</th><th>Ketepatan Waktu</th><th>Keterangan</th></tr></thead><tbody>';
          filtered.forEach(x=>h+='<tr><td>'+esc(x.tanggal)+'</td><td>'+esc(x.tingkat||'-')+'</td><td>'+esc(x.kelompok||'-')+'</td><td>'+esc(x.jenisKegiatan||'-')+'</td><td>'+esc(x.acara)+'</td><td>'+esc(x.status)+'</td><td>'+esc(x.waktu||'-')+'</td><td>'+esc(x.waktuInput||'-')+'</td><td>'+esc(x.jenisInput||'Normal/Lama')+(x.alasanSusulan?'<br><small>'+esc(x.alasanSusulan)+'</small>':'')+'</td><td>'+esc(x.ketepatanWaktu||'-')+'</td><td>'+esc(x.keterangan)+'</td></tr>');
          if(!filtered.length)h+='<tr><td colspan="11" class="text-center text-muted">Tidak ada riwayat yang sesuai dengan filter.</td></tr>';
          h+='</tbody></table></div>'; card.innerHTML=h; result.appendChild(card);
        });
        if($('exportSource')&&$('exportSource').value==='perorangan')updateExportColumns();
      }
    }).withFailureHandler(e=>{
      completed++; const card=document.createElement('div');card.className='alert alert-danger';card.textContent='Gagal memuat '+person.nama+': '+(e&&e.message?e.message:'Terjadi kesalahan');result.appendChild(card);
    }).getPersonalAttendance(type, person.id, token());
  });
}


/* --- REKAP IZIN & SAKIT --- */
let permissionRecapData = null;
let permissionRecapMode = 'events';
function initPermissionRecapFilters() {
  const now = new Date();
  const today = now.toLocaleDateString('en-CA', {timeZone:'Asia/Jakarta'});
  const first = today.slice(0,8) + '01';
  if ($('permRecapStart') && !$('permRecapStart').value) $('permRecapStart').value = first;
  if ($('permRecapEnd') && !$('permRecapEnd').value) $('permRecapEnd').value = today;
  const groups = [...new Set([...(jamaahData||[]).map(x=>x.kelompok), ...(tamuData||[]).map(x=>x.asalDesa)].filter(Boolean))].sort((a,b)=>a.localeCompare(b,'id'));
  const group = $('permRecapGroup'); if (group) { const old=group.value; group.innerHTML='<option value="">Semua Kelompok</option>'; groups.forEach(x=>group.add(new Option(x,x))); group.value=old; }
  const kinds = events ? [...new Set([...(events.desa||[]), 'Piket', 'Forum Musyawaroh'].filter(Boolean))] : [];
  const kind = $('permRecapKind'); if (kind) { const old=kind.value; kind.innerHTML='<option value="">Semua Jenis</option>'; kinds.forEach(x=>kind.add(new Option(x,x))); kind.value=old; }
  const eventNames = new Set();
  if (events) { Object.values(events.desaAcara||{}).forEach(obj=>Object.keys(obj||{}).forEach(x=>eventNames.add(x))); (events.kelompok||[]).forEach(x=>eventNames.add(x)); }
  const event = $('permRecapEvent'); if (event) { const old=event.value; event.innerHTML='<option value="">Semua Acara</option>'; [...eventNames].sort((a,b)=>a.localeCompare(b,'id')).forEach(x=>event.add(new Option(x,x))); event.value=old; }
}
function setPermissionRecapMode(mode) {
  permissionRecapMode = mode === 'people' ? 'people' : 'events';
  $('permRecapModeEvents')?.classList.toggle('btn-success', permissionRecapMode==='events');
  $('permRecapModeEvents')?.classList.toggle('btn-outline-success', permissionRecapMode!=='events');
  $('permRecapModePeople')?.classList.toggle('btn-success', permissionRecapMode==='people');
  $('permRecapModePeople')?.classList.toggle('btn-outline-success', permissionRecapMode!=='people');
  if (permissionRecapData) renderPermissionRecap();
}
function loadPermissionRecap() {
  const start=$('permRecapStart')?.value||'', end=$('permRecapEnd')?.value||'';
  const result=$('permissionRecapResult');
  if (!start || !end || start>end) { result.innerHTML='<div class="alert alert-warning">Periksa tanggal mulai dan tanggal selesai.</div>'; return; }
  result.innerHTML='<div class="text-muted small"><span class="spinner-border spinner-border-sm me-2"></span>Memuat rekap izin dan sakit...</div>';
  const p={token:token(),tanggalMulai:start,tanggalSelesai:end,status:$('permRecapStatus').value,jenisPeserta:$('permRecapType').value,tingkat:$('permRecapLevel').value,kelompok:$('permRecapGroup').value,jenisKegiatan:$('permRecapKind').value,namaAcara:$('permRecapEvent').value,cari:$('permRecapSearch').value,jenisKelamin:$('permRecapGender')?.value||''};
  gas.run.withSuccessHandler(data=>{permissionRecapData=data||null;renderPermissionRecap();}).withFailureHandler(e=>{permissionRecapData=null;result.innerHTML='<div class="alert alert-danger">'+esc(e&&e.message?e.message:'Gagal memuat rekap izin dan sakit.')+'</div>';}).getPermissionRecapReport(p);
}
function renderPermissionRecap() {
  const d=permissionRecapData, root=$('permissionRecapResult'); if(!d||!root)return;
  let out='<div class="row g-2 mb-3">'+[
    ['Total Catatan',d.totalCatatan],['Izin',d.totalIzin],['Sakit',d.totalSakit],['Peserta',d.totalPeserta]
  ].map((x,i)=>'<div class="col-6 col-md-3"><div class="border rounded-3 p-3 h-100"><div class="small text-muted">'+x[0]+'</div><div class="fs-4 fw-bold">'+x[1]+'</div></div></div>').join('')+'</div>';
  out+='<div class="small text-muted mb-2">Periode '+esc(d.tanggalMulai)+' s.d. '+esc(d.tanggalSelesai)+' · '+(permissionRecapMode==='events'?'Satu baris per kejadian':'Satu ringkasan per peserta')+'</div>';
  if(permissionRecapMode==='events') {
    out+='<div class="table-responsive"><table class="table table-sm table-striped table-hover align-middle"><thead><tr><th>Tanggal</th><th>Nama / ID</th><th>Jenis Peserta</th><th>Kelompok / Asal</th><th>Acara</th><th>Status</th><th>Alasan / Keterangan</th></tr></thead><tbody>';
    (d.catatan||[]).forEach(x=>{out+='<tr><td class="text-nowrap">'+esc(x.tanggal)+'</td><td><b>'+esc(x.nama)+'</b><br><small class="text-muted">'+esc(x.id)+'</small></td><td>'+esc(x.jenisPeserta)+'</td><td>'+esc(x.kelompok)+'</td><td>'+esc(x.acara)+'<br><small class="text-muted">'+esc(x.tingkat)+' · '+esc(x.jenisKegiatan)+'</small></td><td><span class="badge '+(x.status==='Izin'?'text-bg-warning':'text-bg-danger')+'">'+esc(x.status)+'</span></td><td style="min-width:180px;white-space:pre-wrap">'+esc(x.alasan||'Tidak ada alasan yang tercatat')+'</td></tr>';});
    if(!d.catatan.length)out+='<tr><td colspan="7" class="text-center text-muted py-4">Tidak ada catatan izin atau sakit sesuai filter.</td></tr>';
    out+='</tbody></table></div>';
  } else {
    out+='<div class="accordion" id="permissionRecapPeople">';
    (d.perJamaah||[]).forEach((p,i)=>{const id='permPerson'+i;out+='<div class="accordion-item"><h2 class="accordion-header"><button class="accordion-button collapsed" type="button" data-bs-toggle="collapse" data-bs-target="#'+id+'"><span class="flex-grow-1"><b>'+esc(p.nama)+'</b> <small class="text-muted">('+esc(p.id)+') · '+esc(p.jenisPeserta)+' · '+esc(p.kelompok)+'</small></span><span class="small text-nowrap me-2">Izin '+p.totalIzin+' · Sakit '+p.totalSakit+'</span></button></h2><div id="'+id+'" class="accordion-collapse collapse" data-bs-parent="#permissionRecapPeople"><div class="accordion-body"><div class="table-responsive"><table class="table table-sm"><thead><tr><th>Tanggal</th><th>Acara</th><th>Status</th><th>Alasan / Keterangan</th></tr></thead><tbody>';
      p.catatan.forEach(x=>{out+='<tr><td>'+esc(x.tanggal)+'</td><td>'+esc(x.acara)+'</td><td>'+esc(x.status)+'</td><td style="white-space:pre-wrap">'+esc(x.alasan||'Tidak ada alasan yang tercatat')+'</td></tr>';});
      out+='</tbody></table></div></div></div></div>';});
    if(!d.perJamaah.length)out+='<div class="text-center text-muted py-4">Tidak ada peserta dengan catatan izin atau sakit sesuai filter.</div>';
    out+='</div>';
  }
  root.innerHTML=out;
}
function exportPermissionRecapExcel() {
  const d=permissionRecapData; if(!d){msg('permissionRecapResult','Tampilkan rekap terlebih dahulu.',false);return;}
  if(typeof XLSX==='undefined'){msg('permissionRecapResult','Fitur Excel belum tersedia pada halaman ini.',false);return;}
  const rows=(d.catatan||[]).map(x=>({'Tanggal':x.tanggal,'ID Peserta':x.id,'Nama':x.nama,'Jenis Peserta':x.jenisPeserta,'Kelompok / Asal Desa':x.kelompok,'Tingkat':x.tingkat,'Jenis Kegiatan':x.jenisKegiatan,'Acara':x.acara,'Status':x.status,'Alasan / Keterangan':x.alasan,'Waktu Input':x.waktuInput,'Jenis Input':x.jenisInput}));
  const ws=XLSX.utils.json_to_sheet(rows); const wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb,ws,'Rekap Izin Sakit');
  ws['!cols']=[{wch:13},{wch:14},{wch:26},{wch:16},{wch:22},{wch:14},{wch:22},{wch:30},{wch:12},{wch:48},{wch:14},{wch:18}];
  XLSX.writeFile(wb,'HADIRKUTERTIB-Rekap-Izin-Sakit-'+d.tanggalMulai+'-'+d.tanggalSelesai+'.xlsx');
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
function selectAmrinRegion(region) {
  const select = $('amrinRegionSelect');
  if (!select || ![...select.options].some(option => option.value === region)) return;
  select.value = region;
  onAmrinRegionChange();
}
function onAmrinRegionChange() {
  const region = $('amrinRegionSelect').value;
  amrinUnlockedRegion = region;
  document.querySelectorAll('.amrin-region-chip').forEach(button => {
    const active = button.dataset.region === region;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  $('amrinCalendarCard').classList.toggle('hidden', !region);
  if (!region) return;
  $('amrinActiveRegionTitle').textContent = 'Jadwal: ' + region;
  fetchAndRenderCalendar();
}
function unlockAmrinRegion() { onAmrinRegionChange(); }
// UPDATE: status-message tidak lagi menggandakan dialog umum.
// Pesan kosong hanya membersihkan status; progres bertahap tetap inline;
// hasil akhir/error tampil satu kali melalui dialog pusat.
function msg(id, text, ok) {
  const e = $(id);
  const cleanText = String(text == null ? '' : text).trim();
  if (e) {
    e.textContent = '';
    e.style.display = 'none';
    e.classList.remove('alert-success', 'alert-danger', 'alert-warning', 'alert-info');
  }
  if (!cleanText) return;
  if (/^Memproses\b/i.test(cleanText) && e) {
    e.textContent = cleanText;
    e.className = 'status-message text-success small';
    e.style.display = 'block';
    return;
  }
  showToast(ok ? 'Berhasil' : 'Terjadi kesalahan', cleanText, ok ? 'success' : 'danger');
}
// UPDATE: Memuat jadwal kalender dengan indikator ringan dan proteksi respons berurutan.
function fetchAndRenderCalendar() {
  if (!amrinUnlockedRegion) return;

  const requestId = ++amrinCalendarRequestId;
  const loading = $('amrinCalendarLoading');
  if (loading) {
    loading.classList.remove('d-none');
    loading.setAttribute('aria-hidden', 'false');
  }

  // Kalender yang sudah tampil tidak dikosongkan selama data baru diminta.
  gas.run.withSuccessHandler(data => {
    if (requestId !== amrinCalendarRequestId) return;
    amrinEventsData = Array.isArray(data) ? data : [];
    renderCalendar();
    refreshAmrinPlaceOptions();
    if (loading) {
      loading.classList.add('d-none');
      loading.setAttribute('aria-hidden', 'true');
    }
  }).withFailureHandler(error => {
    if (requestId !== amrinCalendarRequestId) return;
    if (loading) {
      loading.classList.add('d-none');
      loading.setAttribute('aria-hidden', 'true');
    }
    showToast(
      'Jadwal gagal dimuat',
      (error && error.message) || 'Periksa koneksi lalu coba kembali.',
      'danger'
    );
  }).getJadwalAmrin(amrinUnlockedRegion);
}
function changeMonth(offset) {
  currentCalDate.setDate(1);
  currentCalDate.setMonth(currentCalDate.getMonth() + offset);
  const selectedParts = String(selectedAmrinDate || '').split('-');
  if (selectedParts.length !== 3 || Number(selectedParts[0]) !== currentCalDate.getFullYear() || Number(selectedParts[1]) !== currentCalDate.getMonth() + 1) {
    selectedAmrinDate = `${currentCalDate.getFullYear()}-${String(currentCalDate.getMonth()+1).padStart(2,'0')}-01`;
  }
  renderCalendar();
}
// UPDATE: klik tanggal hanya memilih tanggal dan memperbarui panel agenda di bawah kalender.
function selectAmrinCalendarDate(dateStr) {
  selectedAmrinDate = dateStr;
  renderCalendar();
  renderAmrinSelectedAgenda();
}
function renderAmrinSelectedAgenda() {
  const label = $('amrinSelectedDateLabel');
  const list = $('amrinSelectedAgendaList');
  if (!label || !list || !selectedAmrinDate) return;
  const parts = selectedAmrinDate.split('-').map(Number);
  const date = new Date(parts[0], parts[1]-1, parts[2]);
  const dateLabel = date.toLocaleDateString('id-ID', { weekday:'long', day:'numeric', month:'long', year:'numeric' });
  label.textContent = dateLabel;
  const events = (amrinEventsData || []).filter(event => event.tanggal === selectedAmrinDate)
    .sort((a,b) => String(a.waktuMulai || '').localeCompare(String(b.waktuMulai || '')) || String(a.sesiKe || '').localeCompare(String(b.sesiKe || '')));
  if (!events.length) {
    list.innerHTML = '<div class="amrin-agenda-empty"><i class="bi bi-calendar2-plus"></i><span>Belum ada kegiatan pada tanggal ini.</span><span class="small">Gunakan tombol Tambah Jadwal untuk membuat agenda.</span></div>';
    return;
  }
  list.innerHTML = events.map(event => {
    const color = /^#[0-9a-fA-F]{6}$/.test(event.warna || '') ? event.warna : '#059669';
    const time = `${esc(event.waktuMulai || 'Waktu belum diatur')}${event.waktuSelesai ? ' – ' + esc(event.waktuSelesai) : ''}`;
    return `<article class="amrin-agenda-item" style="--agenda-color:${color}">
      <div class="amrin-agenda-time">${time}${event.sesiKe ? ` <span class="amrin-agenda-session">Sesi ${esc(event.sesiKe)}</span>` : ''}</div>
      <div class="amrin-agenda-event-title">${esc(event.namaAcara || 'Kegiatan')}</div>
      <div class="amrin-agenda-meta">${esc(event.tingkatKegiatan || '-')} · ${esc(event.tempat || 'Tempat belum ditentukan')}</div>
      ${event.materi ? `<div class="amrin-agenda-meta">Materi: ${esc(event.materi)}</div>` : ''}
      <div class="amrin-agenda-actions"><button type="button" class="btn btn-sm btn-outline-success" onclick="editAmrinSchedule('${esc(event.id)}')"><i class="bi bi-pencil"></i> Edit</button><button type="button" class="btn btn-sm btn-outline-danger" onclick="deleteAmrinSchedule('${esc(event.id)}')"><i class="bi bi-trash"></i> Hapus</button></div>
    </article>`;
  }).join('');
}
function addAmrinScheduleForSelectedDate() {
  if (!selectedAmrinDate) return;
  openAmrinModal(selectedAmrinDate, []);
}
function renderCalendar() {
  const year=currentCalDate.getFullYear(), month=currentCalDate.getMonth();
  const firstDay=new Date(year,month,1).getDay(), daysInMonth=new Date(year,month+1,0).getDate();
  const monthNames=['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
  $('calendarMonthYear').textContent=monthNames[month]+' '+year;
  const body=$('calendarDays'); body.innerHTML='';
  const today = getTodayJakartaDate();
  if (!selectedAmrinDate || !selectedAmrinDate.startsWith(`${year}-${String(month+1).padStart(2,'0')}-`)) selectedAmrinDate = today.startsWith(`${year}-${String(month+1).padStart(2,'0')}-`) ? today : `${year}-${String(month+1).padStart(2,'0')}-01`;
  // Selalu render enam baris (42 kotak) agar kalender tampil penuh dan stabil.
  for(let slot=0;slot<42;slot++){
    const day=slot-firstDay+1;
    const cell=document.createElement('div');
    if(day<1 || day>daysInMonth){cell.className='calendar-day calendar-day-empty';cell.setAttribute('aria-hidden','true');body.appendChild(cell);continue;}
    const dateStr=`${year}-${String(month+1).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
    cell.className='calendar-day'+(dateStr===today?' calendar-day-today':'')+(dateStr===selectedAmrinDate?' calendar-day-selected':'');
    const num=document.createElement('div');num.className='day-num';num.textContent=day;cell.appendChild(num);
    const dayEvents=amrinEventsData.filter(e=>e.tanggal===dateStr);
    if (dayEvents.length) {
      const markers=document.createElement('div'); markers.className='calendar-event-markers';
      dayEvents.slice(0,4).forEach(ev=>{const marker=document.createElement('span');marker.className='calendar-event-marker';marker.style.backgroundColor=/^#[0-9a-fA-F]{6}$/.test(ev.warna||'')?ev.warna:'#059669';markers.appendChild(marker);});
      cell.appendChild(markers);
      const count=document.createElement('span');count.className='calendar-event-count';count.textContent=dayEvents.length+' agenda';cell.appendChild(count);
    }
    cell.setAttribute('role','button');cell.setAttribute('tabindex','0');cell.setAttribute('aria-pressed',dateStr===selectedAmrinDate?'true':'false');cell.setAttribute('aria-label',dateStr+', '+dayEvents.length+' agenda');
    cell.addEventListener('click',()=>selectAmrinCalendarDate(dateStr));
    cell.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();selectAmrinCalendarDate(dateStr);}});
    body.appendChild(cell);
  }
  renderAmrinSelectedAgenda();
}
function openAmrinModal(dateStr, dayEvents) {
  $('amrinModalSessionMode').disabled=false; $('amrinModalSeriesSelect').disabled=false; $('amrinModalSessionNo').disabled=false;
  $('amrinModalSessionMode').value='single'; $('amrinModalSeriesSelect').value=''; $('amrinModalSessionNo').value='2'; handleAmrinSessionModeChange();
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
  $('amrinModalSessionMode').disabled=false; $('amrinModalSeriesSelect').disabled=false; $('amrinModalSessionNo').disabled=false;
  $('amrinModalScheduleId').value='';
  $('amrinModalSessionMode').value='single'; $('amrinModalSeriesSelect').value=''; $('amrinModalSessionNo').value='2';
  handleAmrinSessionModeChange();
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
// UPDATE: Kontrol rangkaian hanya digunakan saat membuat jadwal baru.
function handleAmrinSessionModeChange() {
  const mode = $('amrinModalSessionMode') ? $('amrinModalSessionMode').value : 'single';
  const seriesWrap = $('amrinModalSeriesWrap');
  const noWrap = $('amrinModalSessionNoWrap');
  if (seriesWrap) seriesWrap.classList.toggle('hidden', mode !== 'add');
  if (noWrap) noWrap.classList.toggle('hidden', mode !== 'add');
  if (mode === 'add') loadAmrinSeriesOptions();
}
function loadAmrinSeriesOptions() {
  const select = $('amrinModalSeriesSelect');
  if (!select || !amrinUnlockedRegion) return;
  select.innerHTML = '<option value="">Memuat rangkaian...</option>';
  gas.run.withSuccessHandler(list => {
    const rows = Array.isArray(list) ? list : [];
    select.innerHTML = '<option value="">Pilih rangkaian</option>';
    rows.forEach(item => {
      const option = new Option(`${item.namaAcara} — ${item.jumlahSesi} sesi (berikutnya ${item.nextSessionNo})`, item.id);
      select.add(option);
    });
    if (!rows.length) select.innerHTML = '<option value="">Belum ada rangkaian</option>';
  }).withFailureHandler(error => {
    select.innerHTML = '<option value="">Gagal memuat rangkaian</option>';
    showToast('Rangkaian gagal dimuat', error.message || 'Coba kembali.', 'danger');
  }).getAmrinScheduleSeries(amrinUnlockedRegion);
}
function schedulePayload(pin){
  const level=$('amrinModalLevel').value;
  const editing=!!$('amrinModalScheduleId').value;
  const mode=editing?'single':($('amrinModalSessionMode')?.value||'single');
  return {
    pin,wilayah:amrinUnlockedRegion,tanggal:$('amrinModalSelectedDate').value,
    tingkatKegiatan:level,jenisKegiatan:level==='Kelompok'?'Pengajian':$('amrinModalKind').value,
    namaAcara:$('amrinModalEvent').value,waktuMulai:$('amrinModalStart').value,
    waktuSelesai:$('amrinModalEnd').value,materi:$('amrinModalMateri').value,
    tempat:$('amrinModalPlace').value,keterangan:$('amrinModalNote').value,
    modeRangkaian:mode,
    idRangkaian:editing?'':(mode==='add'?$('amrinModalSeriesSelect').value:''),
    sesiKe:mode==='add'?Number($('amrinModalSessionNo').value||2):1
  };
}
function saveAmrinSchedule(){
  const pin=getAmrinPin();if(!pin)return;
  let payload, id='';
  try {
    if (amrinBatchMode) payload=collectAmrinBatchPayload(pin);
    else {
      payload=schedulePayload(pin);
      if(!payload.tanggal){showToast('Tanggal belum diisi','Pilih tanggal jadwal terlebih dahulu.','warning');return;}
      if(!payload.namaAcara){showToast('Form jadwal belum lengkap','Pilih nama acara terlebih dahulu.','warning');return;}
      if(payload.modeRangkaian==='add'&&!payload.idRangkaian){showToast('Rangkaian belum dipilih','Pilih rangkaian jadwal terlebih dahulu.','warning');return;}
      id=$('amrinModalScheduleId').value;
    }
  } catch(e) { showToast('Jadwal belum lengkap',e.message,'warning'); return; }
  const button=$('amrinSaveButton');
  setActionLoading(button,true, id ? 'Menyimpan perubahan...' : 'Menyimpan jadwal...');
  const finish=()=>setActionLoading(button,false);
  const runner=gas.run.withSuccessHandler(r=>{
    finish();
    showToast('Jadwal tersimpan',r.message||'Jadwal berhasil disimpan.','success',4200,true);
    bootstrap.Modal.getOrCreateInstance($('amrinScheduleModal')).hide();$('amrinBatchRows').innerHTML='';toggleAmrinBatchMode(false);fetchAndRenderCalendar();
  }).withFailureHandler(e=>{
    finish();
    showToast('Jadwal gagal disimpan',e.message||'Gagal menyimpan jadwal.','danger');
  });
  if (amrinBatchMode) runner.saveJadwalAmrinBatch(payload);
  else if(id) runner.updateJadwalAmrin({...payload,id});
  else runner.saveJadwalAmrin(payload);
}
// --- JADWAL OTOMATIS: template server-side + preview sebelum simpan ---
let amrinAutoPreview = [];
let amrinAutoTemplates = [];
const AMRIN_WEEKDAY_NAMES = ['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'];
function openAmrinAutoModal() {
  // UPDATE: Default tetap satu sesi; sesi kedua bersifat opsional.\n  if($('autoEnableSession2')){$('autoEnableSession2').checked=false;toggleAmrinAutoSession2();}
  if($('autoColor1'))$('autoColor1').value='#047857';if($('autoColor2'))$('autoColor2').value='#2563eb';

  if (!amrinUnlockedRegion) return;
  if (!events) { showToast('Data acara belum siap','Tunggu sampai pilihan acara selesai dimuat.','warning'); return; }
  const today = getTodayJakartaDate();
  $('autoStartDate').value = today;
  const end = new Date(today+'T12:00:00'); end.setDate(end.getDate()+30);
  $('autoEndDate').value = `${end.getFullYear()}-${String(end.getMonth()+1).padStart(2,'0')}-${String(end.getDate()).padStart(2,'0')}`;
  document.querySelectorAll('.auto-weekday').forEach(x=>x.checked=false);
  const defaultDay = amrinUnlockedRegion === 'Desa Indihiang' ? 0 : 1;
  const defaultCheck = document.querySelector('.auto-weekday[value="'+defaultDay+'"]'); if(defaultCheck) defaultCheck.checked=true;
  $('autoSaveTemplate').checked=false; $('autoTemplateName').value='';$('autoTemplateNameWrap').classList.add('hidden'); $('autoTemplateSelect').innerHTML='<option value="">Buat pola baru</option>'; 
  $('autoStartTime').value='';$('autoEndTime').value='';$('autoMateri').value='';$('autoPlace').value='';$('autoNote').value='';
  $('autoPreviewList').innerHTML='';$('autoPreviewSummary').textContent='Belum ada preview.';$('autoGenerateButton').disabled=true;amrinAutoPreview=[];
  updateAmrinAutoEventFields();
  gas.run.withSuccessHandler(list=>{
    amrinAutoTemplates=Array.isArray(list)?list:[];
    $('autoTemplateSelect').innerHTML='<option value="">Buat pola baru</option>'+amrinAutoTemplates.map(t=>`<option value="${esc(t.id)}">${esc(t.namaTemplate)}${t.namaAcara?' — '+esc(t.namaAcara):''}</option>`).join('');
  }).withFailureHandler(e=>showToast('Template belum dapat dimuat',e.message||'Silakan lanjutkan dengan pola baru.','warning')).getAmrinScheduleTemplates(amrinUnlockedRegion);
  bootstrap.Modal.getOrCreateInstance($('amrinAutoModal')).show();
}
function updateAmrinAutoEventFields() {
  const village=amrinUnlockedRegion==='Desa Indihiang';
  $('autoKindWrap').classList.toggle('hidden',!village);
  $('autoKind').innerHTML='<option value="">Pilih jenis kegiatan</option>';
  if(village)(events.desa||[]).forEach(v=>$('autoKind').add(new Option(v,v)));
  populateAmrinAutoEvents();
}
function populateAmrinAutoEvents() {
  const target=$('autoEvent');target.innerHTML='<option value="">Pilih nama acara</option>';
  if(amrinUnlockedRegion==='Desa Indihiang'){
    Object.keys((events.desaAcara||{})[$('autoKind').value]||{}).forEach(v=>target.add(new Option(v,v)));
  } else (events.kelompok||[]).forEach(v=>target.add(new Option(v,v)));
}
function toggleAutoTemplateName() { $('autoTemplateNameWrap').classList.toggle('hidden',!$('autoSaveTemplate').checked); }
function applyAmrinTemplate(id) {
  const t=amrinAutoTemplates.find(x=>x.id===id); if(!t)return;
  if(t.tingkatKegiatan==='Desa' && amrinUnlockedRegion!=='Desa Indihiang')return;
  if(t.tingkatKegiatan==='Kelompok' && amrinUnlockedRegion==='Desa Indihiang')return;
  if(t.tingkatKegiatan==='Desa'){$('autoKind').value=t.jenisKegiatan;populateAmrinAutoEvents();}
  $('autoEvent').value=t.namaAcara||'';$('autoStartTime').value=t.waktuMulai||'';$('autoEndTime').value=t.waktuSelesai||'';$('autoMateri').value=t.materi||'';$('autoPlace').value=t.tempat||'';$('autoNote').value=t.keterangan||'';
  const selected=String(t.hariMinggu||'').split(',').map(x=>x.trim());document.querySelectorAll('.auto-weekday').forEach(x=>x.checked=selected.includes(x.value));
  $('autoSaveTemplate').checked=false;amrinAutoPreview=[];$('autoPreviewList').innerHTML='';$('autoPreviewSummary').textContent='Template dimuat. Tekan Preview Jadwal.';$('autoGenerateButton').disabled=true;
}
// UPDATE: Generate mendukung satu atau dua sesi pada tanggal yang sama.
function toggleAmrinAutoSession2() {
  const enabled = $('autoEnableSession2').checked;
  $('autoSession2Fields').classList.toggle('hidden', !enabled);
}
// UPDATE: Preview memuat keterangan setiap sesi dan data visual secara lengkap.
function buildAmrinAutoPreview() {
  const start=$('autoStartDate').value,end=$('autoEndDate').value;
  const days=[...document.querySelectorAll('.auto-weekday:checked')].map(x=>Number(x.value));
  const level=amrinUnlockedRegion==='Desa Indihiang'?'Desa':'Kelompok';
  const kind=level==='Desa' ? $('autoKind').value : 'Pengajian';
  const name=$('autoEvent').value;
  if(!start||!end||end<start)throw new Error('Periode tanggal tidak valid.');
  if(days.length===0)throw new Error('Pilih minimal satu hari kegiatan.');
  if(!name)throw new Error('Pilih nama acara.');
  if(level==='Desa'&&!kind)throw new Error('Pilih jenis kegiatan Desa.');
  const note=$('autoNote').value.trim();
  const sessions=[{
    sesiKe:1,waktuMulai:$('autoStartTime').value,waktuSelesai:$('autoEndTime').value,
    materi:$('autoMateri').value.trim(),keteranganSesi:$('autoSessionLabel1').value.trim(),
    warna:$('autoColor1').value
  }];
  if($('autoEnableSession2').checked){
    sessions.push({sesiKe:2,waktuMulai:$('autoS2StartTime').value,waktuSelesai:$('autoS2EndTime').value,
      materi:$('autoS2Materi').value.trim(),keteranganSesi:$('autoSessionLabel2').value.trim(),
      warna:$('autoColor2').value});
  }
  sessions.forEach((s,i)=>{
    if(!s.waktuMulai||!s.waktuSelesai)throw new Error('Waktu mulai dan selesai sesi '+(i+1)+' wajib diisi.');
    if(s.waktuSelesai<=s.waktuMulai)throw new Error('Waktu selesai sesi '+(i+1)+' harus setelah waktu mulai.');
    if(!s.keteranganSesi)throw new Error('Keterangan sesi '+(i+1)+' wajib diisi.');
    if(i&&s.waktuMulai===sessions[0].waktuMulai)throw new Error('Waktu mulai Sesi 1 dan Sesi 2 harus berbeda.');
  });
  const a=new Date(start+'T12:00:00'),b=new Date(end+'T12:00:00');
  if((b-a)/86400000>366)throw new Error('Periode maksimal satu tahun.');
  const rows=[];
  for(const d=new Date(a);d<=b;d.setDate(d.getDate()+1)){
    if(!days.includes(d.getDay()))continue;
    const date=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
    sessions.forEach(s=>rows.push({tanggal:date,tingkatKegiatan:level,jenisKegiatan:kind,namaAcara:name,
      waktuMulai:s.waktuMulai,waktuSelesai:s.waktuSelesai,materi:s.materi,tempat:$('autoPlace').value.trim(),
      // Keterangan sesi disimpan bersama keterangan tambahan pada kolom Keterangan yang sudah ada.
      keterangan:[s.keteranganSesi,note].filter(Boolean).join(' | '),keteranganSesi:s.keteranganSesi,
      sesiKe:s.sesiKe,warna:s.warna}));
  }
  if(!rows.length)throw new Error('Tidak ada tanggal yang cocok dengan hari pilihan.');
  if(rows.length>180)throw new Error('Maksimal 180 baris jadwal termasuk seluruh sesi. Perpendek periode atau kurangi hari.');
  return rows;
}
function previewAmrinAutoSchedule() {
  try {
    amrinAutoPreview=buildAmrinAutoPreview();
    const dates=new Set(amrinAutoPreview.map(x=>x.tanggal)).size;
    $('autoPreviewSummary').textContent=amrinAutoPreview.length+' sesi jadwal pada '+dates+' tanggal untuk '+amrinUnlockedRegion+'. Periksa setiap sesi sebelum menyimpan.';
    $('autoPreviewList').innerHTML='<div class="table-responsive amrin-preview-table-wrap"><table class="table table-sm table-bordered align-middle mb-0"><thead><tr><th>Tanggal</th><th>Hari</th><th>Acara</th><th>Sesi</th><th>Keterangan Sesi</th><th>Materi</th><th>Waktu</th><th>Warna</th></tr></thead><tbody>'+amrinAutoPreview.map(x=>{
      const d=new Date(x.tanggal+'T12:00:00');
      const dateLabel=new Intl.DateTimeFormat('id-ID',{day:'2-digit',month:'short',year:'numeric'}).format(d);
      const color=/^#[0-9a-fA-F]{6}$/.test(x.warna||'')?x.warna:'#047857';
      return `<tr><td class="text-nowrap">${esc(dateLabel)}</td><td>${AMRIN_WEEKDAY_NAMES[d.getDay()]}</td><td>${esc(x.namaAcara)}</td><td><span class="amrin-preview-session">Sesi ${Number(x.sesiKe)||1}</span></td><td>${esc(x.keteranganSesi||'-')}</td><td>${esc(x.materi||'-')}</td><td class="text-nowrap">${esc(x.waktuMulai||'-')}${x.waktuSelesai?' – '+esc(x.waktuSelesai):''}</td><td><span class="amrin-color-swatch" style="background-color:${color}"></span><span class="small">${esc(color)}</span></td></tr>`;
    }).join('')+'</tbody></table></div>';
    $('autoGenerateButton').disabled=false;
  } catch(e) {
    amrinAutoPreview=[];$('autoGenerateButton').disabled=true;
    $('autoPreviewSummary').textContent=e.message||'Periksa kembali data jadwal.';
    $('autoPreviewList').innerHTML='';
    showToast('Preview belum dapat dibuat',e.message,'warning');
  }
}
function saveAmrinAutoSchedule() {
  if(!amrinAutoPreview.length){previewAmrinAutoSchedule();if(!amrinAutoPreview.length)return;}
  const pin=getAmrinPin();if(!pin)return;
  const payload={pin,wilayah:amrinUnlockedRegion,jadwal:amrinAutoPreview,hariMinggu:[...document.querySelectorAll('.auto-weekday:checked')].map(x=>Number(x.value)),simpanTemplate:$('autoSaveTemplate').checked,namaTemplate:$('autoTemplateName').value.trim()};
  if(payload.simpanTemplate && !payload.namaTemplate){showToast('Nama template belum diisi','Masukkan nama untuk menyimpan pola jadwal.','warning');return;}
  const autoButton=$('autoGenerateButton');setActionLoading(autoButton,true,'Menyimpan jadwal...');
  gas.run.withSuccessHandler(result=>{
    setActionLoading(autoButton,false);
    showToast('Jadwal otomatis tersimpan',result.message||`${result.inserted||0} jadwal ditambahkan.`, 'success',5000,true);
    bootstrap.Modal.getOrCreateInstance($('amrinAutoModal')).hide();fetchAndRenderCalendar();
  }).withFailureHandler(e=>{ setActionLoading(autoButton,false);showToast('Generate jadwal gagal',e.message||'Jadwal belum berhasil disimpan.','danger'); }).saveJadwalAmrinRecurring(payload);
}

function editAmrinSchedule(id){
  toggleAmrinBatchMode(false);
  const e=(amrinEventsData||[]).find(x=>String(x.id)===String(id));
  if(!e){showToast('Jadwal tidak ditemukan','Muat ulang kalender lalu coba edit kembali.','warning');return;}
  $('amrinModalScheduleId').value=e.id;
  $('amrinModalSelectedDate').value=e.tanggal || '';
  $('amrinModalLevel').value=e.tingkatKegiatan || (amrinUnlockedRegion==='Desa Indihiang'?'Desa':'Kelompok');
  updateAmrinModalEvents();
  if(e.tingkatKegiatan==='Desa'){
    $('amrinModalKind').value=e.jenisKegiatan || '';
    populateAmrinModalNames();
  }
  $('amrinModalEvent').value=e.namaAcara || '';
  $('amrinModalStart').value=e.waktuMulai || '';
  $('amrinModalEnd').value=e.waktuSelesai || '';
  $('amrinModalMateri').value=e.materi || '';
  $('amrinModalNote').value=e.keterangan || '';
  $('amrinModalPlace').value=e.tempat || '';
  // UPDATE: Jangan mengubah ID_Rangkaian/Sesi_Ke saat edit.
  // Backend updateJadwalAmrin mempertahankan metadata sesi yang sudah ada.
  $('amrinModalSessionMode').value='single';
  $('amrinModalSessionMode').disabled=true;
  $('amrinModalSeriesSelect').disabled=true;
  $('amrinModalSessionNo').disabled=true;
  handleAmrinSessionModeChange();
  $('amrinFormHeading').innerHTML='<i class="bi bi-pencil-square"></i> Edit Jadwal';
  $('amrinModalTitle').textContent='Ubah Jadwal '+e.tanggal;
  $('amrinSaveButton').textContent='Simpan Perubahan';
  $('amrinCancelEdit').style.display='inline-block';
  refreshAmrinSuggestions();
  bootstrap.Modal.getOrCreateInstance($('amrinScheduleModal')).show();
  const firstField=$('amrinModalSelectedDate');
  if(firstField) setTimeout(()=>firstField.focus(),150);
}
function deleteAmrinSchedule(id){
  if(!confirm('Yakin ingin menghapus jadwal ini?'))return;const pin=getAmrinPin();if(!pin)return;
  const hideLoading=showOperationLoading('Menghapus jadwal...');
  gas.run.withSuccessHandler(r=>{hideLoading();showToast('Jadwal dihapus',r.message||'Jadwal berhasil dihapus.','success',4200,true);fetchAndRenderCalendar();bootstrap.Modal.getOrCreateInstance($('amrinScheduleModal')).hide();}).withFailureHandler(e=>{hideLoading();showToast('Jadwal gagal dihapus',e.message||'Gagal menghapus jadwal.','danger');}).deleteJadwalAmrin({id,wilayah:amrinUnlockedRegion,pin});
}


// Beranda: tampilkan seluruh agenda hari ini dari sheet Jadwal Amrin Jami'.
// getJadwalAmrin('') mengembalikan semua wilayah; tidak membuat sumber jadwal kedua.
function getTodayJakartaDate() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());
}
function formatTodayJakartaLabel() {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
  }).format(new Date());
}
function applyAttendanceSchedule(ev) {
 if(!ev)return;
 if(!events){setTimeout(()=>applyAttendanceSchedule(ev),250);return;}
 const level=$('eventLevel'), kind=$('eventKind'), name=$('eventName');
 level.value=ev.tingkatKegiatan||''; updateEventKinds();
 if((ev.tingkatKegiatan||'')==='Desa') { kind.value=ev.jenisKegiatan||''; updateEventNames(); }
 name.value=ev.namaAcara||''; renderEventSelection();
 if(!$('eventHint').textContent) $('eventHint').textContent='Jadwal dipilih dari Beranda.';
}
let todayActivitySelectionId = '';
let todayActivityRefreshRequest = 0;
let todayActivityDashboardData = null;
let todayStatsModalPreviousFocus = null;

function closeTodayStatsModal() {
  const modal = $('todayStatsDetailModal');
  if (!modal || !modal.classList.contains('is-open')) return;
  modal.classList.remove('is-open');
  modal.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('today-stats-modal-open');
  if (todayStatsModalPreviousFocus && typeof todayStatsModalPreviousFocus.focus === 'function') todayStatsModalPreviousFocus.focus();
}
function openTodayStatsModal(type) {
  const data = todayActivityDashboardData;
  const modal = $('todayStatsDetailModal'), body = $('todayStatsModalBody');
  if (!data || !modal || !body) return;
  const labels = {
    total: 'Jenjang Usia Wajib Hadir', hadir: 'Daftar Jamaah Hadir',
    izin: 'Daftar Jamaah Izin', sakit: 'Daftar Jamaah Sakit',
    absent: 'Daftar Jamaah Tanpa Keterangan'
  };
  const title = labels[type];
  if (!title) return;
  $('todayStatsModalTitle').textContent = title;
  $('todayStatsModalMeta').textContent = [data.namaAcara, data.periodeLabel].filter(Boolean).join(' • ');
  let rows = [];
  if (type === 'total') {
    rows = Array.isArray(data.jenjangWajib) ? data.jenjangWajib : [];
    body.innerHTML = rows.length ? '<div class="today-stats-level-list">' + rows.map(x => '<div class="today-stats-level-item"><span>' + esc(x.jenjang) + '</span><strong>' + Number(x.jumlah || 0).toLocaleString('id-ID') + ' jamaah</strong></div>').join('') + '</div>' : '<div class="today-stats-empty">Tidak ada jenjang usia yang memenuhi ketentuan acara ini.</div>';
  } else {
    const key = type === 'absent' ? 'tanpaKeterangan' : (type === 'hadir' ? 'hadirJamaah' : type);
    rows = Array.isArray(data[key]) ? data[key] : [];
    body.innerHTML = rows.length ? '<div class="today-stats-detail-list">' + rows.map((x, i) => '<article class="today-stats-person"><div class="today-stats-person-number">' + (i + 1) + '</div><div class="today-stats-person-main"><strong>' + esc(x.nama || 'Tanpa nama') + '</strong><div class="today-stats-person-meta">' + [x.kelompok, x.jenjang].filter(Boolean).map(esc).join(' • ') + '</div>' + (type === 'hadir' ? '<div class="today-stats-person-note">' + [x.waktu ? 'Waktu: ' + esc(x.waktu) : '', x.ketepatanWaktu ? esc(x.ketepatanWaktu) : ''].filter(Boolean).join(' • ') + '</div>' : (type === 'izin' || type === 'sakit' ? '<div class="today-stats-person-note">Keterangan: ' + esc(x.keterangan || 'Tidak ada keterangan') + '</div>' : '<div class="today-stats-person-note">Belum ada catatan kehadiran, izin, atau sakit.</div>')) + '</div></article>').join('') + '</div>' : '<div class="today-stats-empty">Tidak ada jamaah pada kategori ini.</div>';
  }
  todayStatsModalPreviousFocus = document.activeElement;
  modal.classList.add('is-open');
  modal.setAttribute('aria-hidden', 'false');
  document.body.classList.add('today-stats-modal-open');
  const dialog = modal.querySelector('.today-stats-modal-dialog');
  if (dialog) dialog.focus();
}

(function bindTodayStatsModal() {
  document.addEventListener('click', event => {
    const close = event.target.closest('[data-close-today-stats]');
    if (close) closeTodayStatsModal();
    const card = event.target.closest('#todayStatsGrid .today-stat-card');
    if (card) {
      const type = ['stat-total','stat-present','stat-permission','stat-sick','stat-absent'].find(cls => card.classList.contains(cls));
      const map = {'stat-total':'total','stat-present':'hadir','stat-permission':'izin','stat-sick':'sakit','stat-absent':'absent'};
      if (type) openTodayStatsModal(map[type]);
    }
  });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') closeTodayStatsModal(); });
})();
function todayActivityId(ev) {
  return [ev.tanggal, ev.wilayah, ev.tingkatKegiatan, ev.jenisKegiatan, ev.namaAcara, ev.waktuMulai].map(x => String(x || '').trim()).join('|');
}
function renderTodayActivityStats(ev, loading = false) {
  const title = $('todayStatsEventTitle'), meta = $('todayStatsEventMeta'), status = $('todayStatsStatus'), grid = $('todayStatsGrid');
  if (!title || !meta || !status || !grid) return;
  title.textContent = ev ? (ev.namaAcara || 'Nama acara') : 'Pilih kegiatan';
  meta.textContent = ev ? [ev.tingkatKegiatan, ev.jenisKegiatan, ev.wilayah, ev.waktuMulai].filter(Boolean).join(' • ') : 'Ringkasan akan mengikuti kegiatan yang dipilih.';
  if (loading) {
    status.textContent = 'Mengambil ringkasan kehadiran kegiatan...';
    grid.querySelectorAll('strong').forEach(x => x.textContent = '…');
  }
}
function selectTodayActivity(ev, card) {
  if (!ev) return;
  const grid = $('todayStatsGrid');
  const status = $('todayStatsStatus');
  if (!grid || !status) return;
  todayActivitySelectionId = todayActivityId(ev);
  const refreshRequest = ++todayActivityRefreshRequest;
  document.querySelectorAll('.today-activity-button').forEach(x => x.classList.toggle('is-selected', x.dataset.activityId === todayActivitySelectionId));
  renderTodayActivityStats(ev, true);
  const today = getTodayJakartaDate();
  gas.run.withSuccessHandler(result => {
    // Abaikan respons terlambat dari kartu yang sudah tidak dipilih.
    if (refreshRequest !== todayActivityRefreshRequest || todayActivitySelectionId !== todayActivityId(ev)) return;
    const values = [
      ['stat-total', result.totalPeserta], ['stat-present', result.totalHadir],
      ['stat-permission', result.totalIzin], ['stat-sick', result.totalSakit],
      ['stat-absent', result.totalTanpaKeterangan]
    ];
    values.forEach(([cls, value]) => { const el = grid.querySelector('.' + cls + ' strong'); if (el) el.textContent = Number(value || 0).toLocaleString('id-ID'); });
    todayActivityDashboardData = Object.assign({}, result, { namaAcara: ev.namaAcara || '' });
    status.textContent = 'Data khusus kegiatan ini • ' + (result.periodeLabel || today) + '. Ketuk kartu untuk melihat rincian jamaah tetap.';
  }).withFailureHandler(error => {
    if (refreshRequest !== todayActivityRefreshRequest || todayActivitySelectionId !== todayActivityId(ev)) return;
    todayActivityDashboardData = null;
    status.textContent = (error && error.message) || 'Ringkasan belum dapat dimuat.';
    grid.querySelectorAll('strong').forEach(x => x.textContent = '—');
  }).getEventDashboard({
    token: token(),
    tingkatKegiatan: ev.tingkatKegiatan || '',
    jenisKegiatan: ev.jenisKegiatan || '',
    namaAcara: ev.namaAcara || '',
    // Untuk kegiatan tingkat Kelompok, wilayah pada jadwal adalah nama kelompok.
    kelompok: ev.tingkatKegiatan === 'Kelompok' ? (ev.wilayah || '') : '',
    modeTanggal: 'tanggal', nilaiTanggal: today
  });
}
function handleTodayActivityClick(ev) {
  if (!ev) return;
  // Jika belum login, simpan jadwal agar diterapkan setelah autentikasi berhasil.
  if (expired()) {
    openStaffAccess(ev);
    return;
  }
  const btn = document.querySelector('#mainTabs button[data-bs-target="#tabPetugas"]');
  if (btn && window.bootstrap) bootstrap.Tab.getOrCreateInstance(btn).show();
  applyAttendanceSchedule(ev);
  const badge = $('activeEventBadge');
  if (badge) badge.textContent = (ev.namaAcara || 'Pilih acara') + ' — ' + (localStorage.getItem(KEY.DISPLAY) || 'Petugas');
}
function loadTodayActivities() {
  const list = $('todayActivitiesList');
  const status = $('todayActivitiesStatus');
  const dateLabel = $('todayActivitiesDate');
  if (!list || !status) return;
  if (dateLabel) dateLabel.textContent = formatTodayJakartaLabel();
  status.textContent = 'Memuat jadwal dari seluruh wilayah...';
  list.innerHTML = '<div class="today-activity-empty"><i class="bi bi-arrow-repeat"></i><span>Memuat kegiatan...</span></div>';
  gas.run.withSuccessHandler(rows => {
    const today = getTodayJakartaDate();
    const events = (Array.isArray(rows) ? rows : [])
      .filter(ev => String(ev.tanggal || '').slice(0,10) === today)
      .sort((a,b) => String(a.waktuMulai || '99:99').localeCompare(String(b.waktuMulai || '99:99')) || String(a.namaAcara || '').localeCompare(String(b.namaAcara || ''), 'id'));
    list.innerHTML = '';
    if (!events.length) {
      status.textContent = 'Tidak ada kegiatan yang terjadwal hari ini.';
      const empty = document.createElement('div'); empty.className = 'today-activity-empty';
      const icon = document.createElement('i'); icon.className = 'bi bi-calendar2-check';
      const label = document.createElement('span'); label.textContent = 'Belum ada agenda untuk hari ini.';
      empty.append(icon, label); list.appendChild(empty);
      todayActivitySelectionId = ''; renderTodayActivityStats(null); $('todayStatsStatus').textContent = 'Belum ada jadwal untuk dihitung.';
      return;
    }
    status.textContent = events.length + ' kegiatan terjadwal hari ini • Pilih kegiatan; daftar dapat digulir ke bawah.';
    events.forEach((ev, index) => {
      const card = document.createElement('button'); card.type='button'; card.className='today-activity-item today-activity-button';
      card.dataset.activityId = todayActivityId(ev);
      card.addEventListener('click', () => {
        // Klik satu kali: pilih kegiatan dan refresh ringkasan realtime pada kartu.
        selectTodayActivity(ev, card);
      });
      card.addEventListener('dblclick', event => {
        // Klik dua kali: lanjut ke Absensi sesuai aturan akses petugas yang sudah ada.
        event.preventDefault();
        handleTodayActivityClick(ev);
      });
      const time = document.createElement('div'); time.className='today-activity-time';
      const mainTime=document.createElement('span'); mainTime.textContent=ev.waktuMulai||'—';
      const endTime=document.createElement('small'); endTime.textContent=ev.waktuSelesai?'s/d '+ev.waktuSelesai:'Jam selesai —'; time.append(mainTime,endTime);
      const detail=document.createElement('div'); detail.className='today-activity-detail';
      const name=document.createElement('div'); name.className='today-activity-name'; name.textContent=ev.namaAcara||'Nama acara belum diisi';
      const meta=document.createElement('div'); meta.className='today-activity-meta';
      [['bi-geo-alt',ev.wilayah||'Wilayah belum diisi'],['bi-diagram-3',[ev.tingkatKegiatan,ev.jenisKegiatan].filter(Boolean).join(' • ')],['bi-geo',ev.tempat||'Tempat belum diisi']].filter(x=>x[1]).forEach(([ic,val])=>{const item=document.createElement('span');const icon=document.createElement('i');icon.className='bi '+ic;item.append(icon,document.createTextNode(val));meta.appendChild(item);});
      detail.append(name,meta);
      const tag=document.createElement('div'); tag.className='today-activity-tag'; tag.textContent=ev.tingkatKegiatan||'Kegiatan';
      const arrow=document.createElement('i'); arrow.className='bi bi-chevron-right today-activity-arrow';
      card.append(time,detail,tag,arrow); list.appendChild(card);
      if(index===0) card.classList.add('is-selected');
    });
    selectTodayActivity(events[0], list.querySelector('.today-activity-button'));
  }).withFailureHandler(error => {
    status.textContent = 'Jadwal hari ini belum dapat dimuat.';
    list.innerHTML = '';
    const empty = document.createElement('div'); empty.className='today-activity-empty';
    const icon=document.createElement('i'); icon.className='bi bi-exclamation-circle';
    const label=document.createElement('span'); label.textContent=(error&&error.message)||'Periksa koneksi lalu coba kembali.';
    empty.append(icon,label); list.appendChild(empty);
  }).getJadwalAmrin('');
}

window.addEventListener('click', () => { if (token() && !expired()) touch(); });
window.addEventListener('keydown', () => { if (token() && !expired()) touch(); });
window.addEventListener('pagehide', () => { /* Sesi disimpan per token; tidak logout otomatis saat tab berpindah/ditutup. */ });

document.addEventListener('click', event => {
 const attendanceNav=event.target.closest('#mainTabs button[data-bs-target="#tabPetugas"]');
 if(attendanceNav && expired()) { event.preventDefault(); event.stopImmediatePropagation(); openStaffAccess(); }
}, true);
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&staffAccessModalOpen)cancelStaffAccess();});
document.addEventListener('DOMContentLoaded', () => {
// Mode tautan khusus: hanya tampilkan halaman sesuai parameter ?page=petugas atau ?page=izin.
if (IS_DEDICATED_PAGE) {
  document.body.dataset.hkDedicatedPage = INITIAL_PAGE;
  const dedicatedStyle = document.createElement('style');
  dedicatedStyle.id = 'hk-dedicated-page-style';
  dedicatedStyle.textContent = `
    body[data-hk-dedicated-page] #mainTabs,
    body[data-hk-dedicated-page] .menu-heading,
    body[data-hk-dedicated-page] .notification-toolbar { display: none !important; }
    body[data-hk-dedicated-page] .tab-content > .tab-pane { display: none !important; }
    body[data-hk-dedicated-page="petugas"] .tab-content > #tabPetugas,
    body[data-hk-dedicated-page="izin"] .tab-content > #tabIzin {
      display: block !important; opacity: 1 !important; visibility: visible !important;
    }
  `;
  document.head.appendChild(dedicatedStyle);
}
  updateNotificationBadge();
  initPermissionRecapFilters();
  updateExportColumns();
  initOverflowMarquees();
  const hkFormObserver = new MutationObserver(mutations => mutations.forEach(m => { if (m.target && m.target.nodeType === 1 && m.target.matches('input:not([type=hidden]):not([type=date]):not([type=time]):not([type=number]), select')) refreshFieldMarquee(m.target); m.addedNodes.forEach(node => { if (node.nodeType === 1) initOverflowMarquees(node); }); }));
  hkFormObserver.observe(document.body, {childList:true,subtree:true});
  window.addEventListener('resize', () => initOverflowMarquees());
  window.addEventListener('storage', e => { if(e.key===NOTIFICATION_KEY) updateNotificationBadge(); });
  if ($('makeupDate')) $('makeupDate').value = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
  if ($('makeupTime')) $('makeupTime').value = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' });
updateDashDateInput();
clock();
setInterval(clock, 1000);
loadEvents();
loadPeople();
loadTodayActivities();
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
document.addEventListener('shown.bs.tab', event => { if (event.target && event.target.getAttribute('data-bs-target') === '#tabGrafik') loadGraphPage(); });
document.addEventListener('shown.bs.tab', event => {
  const target = event.target && event.target.getAttribute('data-bs-target');
  if (target === '#tabHome') loadTodayActivities();
  if (target === '#tabMakeup') {
    renderLock();
    updateMakeupParticipantOptions();
  }
});

sessionTimer = setInterval(() => {
if (token() && expired()) lockStaffSession('Sesi berakhir karena 10 menit tidak aktif.');
if (localStorage.getItem(KEY.ROLE) === 'admin' && token() && !expired()) loadOfficerAccounts();
}, 15000);
if (INITIAL_PAGE === 'izin') {
document.querySelector('#mainTabs button[data-bs-target="#tabIzin"]').click();
}
});

 document.addEventListener('DOMContentLoaded',()=>{ if($('recapPeriod')){$('recapPeriod').addEventListener('change',updatePersonalRecapPeriodInput);updatePersonalRecapPeriodInput();} updatePersonalRecapFilterOptions(); });


/* ==========================================================================
   HADIRKUTERTIB 3.0 — PHASE 2
   Safe hash-based SPA navigation + responsive mobile navigation drawer.
   Bootstrap Tabs remain the view controller; all existing tab IDs, handlers,
   permissions, API calls, dedicated ?page=petugas/izin links are preserved.
   ========================================================================== */
(() => {
  'use strict';

  const HK_ROUTES = Object.freeze({
    beranda: '#tabHome',
    absensi: '#tabPetugas',
    'absensi-susulan': '#tabMakeup',
    'registrasi-tamu': '#tabGuestRegistration',
    petugas: '#tabAdminManagement',
    'izin-sakit': '#tabIzin',
    jadwal: '#tabJadwal',
    dashboard: '#tabDashboard',
    grafik: '#tabGrafik'
  });

  const HK_TAB_TO_ROUTE = Object.freeze(
    Object.fromEntries(Object.entries(HK_ROUTES).map(([route, target]) => [target, route]))
  );

  const hkIsDedicatedPage = (() => {
    const page = new URLSearchParams(window.location.search).get('page');
    return page === 'petugas' || page === 'izin';
  })();

  let hkPendingHistoryRoute = '';
  let hkMobileDrawerOpen = false;

  function hkRouteFromLocation() {
    const raw = String(window.location.hash || '').replace(/^#\/?/, '').trim();
    return Object.prototype.hasOwnProperty.call(HK_ROUTES, raw) ? raw : '';
  }

  function hkActiveRoute() {
    const active = document.querySelector('#mainTabs .nav-link.active[data-bs-target]');
    const target = active && active.getAttribute('data-bs-target');
    return HK_TAB_TO_ROUTE[target] || 'beranda';
  }

  function hkWriteRoute(route, replace = false) {
    const target = HK_ROUTES[route];
    if (!target) return;
    const nextUrl = window.location.pathname + window.location.search + '#/' + route;
    const currentUrl = window.location.pathname + window.location.search + window.location.hash;
    if (nextUrl === currentUrl) return;
    const method = replace ? 'replaceState' : 'pushState';
    window.history[method]({ hkRoute: route }, '', nextUrl);
  }

  function hkShowRoute(route, fromHistory = false) {
    const target = HK_ROUTES[route];
    if (!target) return false;

    const button = document.querySelector(
      '#mainTabs button[data-bs-target="' + target + '"]'
    );
    if (!button || !window.bootstrap || !window.bootstrap.Tab) return false;

    const alreadyActive = button.classList.contains('active');
    if (fromHistory && !alreadyActive) hkPendingHistoryRoute = route;

    window.bootstrap.Tab.getOrCreateInstance(button).show();

    if (alreadyActive && fromHistory) hkPendingHistoryRoute = '';
    return true;
  }

  function hkCloseMobileDrawer() {
    if (!hkMobileDrawerOpen) return;
    hkMobileDrawerOpen = false;
    document.body.classList.remove('hk-mobile-nav-open');

    const toggle = document.getElementById('hkMobileMenuToggle');
    const overlay = document.getElementById('hkMobileNavOverlay');
    if (toggle) {
      toggle.setAttribute('aria-expanded', 'false');
      toggle.focus({ preventScroll: true });
    }
    if (overlay) overlay.hidden = true;
  }

  function hkOpenMobileDrawer() {
    hkMobileDrawerOpen = true;
    document.body.classList.add('hk-mobile-nav-open');

    const toggle = document.getElementById('hkMobileMenuToggle');
    const overlay = document.getElementById('hkMobileNavOverlay');
    if (toggle) toggle.setAttribute('aria-expanded', 'true');
    if (overlay) overlay.hidden = false;

    const active = document.querySelector('#mainTabs .nav-link.active');
    if (active) active.focus({ preventScroll: true });
  }

  function hkBuildMobileDrawer() {
    const container = document.querySelector('.main-container');
    const nav = document.getElementById('mainTabs');
    if (!container || !nav || document.getElementById('hkMobileMenuToggle')) return;

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.id = 'hkMobileMenuToggle';
    toggle.className = 'hk-mobile-menu-toggle';
    toggle.setAttribute('aria-controls', 'mainTabs');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.innerHTML = '<i class="bi bi-list" aria-hidden="true"></i><span>Menu navigasi</span><i class="bi bi-chevron-down hk-mobile-menu-chevron" aria-hidden="true"></i>';
    toggle.addEventListener('click', () => {
      if (hkMobileDrawerOpen) hkCloseMobileDrawer();
      else hkOpenMobileDrawer();
    });

    const overlay = document.createElement('button');
    overlay.type = 'button';
    overlay.id = 'hkMobileNavOverlay';
    overlay.className = 'hk-mobile-nav-overlay';
    overlay.setAttribute('aria-label', 'Tutup menu navigasi');
    overlay.hidden = true;
    overlay.addEventListener('click', hkCloseMobileDrawer);

    container.insertBefore(toggle, nav);
    container.insertBefore(overlay, nav);

    nav.setAttribute('aria-label', 'Navigasi utama HADIRKUTERTIB');
    nav.setAttribute('aria-describedby', 'hkMobileMenuToggle');

    nav.addEventListener('click', event => {
      const item = event.target.closest('button[data-bs-target]');
      if (item && window.matchMedia('(max-width: 900px)').matches) {
        hkCloseMobileDrawer();
      }
    });

    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && hkMobileDrawerOpen) hkCloseMobileDrawer();
    });

    window.addEventListener('resize', () => {
      if (!window.matchMedia('(max-width: 900px)').matches && hkMobileDrawerOpen) {
        hkCloseMobileDrawer();
      }
    });
  }

  function hkInitSpaNavigation() {
    if (hkIsDedicatedPage) return;

    const nav = document.getElementById('mainTabs');
    if (!nav) return;

    hkBuildMobileDrawer();

    const requestedRoute = hkRouteFromLocation();
    if (requestedRoute) {
      hkShowRoute(requestedRoute, false);
    } else {
      hkWriteRoute(hkActiveRoute(), true);
    }

    // Any tab shown by a user click or existing application code updates the URL.
    // Existing Bootstrap tab events continue to run normally.
    document.addEventListener('shown.bs.tab', event => {
      const target = event.target && event.target.getAttribute('data-bs-target');
      const route = HK_TAB_TO_ROUTE[target];
      if (!route) return;

      if (hkPendingHistoryRoute === route) {
        hkPendingHistoryRoute = '';
      } else {
        hkWriteRoute(route, false);
      }

      hkCloseMobileDrawer();
    });

    // Browser Back/Forward restores the matching existing Bootstrap tab.
    window.addEventListener('popstate', () => {
      const route = hkRouteFromLocation();
      if (route) {
        hkShowRoute(route, true);
      } else {
        const fallback = hkActiveRoute();
        hkWriteRoute(fallback, true);
      }
    });

    // Support manually edited or externally opened hash routes.
    window.addEventListener('hashchange', () => {
      const route = hkRouteFromLocation();
      if (route) hkShowRoute(route, false);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', hkInitSpaNavigation, { once: true });
  } else {
    hkInitSpaNavigation();
  }
})();

// UPDATE: Tutup notifikasi terpusat dengan Escape atau klik area backdrop.
document.addEventListener('keydown',function(event){
  if(event.key==='Escape' && $('hkNoticeOverlay')?.classList.contains('is-open')) hideToast();
});
document.addEventListener('click',function(event){
  const overlay=$('hkNoticeOverlay');
  if(overlay && event.target===overlay && overlay.classList.contains('is-open')) hideToast();
});
