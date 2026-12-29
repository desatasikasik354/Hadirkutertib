/**
 * HADIRKUTERTIB — DEV Transaction Recovery
 * Conservative journal reconciliation. Never blindly replay or restore.
 * Not connected to business endpoints in Phase 1.
 */
/**
 * Conservative ambiguity check: if the intended post-image is identical to
 * the before-image, current values cannot prove whether the batch committed.
 */
function hkTxExpectedEqualsSnapshot_(expected, snapshot) {
  if (!Array.isArray(expected) || !snapshot || !Array.isArray(snapshot.ranges)) return false;
  return expected.every(function(item) {
    const before = snapshot.ranges.filter(function(x) { return x.range === item.range; })[0];
    if (!before || !Array.isArray(item.values) || !Array.isArray(before.values)) return false;
    if (item.values.length !== before.values.length) return false;
    return item.values.every(function(row, r) {
      if (!Array.isArray(row) || !Array.isArray(before.values[r]) ||
          row.length !== before.values[r].length) return false;
      return row.every(function(value, col) {
        const intended = hkTxToExtendedValue_(value);
        const prior = before.values[r][col] || null;
        return JSON.stringify(intended) === JSON.stringify(prior);
      });
    });
  });
}

function recoverPendingTransactions_() {
  const lock = LockService.getScriptLock();
  lock.waitLock(HK_TX_CONFIG.LOCK_TIMEOUT_MS);
  try {
    const folder = hkTxGetJournalFolder_();
    const it = folder.getFiles();
    const report = {scanned: 0, completed: 0, failed: 0, needsReview: 0, items: []};
    while (it.hasNext()) {
      const file = it.next();
      if (!/\.json$/i.test(file.getName())) continue;
      report.scanned++;
      let j;
      try { j = JSON.parse(file.getBlob().getDataAsString()); }
      catch (_) {
        report.failed++;
        report.items.push({file: file.getName(), status: 'INVALID_JOURNAL'});
        continue;
      }
      if (['COMPLETED', 'ROLLED_BACK', 'FAILED'].indexOf(j.status) >= 0) continue;

      try {
        // These states are guaranteed to precede the business batch request.
        // Do not compare expected values here: they may coincidentally match old data.
        if (['CREATED', 'PREPARED', 'SNAPSHOTTED'].indexOf(j.status) >= 0) {
          j.status = 'FAILED';
          j.recoveryNote = 'Interrupted before COMMITTING; business batch was not issued.';
          hkTxSetIdempotency_(j.idempotencyKey, j.transactionId, j.payloadDigest, 'FAILED', null);
          report.failed++;
        } else if (j.status === 'ROLLING_BACK') {
          if (j.snapshot && hkTxCurrentMatchesSnapshot_(j.spreadsheetId, j.snapshot)) {
            j.status = 'ROLLED_BACK';
            j.recoveryNote = 'Before-image matches after interrupted compensation; rollback finalized.';
            hkTxSetIdempotency_(j.idempotencyKey, j.transactionId, j.payloadDigest, 'ROLLED_BACK', null);
          } else {
            j.status = 'RECOVERY_REQUIRED';
            j.recoveryNote = 'Rollback was interrupted and before-image is not verified; manual reconciliation required.';
            hkTxSetIdempotency_(j.idempotencyKey, j.transactionId, j.payloadDigest, 'RECOVERY_REQUIRED', null);
            report.needsReview++;
          }
        } else if (['COMMITTING', 'COMMITTED', 'VERIFIED', 'RECOVERY_REQUIRED'].indexOf(j.status) >= 0 &&
                   hkTxExpectedEqualsSnapshot_(j.expected, j.snapshot)) {
          j.status = 'RECOVERY_REQUIRED';
          j.recoveryNote = 'Before-image equals intended post-image; current values cannot prove whether commit occurred. Manual review required.';
          hkTxSetIdempotency_(j.idempotencyKey, j.transactionId, j.payloadDigest,
            'RECOVERY_REQUIRED', null);
          report.needsReview++;
        } else if (j.expected && j.expected.length &&
                   hkTxVerifyExpected_(j.spreadsheetId, j.expected)) {
          j.status = 'COMPLETED';
          j.result = j.result || {transactionId: j.transactionId, status: 'COMPLETED'};
          j.recoveryNote = 'Expected values verified; transaction finalized by recovery.';
          hkTxSetIdempotency_(j.idempotencyKey, j.transactionId, j.payloadDigest,
            'COMPLETED', j.result);
          report.completed++;
        } else if (j.snapshot &&
                   hkTxCurrentMatchesSnapshot_(j.spreadsheetId, j.snapshot)) {
          j.status = 'FAILED';
          j.recoveryNote = 'Current data matches before-image snapshot; commit was not applied.';
          hkTxSetIdempotency_(j.idempotencyKey, j.transactionId, j.payloadDigest, 'FAILED', null);
          report.failed++;
        } else {
          j.status = 'RECOVERY_REQUIRED';
          j.recoveryNote = 'Current data matches neither expected values nor snapshot. Manual reconciliation required.';
          hkTxSetIdempotency_(j.idempotencyKey, j.transactionId, j.payloadDigest,
            'RECOVERY_REQUIRED', null);
          report.needsReview++;
        }
        j.updatedAt = new Date().toISOString();
        hkTxWriteJournal_(file, j);
        report.items.push({transactionId: j.transactionId, status: j.status});
      } catch (e) {
        j.status = 'RECOVERY_REQUIRED';
        j.recoveryNote = 'Recovery inspection failed: ' + String(e.message || e).slice(0, 500);
        j.updatedAt = new Date().toISOString();
        try { hkTxWriteJournal_(file, j); } catch (_) {}
        report.needsReview++;
        report.items.push({transactionId: j.transactionId, status: j.status});
      }
    }
    return report;
  } finally {
    lock.releaseLock();
  }
}

/** Read-only journal listing for DEV diagnostics. */
function listTransactionJournal_() {
  const folder = hkTxGetJournalFolder_();
  const it = folder.getFiles();
  const out = [];
  while (it.hasNext()) {
    const file = it.next();
    if (!/\.json$/i.test(file.getName())) continue;
    try {
      const j = JSON.parse(file.getBlob().getDataAsString());
      out.push({
        transactionId: j.transactionId,
        action: j.action,
        status: j.status,
        createdAt: j.createdAt,
        updatedAt: j.updatedAt,
        error: j.error || null,
        recoveryNote: j.recoveryNote || null
      });
    } catch (_) {
      out.push({file: file.getName(), status: 'INVALID_JOURNAL'});
    }
  }
  return out;
}

/**
 * Explicit operator compensation.
 * Restores only if current cells still equal the transaction's expected post-commit state.
 * If cells already equal the before-image, marks rolled back without writing.
 */
function rollbackTransactionById_(transactionId, confirmation) {
  if (confirmation !== 'CONFIRM_ROLLBACK') {
    throw new Error('Explicit rollback confirmation required.');
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(HK_TX_CONFIG.LOCK_TIMEOUT_MS);
  try {
    const folder = hkTxGetJournalFolder_();
    const files = folder.getFilesByName('HKTX-' + String(transactionId) + '.json');
    if (!files.hasNext()) throw new Error('Transaction journal tidak ditemukan.');
    const file = files.next();
    const j = JSON.parse(file.getBlob().getDataAsString());
    if (!j.snapshot || !j.spreadsheetId || !j.expected) {
      throw new Error('Snapshot atau expected state transaksi tidak tersedia.');
    }
    if (['ROLLED_BACK', 'FAILED'].indexOf(j.status) >= 0) {
      throw new Error('Transaksi sudah dibatalkan atau gagal; rollback ulang ditolak.');
    }

    const matchesExpected = hkTxVerifyExpected_(j.spreadsheetId, j.expected);
    const matchesSnapshot = hkTxCurrentMatchesSnapshot_(j.spreadsheetId, j.snapshot);
    if (!matchesExpected && !matchesSnapshot) {
      j.status = 'RECOVERY_REQUIRED';
      j.recoveryNote = 'Rollback refused: current data differs from both before-image and expected state.';
      j.updatedAt = new Date().toISOString();
      hkTxWriteJournal_(file, j);
      throw new Error('ROLLBACK_CONFLICT: data berubah setelah transaksi; snapshot tidak diterapkan.');
    }

    if (matchesSnapshot) {
      j.status = 'ROLLED_BACK';
      j.recoveryNote = 'Data already matches before-image; no restore write was necessary.';
    } else {
      j.status = 'ROLLING_BACK';
      j.updatedAt = new Date().toISOString();
      hkTxWriteJournal_(file, j);
      hkTxRestoreSnapshot_(j.spreadsheetId, j.snapshot);
      if (!hkTxCurrentMatchesSnapshot_(j.spreadsheetId, j.snapshot)) {
        j.status = 'RECOVERY_REQUIRED';
        j.recoveryNote = 'Restore request sent but before-image verification failed.';
        j.updatedAt = new Date().toISOString();
        hkTxWriteJournal_(file, j);
        throw new Error('ROLLBACK_VERIFICATION_FAILED');
      }
      j.status = 'ROLLED_BACK';
      j.recoveryNote = 'Before-image restored and verified.';
    }
    j.updatedAt = new Date().toISOString();
    hkTxWriteJournal_(file, j);
    hkTxSetIdempotency_(j.idempotencyKey, j.transactionId, j.payloadDigest, 'ROLLED_BACK', null);
    return {transactionId: j.transactionId, status: j.status};
  } finally {
    lock.releaseLock();
  }
}

/**
 * Offline self-test. No Spreadsheet, Drive, or Script Properties writes.
 * This validates pure helper logic only, not live API permissions or atomicity.
 */
function runTransactionFoundationSelfTest_() {
  const results = [];
  function test(name, fn) {
    try { fn(); results.push({test: name, passed: true}); }
    catch (e) { results.push({test: name, passed: false, error: String(e.message || e)}); }
  }
  test('reject missing idempotency key', function() {
    let rejected = false;
    try { hkTxValidateSpec_({action: 'test', writes: [{range: 'Sheet1!A1:A1', values: [['x']]}]}); }
    catch (_) { rejected = true; }
    if (!rejected) throw new Error('Invalid spec was accepted.');
  });
  test('accept bounded write specification', function() {
    hkTxValidateSpec_({idempotencyKey: 'self-test-1', action: 'selfTest',
      writes: [{range: 'Sheet1!A1:B1', values: [['x', 1]]}]});
  });
  test('reject whole-column range', function() {
    let rejected = false;
    try { hkTxValidateSpec_({idempotencyKey: 'self-test-2', action: 'selfTest',
      writes: [{range: 'Sheet1!A:B', values: [['x']]}]}); }
    catch (_) { rejected = true; }
    if (!rejected) throw new Error('Unbounded range was accepted.');
  });
  test('range dimensions', function() {
    const d = hkTxRangeDimensions_("Test Sheet!$B$2:$D$4");
    if (d.rows !== 3 || d.cols !== 3) throw new Error('Range dimension parsing failed.');
  });
  test('extended value conversion', function() {
    if (hkTxToExtendedValue_('=1+1').formulaValue !== '=1+1') throw new Error('Formula conversion failed.');
    if (hkTxToExtendedValue_(7).numberValue !== 7) throw new Error('Number conversion failed.');
    if (hkTxToExtendedValue_(true).boolValue !== true) throw new Error('Boolean conversion failed.');
    if (hkTxToExtendedValue_('') !== null) throw new Error('Blank conversion failed.');
  });
  const failed = results.filter(function(x) { return !x.passed; }).length;
  return {ok: failed === 0, total: results.length, passed: results.length - failed,
    failed: failed, results: results};
}

/**
 * Public editor entry point for the DEV-only offline foundation self-test.
 * Safe to run manually; the underlying test performs no external writes.
 */
function runTransactionFoundationSelfTest() {
  const result = runTransactionFoundationSelfTest_();
  Logger.log(JSON.stringify(result));
  return result;
}
