import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as shared from '@dawlance/shared';
import * as web from '../src/web/money.js';

describe('web money helpers stay identical to @dawlance/shared', () => {
  const samples: Array<[number, number]> = [[0, 0], [1, 1], [100, 3], [1999, 7], [-250, 4], [123456789, 12], [5, 0.5], [7, 2.5], [-7, 2.5]];
  it('add, subtract and multiply agree on every sample (including half-way rounding)', () => {
    for (const [a, b] of samples) {
      if (Number.isInteger(a) && Number.isInteger(b)) {
        assert.equal(web.addMoney(web.paisa(a), web.paisa(b)), shared.addMoney(shared.paisa(a), shared.paisa(b)));
        assert.equal(web.subMoney(web.paisa(a), web.paisa(b)), shared.subMoney(shared.paisa(a), shared.paisa(b)));
      }
      assert.equal(web.mulMoney(web.paisa(a), b), shared.mulMoney(shared.paisa(a), b));
    }
  });
  it('both refuse non-integer money', () => {
    assert.throws(() => web.paisa(1.5));
    assert.throws(() => shared.paisa(1.5));
  });
});
