/**
* SETUP / MIGRASI DATABASE HADIRKUTERTIB
* Aman untuk data lama: hanya membuat sheet/kolom yang belum tersedia.
* Tidak menghapus atau memindahkan data lama.
*/
function setupDatabase() {
const ss = SpreadsheetApp.getActiveSpreadsheet();
if (!ss) throw new Error('Jalankan setupDatabase dari Google Spreadsheet.');

PropertiesService.getScriptProperties().setProperty('SPREADSHEET_ID', ss.getId());
ss.setSpreadsheetTimeZone(CONFIG.TIMEZONE);

Object.keys(BASE_HEADERS).forEach(name => {
let sh = ss.getSheetByName(name);
if (!sh) sh = ss.insertSheet(name);

// Pulihkan header Timestamp asli Jadwal_Amrin sebelum pemeriksaan header.
// Ini mencegah Timestamp yang hilang di A1 ditambahkan lagi di kolom paling kanan.
if (name === CONFIG.SHEET_JADWAL) {
normalizeJadwalAmrinHeaders_();
}

const required = BASE_HEADERS[name].concat(EXTRA_HEADERS[name] || []);
ensureHeaders_(sh, required);
sh.setFrozenRows(1);

const n = sh.getLastColumn();
if (n > 0) {
sh.getRange(1, 1, 1, n)
.setFontWeight('bold')
.setBackground('#064E3B')
.setFontColor('#FDE68A');
sh.autoResizeColumns(1, n);

// Timestamp adalah kolom A; jaga lebarnya tetap wajar setelah auto-resize.
if (name === CONFIG.SHEET_JADWAL) sh.setColumnWidth(1, 175);
}
});

[CONFIG.SHEET_JAMAAH, CONFIG.SHEET_ARSIP].forEach(name =>
getSheet_(name).getRange('A:A').setNumberFormat('@')
);
getSheet_(CONFIG.SHEET_ABSEN).getRange('C:C').setNumberFormat('@');
getSheet_(CONFIG.SHEET_TAMU).getRange('A:A').setNumberFormat('@');
getSheet_(CONFIG.SHEET_ABSEN_TAMU).getRange('C:C').setNumberFormat('@');

// Format waktu hadir sebenarnya sebagai tanggal dan jam, tanpa mengubah Timestamp lama.
[CONFIG.SHEET_ABSEN, CONFIG.SHEET_ABSEN_TAMU].forEach(name => {
const sh = getSheet_(name);
const headers = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getDisplayValues()[0].map(x => String(x).trim());
const col = headers.indexOf('Waktu_Hadir_Sebenarnya') + 1;
if (col > 0) sh.getRange(2, col, Math.max(sh.getMaxRows() - 1, 1), 1).setNumberFormat('dd/MM/yyyy HH:mm:ss');
});

initializeCounter_();
initializeTamuCounter_();
SpreadsheetApp.flush();
Logger.log('Database HADIRKUTERTIB berhasil diperbarui. Data lama dipertahankan.');
}