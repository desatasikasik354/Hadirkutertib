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
requireReportSession_(p.token);
const people = getJamaahListInternal_();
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
requireReportSession_(p.token);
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
const jamaahList = getJamaahListInternal_();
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