// Inspect the ignored VM capture against a separately retained mint and pin.
import {readFileSync,statSync} from 'node:fs';
import {closedSale,launch} from '../settlement/fixture.mjs';
import {reviewClose} from '../settlement/clearance.mjs';
import {rehearseRelease} from './rehearse.mjs';
import {fields,requireInput as check} from '../access/validation.mjs';

const args=process.argv.slice(2);
const founding=args[0]==='--founding';
const [mint,receiptSha256,...extra]=args.slice(Number(founding));
check(mint && receiptSha256 && !extra.length,'Supply the independently recorded mint and receipt SHA-256');
const file=founding?'activation-founding.json':'activation-example.json';
const path=new URL('../../.local/'+file,import.meta.url);
check(statSync(path).size<=16_384,'Unexpected capture size');
const capture=JSON.parse(readFileSync(path,'utf8'));
fields(capture,['receipt','receiptSha256']);
check(capture.receiptSha256===receiptSha256,'Transport digest changed');
const {operator,opening,manifest,pins}=await closedSale(mint,founding?'founding':'regular');
try {
  const review=await reviewClose(operator,opening,[manifest],pins);
  console.log(JSON.stringify(rehearseRelease({operator,review,reviewDigest:review.reviewDigest,
    activation:capture.receipt,receiptSha256,at:launch}),null,2));
} finally {
  operator.dispose();
}
