/** Rekap berisi PII/alasan izin; wajib sesi petugas/admin aktif. */
function requireReportSession_(token) {
  const session = validateAnySessionToken_(token, false);
  if (!['admin','petugas'].includes(String(session.role || '').toLowerCase())) throw new Error('Rekap pribadi hanya dapat diakses Admin/Petugas.');
  return session;
}

// UPDATE: agregasi status satu kewajiban kegiatan dari beberapa sesi.
// Kehadiran pada sesi mana pun memenuhi kewajiban; jika tidak hadir, status
// Izin/Sakit terakhir yang tercatat dipakai satu kali, selain itu Tanpa Keterangan.
function summarizeAmrinActivityAttendance_(activityMap) {
  const result={hadir:0,inTime:0,onTime:0,hadirTerlambat:0,hadirSDC:0,izin:0,sakit:0,tk:0};
  activityMap.forEach(entries=>{
    const attended=entries.filter(x=>x.status==='Hadir');
    if(attended.length){
      result.hadir++;
      attended.sort((a,b)=>(a.ts||Number.MAX_SAFE_INTEGER)-(b.ts||Number.MAX_SAFE_INTEGER));
      const chosen=attended[0];
      if(chosen.viaSDC) result.hadirSDC++;
      else if(chosen.timing==='Terlambat'||chosen.timing==='Hadir Terlambat') result.hadirTerlambat++;
      else if(chosen.timing==='In Time') result.inTime++;
      else result.onTime++;
      return;
    }
    const permissions=entries.filter(x=>x.status==='Izin'||x.status==='Sakit').sort((a,b)=>(a.ts||0)-(b.ts||0));
    const finalStatus=permissions.length?permissions[permissions.length-1].status:'Tanpa Keterangan';
    if(finalStatus==='Izin') result.izin++;
    else if(finalStatus==='Sakit') result.sakit++;
    else result.tk++;
  });
  result.hadirTepatWaktu=result.inTime+result.onTime;
  return result;
}

function getDetailedRecapReport(p) {
  p = p || {};
  requireReportSession_(p.token);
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
  const jamaahList = getJamaahListInternal_();
  if (selectedGroup && !jamaahList.some(person => String(person.kelompok || '').trim() === selectedGroup)) {
    throw new Error('Nama kelompok tidak ditemukan pada data jamaah aktif. Muat ulang pilihan kelompok.');
  }
  // UPDATE: kelayakan laporan dihitung per Jadwal_ID. Penetapan tersimpan
  // (otomatis + manual) menjadi sumber utama; jadwal tanpa penetapan memakai
  // aturan otomatis aktif sebagai fallback yang kompatibel dengan data lama.
  const fallbackEligible = jamaahList.filter(person => ev.rule.jenjang.includes(person.jenjang) && hasEligibleDapukanForEvent_(person, ev) && (!ev.rule.gender || String(person.jenisKelamin || '').trim().toUpperCase() === ev.rule.gender) && (!selectedGroup || String(person.kelompok || '').trim() === selectedGroup));
  const allSchedules = readObjects_(CONFIG.SHEET_JADWAL);
  const schedules = allSchedules.filter(x => inside(x.Tanggal) && String(x.Tingkat_Kegiatan||'').trim()===ev.tingkat && String(x.Jenis_Kegiatan||'').trim()===ev.jenis && String(x.Nama_Acara||'').trim()===ev.nama && (!selectedGroup || String(x.Wilayah||'').trim()===selectedGroup));
  const assignmentRows = readObjects_(CONFIG.SHEET_MUSLIMUN);
  const eligibleIdsBySchedule = new Map();
  const eligiblePeopleById = new Map();
  schedules.forEach(schedule => {
    const scheduleId = String(schedule.Jadwal_ID || '').trim();
    const saved = scheduleId ? assignmentRows.filter(row => String(row.Jadwal_ID || '').trim() === scheduleId) : [];
    let ids;
    if (saved.length) {
      ids = new Set(saved.map(row => String(row.ID_Jamaah || '').trim()).filter(Boolean));
    } else {
      const scope = String(schedule.Tingkat_Kegiatan || '').trim() === 'Kelompok'
        ? jamaahList.filter(person => String(person.kelompok || '').trim() === String(schedule.Wilayah || '').trim())
        : jamaahList;
      ids = new Set(buildAutomaticEligibilityForSchedule_(schedule, scope).map(item => String(item.id || '').trim()).filter(Boolean));
    }
    eligibleIdsBySchedule.set(scheduleId, ids);
    ids.forEach(id => { const person = jamaahList.find(item => item.id === id); if (person) eligiblePeopleById.set(id, person); });
  });
  // Jadwal historis tanpa data penetapan tetap dapat direkap dengan aturan aktif.
  const eligible = schedules.length ? Array.from(eligiblePeopleById.values()) : fallbackEligible;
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
    if(!sessionMap[key]) {
      const explicitNo=Number(x.Sesi_Ke||0);
      const isSingle=String(x.Tipe_Sesi||'')==='Satu Sesi';
      const sesiKe=explicitNo>0?explicitNo:(ordered.length===1?1:0);
      const sesiLabel=isSingle?'Satu Sesi':(explicitNo>0?'Sesi '+explicitNo:(ordered.length>1?'Jadwal lama (perlu pemeriksaan)':'Satu Sesi'));
      sessionMap[key]={key,tanggal:date,label:weekdayOccurrenceLabel_(date),sesiLabel, idRangkaian:String(x.ID_Rangkaian||''),wilayah:region,materi:String(x.Materi||'').trim(),tempat:String(x.Tempat||'').trim(),jadwalId,waktuMulai:normalizeClockTime_(x.Waktu_Mulai),sesiKe,sumber:'Jadwal Amrin Jami\''};
    }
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
  // UPDATE: satu ID_Rangkaian pada tanggal/wilayah yang sama dihitung sebagai
  // satu kewajiban kegiatan. Detail status setiap Jadwal_ID tetap disimpan
  // pada statusSesi agar riwayat absensi per sesi tidak hilang.
  const participantRows=eligible.map(person=>{
    const perSession=[];
    const relevantSessions=sessions.filter(x=>x.sesiKe>0 && (ev.tingkat==='Desa'||x.wilayah===String(person.kelompok||'Belum Dikelompokkan').trim()) && (eligibleIdsBySchedule.get(String(x.jadwalId||'')) || new Set()).has(person.id));
    const activityMap=new Map();
    relevantSessions.forEach(session=>{
      const record=latest[session.key+'|'+person.id]||null;
      const status=record ? String(record.Status||'').trim() : 'Tanpa Keterangan';
      const timing=record && status==='Hadir' ? attendanceScheduleStatus_(record, allSchedules) : '';
      const viaSDC=!!(record && (String(record.Jenis_Input||'').trim()==='SDC' || String(record.Metode_Kehadiran||'').trim()==='Hadir via SDC'));
      const entry={session,record,status:status||'Tanpa Keterangan',timing,viaSDC,ts:record?Number(record._ts||0):0};
      // ID_Rangkaian hanya menggabungkan sesi pada tanggal dan wilayah yang sama.
      // Jadwal tanpa ID_Rangkaian tetap menjadi kegiatan tersendiri.
      const activityId=String(session.idRangkaian||'').trim() || ('JADWAL:'+String(session.jadwalId||session.key));
      const activityKey=session.tanggal+'|'+session.wilayah+'|'+activityId;
      if(!activityMap.has(activityKey)) activityMap.set(activityKey,[]);
      activityMap.get(activityKey).push(entry);
      perSession.push({tanggal:session.tanggal,label:session.label,wilayah:session.wilayah,jadwalId:session.jadwalId,sesiKe:session.sesiKe,status:entry.status,ketepatanWaktu:timing,metodeKehadiran:viaSDC?'Hadir via SDC':(record?String(record.Metode_Kehadiran||'Hadir Langsung'):''),alasanSDC:viaSDC?String(record.Alasan_SDC||record.Keterangan||''):'',diverifikasiOleh:viaSDC?String(record.Diverifikasi_Oleh||''):'',waktuHadir:record && status==='Hadir' ? formatAttendanceDateTime_(record) : ''});
    });
    const activityCounts=summarizeAmrinActivityAttendance_(activityMap);
    const {hadir,inTime,onTime,hadirTerlambat,hadirSDC,izin,sakit,tk,hadirTepatWaktu}=activityCounts;
    const totalKegiatan=activityMap.size;
    const pct=n=>totalKegiatan?+(n/totalKegiatan*100).toFixed(2):0;
    return {id:person.id,nama:person.nama,kelompok:person.kelompok||'Belum Dikelompokkan',jenjang:person.jenjang||'Belum Ditentukan',gender:normGender(person.jenisKelamin),hadir,inTime,onTime,hadirTepatWaktu,hadirTerlambat,hadirSDC,izin,sakit,tk,totalSesi:totalKegiatan,totalKegiatan,persentaseHadir:pct(hadir),persentaseTepatWaktu:pct(hadirTepatWaktu),persentaseTerlambat:pct(hadirTerlambat),persentaseIzin:pct(izin),persentaseSakit:pct(sakit),persentaseTK:pct(tk),aktif:totalKegiatan>0 && hadir>=Math.ceil(totalKegiatan*0.5),statusSesi:perSession};
  });
  const totalBySession=sessions.map(session=>{
    const sessionEligibleIds=eligibleIdsBySchedule.get(String(session.jadwalId||'')) || new Set();
    const scoped=participantRows.filter(x=>(ev.tingkat==='Desa'||x.kelompok===session.wilayah) && sessionEligibleIds.has(x.id));
    const attended=scoped.filter(x=>x.statusSesi.some(s=>s.tanggal===session.tanggal&&s.wilayah===session.wilayah&&s.jadwalId===session.jadwalId&&s.status==='Hadir')).length;
    const inTimeCount=scoped.filter(x=>x.statusSesi.some(s=>s.tanggal===session.tanggal&&s.wilayah===session.wilayah&&s.jadwalId===session.jadwalId&&s.ketepatanWaktu==='In Time')).length;
    const onTimeCount=scoped.filter(x=>x.statusSesi.some(s=>s.tanggal===session.tanggal&&s.wilayah===session.wilayah&&s.jadwalId===session.jadwalId&&s.ketepatanWaktu==='On Time')).length;
    const tepat=inTimeCount+onTimeCount;
    const terlambat=scoped.filter(x=>x.statusSesi.some(s=>s.tanggal===session.tanggal&&s.wilayah===session.wilayah&&s.jadwalId===session.jadwalId&&s.ketepatanWaktu==='Terlambat')).length;
    const sdcCount=scoped.filter(x=>x.statusSesi.some(s=>s.tanggal===session.tanggal&&s.wilayah===session.wilayah&&s.jadwalId===session.jadwalId&&s.metodeKehadiran==='Hadir via SDC')).length;
    return Object.assign({},session,{totalPeserta:scoped.length,hadir:attended,hadirSDC:sdcCount,inTime:inTimeCount,onTime:onTimeCount,hadirTepatWaktu:tepat,hadirTerlambat:terlambat,persentaseHadir:scoped.length?+(attended/scoped.length*100).toFixed(2):0,tercatat:scoped.some(person=>person.statusSesi.some(item=>item.tanggal===session.tanggal && item.wilayah===session.wilayah && item.jadwalId===session.jadwalId && item.status==='Hadir'))});
  });
  const measurableSessions=totalBySession.filter(x=>Number(x.sesiKe||0)>0);
  const avg=measurableSessions.length?+(measurableSessions.reduce((a,x)=>a+x.persentaseHadir,0)/measurableSessions.length).toFixed(2):0;
  const summarize = rows => {
    const totalSesi=rows.reduce((n,x)=>n+x.totalSesi,0);
    const counts={inTime:rows.reduce((n,x)=>n+x.inTime,0),onTime:rows.reduce((n,x)=>n+x.onTime,0),hadirTepatWaktu:rows.reduce((n,x)=>n+x.hadirTepatWaktu,0),hadirTerlambat:rows.reduce((n,x)=>n+x.hadirTerlambat,0),hadirSDC:rows.reduce((n,x)=>n+(x.hadirSDC||0),0),izin:rows.reduce((n,x)=>n+x.izin,0),sakit:rows.reduce((n,x)=>n+x.sakit,0),tk:rows.reduce((n,x)=>n+x.tk,0)};
    counts.hadir=counts.hadirTepatWaktu+counts.hadirTerlambat+counts.hadirSDC;
    const pct={}; Object.keys(counts).forEach(k=>pct[k]=totalSesi?+(counts[k]/totalSesi*100).toFixed(2):0);
    return {jumlahJamaah:rows.length,totalKewajibanHadir:totalSesi,jumlah:counts,persentase:pct};
  };
  const groupKeys=[...new Set(participantRows.map(x=>x.kelompok))].sort((a,b)=>a.localeCompare(b,'id'));
  const groupSummary=groupKeys.map(k=>{const a=participantRows.filter(x=>x.kelompok===k);const z=summarize(a);return {kelompok:k,total:a.length,wajibHadir:z.totalKewajibanHadir,hadir:z.jumlah.hadir,hadirTepatWaktu:z.jumlah.hadirTepatWaktu,hadirTerlambat:z.jumlah.hadirTerlambat,izin:z.jumlah.izin,sakit:z.jumlah.sakit,tk:z.jumlah.tk,aktif:a.filter(x=>x.aktif).length};});
  // UPDATE: ringkasan jenjang memakai jumlah kewajiban kegiatan; sesi dalam
  // satu ID_Rangkaian dihitung satu kali, sedangkan rincian per sesi tetap tersedia.
  const levelSummary=JENJANG_URUTAN.map(k=>{const a=participantRows.filter(x=>x.jenjang===k);const z=summarize(a);return {jenjang:k,total:a.length,wajibHadir:z.totalKewajibanHadir,hadir:z.jumlah.hadir,izin:z.jumlah.izin,sakit:z.jumlah.sakit,tk:z.jumlah.tk,persentaseHadir:z.totalKewajibanHadir?+(z.jumlah.hadir/z.totalKewajibanHadir*100).toFixed(2):0,aktif:a.filter(x=>x.aktif).length};}).filter(x=>x.total);
  const genderSummary=['Laki-laki','Perempuan','Tidak diketahui'].map(g=>{const a=participantRows.filter(x=>x.gender===g);return Object.assign({gender:g,persentaseJumlah:eligible.length?+(a.length/eligible.length*100).toFixed(2):0},summarize(a));});
  const overall=summarize(participantRows);
  const materialList=[...new Set(sessions.map(x=>x.materi).filter(Boolean))];
  const executed=totalBySession.filter(x=>x.tercatat).length;
  const activityKeys = new Set(schedules.map(row => String(row.ID_Rangkaian || '').trim() || ('JADWAL:' + String(row.Jadwal_ID || ''))));
  const rangeKeys = new Set(schedules.filter(row => String(row.Tipe_Sesi || '') === 'Rangkaian').map(row => String(row.ID_Rangkaian || '').trim()).filter(Boolean));
  const executedActivityKeys = new Set(totalBySession.filter(x=>x.tercatat).map(item => {
    const schedule=scheduleById.get(String(item.jadwalId||''));
    return schedule ? (String(schedule.ID_Rangkaian||'').trim() || ('JADWAL:'+String(schedule.Jadwal_ID||''))) : ('LEGACY:'+item.key);
  }));
  const guestLatest={};
  guestRecords.forEach(x=>{const id=String(x.ID_Tamu||'').trim();const key=normalizeDate_(x.Tanggal)+'|'+id;const ts=timestampValue_(x.Timestamp);if(!guestLatest[key]||ts>=guestLatest[key]._ts)guestLatest[key]=Object.assign({},x,{_ts:ts});});
  const guestAttendance=Object.values(guestLatest).filter(x=>String(x.Status||'').trim()==='Hadir').map(x=>({id:String(x.ID_Tamu||''),nama:String(x.Nama_Lengkap||''),asal:String(x.Asal_Desa||x.Kelompok||''),tanggal:normalizeDate_(x.Tanggal),waktu:formatAttendanceDateTime_(x),waktuInput:attendanceClockDisplay_(x.Timestamp)||'',jenisInput:String(x.Jenis_Input||'Normal/Lama')})).sort((a,b)=>a.tanggal.localeCompare(b.tanggal)||a.nama.localeCompare(b.nama,'id'));
  const dailyAttendanceSummary = [...new Set(records.map(x=>normalizeDate_(x.Tanggal)).filter(Boolean))].sort().map(date=>{
    const dayRecords=records.filter(x=>normalizeDate_(x.Tanggal)===date && String(x.Status||'').trim()==='Hadir');
    return {tanggal:date,jumlahHadirUnik:new Set(dayRecords.map(x=>String(x.ID_Jamaah||'').trim()).filter(Boolean)).size,jumlahKehadiranPerSesi:dayRecords.length};
  });
  const totalHadirUnik = new Set(records.filter(x=>String(x.Status||'').trim()==='Hadir').map(x=>String(x.ID_Jamaah||'').trim()).filter(Boolean)).size;
  const totalKehadiranPerSesi = totalBySession.reduce((n,x)=>n+x.hadir,0);
  return {tingkat:ev.tingkat,jenis:ev.jenis,namaAcara:ev.nama,kelompok:selectedGroup || '',cakupanRekap:selectedGroup?'Kelompok':(ev.tingkat==='Desa'?'Desa':'Semua Kelompok'),tanggalMulai:start,tanggalSelesai:end,periodeLabel:Utilities.formatDate(new Date(start+'T00:00:00'),CONFIG.TIMEZONE,'dd MMMM yyyy')+' - '+Utilities.formatDate(new Date(end+'T00:00:00'),CONFIG.TIMEZONE,'dd MMMM yyyy'),tanggalUnduh:Utilities.formatDate(new Date(),CONFIG.TIMEZONE,'dd MMMM yyyy HH:mm')+' WIB',totalJamaahTerdaftar:eligible.length,sasaranJenjang:[...new Set(eligible.map(person=>String(person.jenjang||'Belum Ditentukan')))].sort((a,b)=>JENJANG_URUTAN.indexOf(a)-JENJANG_URUTAN.indexOf(b)),jumlahGender:{lakiLaki:participantRows.filter(x=>x.gender==='Laki-laki').length,perempuan:participantRows.filter(x=>x.gender==='Perempuan').length,tidakDiketahui:participantRows.filter(x=>x.gender==='Tidak diketahui').length},persentaseGender:{lakiLaki:eligible.length?+(participantRows.filter(x=>x.gender==='Laki-laki').length/eligible.length*100).toFixed(2):0,perempuan:eligible.length?+(participantRows.filter(x=>x.gender==='Perempuan').length/eligible.length*100).toFixed(2):0},totalStatus:overall.jumlah,persentaseStatus:overall.persentase,totalKewajibanHadir:overall.totalKewajibanHadir,ringkasanGender:genderSummary,jumlahSesi:sessions.length,jadwalTerdaftar:schedules.length,jumlahRangkaian:rangeKeys.size,jumlahKegiatan:activityKeys.size,jumlahKegiatanTerlaksana:executedActivityKeys.size,totalHadirUnik,totalKehadiranPerSesi,kehadiranHarian:dailyAttendanceSummary,jumlahTerlaksana:executed,jadwalTanpaCatatan:Math.max(0,schedules.length-executed),rataRataKehadiranPerSesi:avg,jumlahAktif:participantRows.filter(x=>x.aktif).length,definisiAktif:'Hadir pada minimal 50% sesi yang menjadi sasaran peserta',materi:materialList,sesi:totalBySession,ringkasanKelompok:groupSummary,ringkasanJenjang:levelSummary,totalTamuHadir:[...new Set(guestAttendance.map(x=>x.id))].length,jumlahCatatanTamuHadir:guestAttendance.length,daftarTamuHadir:guestAttendance,peserta:participantRows.sort((a,b)=>a.gender.localeCompare(b.gender)||JENJANG_URUTAN.indexOf(a.jenjang)-JENJANG_URUTAN.indexOf(b.jenjang)||a.kelompok.localeCompare(b.kelompok,'id')||a.nama.localeCompare(b.nama,'id'))};
}

/** Rekap seluruh catatan Izin dan Sakit; endpoint baca-saja, tidak mengubah data sumber. */
function getPermissionRecapReport(p) {
  p = p || {};
  requireReportSession_(p.token);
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
  const genderFilter = String(p.jenisKelamin || '').trim().toUpperCase();
  if (genderFilter && !['L','P'].includes(genderFilter)) throw new Error('Filter jenis kelamin tidak valid.');
  const inside = d => { const x = normalizeDate_(d); return !!x && x >= start && x <= end; };
  const jamaahById = {};
  getJamaahListInternal_().forEach(x => jamaahById[String(x.id)] = x);
  const tamuById = {};
  getTamuListInternal_().forEach(x => tamuById[String(x.id)] = x);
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
    const rawGender = String(person.jenisKelamin || person.Jenis_Kelamin || person.jenis_kelamin || '').trim().toLowerCase();
    const jenisKelamin = (rawGender === 'l' || rawGender === 'laki-laki' || rawGender === 'laki laki' || rawGender === 'male') ? 'L' :
      ((rawGender === 'p' || rawGender === 'perempuan' || rawGender === 'female') ? 'P' : '');
    if (genderFilter && jenisKelamin !== genderFilter) return;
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
      tanggal, id, nama, jenisKelamin, jenisPeserta: isGuest ? 'Tamu' : 'Jamaah Tetap',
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

function getPersonalAttendance(type, id, token) {
requireReportSession_(token);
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