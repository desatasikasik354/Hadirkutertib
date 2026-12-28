function normalizeJadwalAmrinHeaders_() {
  const sh = getSheet_(CONFIG.SHEET_JADWAL);
  const lastCol = Math.max(sh.getLastColumn(), 1);
  let headers = sh.getRange(1, 1, 1, lastCol)
    .getDisplayValues()[0].map(value => String(value || '').trim());

  const firstCell = headers[0] || '';
  if (!firstCell && sh.getLastRow() >= 2) {
    const firstColumnData = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
    const hasTimestampData = firstColumnData.some(row => row[0] !== '' && row[0] !== null);
    if (hasTimestampData) {
      sh.getRange(1, 1).setValue('Timestamp');
      headers[0] = 'Timestamp';
    }
  }

  // Pertahankan isi kolom duplikat; ubah nama header duplikat saja.
  let timestampSeen = false;
  headers.forEach((header, index) => {
    if (header !== 'Timestamp') return;
    if (!timestampSeen) {
      timestampSeen = true;
      return;
    }
    let suffix = 2;
    let replacement = 'Timestamp_Duplikat_' + suffix;
    while (headers.includes(replacement)) {
      suffix++;
      replacement = 'Timestamp_Duplikat_' + suffix;
    }
    sh.getRange(1, index + 1).setValue(replacement);
    headers[index] = replacement;
  });

  return headerMap_(sh);
}

function ensureJadwalSeriesColumns_() {
  const sh = getSheet_(CONFIG.SHEET_JADWAL);
  normalizeJadwalAmrinHeaders_();
  const headers = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1))
    .getDisplayValues()[0].map(x => String(x || '').trim());
  const missing = ['ID_Rangkaian','Sesi_Ke','Tipe_Sesi'].filter(name => !headers.includes(name));
  if (missing.length) sh.getRange(1, sh.getLastColumn() + 1, 1, missing.length).setValues([missing]);
  return headerMap_(sh);
}

function readScheduleObjects_() {
  ensureJadwalSeriesColumns_();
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

function ensureJadwalTempatColumn_() {
  const sh = getSheet_(CONFIG.SHEET_JADWAL);
  normalizeJadwalAmrinHeaders_();
  const m = headerMap_(sh);
  if (m.Tempat === undefined) sh.getRange(1, sh.getLastColumn() + 1).setValue('Tempat');
  ensureJadwalSeriesColumns_();
  return headerMap_(sh);
}

// UPDATE: Kolom warna ditambahkan secara aditif; kolom dan data lama tidak diubah.
function ensureJadwalColorColumn_() {
  const sh = getSheet_(CONFIG.SHEET_JADWAL);
  ensureJadwalTempatColumn_();
  const m = headerMap_(sh);
  if (m.Warna === undefined) sh.getRange(1, sh.getLastColumn() + 1).setValue('Warna');
  return headerMap_(sh);
}
function validateAmrinColor_(value) {
  const color = String(value || '#047857').trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) throw new Error('Warna jadwal tidak valid.');
  return color.toLowerCase();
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
ensureJadwalColorColumn_();
const valid = ['Desa Indihiang', 'Panyingkiran', 'Bungursari', 'Cihideung', 'Cilembang', 'Linggajaya', 'Cilamajang'];
const target = String(wilayah || '').trim();
if (target && valid.indexOf(target) < 0) throw new Error('Wilayah jadwal tidak valid.');
return readObjects_(CONFIG.SHEET_JADWAL)
.filter(row => !target || String(row.Wilayah || '').trim() === target)
.map(row => ({
id: String(row.Jadwal_ID || ''), idRangkaian: String(row.ID_Rangkaian || ''), sesiKe: Number(row.Sesi_Ke || 0) || 0, tipeSesi: String(row.Tipe_Sesi || ''), tanggal: normalizeDate_(row.Tanggal),
wilayah: String(row.Wilayah || ''), tingkatKegiatan: String(row.Tingkat_Kegiatan || ''),
jenisKegiatan: String(row.Jenis_Kegiatan || ''), namaAcara: String(row.Nama_Acara || ''),
waktuMulai: normalizeClockTime_(row.Waktu_Mulai) || String(row.Waktu_Mulai || ''), waktuSelesai: normalizeClockTime_(row.Waktu_Selesai) || String(row.Waktu_Selesai || ''),
materi: String(row.Materi || ''), tempat: String(row.Tempat || ''), keterangan: String(row.Keterangan || ''), warna: validateAmrinColor_(row.Warna || '#047857')
}))
.sort((a,b) => a.tanggal.localeCompare(b.tanggal) || a.waktuMulai.localeCompare(b.waktuMulai));
}

function previewScheduleSeriesMigration() {
  const rows = readObjects_(CONFIG.SHEET_JADWAL);
  const legacy = rows.map((row,index)=>({rowNumber:index+2,row})).filter(x=>!String(x.row.ID_Rangkaian||'').trim() || !(Number(x.row.Sesi_Ke||0)>0));
  const sameDate = new Map(), acrossDates = new Map();
  legacy.forEach(item=>{
    const r=item.row;
    const eventKey=[String(r.Wilayah||'').trim(),String(r.Tingkat_Kegiatan||'').trim(),String(r.Jenis_Kegiatan||'').trim(),String(r.Nama_Acara||'').trim()].join('|');
    const dayKey=eventKey+'|'+normalizeDate_(r.Tanggal);
    if(!sameDate.has(dayKey))sameDate.set(dayKey,[]);sameDate.get(dayKey).push(item);
    if(!acrossDates.has(eventKey))acrossDates.set(eventKey,[]);acrossDates.get(eventKey).push(item);
  });
  const ambiguousSameDate=Array.from(sameDate.entries()).filter(([,list])=>list.length>1).map(([key,list])=>({key,rows:list.map(x=>x.rowNumber),jadwalIds:list.map(x=>String(x.row.Jadwal_ID||''))}));
  const multiDateCandidates=Array.from(acrossDates.entries()).filter(([,list])=>new Set(list.map(x=>normalizeDate_(x.row.Tanggal))).size>1).map(([key,list])=>({key,dates:[...new Set(list.map(x=>normalizeDate_(x.row.Tanggal)))].sort(),rows:list.map(x=>x.rowNumber)}));
  const report={totalJadwal:rows.length,alreadyExplicit:rows.length-legacy.length,legacyNeedsReview:legacy.length,legacyRows:legacy.map(x=>({rowNumber:x.rowNumber,jadwalId:String(x.row.Jadwal_ID||''),tanggal:normalizeDate_(x.row.Tanggal),wilayah:String(x.row.Wilayah||''),namaAcara:String(x.row.Nama_Acara||''),waktuMulai:normalizeClockTime_(x.row.Waktu_Mulai)||''})),ambiguousSameDate,multiDateCandidates,note:'Laporan ini hanya membaca data. Tidak mengisi ID_Rangkaian, tidak mengubah Sesi_Ke, dan tidak mengubah catatan kehadiran.'};
  Logger.log(JSON.stringify(report,null,2));
  return report;
}

function migrateSelectedLegacySchedulesToSeries(p) {
  p=p||{};
  verifyAmrinPin(p.wilayah,p.pin);
  if(p.confirmed!==true)throw new Error('Migrasi dihentikan: konfirmasi eksplisit belum diberikan.');
  if(!Array.isArray(p.jadwalIds)||p.jadwalIds.length<2||p.jadwalIds.length>180)throw new Error('Pilih minimal 2 dan maksimal 180 Jadwal_ID untuk satu rangkaian.');
  const ids=p.jadwalIds.map(x=>String(x||'').trim());
  if(ids.some(x=>!x)||new Set(ids).size!==ids.length)throw new Error('Daftar Jadwal_ID kosong atau berulang.');
  const lock=LockService.getScriptLock();lock.waitLock(30000);
  try{
    ensureJadwalTempatColumn_();
    const sh=getSheet_(CONFIG.SHEET_JADWAL),m=headerMap_(sh),rows=readObjects_(CONFIG.SHEET_JADWAL);
    const selected=ids.map(id=>rows.find(row=>String(row.Jadwal_ID||'').trim()===id));
    if(selected.some(row=>!row))throw new Error('Satu atau lebih Jadwal_ID tidak ditemukan. Tidak ada perubahan yang dilakukan.');
    const first=selected[0];
    if(selected.some(row=>String(row.Wilayah||'').trim()!==String(p.wilayah||'').trim()||String(row.Tingkat_Kegiatan||'').trim()!==String(first.Tingkat_Kegiatan||'').trim()||String(row.Jenis_Kegiatan||'').trim()!==String(first.Jenis_Kegiatan||'').trim()||String(row.Nama_Acara||'').trim()!==String(first.Nama_Acara||'').trim()))throw new Error('Jadwal terpilih tidak memiliki wilayah dan identitas acara yang sama. Tidak ada perubahan yang dilakukan.');
    if(selected.some(row=>String(row.ID_Rangkaian||'').trim()||Number(row.Sesi_Ke||0)>0))throw new Error('Sebagian jadwal sudah memiliki identitas rangkaian/sesi. Tidak ada perubahan yang dilakukan.');
    if(selected.some(row=>!String(row.Jadwal_ID||'').trim()))throw new Error('Jadwal tanpa Jadwal_ID tidak dapat dimigrasikan dengan aman.');
    const rangeId='RNG-'+Utilities.getUuid().replace(/-/g,'').slice(0,16).toUpperCase();
    const allRows=readObjects_(CONFIG.SHEET_JADWAL);
    ids.forEach((id,index)=>{
      const rowIndex=allRows.findIndex(row=>String(row.Jadwal_ID||'').trim()===id)+2;
      sh.getRange(rowIndex,m.ID_Rangkaian+1).setValue(rangeId);
      sh.getRange(rowIndex,m.Sesi_Ke+1).setValue(index+1);
      sh.getRange(rowIndex,m.Tipe_Sesi+1).setValue('Rangkaian');
    });
    SpreadsheetApp.flush();
    return {success:true,idRangkaian:rangeId,count:ids.length,jadwalIds:ids,message:ids.length+' jadwal lama berhasil dikelompokkan secara eksplisit. Jadwal_ID dan seluruh catatan kehadiran tetap dipertahankan.'};
  }finally{lock.releaseLock();}
}

function menuMigrateLegacyScheduleSeries() {
  const ui=SpreadsheetApp.getUi();
  const regionPrompt=ui.prompt('Migrasi Rangkaian Jadwal Lama','Masukkan wilayah persis seperti pada sheet Jadwal_Amrin:',ui.ButtonSet.OK_CANCEL);
  if(regionPrompt.getSelectedButton()!==ui.Button.OK)return;
  const wilayah=regionPrompt.getResponseText().trim();
  const idsPrompt=ui.prompt('Daftar Jadwal_ID','Tempel Jadwal_ID dalam urutan sesi, pisahkan dengan koma:',ui.ButtonSet.OK_CANCEL);
  if(idsPrompt.getSelectedButton()!==ui.Button.OK)return;
  const jadwalIds=idsPrompt.getResponseText().split(',').map(x=>x.trim()).filter(Boolean);
  const pinPrompt=ui.prompt('PIN Wilayah','Masukkan PIN pengelola wilayah '+wilayah+':',ui.ButtonSet.OK_CANCEL);
  if(pinPrompt.getSelectedButton()!==ui.Button.OK)return;
  const confirmation=ui.alert('Konfirmasi Migrasi','Jadwal terpilih akan diberi satu ID_Rangkaian dan nomor sesi sesuai urutan yang ditempel. Tidak ada Jadwal_ID atau catatan kehadiran yang diubah. Lanjutkan?',ui.ButtonSet.YES_NO);
  if(confirmation!==ui.Button.YES)return;
  try{const result=migrateSelectedLegacySchedulesToSeries({wilayah,pin:pinPrompt.getResponseText().trim(),jadwalIds,confirmed:true});ui.alert(result.message+'\nID Rangkaian: '+result.idRangkaian);}catch(error){ui.alert('Migrasi dibatalkan',error.message||String(error),ui.ButtonSet.OK);}
}

function getAmrinScheduleSeries(wilayah) {
  const region = String(wilayah || '').trim();
  const rows = readScheduleObjects_().filter(row => String(row.Wilayah || '').trim() === region && String(row.ID_Rangkaian || '').trim() && String(row.Tipe_Sesi || '') === 'Rangkaian');
  const grouped = new Map();
  rows.forEach(row => { const id=String(row.ID_Rangkaian).trim(); if(!grouped.has(id))grouped.set(id,[]); grouped.get(id).push(row); });
  return Array.from(grouped.entries()).map(([id,list]) => {
    list.sort((a,b)=>(Number(a.Sesi_Ke)||9999)-(Number(b.Sesi_Ke)||9999)||normalizeDate_(a.Tanggal).localeCompare(normalizeDate_(b.Tanggal)));
    const first=list[0];
    return {id,wilayah:region,tingkatKegiatan:String(first.Tingkat_Kegiatan||''),jenisKegiatan:String(first.Jenis_Kegiatan||''),namaAcara:String(first.Nama_Acara||''),jumlahSesi:list.length,nextSessionNo:Math.max(0,...list.map(x=>Number(x.Sesi_Ke)||0))+1,sessions:list.map(x=>({jadwalId:String(x.Jadwal_ID||''),sesiKe:Number(x.Sesi_Ke)||0,tanggal:normalizeDate_(x.Tanggal),waktuMulai:normalizeClockTime_(x.Waktu_Mulai)||''}))};
  }).sort((a,b)=>a.namaAcara.localeCompare(b.namaAcara,'id')||a.id.localeCompare(b.id));
}

function prepareAmrinSeriesFields_(p,d) {
  const mode=String(p.modeRangkaian||'single').trim();
  let idRangkaian=String(p.idRangkaian||'').trim(),sesiKe=1,tipeSesi='Satu Sesi';
  if(mode==='add'){
    if(!idRangkaian)throw new Error('Pilih rangkaian jadwal yang akan ditambahkan sesinya.');
    const rows=readScheduleObjects_().filter(row=>String(row.ID_Rangkaian||'').trim()===idRangkaian);
    if(!rows.length)throw new Error('Rangkaian jadwal tidak ditemukan. Muat ulang daftar rangkaian.');
    const first=rows[0];
    if(String(first.Wilayah||'').trim()!==d.wilayah||String(first.Tingkat_Kegiatan||'').trim()!==d.level||String(first.Jenis_Kegiatan||'').trim()!==d.jenis||String(first.Nama_Acara||'').trim()!==d.nama)throw new Error('Rangkaian yang dipilih tidak sesuai wilayah atau acara.');
    sesiKe=Number(p.sesiKe);
    if(!Number.isInteger(sesiKe)||sesiKe<2)throw new Error('Nomor sesi rangkaian harus dimulai dari Sesi 2.');
    if(rows.some(row=>Number(row.Sesi_Ke||0)===sesiKe))throw new Error('Nomor sesi tersebut sudah digunakan dalam rangkaian ini.');
    tipeSesi='Rangkaian';
  } else if(mode==='new'){
    idRangkaian='RNG-'+Utilities.getUuid().replace(/-/g,'').slice(0,16).toUpperCase();
    sesiKe=1;tipeSesi='Rangkaian';
  } else {
    idRangkaian='RNG-'+Utilities.getUuid().replace(/-/g,'').slice(0,16).toUpperCase();
    sesiKe=1;tipeSesi='Satu Sesi';
  }
  return {ID_Rangkaian:idRangkaian,Sesi_Ke:sesiKe,Tipe_Sesi:tipeSesi};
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
const series = prepareAmrinSeriesFields_(p,d);
const sh = getSheet_(CONFIG.SHEET_JADWAL);
ensureJadwalTempatColumn_();
const id = 'JAD-' + Utilities.getUuid();
appendObject_(sh, {Timestamp:new Date(),Tanggal:d.tanggal,Wilayah:d.wilayah,Tingkat_Kegiatan:d.level,Jenis_Kegiatan:d.jenis,Nama_Acara:d.nama,Waktu_Mulai:d.mulai,Waktu_Selesai:d.selesai,Materi:d.materi,Keterangan:d.keterangan,Jadwal_ID:id,Tempat:d.tempat,ID_Rangkaian:series.ID_Rangkaian,Sesi_Ke:series.Sesi_Ke,Tipe_Sesi:series.Tipe_Sesi});
return {success:true,id,idRangkaian:series.ID_Rangkaian,sesiKe:series.Sesi_Ke,message:'Jadwal berhasil ditambahkan.'};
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
const obj = {Timestamp:new Date(),Tanggal:d.tanggal,Wilayah:d.wilayah,Tingkat_Kegiatan:d.level,Jenis_Kegiatan:d.jenis,Nama_Acara:d.nama,Waktu_Mulai:d.mulai,Waktu_Selesai:d.selesai,Materi:d.materi,Keterangan:d.keterangan,Jadwal_ID:'JAD-'+Utilities.getUuid(),Tempat:d.tempat,ID_Rangkaian:'RNG-'+Utilities.getUuid().replace(/-/g,'').slice(0,16).toUpperCase(),Sesi_Ke:1,Tipe_Sesi:'Satu Sesi'};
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
  // UPDATE: Pastikan sheet template memiliki seluruh header tanpa menghapus kolom/data lama.
  const region = String(wilayah || '').trim();
  const valid = ['Desa Indihiang','Panyingkiran','Bungursari','Cihideung','Cilembang','Linggajaya','Cilamajang'];
  if (valid.indexOf(region) < 0) throw new Error('Wilayah template tidak valid.');
  const sh = getSheet_('Template_Jadwal_Amrin');
  ensureHeaders_(sh, BASE_HEADERS.Template_Jadwal_Amrin);
  return readObjects_('Template_Jadwal_Amrin')
    .filter(x => String(x.Wilayah || '').trim() === region)
    .map(x => ({
      id:String(x.Template_ID || ''), namaTemplate:String(x.Nama_Template || ''),
      tingkatKegiatan:String(x.Tingkat_Kegiatan || ''), jenisKegiatan:String(x.Jenis_Kegiatan || ''),
      namaAcara:String(x.Nama_Acara || ''), hariMinggu:String(x.Hari_Minggu || ''),
      waktuMulai:normalizeClockTime_(x.Waktu_Mulai), waktuSelesai:normalizeClockTime_(x.Waktu_Selesai),
      materi:String(x.Materi || ''), tempat:String(x.Tempat || ''), keterangan:String(x.Keterangan || '')
    })).sort((a,b) => a.namaTemplate.localeCompare(b.namaTemplate,'id'));
}

function saveAmrinTemplate_(p, data) {
  if (!p.simpanTemplate) return null;
  const name = String(p.namaTemplate || '').trim();
  if (!name) throw new Error('Nama template wajib diisi.');
  if (name.length > 80) throw new Error('Nama template maksimal 80 karakter.');
  const sh = getSheet_('Template_Jadwal_Amrin');
  // UPDATE: Header template disinkronkan secara aditif; data lama tetap dipertahankan.
  ensureHeaders_(sh, BASE_HEADERS.Template_Jadwal_Amrin);
  const m = headerMap_(sh), rows = readObjects_('Template_Jadwal_Amrin');
  const existing = rows.findIndex(x => String(x.Wilayah || '').trim() === data.wilayah &&
    String(x.Nama_Template || '').trim().toLowerCase() === name.toLowerCase());
  const id = existing >= 0 ? String(rows[existing].Template_ID || 'TPL-' + Utilities.getUuid()) : 'TPL-' + Utilities.getUuid();
  const obj = {Template_ID:id,Wilayah:data.wilayah,Nama_Template:name,Tingkat_Kegiatan:data.level,
    Jenis_Kegiatan:data.jenis,Nama_Acara:data.nama,Hari_Minggu:data.days.join(','),
    Waktu_Mulai:data.mulai,Waktu_Selesai:data.selesai,Materi:data.materi,Tempat:data.tempat,
    Keterangan:data.keterangan,Diubah_Pada:new Date()};
  if (existing >= 0) {
    const row = existing + 2;
    Object.keys(obj).forEach(k => { if (m[k] !== undefined) sh.getRange(row,m[k]+1).setValue(obj[k]); });
  } else appendObject_(sh,obj);
  return id;
}

// UPDATE: Membentuk tanggal kegiatan di backend. Payload lama yang sudah mengirim p.jadwal
// tetap didukung agar frontend versi sebelumnya tidak rusak.
function buildRecurringAmrinDates_(p, wilayah) {
  let base = Object.assign({}, p);
  if (p.templateId) {
    const templates = getAmrinScheduleTemplates(wilayah);
    const tpl = templates.find(x => x.id === String(p.templateId).trim());
    if (!tpl) throw new Error('Template jadwal tidak ditemukan untuk wilayah tersebut.');
    base = Object.assign({}, tpl, p);
    base.tingkatKegiatan = p.tingkatKegiatan || tpl.tingkatKegiatan;
    base.jenisKegiatan = p.jenisKegiatan || tpl.jenisKegiatan;
    base.namaAcara = p.namaAcara || tpl.namaAcara;
    base.waktuMulai = p.waktuMulai || tpl.waktuMulai;
    base.waktuSelesai = p.waktuSelesai || tpl.waktuSelesai;
    base.materi = p.materi !== undefined ? p.materi : tpl.materi;
    base.tempat = p.tempat !== undefined ? p.tempat : tpl.tempat;
    base.keterangan = p.keterangan !== undefined ? p.keterangan : tpl.keterangan;
    if (!p.hariMinggu) base.hariMinggu = tpl.hariMinggu.split(',').map(Number);
  }
  if (Array.isArray(p.jadwal) && p.jadwal.length) return {base, jadwal:p.jadwal};

  const start = normalizeDate_(p.tanggalMulai || p.dariTanggal || p.tanggal);
  const finish = normalizeDate_(p.tanggalSelesai || p.sampaiTanggal || p.akhirTanggal);
  if (!start || !finish || finish < start) throw new Error('Isi tanggal mulai dan tanggal selesai dengan benar.');
  const days = Array.isArray(base.hariMinggu) ? [...new Set(base.hariMinggu.map(Number))] :
    String(base.hariMinggu || '').split(',').map(Number).filter(x => String(x).trim() !== '');
  if (!days.length || days.some(day => !Number.isInteger(day) || day < 0 || day > 6))
    throw new Error('Pilih minimal satu hari kegiatan (Minggu=0 sampai Sabtu=6).');

  const result = [];
  const from = start.split('-').map(Number), to = finish.split('-').map(Number);
  const cursor = new Date(Date.UTC(from[0],from[1]-1,from[2]));
  const last = new Date(Date.UTC(to[0],to[1]-1,to[2]));
  while (cursor <= last) {
    if (days.includes(cursor.getUTCDay())) {
      const date = Utilities.formatDate(new Date(cursor.getTime()), 'UTC', 'yyyy-MM-dd');
      result.push({tanggal:date,tingkatKegiatan:base.tingkatKegiatan,jenisKegiatan:base.jenisKegiatan,
        namaAcara:base.namaAcara,waktuMulai:base.waktuMulai,waktuSelesai:base.waktuSelesai,
        materi:base.materi,tempat:base.tempat,keterangan:base.keterangan});
      if (result.length > 180) throw new Error('Maksimal 180 jadwal dalam satu kali generate. Perpendek periode tanggal.');
    }
    cursor.setUTCDate(cursor.getUTCDate()+1);
  }
  if (!result.length) throw new Error('Tidak ada tanggal yang cocok dengan pola hari pada periode tersebut.');
  return {base,jadwal:result};
}

function saveJadwalAmrinRecurring(p) {
  if (!p) throw new Error('Data generate jadwal tidak ditemukan.');
  const wilayah = String(p.wilayah || '').trim();
  verifyAmrinPin(wilayah,p.pin);
  const valid = ['Desa Indihiang','Panyingkiran','Bungursari','Cihideung','Cilembang','Linggajaya','Cilamajang'];
  if (valid.indexOf(wilayah) < 0) throw new Error('Wilayah jadwal tidak valid.');

  // UPDATE: Jika frontend lama mengirim daftar preview, daftar itu tetap digunakan.
  // Frontend baru dapat mengirim rentang tanggal + template/pola hari tanpa membangun p.jadwal.
  const built = buildRecurringAmrinDates_(p,wilayah);
  const base = built.base, scheduleInput = built.jadwal;
  if (!Array.isArray(scheduleInput) || !scheduleInput.length) throw new Error('Preview jadwal kosong.');
  if (scheduleInput.length > 180) throw new Error('Maksimal 180 jadwal dalam satu kali generate.');

  const level = wilayah === 'Desa Indihiang' ? 'Desa' : 'Kelompok';
  const prepared = scheduleInput.map((item,i) => {
    const d = validateAmrinMutation_(Object.assign({},base,item,{wilayah,pin:p.pin}));
    if (d.level !== level) throw new Error('Tingkat kegiatan tidak sesuai dengan wilayah pada jadwal ke-'+(i+1)+'.');
    d.warna = validateAmrinColor_(item.warna || base.warna || '#047857');
    d.sesiKe = Number(item.sesiKe || 0) || 0;
    return d;
  });
  const days = Array.isArray(base.hariMinggu) ? [...new Set(base.hariMinggu.map(Number))] :
    String(base.hariMinggu || '').split(',').map(Number).filter(x => String(x).trim() !== '');
  if (!days.length || days.some(day => !Number.isInteger(day) || day < 0 || day > 6))
    throw new Error('Pola hari kegiatan tidak valid.');

  prepared.forEach((d,i) => {
    const dateParts = d.tanggal.split('-').map(Number);
    const check = new Date(Date.UTC(dateParts[0],dateParts[1]-1,dateParts[2]));
    if (check.getUTCFullYear() !== dateParts[0] || check.getUTCMonth() !== dateParts[1]-1 || check.getUTCDate() !== dateParts[2])
      throw new Error('Tanggal tidak valid pada jadwal ke-'+(i+1)+'.');
    if (!days.includes(check.getUTCDay())) throw new Error('Tanggal pada preview tidak sesuai dengan pola hari kegiatan (baris '+(i+1)+').');
  });

  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const sh = getSheet_(CONFIG.SHEET_JADWAL); ensureJadwalColorColumn_();
    const existing = readObjects_(CONFIG.SHEET_JADWAL);
    const keys = new Set(existing.map(x => [normalizeDate_(x.Tanggal),String(x.Wilayah||'').trim(),
      String(x.Tingkat_Kegiatan||''),String(x.Jenis_Kegiatan||''),String(x.Nama_Acara||''),
      normalizeClockTime_(x.Waktu_Mulai)].join('|')));
    const rowsToAdd = []; let skipped = 0;
    const rangeId = 'RNG-' + Utilities.getUuid().replace(/-/g,'').slice(0,16).toUpperCase();
    prepared.forEach(d => {
      const key = [d.tanggal,d.wilayah,d.level,d.jenis,d.nama,d.mulai].join('|');
      if (keys.has(key)) { skipped++; return; }
      keys.add(key);
      rowsToAdd.push({Timestamp:new Date(),Tanggal:d.tanggal,Wilayah:d.wilayah,Tingkat_Kegiatan:d.level,
        Jenis_Kegiatan:d.jenis,Nama_Acara:d.nama,Waktu_Mulai:d.mulai,Waktu_Selesai:d.selesai,
        Materi:d.materi,Keterangan:d.keterangan,Jadwal_ID:'JAD-'+Utilities.getUuid(),Tempat:d.tempat,
        ID_Rangkaian:rangeId,Sesi_Ke:d.sesiKe || (rowsToAdd.length+1),Tipe_Sesi:'Rangkaian',Warna:d.warna});
    });
    if (rowsToAdd.length) {
      const m = headerMap_(sh), lastCol = sh.getLastColumn();
      const values = rowsToAdd.map(obj => { const row = new Array(lastCol).fill('');
        Object.keys(obj).forEach(k => { if (m[k] !== undefined) row[m[k]] = obj[k]; }); return row; });
      sh.getRange(sh.getLastRow()+1,1,values.length,lastCol).setValues(values);
    }
    // UPDATE: Simpan template dari data dasar meskipun tanggal dibuat oleh backend.
    const templateId = saveAmrinTemplate_(Object.assign({},p,{simpanTemplate:p.simpanTemplate}),{
      wilayah,level,jenis:prepared[0].jenis,nama:prepared[0].nama,days,
      mulai:prepared[0].mulai,selesai:prepared[0].selesai,materi:prepared[0].materi,
      tempat:prepared[0].tempat,keterangan:prepared[0].keterangan
    });
    SpreadsheetApp.flush();
    return {success:true,inserted:rowsToAdd.length,skipped,idRangkaian:rowsToAdd.length?rangeId:'',
      generated:prepared.length,message:rowsToAdd.length+' jadwal berhasil dibuat; '+skipped+
      ' jadwal duplikat dilewati.'+(templateId?' Template tersimpan.':'')};
  } finally { lock.releaseLock(); }
}

function updateJadwalAmrin(p) {
const d = validateAmrinMutation_(p);
const id = String(p.id || '').trim(); if (!id) throw new Error('ID jadwal tidak ditemukan.');
const lock = LockService.getScriptLock(); lock.waitLock(30000);
try {
ensureJadwalColorColumn_();
const sh = getSheet_(CONFIG.SHEET_JADWAL), m = headerMap_(sh);
if (m.Jadwal_ID === undefined) throw new Error('Kolom Jadwal_ID belum tersedia. Jalankan setupDatabase().');
const rows = readObjects_(CONFIG.SHEET_JADWAL);
const ix = rows.findIndex(x => String(x.Jadwal_ID || '') === id && String(x.Wilayah || '') === d.wilayah);
if (ix < 0) throw new Error('Jadwal tidak ditemukan atau sudah dihapus.');
const current = rows[ix];
const linkedAttendance = readObjects_(CONFIG.SHEET_ABSEN).concat(readObjects_(CONFIG.SHEET_ABSEN_TAMU)).some(x => String(x.Jadwal_ID || '').trim() === id);
const linkedSdc = readObjects_('SDC_Pengajuan').some(x => String(x.Jadwal_ID || '').trim() === id);
if ((linkedAttendance || linkedSdc) && (normalizeDate_(current.Tanggal) !== d.tanggal || String(current.Wilayah||'').trim() !== d.wilayah || String(current.Tingkat_Kegiatan||'').trim() !== d.level || String(current.Jenis_Kegiatan||'').trim() !== d.jenis || String(current.Nama_Acara||'').trim() !== d.nama || (normalizeClockTime_(current.Waktu_Mulai)||'') !== d.mulai || (normalizeClockTime_(current.Waktu_Selesai)||'') !== d.selesai)) {
  throw new Error('Jadwal ini sudah memiliki catatan kehadiran atau pengajuan SDC. Tanggal, wilayah, acara, dan waktu tidak dapat diubah agar riwayat tetap akurat. Ubah hanya materi, tempat, atau keterangan.');
}
const row = ix + 2;
const values = {Timestamp:new Date(),Tanggal:d.tanggal,Tingkat_Kegiatan:d.level,Jenis_Kegiatan:d.jenis,Nama_Acara:d.nama,Waktu_Mulai:d.mulai,Waktu_Selesai:d.selesai,Materi:d.materi,Tempat:d.tempat,Keterangan:d.keterangan,Warna:validateAmrinColor_(p.warna || '#047857')};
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
const target = rows[ix];
const linkedAttendance = readObjects_(CONFIG.SHEET_ABSEN).concat(readObjects_(CONFIG.SHEET_ABSEN_TAMU)).some(x => String(x.Jadwal_ID || '').trim() === id);
const linkedSdc = readObjects_('SDC_Pengajuan').some(x => String(x.Jadwal_ID || '').trim() === id);
const rangeId = String(target.ID_Rangkaian || '').trim();
const rangeSize = rangeId ? rows.filter(x => String(x.ID_Rangkaian || '').trim() === rangeId).length : 1;
if (linkedAttendance || linkedSdc) throw new Error('Jadwal ini sudah terhubung dengan catatan kehadiran atau pengajuan SDC. Jadwal tidak boleh dihapus.');
if (rangeSize > 1) throw new Error('Jadwal ini bagian dari rangkaian dengan beberapa sesi. Hapus sesi rangkaian memerlukan pemeriksaan khusus agar urutan dan riwayat tidak rusak.');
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