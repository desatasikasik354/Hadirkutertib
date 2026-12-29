/**
 * HADIRKUTERTIB — DEV Transaction Manager
 * Phase 1 foundation only. No business endpoint is wired to this module.
 *
 * Requires Advanced Google Service: Google Sheets API (identifier: Sheets).
 * Transaction boundary: one spreadsheets.batchUpdate request only.
 * Lock rule: caller MUST NOT hold ScriptLock before calling hkTxExecute_.
 */

const HK_TX_CONFIG = Object.freeze({
  VERSION: 1,
  FOLDER_PROPERTY: 'HK_TX_DEV_JOURNAL_FOLDER_ID',
  INDEX_PREFIX: 'HK_TX_IDEMP_',
  LOCK_TIMEOUT_MS: 30000,
  MAX_SPEC_BYTES: 350000,
  MAX_JOURNAL_BYTES: 450000,
  MAX_RETRIES: 3
});

function hkTxExecute_(spec) {
  hkTxValidateSpec_(spec);
  const lock = LockService.getScriptLock();
  lock.waitLock(HK_TX_CONFIG.LOCK_TIMEOUT_MS);
  let journalFile = null;
  let journal = null;
  try {
    const prior = hkTxFindIdempotency_(spec.idempotencyKey);
    if (prior) {
      if (prior.status === 'COMPLETED') return prior.result;
      throw new Error('TRANSACTION_ALREADY_EXISTS:' + prior.transactionId + ':' + prior.status);
    }

    const ssId = String(spec.spreadsheetId || PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID') || '');
    if (!ssId) throw new Error('SPREADSHEET_ID belum dikonfigurasi.');
    const txId = String(spec.transactionId || Utilities.getUuid());
    const now = new Date().toISOString();
    journal = {
      version: HK_TX_CONFIG.VERSION, transactionId: txId,
      idempotencyKey: String(spec.idempotencyKey), action: String(spec.action),
      spreadsheetId: ssId, status: 'CREATED', createdAt: now, updatedAt: now,
      attempt: 0, snapshot: null, expected: spec.expected || null,
      requestDigest: hkTxDigest_(JSON.stringify(spec.writes)),
      error: null, result: null
    };
    journalFile = hkTxCreateJournal_(journal);
    hkTxSetIdempotency_(spec.idempotencyKey, txId, 'CREATED', null);

    journal.status = 'PREPARED';
    journal.updatedAt = new Date().toISOString();
    hkTxWriteJournal_(journalFile, journal);

    // Capture the cells touched by the caller BEFORE commit.
    journal.snapshot = hkTxCaptureSnapshot_(ssId, spec.writes.map(w => w.range));
    journal.status = 'SNAPSHOTTED';
    journal.updatedAt = new Date().toISOString();
    hkTxWriteJournal_(journalFile, journal);

    journal.status = 'COMMITTING';
    journal.attempt = 1;
    journal.updatedAt = new Date().toISOString();
    hkTxWriteJournal_(journalFile, journal);

    // A single Sheets API batchUpdate is atomic at the request boundary.
    Sheets.Spreadsheets.batchUpdate({requests: hkTxBuildWriteRequests_(ssId, spec.writes)}, ssId);

    journal.status = 'COMMITTED';
    journal.updatedAt = new Date().toISOString();
    hkTxWriteJournal_(journalFile, journal);

    if (!hkTxVerifyExpected_(ssId, spec.writes.map(w => ({range: w.range, values: w.values})))) {
      throw new Error('POST_COMMIT_VERIFICATION_FAILED');
    }

    journal.status = 'VERIFIED';
    journal.result = {transactionId: txId, status: 'COMPLETED'};
    journal.updatedAt = new Date().toISOString();
    hkTxWriteJournal_(journalFile, journal);

    journal.status = 'COMPLETED';
    journal.updatedAt = new Date().toISOString();
    hkTxWriteJournal_(journalFile, journal);
    hkTxSetIdempotency_(spec.idempotencyKey, txId, 'COMPLETED', journal.result);
    return journal.result;
  } catch (err) {
    if (journal && journalFile) {
      journal.error = String(err && err.message || err).slice(0, 2000);
      // A COMMITTING/COMMITTED error is ambiguous until recovery inspects actual cells.
      journal.status = ['COMMITTING', 'COMMITTED', 'VERIFIED'].indexOf(journal.status) >= 0
        ? 'RECOVERY_REQUIRED' : 'FAILED';
      journal.updatedAt = new Date().toISOString();
      try { hkTxWriteJournal_(journalFile, journal); } catch (journalErr) {
        console.error('Unable to persist transaction failure journal: ' + journalErr);
      }
      try { hkTxSetIdempotency_(journal.idempotencyKey, journal.transactionId, journal.status, null); } catch (_) {}
    }
    throw err;
  } finally {
    lock.releaseLock();
  }
}

function hkTxValidateSpec_(s) {
  if (!s || typeof s !== 'object') throw new Error('Transaction spec wajib berupa object.');
  ['idempotencyKey', 'action'].forEach(k => {
    if (!String(s[k] || '').trim()) throw new Error('Transaction spec missing ' + k);
  });
  if (!Array.isArray(s.writes) || !s.writes.length || s.writes.length > 25) throw new Error('writes wajib berisi 1–25 range terbatas.');
  s.writes.forEach((w, i) => {
    if (!w || typeof w.range !== 'string' || !/^[^!]+!\$?[A-Z]{1,3}\$?\d+:\$?[A-Z]{1,3}\$?\d+$/i.test(w.range)) {
      throw new Error('writes[' + i + '].range harus berupa A1 range terbatas, contoh Kehadiran!A2:H2.');
    }
    if (!Array.isArray(w.values) || !w.values.length || !w.values.every(Array.isArray)) throw new Error('writes[' + i + '].values harus berupa matriks 2D.');
  });
  if (Utilities.newBlob(JSON.stringify(s)).getBytes().length > HK_TX_CONFIG.MAX_SPEC_BYTES) throw new Error('Transaction spec terlalu besar.');
}


function hkTxNormalizeExpectedValue_(value) {
  if (value === null || value === undefined || value === '') return '';
  if (value instanceof Date) return (value.getTime() / 86400000) + 25569;
  return value;
}

function hkTxCaptureSnapshot_(spreadsheetId, ranges) {
  // Read cell-level userEnteredValue so formulas, literals, blanks and numeric dates can be restored.
  const res = Sheets.Spreadsheets.get(spreadsheetId, {
    ranges: ranges, includeGridData: true,
    fields: 'sheets(properties(sheetId,title),data(startRow,startColumn,rowData(values(userEnteredValue))))'
  });
  return {capturedAt: new Date().toISOString(), ranges: ranges, sheets: res.sheets || []};
}


function hkTxBuildWriteRequests_(spreadsheetId, writes) {
  const ss = SpreadsheetApp.openById(spreadsheetId);
  return writes.map(w => {
    const bang = w.range.lastIndexOf('!');
    const sheetName = w.range.slice(0, bang).replace(/^'|'$/g, '').replace(/''/g, "'");
    const a1 = w.range.slice(bang + 1);
    const sheet = ss.getSheetByName(sheetName);
    if (!sheet) throw new Error('Sheet tidak ditemukan: ' + sheetName);
    const range = sheet.getRange(a1);
    const row = range.getRow() - 1, col = range.getColumn() - 1;
    const values = w.values.map(r => r.map(hkTxToExtendedValue_));
    if (values.length !== range.getNumRows() || values.some(r => r.length !== range.getNumColumns())) {
      throw new Error('Dimensi values tidak sama dengan range ' + w.range);
    }
    return {updateCells: {
      range: {sheetId: sheet.getSheetId(), startRowIndex: row, endRowIndex: row + range.getNumRows(),
        startColumnIndex: col, endColumnIndex: col + range.getNumColumns()},
      rows: values.map(r => ({values: r.map(v => v ? {userEnteredValue: v} : {})})),
      fields: 'userEnteredValue'
    }};
  });
}

function hkTxToExtendedValue_(value) {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return {numberValue: (value.getTime() / 86400000) + 25569};
  if (typeof value === 'boolean') return {boolValue: value};
  if (typeof value === 'number') {
    if (!isFinite(value)) throw new Error('Nilai numerik transaksi tidak valid.');
    return {numberValue: value};
  }
  const s = String(value);
  return s.charAt(0) === '=' ? {formulaValue: s} : {stringValue: s};
}

function hkTxVerifyExpected_(spreadsheetId, expectedRanges) {
  for (let i = 0; i < expectedRanges.length; i++) {
    const item = expectedRanges[i];
    const got = Sheets.Spreadsheets.Values.get(spreadsheetId, item.range, {valueRenderOption: 'FORMULA'}).values || [];
    const expected = item.values.map(row => row.map(hkTxNormalizeExpectedValue_));
    const width = Math.max.apply(null, expected.map(row => row.length).concat([1]));
    const normalized = expected.map((row, ri) => {
      const actual = got[ri] || [];
      return Array.from({length: width}, (_, ci) => {
        const a = actual[ci] === undefined || actual[ci] === null ? '' : actual[ci];
        const e = row[ci] === undefined || row[ci] === null ? '' : row[ci];
        return a;
      });
    });
    if (JSON.stringify(normalized) !== JSON.stringify(expected.map(row => Array.from({length: width}, (_, ci) => row[ci] === undefined || row[ci] === null ? '' : row[ci])))) return false;
  }
  return true;
}

function hkTxCreateJournal_(journal) {
  const folder = hkTxGetJournalFolder_();
  const name = 'HKTX-' + journal.transactionId + '.json';
  const blob = Utilities.newBlob(JSON.stringify(journal), 'application/json', name);
  if (blob.getBytes().length > HK_TX_CONFIG.MAX_JOURNAL_BYTES) throw new Error('Journal melebihi batas ukuran.');
  return folder.createFile(blob);
}

function hkTxWriteJournal_(file, journal) {
  const blob = Utilities.newBlob(JSON.stringify(journal), 'application/json', file.getName());
  if (blob.getBytes().length > HK_TX_CONFIG.MAX_JOURNAL_BYTES) throw new Error('Journal melebihi batas ukuran.');
  file.setContent(blob.getDataAsString());
}

function hkTxGetJournalFolder_() {
  const p = PropertiesService.getScriptProperties();
  const id = p.getProperty(HK_TX_CONFIG.FOLDER_PROPERTY);
  if (id) {
    try { return DriveApp.getFolderById(id); } catch (_) {}
  }
  const folder = DriveApp.createFolder('HADIRKUTERTIB_DEV_TRANSACTION_JOURNAL');
  p.setProperty(HK_TX_CONFIG.FOLDER_PROPERTY, folder.getId());
  return folder;
}

function hkTxDigest_(value) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(value), Utilities.Charset.UTF_8);
  return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/g, '');
}
function hkTxIdempotencyProperty_(key) { return HK_TX_CONFIG.INDEX_PREFIX + hkTxDigest_(key).slice(0, 40); }
function hkTxFindIdempotency_(key) {
  const raw = PropertiesService.getScriptProperties().getProperty(hkTxIdempotencyProperty_(key));
  return raw ? JSON.parse(raw) : null;
}
function hkTxSetIdempotency_(key, transactionId, status, result) {
  PropertiesService.getScriptProperties().setProperty(hkTxIdempotencyProperty_(key), JSON.stringify({
    transactionId: transactionId, status: status, result: result || null, updatedAt: new Date().toISOString()
  }));
}

/**
 * Restore snapshot for a transaction ONLY after operator/recovery logic has established
 * that no later transaction has modified these cells. Kept private and not auto-called.
 */
function hkTxRestoreSnapshot_(spreadsheetId, snapshot) {
  if (!snapshot || !Array.isArray(snapshot.sheets)) throw new Error('Snapshot tidak valid.');
  const requests = [];
  snapshot.sheets.forEach(sh => (sh.data || []).forEach(block => {
    const rows = block.rowData || [];
    if (!rows.length) return;
    const startRow = Number(block.startRow || 0);
    const startCol = Number(block.startColumn || 0);
    const width = Math.max.apply(null, rows.map(r => (r.values || []).length).concat([1]));
    const grid = {
      sheetId: sh.properties.sheetId,
      startRowIndex: startRow, endRowIndex: startRow + rows.length,
      startColumnIndex: startCol, endColumnIndex: startCol + width
    };
    requests.push({updateCells: {range: grid, rows: rows, fields: 'userEnteredValue'}});
  }));
  if (requests.length) Sheets.Spreadsheets.batchUpdate({requests: requests}, spreadsheetId);
}
