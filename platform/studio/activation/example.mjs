// Inspect the ignored VM capture against a separately retained mint and pin.
import {readFileSync,statSync} from 'node:fs';
import {closedSale,launch} from '../settlement/fixture.mjs';
import {reviewClose} from '../settlement/clearance.mjs';
import {rehearseRelease} from './rehearse.mjs';
import {fields,requireInput as check} from '../access/validation.mjs';

const [mint,receiptSha256,...extra]=process.argv.slice(2);
check(mint && receiptSha256 && !extra.length,'Supply the independently recorded mint and receipt SHA-256');
const path=new URL('../../.local/activation-example.json',import.meta.url);
check(statSync(path).size<=16_384,'Unexpected capture size');
const capture=JSON.parse(readFileSync(path,'utf8'));
fields(capture,['receipt','receiptSha256']);
check(capture.receiptSha256===receiptSha256,'Transport digest changed');
const {operator,opening,manifest,pins}=await closedSale(mint);
try {
  const review=await reviewClose(operator,opening,[manifest],pins);
  console.log(JSON.stringify(rehearseRelease({operator,review,reviewDigest:review.reviewDigest,
    activation:capture.receipt,receiptSha256,at:launch}),null,2));
} finally {
  operator.dispose();
}
