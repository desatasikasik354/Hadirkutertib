function hasEligibleDapukanForEvent_(person, event) {
  const allowed = event && event.rule && event.rule.dapukanAny;
  if (!Array.isArray(allowed) || !allowed.length) return true;
  const raw = String(person && person.dapukan || '');
  const personRoles = raw.split(/[;,|\n\r]+/).map(role => role.trim().toLowerCase()).filter(Boolean);
  const allowedRoles = new Set(allowed.map(role => String(role).trim().toLowerCase()));
  return personRoles.some(role => allowedRoles.has(role));
}

// UPDATE: pemisahan kriteria berdapukan (otomatis) dan kriteria tanpa dapukan (manual).
const AUTO_DAPUKAN_CRITERIA_ = [
  '993','Wakil 993','994','Wakil 994','995','Wakil 995',
  'Penerobos Desa','Mubaligh Desa','Agnia Desa','KU Desa','Penulis KU Desa',
  'Penerobos Kelompok','Mubaligh Kelompok','Mubalighot Kelompok','Agnia Kelompok',
  'KU Kelompok','Penulis KU Kelompok','KMM Desa','Wakil KMM Desa','KMM Kelompok'
];
const MANUAL_ELIGIBILITY_CRITERIA_ = ['Pakar Pendidik','BK Kelompok','BK Desa','Perwakilan Orang Tua'];

// UPDATE: identifikasi orang tua/wali yang boleh dicatat hadir pada MUSLIMUN.
// Kuota kewajiban tetap satu orang untuk seluruh orang tua; pencatatan kehadiran tidak dibatasi kuota.
function isAnyActiveParentForSchedule_(person, p, event, now, lookupCache) {
  if(!person||!event||event.nama!=='MUSLIMUN')return false;
  p=p||{};
  const schedules=lookupCache&&lookupCache.schedulesById?Array.from(lookupCache.schedulesById.values()):readScheduleObjects_();
  let candidates=[];
  const requestedId=String(p.jadwalId||'').trim();
  if(requestedId){
    const selected=schedules.find(x=>String(x.Jadwal_ID||'').trim()===requestedId);
    if(selected)candidates=[selected];
  }else{
    const date=normalizeDate_(p.tanggal)||Utilities.formatDate(now||new Date(),CONFIG.TIMEZONE,'yyyy-MM-dd');
    const region=event.tingkat==='Desa'?'Desa Indihiang':String(p.kelompok||'').trim();
    const session=Math.max(1,Number(p.sesiKe)||1);
    candidates=schedules.filter(x=>normalizeDate_(x.Tanggal)===date&&String(x.Tingkat_Kegiatan||'').trim()===event.tingkat&&String(x.Jenis_Kegiatan||'').trim()===event.jenis&&String(x.Nama_Acara||'').trim()===event.nama&&
      (event.tingkat==='Desa'?String(x.Wilayah||'').trim()===region:(!region||String(x.Wilayah||'').trim()===region))&&
      (!Number(x.Sesi_Ke||0)||Number(x.Sesi_Ke||0)===session));
  }
  const relations=readObjects_(CONFIG.SHEET_WALI);
  const children=readObjects_(CONFIG.SHEET_JAMAAH);
  return candidates.some(schedule=>{
    const group=String(schedule.Tingkat_Kegiatan||'').trim()==='Kelompok'?String(schedule.Wilayah||'').trim():'';
    const childRows=children.filter(ch=>String(ch.ID_Jamaah||'').trim()&&(!group||String(ch.Kelompok||'').trim()===group));
    const childIds=new Set(childRows.map(ch=>String(ch.ID_Jamaah||'').trim()));
    if(relations.some(r=>String(r.ID_Orang_Tua||'').trim()===String(person.id||'').trim()&&String(r.Aktif).toLowerCase()!=='false'&&childIds.has(String(r.ID_Anak||'').trim())))return true;
    return childRows.some(ch=>{
      if(String(ch.Status_Yatim_Piatu||'').trim().toUpperCase()!=='YA')return false;
      const wali=findWali995ForGroup_(String(ch.Kelompok||''),String(ch.ID_Jamaah||''));
      return wali&&String(wali.id||'').trim()===String(person.id||'').trim();
    });
  });
}

// UPDATE: hasil otomatis berdasarkan aturan kegiatan dan wilayah jadwal.
function buildAutomaticEligibilityForSchedule_(schedule, people) {
  if(!schedule) return [];
  const event=validateEvent_({
    tingkatKegiatan:String(schedule.Tingkat_Kegiatan||''),
    jenisKegiatan:String(schedule.Jenis_Kegiatan||''),
    namaAcara:String(schedule.Nama_Acara||''),
    jadwalId:String(schedule.Jadwal_ID||''),
    tanggal:schedule.Tanggal,
    kelompok:schedule.Wilayah,
    sesiKe:schedule.Sesi_Ke
  });
  const levelSet=new Set((event.rule.jenjang||[]).map(x=>String(x||'').trim().toLowerCase()));
  const allowedRoles=new Set((event.rule.dapukanAny||[]).map(x=>String(x||'').trim().toLowerCase()));
  const group=String(schedule.Wilayah||'').trim();
  return (people||[]).filter(person=>{
    if(event.tingkat==='Kelompok' && String(person.kelompok||'').trim()!==group) return false;
    if(!levelSet.has(String(person.jenjang||'').trim().toLowerCase())) return false;
    if(event.rule.gender && String(person.jenisKelamin||'').toUpperCase()!==event.rule.gender) return false;
    if(allowedRoles.size){
      const roles=String(person.dapukan||'').split(/[;,|\n\r]+/).map(x=>x.trim().toLowerCase()).filter(Boolean);
      if(!roles.some(x=>allowedRoles.has(x))) return false;
    }
    // MUSLIMUN memiliki kriteria jabatan tersendiri; orang tua/wali ditetapkan terpisah dengan kuota satu.
    if(event.nama==='MUSLIMUN'){
      const roles=String(person.dapukan||'').split(/[;,|\n\r]+/).map(x=>x.trim().toLowerCase()).filter(Boolean);
      const roleSet=new Set(AUTO_DAPUKAN_CRITERIA_.map(x=>x.toLowerCase()));
      if(!roles.some(x=>roleSet.has(x))) return false;
    }
    return true;
  }).map(person=>({
    criteria:'Aturan Kelayakan (Otomatis)',
    id:String(person.id||''),
    nama:String(person.nama||''),
    dapukan:String(person.dapukan||''),
    source:'Otomatis'
  }));
}

const MUSLIMUN_DEFAULT_CRITERIA_ = ['995','Wakil 995','Perwakilan Orang Tua','Mubaligh Kelompok','Mubalighot Kelompok','Penerobos Kelompok','Pakar Pendidik','Agnia Kelompok','KU Kelompok','KMM Kelompok','BK Kelompok','BK Desa'];
const ELIGIBILITY_DEFAULT_CRITERIA_ = ['995','Wakil 995','Perwakilan Orang Tua','Mubaligh Kelompok','Mubalighot Kelompok','Penerobos Kelompok','Pakar Pendidik','Agnia Kelompok','KU Kelompok','KMM Kelompok','BK Kelompok','BK Desa'];
// UPDATE: aturan kegiatan yang dapat dikelola Administrator; konstanta lama tetap menjadi fallback.
const HK_EVENT_RULES_PROPERTY_ = 'HK_EVENT_RULES_V1';
const HK_EVENT_RULE_HISTORY_PROPERTY_ = 'HK_EVENT_RULE_HISTORY_V1';
function getDefaultManagedEventRules_() {
  const out={kelompok:{},desa:{}};
  Object.keys(EVENT_GROUP).forEach(n=>{const r=EVENT_GROUP[n]||{};out.kelompok[n]={jenjang:(r.jenjang||[]).slice(),gender:r.gender||'',dapukanAny:(r.dapukanAny||[]).slice(),active:true};});
  Object.keys(EVENT_VILLAGE).forEach(k=>{if(k==='Piket')return;out.desa[k]={};Object.keys(EVENT_VILLAGE[k]||{}).forEach(n=>{const r=EVENT_VILLAGE[k][n]||{};out.desa[k][n]={jenjang:(r.jenjang||[]).slice(),gender:r.gender||'',dapukanAny:(r.dapukanAny||[]).slice(),active:true};});});
  return out;
}
function getManagedEventRules_(){const raw=PropertiesService.getScriptProperties().getProperty(HK_EVENT_RULES_PROPERTY_);if(!raw)return getDefaultManagedEventRules_();try{const v=JSON.parse(raw);if(!v||!v.kelompok||!v.desa)throw new Error('bad');return v;}catch(e){throw new Error('Konfigurasi aturan tidak dapat dibaca. Penyimpanan dihentikan agar data tidak tertimpa.');}}
function getEventRule_(level,kind,name){const m=getManagedEventRules_();let r=null;if(level==='Kelompok'){r=m.kelompok[name]||(!Object.prototype.hasOwnProperty.call(m.kelompok,name)?EVENT_GROUP[name]:null);}else if(level==='Desa'){r=kind==='Piket'?(EVENT_VILLAGE.Piket&&EVENT_VILLAGE.Piket[name]):((m.desa[kind]||{})[name]||((EVENT_VILLAGE[kind]||{})[name]));}if(!r||r.active===false)return null;return {jenjang:Array.isArray(r.jenjang)?r.jenjang.slice():[],gender:String(r.gender||'').toUpperCase(),dapukanAny:Array.isArray(r.dapukanAny)?r.dapukanAny.slice():[],max:r.max};}
function getEventOptions(){const m=getManagedEventRules_(),kelompok=Object.keys(m.kelompok).filter(n=>m.kelompok[n]&&m.kelompok[n].active!==false),desa=[],desaAcara={};Object.keys(m.desa).forEach(k=>{const active={};Object.keys(m.desa[k]||{}).forEach(n=>{if(m.desa[k][n]&&m.desa[k][n].active!==false)active[n]=m.desa[k][n];});if(Object.keys(active).length){desa.push(k);desaAcara[k]=active;}});if(EVENT_VILLAGE.Piket){desa.push('Piket');desaAcara.Piket=EVENT_VILLAGE.Piket;}return {kelompok,desa,desaAcara};}
// UPDATE: endpoint pengelolaan aturan khusus Administrator.
function getAdminEventRules(p){requireAdmin_(p&&p.token);const raw=PropertiesService.getScriptProperties().getProperty(HK_EVENT_RULE_HISTORY_PROPERTY_);let history=[];if(raw){try{history=JSON.parse(raw)||[];}catch(e){throw new Error('Riwayat aturan tidak dapat dibaca.');}}return {rules:getManagedEventRules_(),history,jenjang:JENJANG_URUTAN.slice()};}
function saveAdminEventRules(p){requireAdmin_(p&&p.token);p=p||{};const src=p.rules;if(!src||!src.kelompok||!src.desa)throw new Error('Format aturan tidak valid.');const allowed=new Set(JENJANG_URUTAN),clean={kelompok:{},desa:{}};let count=0;function rule_(n,r){n=String(n||'').trim();if(!n||n.length>100||!r)throw new Error('Nama atau detail aturan tidak valid.');const levels=[...new Set((Array.isArray(r.jenjang)?r.jenjang:[]).map(x=>String(x).trim()).filter(Boolean))];if(!levels.length||levels.some(x=>!allowed.has(x)))throw new Error('Pilih minimal satu jenjang valid untuk '+n+'.');const gender=String(r.gender||'').toUpperCase();if(gender&&!['L','P'].includes(gender))throw new Error('Jenis kelamin tidak valid pada '+n+'.');const roles=[...new Set((Array.isArray(r.dapukanAny)?r.dapukanAny:[]).map(x=>String(x).trim()).filter(Boolean))];if(roles.length>100||roles.some(x=>x.length>80))throw new Error('Daftar dapukan tidak valid pada '+n+'.');count++;return {jenjang:levels,gender,dapukanAny:roles,active:r.active!==false};}Object.keys(src.kelompok).forEach(n=>clean.kelompok[n]=rule_(n,src.kelompok[n]));Object.keys(src.desa).forEach(k=>{if(!k||k==='Piket'||k.length>80)throw new Error('Kategori desa tidak valid.');clean.desa[k]={};Object.keys(src.desa[k]||{}).forEach(n=>clean.desa[k][n]=rule_(n,src.desa[k][n]));});if(!count||count>100)throw new Error('Jumlah aturan tidak valid.');const serialized=JSON.stringify(clean);if(serialized.length>8000)throw new Error('Konfigurasi terlalu besar untuk penyimpanan aman.');const lock=LockService.getScriptLock();lock.waitLock(30000);try{const props=PropertiesService.getScriptProperties(),old=props.getProperty(HK_EVENT_RULES_PROPERTY_),raw=props.getProperty(HK_EVENT_RULE_HISTORY_PROPERTY_);let hist=[];if(raw){try{hist=JSON.parse(raw)||[];}catch(e){throw new Error('Riwayat rusak; penyimpanan dibatalkan.');}}const version=hist.length?Number(hist[0].version||1)+1:2;hist.unshift({version,changedAt:new Date().toISOString(),changedBy:'Administrator',note:String(p.note||'Pembaruan aturan').slice(0,200),eventCount:count});hist=hist.slice(0,10);props.setProperty(HK_EVENT_RULE_HISTORY_PROPERTY_,JSON.stringify(hist));props.setProperty(HK_EVENT_RULES_PROPERTY_,serialized);if(props.getProperty(HK_EVENT_RULES_PROPERTY_)!==serialized){if(raw)props.setProperty(HK_EVENT_RULE_HISTORY_PROPERTY_,raw);else props.deleteProperty(HK_EVENT_RULE_HISTORY_PROPERTY_);throw new Error('Verifikasi penyimpanan gagal.');}return {success:true,version,message:'Aturan berhasil disimpan. Data absensi dan jadwal lama tidak dihapus; validasi berikutnya menggunakan aturan aktif terbaru.'};}finally{lock.releaseLock();}}
// UPDATE: jadwal yang sudah memiliki snapshot tetap memakai aturan saat penetapan disimpan.
function getScheduleRuleSnapshot_(p,level,kind,name){
  p=p||{};
  const rows=readObjects_(CONFIG.SHEET_MUSLIMUN);
  let scheduleId=String(p.jadwalId||'').trim();
  if(!scheduleId&&p.tanggal){
    const date=normalizeDate_(p.tanggal);
    const region=level==='Desa'?'Desa Indihiang':String(p.kelompok||'').trim();
    const matches=readScheduleObjects_().filter(x=>normalizeDate_(x.Tanggal)===date&&String(x.Wilayah||'').trim()===region&&String(x.Tingkat_Kegiatan||'').trim()===level&&String(x.Jenis_Kegiatan||'').trim()===kind&&String(x.Nama_Acara||'').trim()===name);
    const session=Math.max(1,Number(p.sesiKe)||1);
    const selected=matches.filter(x=>Number(x.Sesi_Ke||0)===session);
    if(selected.length===1)scheduleId=String(selected[0].Jadwal_ID||'').trim();
    else if(matches.length===1)scheduleId=String(matches[0].Jadwal_ID||'').trim();
  }
  if(!scheduleId)return null;
  const row=rows.find(x=>String(x.Jadwal_ID||'').trim()===scheduleId&&String(x.Snapshot_Aturan||'').trim());
  if(!row)return null;
  try{return JSON.parse(String(row.Snapshot_Aturan));}catch(e){throw new Error('Snapshot aturan jadwal '+scheduleId+' rusak. Validasi dihentikan untuk melindungi data.');}
}
function validateEvent_(p){
  const level=String((p&&p.tingkatKegiatan)||'').trim(),kind=String((p&&p.jenisKegiatan)||'').trim(),name=String((p&&p.namaAcara)||'').trim();
  if(level!=='Kelompok'&&level!=='Desa')throw new Error('Tingkat kegiatan harus Kelompok atau Desa.');
  const snapshot=getScheduleRuleSnapshot_(p,level,kind,name);
  const rule=snapshot&&snapshot.rule?snapshot.rule:getEventRule_(level,kind,name);
  if(!rule)throw new Error('Pilihan kegiatan tidak valid atau sudah dinonaktifkan ('+(kind||level)+' - '+(name||'-')+').');
  return {tingkat:level,jenis:kind,nama:name,rule,ruleVersion:snapshot?Number(snapshot.version||1):null,fromSnapshot:!!snapshot};
}

/** Cache baca-saja untuk satu permintaan pemuatan absensi manual. */
function buildManualEligibilityLookupCache_(p, ev, now) {
  const schedules = readScheduleObjects_();
  const assignments = readObjects_(CONFIG.SHEET_MUSLIMUN);
  const schedulesByMatchKey = new Map();
  const schedulesById = new Map();
  const assignmentsBySchedule = new Map();
  const assignmentCountBySchedule = new Map();
  const criteriaBySchedulePerson = new Map();
  const assignedSchedulesByPerson = new Map();
  const legacyAssignedBySchedule = new Map();
  const versionedScheduleIds = new Set();

  // Index jadwal sekali. Sebelumnya setiap jamaah memfilter seluruh sheet jadwal.
  schedules.forEach(row => {
    const scheduleId = String(row.Jadwal_ID || '').trim();
    if (scheduleId) schedulesById.set(scheduleId, row);
    const key = [normalizeDate_(row.Tanggal), String(row.Wilayah || '').trim(),
      String(row.Tingkat_Kegiatan || '').trim(), String(row.Jenis_Kegiatan || '').trim(),
      String(row.Nama_Acara || '').trim()].join('|');
    if (!schedulesByMatchKey.has(key)) schedulesByMatchKey.set(key, []);
    schedulesByMatchKey.get(key).push(row);
  });

  assignments.forEach(row => {
    const scheduleId = String(row.Jadwal_ID || '').trim();
    if (scheduleId) assignmentCountBySchedule.set(scheduleId, (assignmentCountBySchedule.get(scheduleId) || 0) + 1);
    if(scheduleId&&String(row.Snapshot_Aturan||'').trim())versionedScheduleIds.add(scheduleId);
    if(scheduleId&&!String(row.Sumber||'').trim()&&String(row.ID_Jamaah||'').trim()){
      if(!legacyAssignedBySchedule.has(scheduleId))legacyAssignedBySchedule.set(scheduleId,new Set());
      legacyAssignedBySchedule.get(scheduleId).add(String(row.ID_Jamaah||'').trim());
    }
    const personId = String(row.ID_Jamaah || '').trim();
    if (!scheduleId || !personId) return;
    if (!assignmentsBySchedule.has(scheduleId)) assignmentsBySchedule.set(scheduleId, new Set());
    assignmentsBySchedule.get(scheduleId).add(personId);
    const key = scheduleId + '|' + personId;
    if (!criteriaBySchedulePerson.has(key)) criteriaBySchedulePerson.set(key, new Set());
    criteriaBySchedulePerson.get(key).add(String(row.Kriteria || '')); // Pertahankan perbandingan persis seperti kode lama.
    if (!assignedSchedulesByPerson.has(personId)) assignedSchedulesByPerson.set(personId, new Set());
    assignedSchedulesByPerson.get(personId).add(scheduleId);
  });
  return { schedules, schedulesByMatchKey, schedulesById, assignments, assignmentsBySchedule,
    assignmentCountBySchedule, criteriaBySchedulePerson, assignedSchedulesByPerson,
    legacyAssignedBySchedule, versionedScheduleIds };
}

function isMuslimunParentRepresentative_(person,p,event,now,lookupCache) {
  // UPDATE: untuk izin wilayah petugas, semua orang tua/wali aktif boleh dicatat hadir,
  // bukan hanya satu orang yang dipilih sebagai pemenuh kuota kewajiban.
  return isAnyActiveParentForSchedule_(person,p,event,now,lookupCache);
}
function isMuslimunParticipantAssigned_(person, p, event, now, lookupCache) {
  if (!event || event.nama !== 'MUSLIMUN') return true;
  const checkDate=(p&&p.tanggal)?new Date(normalizeDate_(p.tanggal)+'T12:00:00+07:00'):(now||new Date());
  // UPDATE: orang tua/wali lain tetap boleh dicatat hadir meskipun bukan wakil kuota.
  if(isAnyActiveParentForSchedule_(person,p,event,checkDate,lookupCache))return true;
  const schedule=findMatchingAttendanceSchedule_(p||{},event,person,checkDate,lookupCache);
  if(!schedule)return false;
  const ids=lookupCache&&lookupCache.assignmentsBySchedule?lookupCache.assignmentsBySchedule.get(String(schedule.Jadwal_ID||'').trim()):null;
  if(ids)return ids.has(String(person.id||'').trim());
  return readObjects_(CONFIG.SHEET_MUSLIMUN).some(x=>String(x.Jadwal_ID||'').trim()===String(schedule.Jadwal_ID||'').trim()&&String(x.ID_Jamaah||'').trim()===String(person.id||'').trim());
}
function isScheduledParticipantAssigned_(person,p,event,now,lookupCache) {
  const checkDate=(p && p.tanggal)?new Date(normalizeDate_(p.tanggal)+'T12:00:00+07:00'):(now||new Date());
  const schedule=findMatchingAttendanceSchedule_(p||{},event,person,checkDate,lookupCache);
  if(!schedule) return true;
  const scheduleId=String(schedule.Jadwal_ID||'').trim();
  if (lookupCache && lookupCache.assignmentsBySchedule) {
    const ids=lookupCache.assignmentsBySchedule.get(scheduleId);
    // Jadwal non-MUSLIMUN tanpa daftar penetapan tetap memakai aturan kelayakan lama.
    if (!(lookupCache.assignmentCountBySchedule.get(scheduleId) || 0)) return true;
    return !!(ids && ids.has(String(person.id||'').trim()));
  }
  const rows=readObjects_(CONFIG.SHEET_MUSLIMUN).filter(x=>String(x.Jadwal_ID||'').trim()===scheduleId);
  if(!rows.length) return true;
  return rows.some(x=>String(x.ID_Jamaah||'').trim()===String(person.id||'').trim());
}


// UPDATE: penetapan lama tanpa metadata versi diperlakukan sebagai snapshot daftar peserta.
// Ini menjaga peserta yang telah ditetapkan tetap dapat divalidasi walau aturan master berubah.
function isLegacyAssignedParticipant_(person,p,event,now,lookupCache){
  if(!person||!event)return false;
  const schedule=findMatchingAttendanceSchedule_(p||{},event,person,now||new Date(),lookupCache);
  if(!schedule)return false;
  const scheduleId=String(schedule.Jadwal_ID||'').trim();
  if(lookupCache&&lookupCache.legacyAssignedBySchedule&&lookupCache.versionedScheduleIds){
    if(lookupCache.versionedScheduleIds.has(scheduleId))return false;
    const ids=lookupCache.legacyAssignedBySchedule.get(scheduleId);
    return !!(ids&&ids.has(String(person.id||'').trim()));
  }
  const rows=readObjects_(CONFIG.SHEET_MUSLIMUN).filter(x=>String(x.Jadwal_ID||'').trim()===scheduleId);
  if(!rows.length||rows.some(x=>String(x.Snapshot_Aturan||'').trim()))return false;
  return rows.some(x=>String(x.ID_Jamaah||'').trim()===String(person.id||'').trim()&&!String(x.Sumber||'').trim());
}

function validatePersonForEvent_(person, event, p) {
const r = event.rule;
if (event.nama === 'MUSLIMUN' && !isMuslimunParticipantAssigned_(person,p,event)) {
  throw new Error(person.nama + ' belum ditetapkan sebagai peserta wajib hadir MUSLIMUN untuk kelompok dan jadwal ini. Hubungi Administrator.');
}
if (event.nama !== 'MUSLIMUN' && !isScheduledParticipantAssigned_(person,p,event)) {
  throw new Error(person.nama + ' tidak termasuk daftar peserta wajib hadir yang ditetapkan untuk jadwal ini.');
}
const legacyAssigned=isLegacyAssignedParticipant_(person,p,event,new Date());
const isAdditionalMuslimunParent=event.nama==='MUSLIMUN'&&isAnyActiveParentForSchedule_(person,p,event,new Date());
if(!legacyAssigned){
const personLevel = String(person.jenjang || '').trim().toLocaleLowerCase('id');
const allowedLevels = (r.jenjang || []).map(x => String(x || '').trim().toLocaleLowerCase('id'));
if (!allowedLevels.includes(personLevel) && !isAdditionalMuslimunParent) {
throw new Error(person.nama + ' tidak memenuhi syarat jenjang untuk acara ' + event.nama + '.');
}
if (!hasEligibleDapukanForEvent_(person, event) && !isAdditionalMuslimunParent) {
throw new Error(person.nama + ' tidak memiliki dapukan yang memenuhi syarat untuk acara ' + event.nama + '.');
}
}
if (!legacyAssigned && !isAdditionalMuslimunParent && r.gender && String(person.jenisKelamin || '').toUpperCase() !== r.gender) {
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

  const end = normalizeClockTime_(schedule.Waktu_Selesai); // UPDATE: ambil jam selesai dari jadwal yang sama dengan Jadwal_ID terpilih.
  if (!end) { // UPDATE: cegah absensi normal terbuka tanpa batas jika jam selesai belum diatur.
    throw new Error('Jadwal acara ' + ev.nama + ' ditemukan, tetapi Waktu_Selesai belum diatur. Lengkapi jam selesai sebelum membuka absensi.');
  }

  const today = Utilities.formatDate(now, CONFIG.TIMEZONE, 'yyyy-MM-dd');
  const startAt = new Date(today + 'T' + start + ':00+07:00');
  let endAt = new Date(today + 'T' + end + ':00+07:00'); // UPDATE: hitung batas penutupan berdasarkan tanggal kegiatan dan jam selesai.
  if (clockMinutes_(end) < clockMinutes_(start)) { // UPDATE: dukung jadwal lintas tengah malam tanpa mengubah data jadwal lama.
    endAt = new Date(endAt.getTime() + 24 * 60 * 60 * 1000);
  }

  const openAt = new Date(startAt.getTime() - 60 * 60 * 1000);
  if (now.getTime() < openAt.getTime()) {
    const openClock = Utilities.formatDate(openAt, CONFIG.TIMEZONE, 'HH:mm');
    throw new Error('Absensi acara ' + ev.nama + ' belum dibuka. Absensi dibuka pukul ' + openClock + ' WIB, tepat 1 jam sebelum acara dimulai pukul ' + start + ' WIB.');
  }

  if (now.getTime() >= endAt.getTime()) { // UPDATE: tutup absensi reguler tepat saat mencapai Waktu_Selesai.
    throw new Error('Absensi acara ' + ev.nama + ' sudah ditutup. Batas pencatatan adalah pukul ' + end + ' WIB sesuai jadwal.');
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

function findMatchingAttendanceSchedule_(p, ev, person, now, lookupCache) {
  if (!ev) return null;
  p = p || {};
  // UPDATE: tanggal eksplisit dari proses SDC/absensi menjadi sumber utama.
  // Jangan menggantinya dengan tanggal hari ini ketika memvalidasi jadwal lampau.
  const requestedDate = normalizeDate_(p.tanggal);
  const date = requestedDate || Utilities.formatDate(now || new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd');
  const requestedId = String(p.jadwalId || '').trim();
  const region = ev.tingkat === 'Desa' ? 'Desa Indihiang' : String(p.kelompok || (person && person.kelompok) || '').trim();
  const matchKey = [date, region, String(ev.tingkat || '').trim(), String(ev.jenis || '').trim(), String(ev.nama || '').trim()].join('|');
  let matches;
  if (lookupCache && lookupCache.schedulesByMatchKey) {
    matches = lookupCache.schedulesByMatchKey.get(matchKey) || [];
  } else {
    matches = readScheduleObjects_().filter(row => normalizeDate_(row.Tanggal) === date &&
      String(row.Wilayah || '').trim() === region && String(row.Tingkat_Kegiatan || '').trim() === String(ev.tingkat || '').trim() &&
      String(row.Jenis_Kegiatan || '').trim() === String(ev.jenis || '').trim() && String(row.Nama_Acara || '').trim() === String(ev.nama || '').trim());
  }
  if (requestedId) return matches.find(row => String(row.Jadwal_ID || '').trim() === requestedId) || null;
  // UPDATE: Admin dapat mencatat orang tua yang berasal dari kelompok berbeda;
  // cari jadwal kelompok anak yang memiliki relasi aktif dengan orang tua tersebut.
  if(ev.nama==='MUSLIMUN'&&person&&!String(p.kelompok||'').trim()){
    const allSchedules=readScheduleObjects_().filter(row=>normalizeDate_(row.Tanggal)===date&&
      String(row.Tingkat_Kegiatan||'').trim()===String(ev.tingkat||'').trim()&&
      String(row.Jenis_Kegiatan||'').trim()===String(ev.jenis||'').trim()&&
      String(row.Nama_Acara||'').trim()===String(ev.nama||'').trim());
    const sessionWanted=Math.max(1,Number(p.sesiKe)||1);
    const related=allSchedules.filter(row=>(!Number(row.Sesi_Ke||0)||Number(row.Sesi_Ke||0)===sessionWanted)&&
      isAnyActiveParentForSchedule_(person,Object.assign({},p,{jadwalId:String(row.Jadwal_ID||'')}),ev,now,lookupCache));
    if(related.length===1)return related[0];
    if(related.length>1){
      const relatedInPersonRegion=related.filter(row=>String(row.Wilayah||'').trim()===String((person&&person.kelompok)||'').trim());
      if(relatedInPersonRegion.length===1)return relatedInPersonRegion[0];
      if(!matches.length)return null;
    }
  }
  const sessionNo = Math.max(1, Number(p.sesiKe) || 1);
  if (!matches.length) return null;
  if (ev.nama === 'MUSLIMUN' && person && person.id) {
    const assignedIds = lookupCache && lookupCache.assignedSchedulesByPerson
      ? (lookupCache.assignedSchedulesByPerson.get(String(person.id).trim()) || new Set())
      : new Set(readObjects_(CONFIG.SHEET_MUSLIMUN).filter(x => String(x.ID_Jamaah || '').trim() === String(person.id).trim()).map(x => String(x.Jadwal_ID || '').trim()));
    const assigned = matches.filter(row => assignedIds.has(String(row.Jadwal_ID || '').trim()));
    if (assigned.length) {
      const explicit = assigned.filter(row => Number(row.Sesi_Ke || 0) > 0);
      if (explicit.length) return explicit.find(row => Number(row.Sesi_Ke) === sessionNo) || null;
      return assigned.length === 1 ? assigned[0] : null;
    }
  }
  const explicit = matches.filter(row => Number(row.Sesi_Ke || 0) > 0 && String(row.ID_Rangkaian || '').trim());
  if (explicit.length) {
    const rangeIds = new Set(explicit.map(row => String(row.ID_Rangkaian || '').trim()));
    if (rangeIds.size !== 1 || explicit.length !== matches.length) return null;
    const candidates = explicit.filter(row => Number(row.Sesi_Ke) === sessionNo);
    return candidates.length === 1 ? candidates[0] : null;
  }
  // Legacy rows are not ordered into sessions: only a single unambiguous row is safe.
  return matches.length === 1 ? matches[0] : null;
}

function getAttendanceSessionOptions(p) {
  p = p || {};
  validateAnySessionToken_(p.token, isPiketEvent_(p));
  const ev = validateEvent_(p);
  const today = Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd');
  const rows = readScheduleObjects_().filter(row => normalizeDate_(row.Tanggal) === today &&
    String(row.Tingkat_Kegiatan || '').trim() === ev.tingkat && String(row.Jenis_Kegiatan || '').trim() === ev.jenis &&
    String(row.Nama_Acara || '').trim() === ev.nama);
  const byRegion = {};
  rows.forEach(row => { const region=String(row.Wilayah||'').trim(); if(!byRegion[region])byRegion[region]=[]; byRegion[region].push(row); });
  const sessionNumbers = new Set();
  const ambiguousRegions = [];
  Object.keys(byRegion).forEach(region => {
    const list = byRegion[region];
    const explicit = list.filter(row => String(row.ID_Rangkaian || '').trim() && Number(row.Sesi_Ke || 0) > 0);
    const rangeIds = new Set(explicit.map(row => String(row.ID_Rangkaian || '').trim()));
    const sessionKeys = explicit.map(row => Number(row.Sesi_Ke));
    const duplicateSessionNo = new Set(sessionKeys).size !== sessionKeys.length;
    if (explicit.length && explicit.length === list.length && rangeIds.size === 1 && !duplicateSessionNo && list.every(row => String(row.Tipe_Sesi || '') === 'Rangkaian')) {
      explicit.forEach(row => sessionNumbers.add(Number(row.Sesi_Ke)));
    } else if (list.length === 1) {
      sessionNumbers.add(Number(list[0].Sesi_Ke || 1));
    } else ambiguousRegions.push(region);
  });
  const legacyOrSingleOnly = Object.values(byRegion).every(list => list.length === 1 && (String(list[0].Tipe_Sesi || '') !== 'Rangkaian'));
  const sessions = Array.from(sessionNumbers).sort((a,b)=>a-b).map(n=>({sesiKe:n,label:n===1 && legacyOrSingleOnly?'Satu Sesi':'Sesi '+n}));
  return {tanggal:today,sessions,hasSchedule:rows.length>0,ambiguous:ambiguousRegions.length>0,ambiguousRegions};
}

/**
 * Pembacaan khusus jadwal agar Waktu_Mulai/Waktu_Selesai tetap berupa
 * nilai asli Google Sheets (Date/angka), tidak hilang akibat format tampilan.
 */
/**
 * Normalisasi aman header Jadwal_Amrin.
 * - Memulihkan A1 menjadi Timestamp hanya jika A1 kosong dan kolom A berisi data.
 * - Tidak menghapus kolom/baris atau memindahkan data.
 * - Header Timestamp duplikat di kolom lain diberi nama penanda agar tidak
 *   menimpa pemetaan kolom Timestamp asli.
 */