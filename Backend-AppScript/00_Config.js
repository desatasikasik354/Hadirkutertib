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

const BASE_HEADERS = {
Jamaah_Tetap: ['ID_Jamaah', 'Nama_Lengkap', 'Kelompok', 'Dapukan', 'Jenjang_Pengajian'],
Kehadiran: ['Timestamp', 'Tanggal', 'ID_Jamaah', 'Nama_Lengkap', 'Kelompok', 'Status', 'Keterangan', 'Jenjang_Pengajian'],
Arsip_Jamaah: ['ID_Jamaah', 'Nama_Lengkap', 'Kelompok', 'Dapukan', 'Tanggal_Diarsipkan', 'Jenjang_Pengajian'],
Data_Tamu: ['ID_Tamu', 'Nama_Lengkap', 'Jenis_Kelamin', 'Asal_Desa', 'Keterangan'],
Kehadiran_Tamu: ['Timestamp', 'Tanggal', 'ID_Tamu', 'Nama_Lengkap', 'Jenis_Kelamin', 'Asal_Desa', 'Status', 'Keterangan', 'Tingkat_Kegiatan', 'Jenis_Kegiatan', 'Nama_Acara'],
Jadwal_Amrin: ['Timestamp', 'Tanggal', 'Wilayah', 'Tingkat_Kegiatan', 'Jenis_Kegiatan', 'Nama_Acara', 'Waktu_Mulai', 'Waktu_Selesai', 'Materi', 'Keterangan', 'Jadwal_ID', 'Tempat', 'ID_Rangkaian', 'Sesi_Ke', 'Tipe_Sesi'],
Template_Jadwal_Amrin: ['Template_ID','Wilayah','Nama_Template','Tingkat_Kegiatan','Jenis_Kegiatan','Nama_Acara','Hari_Minggu','Waktu_Mulai','Waktu_Selesai','Materi','Tempat','Keterangan','Diubah_Pada'],
Relasi_Orang_Tua: ['Relasi_ID','ID_Orang_Tua','ID_Anak','Hubungan','Aktif','Dibuat_Pada','Diubah_Pada'],
// UPDATE: kolom sumber dan snapshot aturan ditambahkan secara aditif; kolom/data lama dipertahankan.
Peserta_Wajib_MUSLIMUN: ['Penetapan_ID','Jadwal_ID','Tanggal','Kelompok','Kriteria','ID_Jamaah','Nama_Snapshot','Dibuat_Pada','Diubah_Pada','Sumber','Versi_Aturan','Snapshot_Aturan'],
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
  'Jadwal_ID',
  'Sumber_Perizinan',
  'Diajukan_Oleh',
  'ID_Pengaju'
],
Kehadiran_Tamu: ['Ketepatan_Waktu', 'Waktu_Hadir_Sebenarnya', 'Jenis_Input', 'Alasan_Absensi_Susulan'],
Arsip_Jamaah: ['Jenis_Kelamin','Tanggal_Lahir','Nomor_WhatsApp','Status_Yatim_Piatu']
};

const EVENT_GROUP = {
'Pengajian Umum': { jenjang: ['APR/AR', 'Usman', 'Dewasa'] },
'Pengajian Muda-mudi': { jenjang: ['APR/AR', 'Usman'] },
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

// UPDATE: daftar dapukan khusus peserta Pengajian Ulil Amri tingkat Desa.
// Perbandingan dilakukan tanpa membedakan huruf besar/kecil oleh hasEligibleDapukanForEvent_.
const DAPUKAN_PENGAJIAN_ULIL_AMRI_DESA = [
  "993",
  "994",
  "995",
  "Wakil 993",
  "Wakil 994",
  "Wakil 995",
  "Penerobos Desa",
  "Penerobos kelompok",
  "Agnia Daerah",
  "Agnia Desa",
  "Agnia Kelompok",
  "Mubaligh Desa",
  "Mubaligh kelompok",
  "Mubalighot Kelompok",
  "KU Daerah",
  "KU Desa",
  "KU Kelompok",
  "Penulis KU Daerah",
  "Penulis KU Desa",
  "Penulis KU Kelompok",
  "KMM Desa",
  "KMM Kelompok",
  "Wakil MM Desa"
];

const EVENT_VILLAGE = {
'Pengajian': {
'Pengajian Ibu-Ibu Desa': { jenjang: ['Dewasa'], gender: 'P' },
'Pengajian Desaan Umum': { jenjang: JENJANG_URUTAN },
'Pengajian Muda-mudi': { jenjang: ['APR/AR', 'Usman'] },
'Pengajian Khusus Usman': { jenjang: ['Usman'] },
'Pengajian Khusus APR/AR': { jenjang: ['APR/AR'] },
'Pengajian Khusus Dewasa': { jenjang: ['Dewasa'] },
'Pengajian Ulil Amri': { jenjang: JENJANG_URUTAN, dapukanAny: DAPUKAN_PENGAJIAN_ULIL_AMRI_DESA }, // UPDATE: hanya dapukan yang ditetapkan yang layak.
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
