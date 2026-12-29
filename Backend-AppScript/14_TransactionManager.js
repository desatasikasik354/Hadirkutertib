/**
 * HADIRKUTERTIB — DEV Transaction Manager
 * Phase 1 foundation. Not wired to business endpoints.
 * One transaction = one atomic Sheets.Spreadsheets.batchUpdate request.
 * Never call while the caller already holds ScriptLock.
 */
const HK_TX_CONFIG = Object.freeze({
  VERSION: 2,
  FOLDER_PROPERTY: 'HK_TX_DEV_JOURNAL_FOLDER_ID',
  INDEX_PREFIX: 'HK_TX_IDEMP_',
  LOCK_TIMEOUT_MS: 30000,
  MAX_SPEC_BYTES: 350000,
  MAX_JOURNAL_BYTES: 450000
});

function hkTxExecute_(spec) {
  hkTxValidateSpec_(spec);
  const spreadsheetId = String(spec.spreadsheetId ||
    PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID') || '');
  if (!spreadsheetId) throw new Error('SPREADSHEET_ID belum dikonfigurasi.');
  const payloadDigest = hkTxDigest_(JSON.stringify({
    action: String(spec.action), spreadsheetId: spreadsheetId, writes: spec.writes
  }));

  const lock = LockService.getScriptLock();
  lock.waitLock(HK_TX_CONFIG.LOCK_TIMEOUT_MS);
  let journalFile = null;
  let journal = null;
  try {
    const prior = hkTxFindIdempotency_(spec.idempotencyKey);
    if (prior) {
      if (prior.payloadDigest !== payloadDigest) {
        throw new Error('IDEMPOTENCY_KEY_PAYLOAD_MISMATCH');
      }
      if (prior.status === 'COMPLETED') return prior.result;
      throw new Error('TRANSACTION_ALREADY_EXISTS:' + prior.transactionId + ':' + prior.status);
    }

    const txId = String(spec.transactionId || Utilities.getUuid());
    const now = new Date().toISOString();
    journal = {
      version: HK_TX_CONFIG.VERSION,
      transactionId: txId,
      idempotencyKey: String(spec.idempotencyKey),
      payloadDigest: payloadDigest,
      action: String(spec.action),
      spreadsheetId: spreadsheetId,
      status: 'CREATED',
      createdAt: now,
      updatedAt: now,
      attempt: 0,
      snapshot: null,
      expected: spec.writes.map(function(w) {
        return {range: w.range, values: w.values};
      }),
      error: null,
      result: null
    };

    journalFile = hkTxCreateJournal_(journal);
    hkTxSetIdempotency_(journal.idempotencyKey, txId, payloadDigest, 'CREATED', null);

    journal.status = 'PREPARED';
    hkTxWriteJournal_(journalFile, journal);

    journal.snapshot = hkTxCaptureSnapshot_(spreadsheetId, spec.writes.map(function(w) { return w.range; }));
    journal.status = 'SNAPSHOTTED';
    journal.updatedAt = new Date().toISOString();
    hkTxWriteJournal_(journalFile, journal);

    journal.status = 'COMMITTING';
    journal.attempt = 1;
    journal.updatedAt = new Date().toISOString();
    hkTxWriteJournal_(journalFile, journal);

    // All business writes are submitted in this single atomic API request.
    Sheets.Spreadsheets.batchUpdate(
      {requests: hkTxBuildWriteRequests_(spreadsheetId, spec.writes)}, spreadsheetId
    );

    journal.status = 'COMMITTED';
    journal.updatedAt = new Date().toISOString();
    hkTxWriteJournal_(journalFile, journal);

    if (!hkTxVerifyExpected_(spreadsheetId, journal.expected)) {
      throw new Error('POST_COMMIT_VERIFICATION_FAILED');
    }

    journal.status = 'VERIFIED';
    journal.result = {transactionId: txId, status: 'COMPLETED'};
    journal.updatedAt = new Date().toISOString();
    hkTxWriteJournal_(journalFile, journal);

    journal.status = 'COMPLETED';
    journal.updatedAt = new Date().toISOString();
    hkTxWriteJournal_(journalFile, journal);
    hkTxSetIdempotency_(journal.idempotencyKey, txId, payloadDigest, 'COMPLETED', journal.result);
    return journal.result;
  } catch (err) {
    if (journal && journalFile) {
      journal.error = String(err && err.message || err).slice(0, 2000);
      journal.status = ['COMMITTING', 'COMMITTED', 'VERIFIED'].indexOf(journal.status) >= 0
        ? 'RECOVERY_REQUIRED' : 'FAILED';
      journal.updatedAt = new Date().toISOString();
      try { hkTxWriteJournal_(journalFile, journal); } catch (journalErr) {
        console.error('Unable to persist transaction failure journal: ' + journalErr);
      }
      try {
        hkTxSetIdempotency_(journal.idempotencyKey, journal.transactionId,
          journal.payloadDigest, journal.status, null);
      } catch (_) {}
    }
    throw err;
  } finally {
    lock.releaseLock();
  }
}

function hkTxValidateSpec_(s) {
  if (!s || typeof s !== 'object') throw new Error('Transaction spec wajib berupa object.');
  ['idempotencyKey', 'action'].forEach(function(k) {
    if (!String(s[k] || '').trim()) throw new Error('Transaction spec missing ' + k);
  });
  if (!Array.isArray(s.writes) || !s.writes.length || s.writes.length > 25) {
    throw new Error('writes wajib berisi 1–25 range terbatas.');
  }
  const seen = {};
  s.writes.forEach(function(w, i) {
    if (!w || typeof w.range !== 'string' ||
        !/^[^!]+!\$?[A-Z]{1,3}\$?\d+:\$?[A-Z]{1,3}\$?\d+$/i.test(w.range)) {
      throw new Error('writes[' + i + '].range harus berupa A1 range terbatas, contoh Kehadiran!A2:H2.');
    }
    if (seen[w.range]) throw new Error('Range duplikat tidak diizinkan: ' + w.range);
    seen[w.range] = true;
    if (!Array.isArray(w.values) || !w.values.length ||
        !w.values.every(function(row) { return Array.isArray(row); })) {
      throw new Error('writes[' + i + '].values harus berupa matriks 2D.');
    }
    const dims = hkTxRangeDimensions_(w.range);
    if (w.values.length !== dims.rows ||
        w.values.some(function(row) { return row.length !== dims.cols; })) {
      throw new Error('Dimensi values tidak sama dengan range ' + w.range);
    }
  });
  if (Utilities.newBlob(JSON.stringify(s)).getBytes().length > HK_TX_CONFIG.MAX_SPEC_BYTES) {
    throw new Error('Transaction spec terlalu besar.');
  }
}

function hkTxRangeDimensions_(a1Range) {
  const bang = a1Range.lastIndexOf('!');
  if (bang < 1) throw new Error('A1 range tidak valid: ' + a1Range);
  const a1 = a1Range.slice(bang + 1).replace(/\$/g, '');
  const m = a1.match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/i);
  if (!m) throw new Error('A1 range tidak valid: ' + a1Range);
  function colNum(s) {
    return s.toUpperCase().split('').reduce(function(n, c) {
      return n * 26 + c.charCodeAt(0) - 64;
    }, 0);
  }
  const r1 = Number(m[2]), r2 = Number(m[4]);
  const c1 = colNum(m[1]), c2 = colNum(m[3]);
  if (r1 < 1 || c1 < 1 || r2 < r1 || c2 < c1) throw new Error('A1 range bounds tidak valid.');
  return {rows: r2 - r1 + 1, cols: c2 - c1 + 1};
}

function hkTxCaptureSnapshot_(spreadsheetId, ranges) {
  const snapshots = ranges.map(function(a1) {
    const dims = hkTxRangeDimensions_(a1);
    const res = Sheets.Spreadsheets.get(spreadsheetId, {
      ranges: [a1],
      includeGridData: true,
      fields: 'sheets(properties(sheetId,title),data(startRow,startColumn,rowData(values(userEnteredValue))))'
    });
    const sh = (res.sheets || [])[0];
    const block = sh && (sh.data || [])[0];
    const sourceRows = block && block.rowData || [];
    const values = [];
    for (let r = 0; r < dims.rows; r++) {
      const sourceCells = sourceRows[r] && sourceRows[r].values || [];
      const row = [];
      for (let c = 0; c < dims.cols; c++) {
        const cell = sourceCells[c] && sourceCells[c].userEnteredValue;
        row.push(cell ? cell : null);
      }
      values.push(row);
    }
    if (!sh || !sh.properties || typeof sh.properties.sheetId !== 'number') {
      throw new Error('Tidak dapat membaca sheet snapshot untuk ' + a1);
    }
    return {range: a1, sheetId: sh.properties.sheetId, values: values};
  });
  return {capturedAt: new Date().toISOString(), ranges: snapshots};
}

function hkTxBuildWriteRequests_(spreadsheetId, writes) {
  const ss = SpreadsheetApp.openById(spreadsheetId);
  return writes.map(function(w) {
    const bang = w.range.lastIndexOf('!');
    const sheetName = w.range.slice(0, bang).replace(/^'|'$/g, '').replace(/''/g, "'");
    const a1 = w.range.slice(bang + 1);
    const sheet = ss.getSheetByName(sheetName);
    if (!sheet) throw new Error('Sheet tidak ditemukan: ' + sheetName);
    const range = sheet.getRange(a1);
    const values = w.values.map(function(row) { return row.map(hkTxToExtendedValue_); });
    if (values.length !== range.getNumRows() ||
        values.some(function(row) { return row.length !== range.getNumColumns(); })) {
      throw new Error('Dimensi values tidak sama dengan range ' + w.range);
    }
    return {updateCells: {
      range: {
        sheetId: sheet.getSheetId(),
        startRowIndex: range.getRow() - 1,
        endRowIndex: range.getRow() - 1 + range.getNumRows(),
        startColumnIndex: range.getColumn() - 1,
        endColumnIndex: range.getColumn() - 1 + range.getNumColumns()
      },
      rows: values.map(function(row) {
        return {values: row.map(function(v) { return v ? {userEnteredValue: v} : {}; })};
      }),
      fields: 'userEnteredValue'
    }};
  });
}

function hkTxToExtendedValue_(value) {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return {numberValue: value.getTime() / 86400000 + 25569};
  if (typeof value === 'boolean') return {boolValue: value};
  if (typeof value === 'number') {
    if (!isFinite(value)) throw new Error('Nilai numerik transaksi tidak valid.');
    return {numberValue: value};
  }
  const s = String(value);
  return s.charAt(0) === '=' ? {formulaValue: s} : {stringValue: s};
}

function hkTxExpectedScalar_(v) {
  if (v === null || v === undefined || v === '') return '';
  if (v instanceof Date) return v.getTime() / 86400000 + 25569;
  return v;
}

function hkTxVerifyExpected_(spreadsheetId, expectedRanges) {
  return expectedRanges.every(function(item) {
    const dims = hkTxRangeDimensions_(item.range);
    const got = Sheets.Spreadsheets.Values.get(spreadsheetId, item.range, {
      valueRenderOption: 'FORMULA'
    }).values || [];
    for (let r = 0; r < dims.rows; r++) {
      for (let c = 0; c < dims.cols; c++) {
        const actual = got[r] && got[r][c] !== undefined ? got[r][c] : '';
        const expected = item.values[r] && item.values[r][c] !== undefined
          ? hkTxExpectedScalar_(item.values[r][c]) : '';
        if (String(actual) !== String(expected)) return false;
      }
    }
    return true;
  });
}

function hkTxCurrentMatchesSnapshot_(spreadsheetId, snapshot) {
  if (!snapshot || !Array.isArray(snapshot.ranges)) return false;
  return snapshot.ranges.every(function(item) {
    const dims = hkTxRangeDimensions_(item.range);
    const got = Sheets.Spreadsheets.Values.get(spreadsheetId, item.range, {
      valueRenderOption: 'FORMULA'
    }).values || [];
    for (let r = 0; r < dims.rows; r++) {
      for (let c = 0; c < dims.cols; c++) {
        const actual = got[r] && got[r][c] !== undefined ? got[r][c] : '';
        const cell = item.values[r] && item.values[r][c];
        const expected = !cell ? '' :
          (cell.formulaValue !== undefined ? cell.formulaValue :
          cell.stringValue !== undefined ? cell.stringValue :
          cell.numberValue !== undefined ? cell.numberValue :
          cell.boolValue !== undefined ? cell.boolValue : '');
        if (String(actual) !== String(expected)) return false;
      }
    }
    return true;
  });
}

function hkTxRestoreSnapshot_(spreadsheetId, snapshot) {
  if (!snapshot || !Array.isArray(snapshot.ranges)) throw new Error('Snapshot tidak valid.');
  const ss = SpreadsheetApp.openById(spreadsheetId);
  const requests = snapshot.ranges.map(function(item) {
    const bang = item.range.lastIndexOf('!');
    const sheetName = item.range.slice(0, bang).replace(/^'|'$/g, '').replace(/''/g, "'");
    const a1 = item.range.slice(bang + 1);
    const sh = ss.getSheetByName(sheetName);
    if (!sh) throw new Error('Sheet snapshot tidak ditemukan: ' + sheetName);
    const rg = sh.getRange(a1);
    return {updateCells: {
      range: {
        sheetId: sh.getSheetId(),
        startRowIndex: rg.getRow() - 1,
        endRowIndex: rg.getRow() - 1 + rg.getNumRows(),
        startColumnIndex: rg.getColumn() - 1,
        endColumnIndex: rg.getColumn() - 1 + rg.getNumColumns()
      },
      rows: item.values.map(function(row) {
        return {values: row.map(function(v) { return v ? {userEnteredValue: v} : {}; })};
      }),
      fields: 'userEnteredValue'
    }};
  });
  if (requests.length) Sheets.Spreadsheets.batchUpdate({requests: requests}, spreadsheetId);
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
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty(HK_TX_CONFIG.FOLDER_PROPERTY);
  if (id) {
    try { return DriveApp.getFolderById(id); } catch (_) {}
  }
  const folder = DriveApp.createFolder('HADIRKUTERTIB_DEV_TRANSACTION_JOURNAL');
  props.setProperty(HK_TX_CONFIG.FOLDER_PROPERTY, folder.getId());
  return folder;
}

function hkTxDigest_(value) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
    String(value), Utilities.Charset.UTF_8);
  return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/g, '');
}
function hkTxIdempotencyProperty_(key) {
  return HK_TX_CONFIG.INDEX_PREFIX + hkTxDigest_(key).slice(0, 40);
}
function hkTxFindIdempotency_(key) {
  const raw = PropertiesService.getScriptProperties().getProperty(hkTxIdempotencyProperty_(key));
  return raw ? JSON.parse(raw) : null;
}
function hkTxSetIdempotency_(key, transactionId, payloadDigest, status, result) {
  PropertiesService.getScriptProperties().setProperty(hkTxIdempotencyProperty_(key), JSON.stringify({
    transactionId: transactionId,
    payloadDigest: payloadDigest,
    status: status,
    result: result || null,
    updatedAt: new Date().toISOString()
  }));
}
