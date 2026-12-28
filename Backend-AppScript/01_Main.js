function onOpen() {
SpreadsheetApp.getUi().createMenu('ABSENSI PENGAJIAN')
.addItem('Inisialisasi / Migrasi Database', 'setupDatabase')
.addSeparator()
.addItem('Tambah Jamaah Baru', 'menuTambahJamaah')
.addItem('Arsipkan Jamaah Terpilih (PIN Petugas)', 'menuArsipJamaah')
.addItem('Pulihkan Jamaah dari Arsip (PIN Petugas)', 'menuPulihkanJamaah')
.addSeparator()
.addItem('Atur Password Administrator', 'menuAturPIN')
.addItem('Atur PIN Piket', 'menuAturPinPiket')
.addItem('Periksa Counter ID', 'menuPeriksaCounter')
.addItem('Isi ID Jamaah Lama', 'menuIsiIdJamaahLama')
.addItem('Proses Banyak Jamaah', 'menuProsesBanyakJamaah')
.addItem('Rapikan & Urutkan Data Jamaah', 'menuRapikanDataJamaah')
.addItem('Perbarui Layout QR', 'updateLayoutQR')
.addItem('Atur PIN Izin', 'menuAturPinIzin')
 .addItem('Atur PIN Khusus Edit Status Kehadiran', 'menuAturPinEditStatusKehadiran') // UPDATE: pengaturan PIN khusus edit status.
.addItem('Kunci / Buka Menu & Link Izin-Sakit', 'menuKunciBukaIzin')
.addSeparator()
.addItem('Buat Kunci API Vercel', 'menuBuatKunciVercel')
.addToUi();
}

/**
* API bridge khusus frontend Vercel.
* Vercel meneruskan request server-to-server; rahasia API tidak ditanam di frontend.
*/
function doPost(e) {
try {
const request = JSON.parse((e && e.postData && e.postData.contents) || '{}');
const expectedSecret = PropertiesService.getScriptProperties().getProperty('VERCEL_API_SECRET');
if (!expectedSecret || String(request.secret || '') !== expectedSecret) {
throw new Error('Akses API tidak sah.');
}

const actions = {
verifyStaffPin: verifyStaffPin,
verifyStaffCredentials: verifyStaffCredentials,
listStaffAccounts: listStaffAccounts,
saveStaffAccount: saveStaffAccount,
setStaffAccountActive: setStaffAccountActive,
getSdcFormOptions: getSdcFormOptions,
getSdcScheduleOptions: getSdcScheduleOptions,
searchSdcJamaah: searchSdcJamaah,
submitSdcRequest: submitSdcRequest,
getAttendanceSessionOptions: getAttendanceSessionOptions,
getMakeupScheduleOptions: getMakeupScheduleOptions,
listSdcRequests: listSdcRequests,
reviewSdcRequest: reviewSdcRequest,
getSdcRequestStatus: getSdcRequestStatus,
verifyPiketPin: verifyPiketPin,
logoutStaff: logoutStaff,
getEventOptions: getEventOptions,
getPermissionAccessStatus: getPermissionAccessStatus,
checkPermissionSession: checkPermissionSession,
getPermissionScheduleOptions: getPermissionScheduleOptions, // UPDATE
checkPermissionStaffSession: checkPermissionStaffSession, // UPDATE
editAttendanceStatus: editAttendanceStatus, // UPDATE: API edit status ber-PIN khusus.
unlockPermissionAccess: unlockPermissionAccess,
getJamaahList: getJamaahList,
getSettingJamaahData: getSettingJamaahData,
saveSettingJamaah: saveSettingJamaah,
setJamaahArchiveStatus: setJamaahArchiveStatus,
saveGuardianRelations: saveGuardianRelations,
getGuardianRelations: getGuardianRelations,
getEligibilitySettings: getEligibilitySettings,
saveEligibilitySettings: saveEligibilitySettings,
getEligibilityCriteria: getEligibilityCriteria,
saveEligibilityCriteria: saveEligibilityCriteria,
getMuslimunAssignmentData: getMuslimunAssignmentData,
saveMuslimunAssignments: saveMuslimunAssignments,
getEligibilityOverview: getEligibilityOverview,
getAdminEventRules: getAdminEventRules, // UPDATE
saveAdminEventRules: saveAdminEventRules, // UPDATE
getTamuList: getTamuList,
submitAttendanceByScan: submitAttendanceByScan,
submitAttendance: submitAttendance,
submitAttendanceFast: submitAttendanceFast,
getManualAttendanceData: getManualAttendanceData,
submitAttendanceBulk: submitAttendanceBulk,
submitAttendanceMakeup: submitAttendanceMakeup,
getMakeupAttendanceStatuses: getMakeupAttendanceStatuses,
checkAttendanceSchedule: checkAttendanceSchedule,
addTamu: addTamu,
submitPermission: submitPermission,
getDashboard: getDashboard,
getEventDashboard: getEventDashboard,
getPersonalAttendance: getPersonalAttendance,
getPermissionRecapReport: getPermissionRecapReport,
getDetailedRecapReport: getDetailedRecapReport,
getJadwalAmrin: getJadwalAmrin,
getAmrinScheduleSeries: getAmrinScheduleSeries,
saveJadwalAmrin: saveJadwalAmrin,
saveJadwalAmrinBatch: saveJadwalAmrinBatch,
updateJadwalAmrin: updateJadwalAmrin,
deleteJadwalAmrin: deleteJadwalAmrin,
getAmrinScheduleTemplates: getAmrinScheduleTemplates,
saveJadwalAmrinRecurring: saveJadwalAmrinRecurring
};

const action = String(request.action || '');
if (!Object.prototype.hasOwnProperty.call(actions, action)) {
throw new Error('Aksi API tidak diizinkan.');
}
const args = Array.isArray(request.args) ? request.args : [];
const result = actions[action].apply(null, args);
return ContentService
.createTextOutput(JSON.stringify({ ok: true, result: result === undefined ? null : result }))
.setMimeType(ContentService.MimeType.JSON);
} catch (error) {
return ContentService
.createTextOutput(JSON.stringify({ ok: false, error: error && error.message ? error.message : String(error) }))
.setMimeType(ContentService.MimeType.JSON);
}
}

/** Membuat rahasia acak untuk komunikasi Vercel -> Apps Script. */
function menuBuatKunciVercel() {
const ui = SpreadsheetApp.getUi();

// Meminta PIN administrator
const response = ui.prompt(
'Verifikasi Administrator',
'Masukkan PIN login petugas/admin untuk membuat Kunci API Vercel:',
ui.ButtonSet.OK_CANCEL
);

// Jika dibatalkan, kunci lama tidak berubah
if (response.getSelectedButton() !== ui.Button.OK) {
ui.alert('Pembuatan Kunci API dibatalkan. Kunci lama tetap berlaku.');
return;
}

const inputPin = String(response.getResponseText() || '').trim();

// Membaca PIN petugas/admin dari Script Properties
const savedPin = String(
PropertiesService.getScriptProperties()
.getProperty(CONFIG.STAFF_PIN_PROPERTY) || ''
).trim();

// Memastikan PIN sudah tersedia
if (!savedPin) {
ui.alert('PIN administrator belum diatur. Kunci API tidak diubah.');
return;
}

// Memeriksa PIN
if (!inputPin || inputPin !== savedPin) {
ui.alert('PIN salah. Kunci API tidak diubah.');
return;
}

// Membuat kunci API baru setelah PIN benar
const secret = 'HKV_' +
Utilities.getUuid().replace(/-/g, '') +
Utilities.getUuid().replace(/-/g, '');

PropertiesService.getScriptProperties()
.setProperty('VERCEL_API_SECRET', secret);

ui.alert(
'Kunci API Vercel berhasil dibuat.',
'Simpan kunci berikut dan masukkan ke Environment Variable Vercel dengan nama GAS_API_SECRET:\n\n' +
secret,
ui.ButtonSet.OK
);
}

function doGet(e) {
return ContentService
.createTextOutput('Backend HADIRKUTERTIB aktif. Silakan buka aplikasi melalui alamat Vercel.')
.setMimeType(ContentService.MimeType.TEXT);
}
