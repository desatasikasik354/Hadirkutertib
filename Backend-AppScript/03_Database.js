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
