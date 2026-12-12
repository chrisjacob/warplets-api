// Optional independent decoder check against the already pinned Meteora lab dependencies.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { verifyBurn } from './verify.mjs';

const sdk = createRequire(new URL('../meteora/package.json', import.meta.url));
const { Transaction } = sdk('@solana/web3.js');
const { AccountLayout, MintLayout, decodeBurnCheckedInstruction } = sdk('@solana/spl-token');
const samples = JSON.parse(readFileSync(new URL('./synthetic.json', import.meta.url), 'utf8'));

for (const { plan, record } of samples) {
  test('Solana SDK agrees on signature, BurnChecked and raw state for ' + plan.category, () => {
    const receipt = verifyBurn({ ...plan, amount: BigInt(plan.amount) }, record);
    const tx = Transaction.from(Buffer.from(record.transaction, 'base64'));
    assert.equal(tx.verifySignatures(), true);
    assert.equal(tx.instructions.length, 1);
    const { data, keys } = decodeBurnCheckedInstruction(tx.instructions[0]);
    assert.equal(keys.owner.pubkey.toBase58(), receipt.authority);
    assert.equal(keys.account.pubkey.toBase58(), receipt.source);
    assert.equal(keys.mint.pubkey.toBase58(), receipt.mint);
    assert.equal(data.amount, receipt.amount);
    assert.equal(data.decimals, receipt.decimals);
    for (const [cut, balance, supply] of [
      [record.before, receipt.balanceBefore, receipt.supplyBefore],
      [record.after, receipt.balanceAfter, receipt.supplyAfter],
    ]) {
      const token = AccountLayout.decode(Buffer.from(cut.source.data, 'base64'));
      const mint = MintLayout.decode(Buffer.from(cut.mint.data, 'base64'));
      assert.equal(token.amount, balance);
      assert.equal(token.owner.toBase58(), receipt.authority);
      assert.equal(mint.supply, supply);
      assert.equal(mint.mintAuthorityOption, 0);
      assert.equal(mint.freezeAuthorityOption, 0);
    }
  });
}
