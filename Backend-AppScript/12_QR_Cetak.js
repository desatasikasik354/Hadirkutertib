function buatQRJamaah_(sh, baris, kolomID) {
const m = headerMap_(sh);

if (m.ID_Jamaah === undefined || m.QR_Code === undefined) {
throw new Error('Kolom ID_Jamaah atau QR_Code tidak ditemukan.');
}

const kolomIDAktual = m.ID_Jamaah + 1;
const kolomQR = m.QR_Code + 1;
const selID = sh.getRange(baris, kolomIDAktual).getA1Notation();

const rumus =
'=IF(' + selID + '="";"";IMAGE("https://quickchart.io/qr?text="&ENCODEURL(' +
selID + ')&"&size=400"))';

sh.getRange(baris, kolomQR).setFormula(rumus);
}

function aturTinggiBarisQRLayout_(sheet, baris, tinggi = 200) {
if (!sheet || baris < 1) return;
sheet.setRowHeight(baris, tinggi);
}

function sinkronkanCetakOtomatis_() {
const ss = getSheet_(CONFIG.SHEET_JAMAAH).getParent();
const jamaahSheet = ss.getSheetByName(CONFIG.SHEET_JAMAAH);
const cetakSheet = ss.getSheetByName('Cetak_Otomatis');

if (!jamaahSheet) {
throw new Error('Sheet ' + CONFIG.SHEET_JAMAAH + ' tidak ditemukan.');
}
if (!cetakSheet) {
return getJamaahListInternal_();
}

const daftar = getJamaahListInternal_();
const lastRow = cetakSheet.getLastRow();
if (lastRow >= 2) {
cetakSheet.getRange(2, 1, lastRow - 1, Math.max(cetakSheet.getLastColumn(), 4)).clearContent();
}

if (daftar.length > 0) {
const rows = daftar.map((item, idx) => {
const baris = idx + 2;
const rumusQR =
'=IMAGE("https://quickchart.io/qr?text="&ENCODEURL(A' +
baris +
')&"&size=400")';
return [item.id, item.nama, item.kelompok, rumusQR];
});

cetakSheet.getRange(2, 1, rows.length, 1).setNumberFormat('@');
cetakSheet.getRange(2, 1, rows.length, 4).setValues(rows);
}

return daftar;
}

function perbaruiLayoutQR_() {
sinkronkanCetakOtomatis_();

const ss = getSheet_(CONFIG.SHEET_JAMAAH).getParent();
const sumber = ss.getSheetByName('Cetak_Otomatis');
const tujuan = ss.getSheetByName('Layout_Cetak');

if (!sumber || !tujuan) {
throw new Error('Sheet Cetak_Otomatis atau Layout_Cetak tidak ditemukan.');
}

SpreadsheetApp.flush();

const lastRowSumber = sumber.getLastRow();
if (lastRowSumber < 2) return 0;

const rowsData = sumber.getRange(2, 1, lastRowSumber - 1, 3).getDisplayValues();
const daftarKartu = rowsData
.filter(r => String(r[0] || '').trim() !== '' || String(r[1] || '').trim() !== '')
.map(r => ({
id: String(r[0] || '').trim(),
nama: String(r[1] || '').trim(),
kelompok: String(r[2] || '').trim()
}));

const jumlahJamaah = daftarKartu.length;
if (jumlahJamaah === 0) return 0;

const jumlahHalaman = Math.ceil(jumlahJamaah / 4);
const tinggiHalaman = 15;
const barisTerakhirDibutuhkan = (jumlahHalaman - 1) * tinggiHalaman + 13;

if (tujuan.getMaxRows() < barisTerakhirDibutuhkan) {
tujuan.insertRowsAfter(tujuan.getMaxRows(), barisTerakhirDibutuhkan - tujuan.getMaxRows());
}

const kapasitas = jumlahHalaman * 4;

for (let i = 0; i < kapasitas; i++) {
const hal = Math.floor(i / 4);
const pos = i % 4;
const col = (pos % 2 === 0) ? 1 : 3;
const barisAwal = 2 + (hal * tinggiHalaman) + (pos >= 2 ? 7 : 0);

const barisLabelAtas = barisAwal - 1;
const barisID = barisAwal;
const barisNama = barisAwal + 1;
const barisKelompok = barisAwal + 2;
const barisQR = barisAwal + 3;
const barisLabelBawah = barisAwal + 4;

if (i < jumlahJamaah) {
const item = daftarKartu[i];

if (barisLabelAtas >= 1) {
tujuan.getRange(barisLabelAtas, col).setValue('DESA INDIHIANG');
}
tujuan.getRange(barisID, col).setValue(item.id);
tujuan.getRange(barisNama, col).setValue(item.nama);
tujuan.getRange(barisKelompok, col).setValue(item.kelompok);

if (item.id) {
tujuan.getRange(barisQR, col).setFormula(
'=IMAGE("https://quickchart.io/qr?text="&ENCODEURL("' +
item.id.replace(/"/g, '""') +
'")&"&size=400")'
);
aturTinggiBarisQRLayout_(tujuan, barisQR, 200);
} else {
tujuan.getRange(barisQR, col).clearContent();
}

tujuan.getRange(barisLabelBawah, col).setValue('KARTU IDENTITAS JAMAAH');
} else {
if (barisLabelAtas >= 1) {
tujuan.getRange(barisLabelAtas, col).clearContent();
}
tujuan.getRange(barisID, col, 5, 1).clearContent();
}
}

SpreadsheetApp.flush();
return jumlahJamaah;
}

function updateLayoutQR() {
return perbaruiLayoutQR_();
}
