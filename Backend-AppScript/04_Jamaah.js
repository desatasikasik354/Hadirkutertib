/** Endpoint publik aplikasi: daftar lengkap hanya tersedia untuk sesi petugas/admin. */
function getJamaahList(p) {
  const session = validateAnySessionToken_(p && p.token, false);
  if (!['admin','petugas','piket'].includes(String(session.role || '').toLowerCase())) throw new Error('Sesi tidak memiliki akses ke daftar Jamaah.');
  return getJamaahListInternal_();
}
function getTamuList(p) {
  const session = validateAnySessionToken_(p && p.token, false);
  if (!['admin','petugas','piket'].includes(String(session.role || '').toLowerCase())) throw new Error('Sesi tidak memiliki akses ke daftar Tamu.');
  return getTamuListInternal_();
}

function getJamaahListInternal_() {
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

function getTamuListInternal_() {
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
  return getJamaahListInternal_().some(x=>x.id!==String(excludeId||'').trim() && String(x.kelompok||'').trim().toLowerCase()===target && isDapukan995_(x.dapukan));
}
function findWali995ForGroup_(kelompok, excludeId) {
  const matches=getJamaahListInternal_().filter(x=>x.id!==String(excludeId||'').trim() && String(x.kelompok||'').trim().toLowerCase()===String(kelompok||'').trim().toLowerCase() && isDapukan995_(x.dapukan));
  return matches.length===1 ? matches[0] : null;
}
function assertWaliCanLeaveGroup_(waliId, group) {
  const dependents=getJamaahListInternal_().filter(x=>x.id!==String(waliId||'').trim() && x.statusYatimPiatu && String(x.kelompok||'').trim().toLowerCase()===String(group||'').trim().toLowerCase());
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
  const existingPerson=id?getJamaahListInternal_().find(x=>x.id===id):null;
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
    const active=getJamaahListInternal_().find(x=>x.id===id); if(!active) throw new Error('Jamaah aktif tidak ditemukan.');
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
  const jamaah=getJamaahListInternal_(); const ids=new Set(jamaah.map(x=>x.id)); const child=jamaah.find(x=>x.id===childId); if(child && child.statusYatimPiatu) throw new Error('Anak berstatus yatim piatu menggunakan wali otomatis dapukkan 995, bukan relasi orang tua manual.'); if(!ids.has(parentId)||!ids.has(childId)) throw new Error('Orang tua dan anak harus terdaftar sebagai Jamaah Tetap aktif.');
  const sh=getSheet_(CONFIG.SHEET_WALI), all=readObjects_(CONFIG.SHEET_WALI);
  if(all.some(x=>String(x.ID_Orang_Tua)===parentId&&String(x.ID_Anak)===childId&&String(x.Aktif).toLowerCase()!=='false')) throw new Error('Relasi orang tua dan anak tersebut sudah tercatat.');
  appendObject_(sh,{Relasi_ID:'REL-'+Utilities.getUuid(),ID_Orang_Tua:parentId,ID_Anak:childId,Hubungan:relationship,Aktif:true,Dibuat_Pada:new Date(),Diubah_Pada:new Date()});
  return {success:true,message:'Relasi orang tua dan anak berhasil disimpan.'};
}

// UPDATE: pemisahan hasil otomatis dari dapukan dan penetapan manual per jadwal.
function getMuslimunAssignmentData(p) {
  requireAdmin_(p && p.token); ensureSettingSchema_();
  p=p||{};
  const schedules = readObjects_(CONFIG.SHEET_JADWAL).map(x=>({
    id:String(x.Jadwal_ID||''),tanggal:normalizeDate_(x.Tanggal),
    kelompok:String(x.Wilayah||''),tingkatKegiatan:String(x.Tingkat_Kegiatan||''),
    jenisKegiatan:String(x.Jenis_Kegiatan||''),namaAcara:String(x.Nama_Acara||''),
    // UPDATE: pertahankan nama field asli agar mesin kelayakan dapat membaca snapshot jadwal.
    Jadwal_ID:String(x.Jadwal_ID||''),Tanggal:x.Tanggal,Wilayah:String(x.Wilayah||''),
    Tingkat_Kegiatan:String(x.Tingkat_Kegiatan||''),Jenis_Kegiatan:String(x.Jenis_Kegiatan||''),
    Nama_Acara:String(x.Nama_Acara||''),Sesi_Ke:x.Sesi_Ke
  })).filter(x=>x.id);
  const people=getJamaahListInternal_();
  const scheduleId=String(p.jadwalId||'').trim();
  const schedule=schedules.find(x=>x.id===scheduleId);
  if(scheduleId&&!schedule)throw new Error('Jadwal acara tidak ditemukan.');
  const targetGroup=schedule?(schedule.tingkatKegiatan==='Desa'?'':schedule.kelompok):String(p.kelompok||'').trim();
  const groupPeople=targetGroup?people.filter(x=>x.kelompok===targetGroup):people;
  const allRows=readObjects_(CONFIG.SHEET_MUSLIMUN);
  const current=scheduleId?allRows.filter(x=>String(x.Jadwal_ID||'')===scheduleId):[];
  let previous=[];
  if(!current.length&&schedule){
    const earlier=schedules.filter(x=>x.kelompok===schedule.kelompok&&x.tingkatKegiatan===schedule.tingkatKegiatan&&x.jenisKegiatan===schedule.jenisKegiatan&&x.namaAcara===schedule.namaAcara&&(x.tanggal<schedule.tanggal||(x.tanggal===schedule.tanggal&&x.id!==schedule.id))).sort((a,b)=>b.tanggal.localeCompare(a.tanggal));
    const prior=earlier.find(x=>allRows.some(r=>String(r.Jadwal_ID||'')===x.id));
    if(prior)previous=allRows.filter(x=>String(x.Jadwal_ID||'')===prior.id);
  }
  const source=current.length?current:previous;
  const isAutoRole=criteria=>String(criteria||'').trim()==='Aturan Kelayakan (Otomatis)'||AUTO_DAPUKAN_CRITERIA_.some(x=>x.toLowerCase()===String(criteria||'').trim().toLowerCase());
  const assignments=source.filter(x=>{
    const src=String(x.Sumber||'').trim().toLowerCase();
    const manual=src==='manual'||(!src&&!isAutoRole(x.Kriteria));
    return manual && (schedule&&schedule.namaAcara==='MUSLIMUN' || String(x.Kriteria||'')!=='Perwakilan Orang Tua');
  }).map(x=>({criteria:String(x.Kriteria||''),id:String(x.ID_Jamaah||''),nama:String(x.Nama_Snapshot||''),source:'Manual'}));
  let autoAssignments=[];
  if(current.length){
    autoAssignments=current.filter(x=>{
      const src=String(x.Sumber||'').trim().toLowerCase();
      return src==='otomatis'||(!src&&isAutoRole(x.Kriteria))||String(x.Kriteria||'')==='Aturan Kelayakan (Otomatis)';
    }).map(x=>{const person=people.find(p=>p.id===String(x.ID_Jamaah||''));return {criteria:'Aturan Kelayakan (Otomatis)',id:String(x.ID_Jamaah||''),nama:String(x.Nama_Snapshot||''),dapukan:person?person.dapukan:'',kelompok:person?person.kelompok:'',source:'Otomatis',legacy:!String(x.Sumber||'').trim()};});
  } else if(schedule) {
    autoAssignments=buildAutomaticEligibilityForSchedule_(schedule,groupPeople);
  }
  const raw=PropertiesService.getScriptProperties().getProperty('HK_ELIGIBILITY_CRITERIA');
  let criteria=[];try{criteria=raw?JSON.parse(raw):ELIGIBILITY_DEFAULT_CRITERIA_.slice();}catch(_){criteria=ELIGIBILITY_DEFAULT_CRITERIA_.slice();}
  criteria=Array.from(new Set(criteria.map(x=>String(x||'').trim()).filter(Boolean)));
  const manualCriteria=criteria.filter(name=>!AUTO_DAPUKAN_CRITERIA_.some(x=>x.toLowerCase()===name.toLowerCase()) && name!=='Aturan Kelayakan (Otomatis)');
  if(!manualCriteria.includes('Pakar Pendidik'))manualCriteria.push('Pakar Pendidik');
  if(schedule&&schedule.tingkatKegiatan==='Kelompok'&&!manualCriteria.includes('BK Kelompok'))manualCriteria.push('BK Kelompok');
  if(schedule&&schedule.tingkatKegiatan==='Desa'&&!manualCriteria.includes('BK Desa'))manualCriteria.push('BK Desa');
  if(schedule&&schedule.namaAcara==='MUSLIMUN'&&!manualCriteria.includes('Perwakilan Orang Tua'))manualCriteria.push('Perwakilan Orang Tua');
  if(schedule){
    if(schedule.tingkatKegiatan!=='Kelompok')manualCriteria=manualCriteria.filter(x=>x!=='BK Kelompok');
    if(schedule.tingkatKegiatan!=='Desa')manualCriteria=manualCriteria.filter(x=>x!=='BK Desa');
    if(schedule.namaAcara!=='MUSLIMUN')manualCriteria=manualCriteria.filter(x=>x!=='Perwakilan Orang Tua');
  }
  const linkedParentIds=new Set(readObjects_(CONFIG.SHEET_WALI).filter(r=>String(r.Aktif).toLowerCase()!=='false'&&groupPeople.some(ch=>ch.id===String(r.ID_Anak||''))).map(r=>String(r.ID_Orang_Tua||'')));
  const orphanGuardianIds=new Set(groupPeople.filter(ch=>ch.statusYatimPiatu).map(ch=>findWali995ForGroup_(ch.kelompok,ch.id)?.id).filter(Boolean));
  const selectablePeople=targetGroup?people.filter(x=>x.kelompok===targetGroup||linkedParentIds.has(x.id)||orphanGuardianIds.has(x.id)):people;
  return {schedules,selectedSchedule:schedule||null,group:targetGroup,people:selectablePeople.map(x=>({id:x.id,nama:x.nama,dapukan:x.dapukan,kelompok:x.kelompok,statusYatimPiatu:x.statusYatimPiatu})),criteria:manualCriteria,manualCriteria,assignments,autoAssignments,copiedFromPrevious:!current.length&&previous.length>0,legacySnapshot:current.some(x=>!String(x.Sumber||'').trim())};
}

// UPDATE: simpan gabungan peserta otomatis + manual dengan snapshot aturan dan satu kuota perwakilan MUSLIMUN.
function saveMuslimunAssignments(p) {
  requireAdmin_(p && p.token); ensureSettingSchema_(); p=p||{};
  const scheduleId=String(p.jadwalId||'').trim();
  if(!scheduleId)throw new Error('Pilih jadwal acara terlebih dahulu.');
  const schedule=readObjects_(CONFIG.SHEET_JADWAL).find(x=>String(x.Jadwal_ID||'')===scheduleId);
  if(!schedule)throw new Error('Jadwal acara tidak ditemukan.');
  const today=Utilities.formatDate(new Date(),CONFIG.TIMEZONE,'yyyy-MM-dd');
  const oldRows=readObjects_(CONFIG.SHEET_MUSLIMUN).filter(x=>String(x.Jadwal_ID||'')===scheduleId);
  const hasAttendance=readObjects_(CONFIG.SHEET_ABSEN).some(x=>String(x.Jadwal_ID||'').trim()===scheduleId);
  if(normalizeDate_(schedule.Tanggal)<today||hasAttendance)throw new Error('Penetapan jadwal yang sudah menjadi riwayat atau memiliki absensi tidak dapat diubah.');
  if(!Array.isArray(p.assignments))throw new Error('Daftar peserta manual tidak valid.');
  const people=getJamaahListInternal_(),byId=new Map(people.map(x=>[x.id,x]));
  const group=String(schedule.Tingkat_Kegiatan||'').trim()==='Kelompok'?String(schedule.Wilayah||'').trim():'';
  const groupPeople=group?people.filter(x=>x.kelompok===group):people;
  const autoRows=buildAutomaticEligibilityForSchedule_(schedule,groupPeople);
  const autoIds=new Set(autoRows.map(x=>x.id));
  const raw=PropertiesService.getScriptProperties().getProperty('HK_ELIGIBILITY_CRITERIA');
  let master=[];try{master=raw?JSON.parse(raw):ELIGIBILITY_DEFAULT_CRITERIA_.slice();}catch(_){master=ELIGIBILITY_DEFAULT_CRITERIA_.slice();}
  const manualAllowed=new Set(master.filter(name=>!AUTO_DAPUKAN_CRITERIA_.some(x=>x.toLowerCase()===String(name).toLowerCase())));
  MANUAL_ELIGIBILITY_CRITERIA_.forEach(x=>manualAllowed.add(x));
  const clean=[],seen=new Set();let duplicateAutoSkipped=0,parentQuota=0;
  p.assignments.forEach(a=>{
    const criteria=String(a.criteria||'').trim(),id=String(a.id||'').trim();
    if(!criteria||!id)return;
    if(!manualAllowed.has(criteria))throw new Error('Kriteria '+criteria+' bukan kriteria manual. Dapukan diisi otomatis dari Data Jamaah Tetap.');
    if(criteria.length>80)throw new Error('Nama kriteria maksimal 80 karakter.');
    const person=byId.get(id);if(!person)throw new Error('Jamaah '+id+' tidak aktif atau tidak ditemukan.');
    if(group&&criteria!=='Perwakilan Orang Tua'&&criteria!=='BK Desa'&&person.kelompok!==group)throw new Error(person.nama+' bukan anggota kelompok '+group+'.');
    const key=criteria.toLowerCase()+'|'+id;if(seen.has(key))throw new Error('Nama jamaah yang sama tercatat dua kali pada kriteria '+criteria+'.');seen.add(key);
    if(autoIds.has(id)&&criteria!=='Perwakilan Orang Tua'){duplicateAutoSkipped++;return;}
    if(criteria==='BK Kelompok'&&String(schedule.Tingkat_Kegiatan||'').trim()!=='Kelompok')throw new Error('BK Kelompok hanya digunakan untuk jadwal tingkat Kelompok.');
    if(criteria==='BK Desa'&&String(schedule.Tingkat_Kegiatan||'').trim()!=='Desa')throw new Error('BK Desa hanya digunakan untuk jadwal tingkat Desa.');
    if(criteria==='Perwakilan Orang Tua'){
      if(String(schedule.Nama_Acara||'').trim()!=='MUSLIMUN')throw new Error('Perwakilan Orang Tua hanya digunakan untuk jadwal MUSLIMUN.');
      parentQuota++;
      if(parentQuota>1)throw new Error('MUSLIMUN hanya memiliki satu kuota perwakilan untuk seluruh orang tua, bukan satu per keluarga.');
      const children=groupPeople.map(ch=>ch.id);
      const isParent=readObjects_(CONFIG.SHEET_WALI).some(r=>String(r.ID_Orang_Tua||'')===id&&String(r.Aktif).toLowerCase()!=='false'&&children.includes(String(r.ID_Anak||'')));
      const isOrphanWali=groupPeople.some(ch=>ch.statusYatimPiatu&&findWali995ForGroup_(ch.kelompok,ch.id)?.id===id);
      if(!isParent&&!isOrphanWali)throw new Error(person.nama+' belum terdaftar sebagai orang tua/wali pada wilayah jadwal ini.');
    }
    clean.push({criteria,id,nama:person.nama,source:'Manual'});
  });
  if(String(schedule.Nama_Acara||'').trim()==='MUSLIMUN'&&parentQuota!==1)throw new Error('MUSLIMUN wajib memiliki tepat satu penetapan Perwakilan Orang Tua untuk seluruh orang tua.');
  const rule=validateEvent_({tingkatKegiatan:String(schedule.Tingkat_Kegiatan||''),jenisKegiatan:String(schedule.Jenis_Kegiatan||''),namaAcara:String(schedule.Nama_Acara||''),jadwalId:scheduleId,tanggal:schedule.Tanggal,kelompok:schedule.Wilayah,sesiKe:schedule.Sesi_Ke});
  const props=PropertiesService.getScriptProperties();
  const historyRaw=props.getProperty(HK_EVENT_RULE_HISTORY_PROPERTY_);let history=[];try{history=historyRaw?JSON.parse(historyRaw)||[]:[];}catch(_){history=[];}
  const currentVersion=history.length?Number(history[0].version||1):1;
  const version=rule.fromSnapshot&&rule.ruleVersion?Number(rule.ruleVersion):currentVersion;
  const snapshot=JSON.stringify({version,tingkat:schedule.Tingkat_Kegiatan,jenis:schedule.Jenis_Kegiatan,nama:schedule.Nama_Acara,rule:rule.rule});
  const rows=autoRows.map(x=>({Penetapan_ID:'PM-'+Utilities.getUuid(),Jadwal_ID:scheduleId,Tanggal:schedule.Tanggal,Kelompok:schedule.Wilayah,Kriteria:'Aturan Kelayakan (Otomatis)',ID_Jamaah:x.id,Nama_Snapshot:x.nama,Sumber:'Otomatis',Versi_Aturan:version,Snapshot_Aturan:snapshot,Dibuat_Pada:new Date(),Diubah_Pada:new Date()}))
    .concat(clean.map(x=>({Penetapan_ID:'PM-'+Utilities.getUuid(),Jadwal_ID:scheduleId,Tanggal:schedule.Tanggal,Kelompok:schedule.Wilayah,Kriteria:x.criteria,ID_Jamaah:x.id,Nama_Snapshot:x.nama,Sumber:'Manual',Versi_Aturan:version,Snapshot_Aturan:snapshot,Dibuat_Pada:new Date(),Diubah_Pada:new Date()})));
  if(!rows.length)throw new Error('Tidak ada peserta otomatis atau manual untuk disimpan. Periksa aturan dan kriteria terlebih dahulu.');
  const lock=LockService.getScriptLock();lock.waitLock(30000);
  try{
    const sh=getSheet_(CONFIG.SHEET_MUSLIMUN);
    const before=readObjects_(CONFIG.SHEET_MUSLIMUN).map((x,i)=>({x,row:i+2}))
      .filter(v=>String(v.x.Jadwal_ID||'')===scheduleId);
    const insertedIds=[];
    try{
      // UPDATE: tulis seluruh baris baru terlebih dahulu; snapshot lama tetap aman bila penulisan gagal.
      rows.forEach(x=>{appendObject_(sh,x);insertedIds.push(x.Penetapan_ID);});
    }catch(writeError){
      const after=readObjects_(CONFIG.SHEET_MUSLIMUN);
      after.map((x,i)=>({x,row:i+2})).filter(v=>insertedIds.includes(String(v.x.Penetapan_ID||''))).sort((a,b)=>b.row-a.row).forEach(v=>sh.deleteRow(v.row));
      throw writeError;
    }
    const oldIds=new Set(before.map(v=>String(v.x.Penetapan_ID||'')).filter(Boolean));
    const all=readObjects_(CONFIG.SHEET_MUSLIMUN);
    all.map((x,i)=>({x,row:i+2})).filter(v=>String(v.x.Jadwal_ID||'')===scheduleId&&oldIds.has(String(v.x.Penetapan_ID||''))).sort((a,b)=>b.row-a.row).forEach(v=>sh.deleteRow(v.row));
    return {success:true,count:rows.length,automaticCount:autoRows.length,manualCount:clean.length,duplicateAutoSkipped,version,message:'Penetapan berhasil disimpan: '+autoRows.length+' peserta otomatis dan '+clean.length+' peserta manual.'};
  }finally{lock.releaseLock();}
}

function getEligibilityOverview(p) {
  requireAdmin_(p && p.token); ensureSettingSchema_();
  const schedules=readObjects_(CONFIG.SHEET_JADWAL).map(x=>({
    id:String(x.Jadwal_ID||''), tanggal:normalizeDate_(x.Tanggal),
    tingkatKegiatan:String(x.Tingkat_Kegiatan||''), jenisKegiatan:String(x.Jenis_Kegiatan||''),
    namaAcara:String(x.Nama_Acara||''), kelompok:String(x.Wilayah||'')
  })).filter(x=>x.id);
  const scheduleMap=new Map(schedules.map(x=>[x.id,x]));
  const people=new Map(getJamaahListInternal_().map(x=>[x.id,x]));
  const rows=readObjects_(CONFIG.SHEET_MUSLIMUN).map(x=>{
    const sc=scheduleMap.get(String(x.Jadwal_ID||''));
    const person=people.get(String(x.ID_Jamaah||''));
    return sc ? {jadwalId:sc.id,tanggal:sc.tanggal,tingkat:sc.tingkatKegiatan,jenisKegiatan:sc.jenisKegiatan,namaAcara:sc.namaAcara,kelompok:sc.kelompok,kriteria:String(x.Kriteria||''),id:String(x.ID_Jamaah||''),nama:String(x.Nama_Snapshot||person?.nama||''),statusJamaah:person?'Aktif':'Tidak aktif/arsip'} : null;
  }).filter(Boolean);
  return {schedules, rows, total:rows.length, uniqueParticipants:Array.from(new Set(rows.map(x=>x.jadwalId+'|'+x.id))).length};
}

// UPDATE: gabungkan kriteria default terbaru tanpa menghapus kriteria custom lama.
function getEligibilityCriteria(p) {
  requireAdmin_(p && p.token);
  const raw=PropertiesService.getScriptProperties().getProperty('HK_ELIGIBILITY_CRITERIA');
  let list=[]; try { list=raw?JSON.parse(raw):ELIGIBILITY_DEFAULT_CRITERIA_.slice(); } catch(_) { list=ELIGIBILITY_DEFAULT_CRITERIA_.slice(); }
  return {criteria:Array.from(new Set(ELIGIBILITY_DEFAULT_CRITERIA_.concat(list).map(x=>String(x||'').trim()).filter(Boolean))), defaults:ELIGIBILITY_DEFAULT_CRITERIA_.slice()};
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
return getJamaahListInternal_().find(p => p.id.toUpperCase() === x) || null;
}

function findTamu_(id) {
const x = String(id || '').trim().toUpperCase();
return getTamuListInternal_().find(p => p.id.toUpperCase() === x) || null;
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
if (pin.length < 6 || pin.length > 64) {
ui.alert('PIN piket harus 6–64 karakter.');
return;
}
const props = PropertiesService.getScriptProperties();
const salt = Utilities.getUuid();
props.setProperty('PIKET_PIN_SALT', salt);
props.setProperty('PIKET_PIN_HASH', staffPinHash_(pin, salt));
props.deleteProperty(CONFIG.PIKET_PIN_PROPERTY);
ui.alert('PIN piket berhasil disimpan dalam bentuk hash.');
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
