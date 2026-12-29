/**
 * HADIRKUTERTIB — DEV Transaction Recovery
 * Conservative recovery: inspect and classify first; never blindly replay/restore.
 * No business endpoint is wired to this module in Phase 1.
 */

function recoverPendingTransactions_() {
  const lock = LockService.getScriptLock();
  lock.waitLock(HK_TX_CONFIG.LOCK_TIMEOUT_MS);
  try {
    const folder = hkTxGetJournalFolder_();
    const it = folder.getFiles();
    const report = {scanned: 0, completed: 0, needsReview: 0, failed: 0, items: []};
    while (it.hasNext()) {
      const file = it.next();
      if (!/\.json$/i.test(file.getName())) continue;
      report.scanned++;
      let j;
      try { j = JSON.parse(file.getBlob().getDataAsString()); }
      catch (e) { report.failed++; report.items.push({file: file.getName(), status: 'INVALID_JOURNAL'}); continue; }
      if (['COMPLETED', 'ROLLED_BACK', 'FAILED'].indexOf(j.status) >= 0) continue;
      if (j.status === 'COMMITTING' || j.status === 'COMMITTED' || j.status === 'VERIFIED') {
        // Recovery may finalize only if every declared expected range matches.
        if (j.expected && j.expected.length && hkTxVerifyExpected_(j.spreadsheetId, j.expected)) {
          j.status = 'COMPLETED';
          j.result = j.result || {transactionId: j.transactionId, status: 'COMPLETED'};
          j.updatedAt = new Date().toISOString();
          hkTxWriteJournal_(file, j);
          hkTxSetIdempotency_(j.idempotencyKey, j.transactionId, 'COMPLETED', j.result);
          report.completed++;
          report.items.push({transactionId: j.transactionId, status: j.status});
          continue;
        }
      }
      // Before COMMITTING, no business batch was sent: safe to close as FAILED.
      if (['CREATED', 'PREPARED', 'SNAPSHOTTED'].indexOf(j.status) >= 0) {
        j.status = 'FAILED';
        j.recoveryNote = 'Interrupted before commit; no business write was issued.';
        hkTxSetIdempotency_(j.idempotencyKey, j.transactionId, 'FAILED', null);
      } else {
        // COMMITTING is ambiguous; do not blindly replay or restore.
        j.status = 'RECOVERY_REQUIRED';
        j.recoveryNote = 'Automatic recovery did not mutate business data. Operator reconciliation required.';
        hkTxSetIdempotency_(j.idempotencyKey, j.transactionId, 'RECOVERY_REQUIRED', null);
      }
      j.updatedAt = new Date().toISOString();
      hkTxWriteJournal_(file, j);
      if (j.status === 'FAILED') report.failed++;
      else report.needsReview++;
      report.items.push({transactionId: j.transactionId, status: j.status});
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
    const f = it.next();
    if (!/\.json$/i.test(f.getName())) continue;
    try {
      const j = JSON.parse(f.getBlob().getDataAsString());
      out.push({
        transactionId: j.transactionId, action: j.action, status: j.status,
        createdAt: j.createdAt, updatedAt: j.updatedAt, error: j.error || null
      });
    } catch (_) { out.push({file: f.getName(), status: 'INVALID_JOURNAL'}); }
  }
  return out;
}

/**
 * Manual compensation entry point. Requires exact transaction ID and explicit confirmation.
 * Must be invoked only after verifying no later write touched the snapshotted ranges.
 */
function rollbackTransactionById_(transactionId, confirmation) {
  if (confirmation !== 'CONFIRM_ROLLBACK') throw new Error('Explicit rollback confirmation required.');
  const lock = LockService.getScriptLock();
  lock.waitLock(HK_TX_CONFIG.LOCK_TIMEOUT_MS);
  try {
    const folder = hkTxGetJournalFolder_();
    const files = folder.getFilesByName('HKTX-' + String(transactionId) + '.json');
    if (!files.hasNext()) throw new Error('Transaction journal tidak ditemukan.');
    const file = files.next();
    const j = JSON.parse(file.getBlob().getDataAsString());
    if (!j.snapshot || !j.spreadsheetId) throw new Error('Snapshot transaksi tidak tersedia.');
    if (['COMPLETED', 'ROLLED_BACK'].indexOf(j.status) >= 0) throw new Error('Transaksi terminal; rollback otomatis ditolak.');
    j.status = 'ROLLING_BACK';
    j.updatedAt = new Date().toISOString();
    hkTxWriteJournal_(file, j);
    hkTxRestoreSnapshot_(j.spreadsheetId, j.snapshot);
    j.status = 'ROLLED_BACK';
    j.updatedAt = new Date().toISOString();
    j.recoveryNote = 'Snapshot restored by explicit operator action.';
    hkTxWriteJournal_(file, j);
    hkTxSetIdempotency_(j.idempotencyKey, j.transactionId, 'ROLLED_BACK', null);
    return {transactionId: j.transactionId, status: j.status};
  } finally {
    lock.releaseLock();
  }
}


/**
 * Offline foundation checks only. Does not write to Spreadsheet, Drive, or Properties.
 * Run manually in DEV Apps Script editor after saving both modules.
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
  test('expected-value normalization', function() {
    if (hkTxNormalizeExpectedValue_('') !== '') throw new Error('Blank normalization failed.');
    if (hkTxNormalizeExpectedValue_(null) !== '') throw new Error('Null normalization failed.');
  });
  test('extended value conversion', function() {
    if (hkTxToExtendedValue_('=1+1').formulaValue !== '=1+1') throw new Error('Formula conversion failed.');
    if (hkTxToExtendedValue_(7).numberValue !== 7) throw new Error('Number conversion failed.');
    if (hkTxToExtendedValue_(true).boolValue !== true) throw new Error('Boolean conversion failed.');
    if (hkTxToExtendedValue_('') !== null) throw new Error('Blank conversion failed.');
  });
  const failed = results.filter(x => !x.passed).length;
  return {ok: failed === 0, total: results.length, passed: results.length - failed, failed: failed, results: results};
}
