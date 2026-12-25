import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as shared from '@dawlance/shared';
import * as web from '../src/web/syncTables.js';

describe('the website copy of the sync table lists equals @dawlance/shared', () => {
  it('same synced tables in the same order, same append-only set', () => {
    assert.deepEqual([...web.SYNCED_TABLES], [...shared.SYNCED_TABLES]);
    assert.deepEqual([...web.APPEND_ONLY_TABLES].sort(), [...shared.APPEND_ONLY_TABLES].sort());
    for (const t of [...shared.SYNCED_TABLES, 'sync_log', 'nope']) {
      assert.equal(web.isSynced(t), shared.isSynced(t));
      assert.equal(web.isAppendOnly(t), shared.isAppendOnly(t));
      assert.equal(web.syncTableRank(t), shared.syncTableRank(t));
    }
  });
});
