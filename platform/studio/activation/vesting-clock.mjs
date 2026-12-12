// Local consistency check only. Passing a future timestamp cannot prove
// trading has begun. The release path supplies an inspected activation clock.
import {decodeRecordedLeafPayload} from '../../claims/recorded-codecs.mjs';
import {DAY,requireTime} from '../economics.mjs';
import {requireInput as check} from '../access/validation.mjs';

export function checkVestingClock({start,end,leaves}, activationAt) {
  const finish=requireTime(requireTime(activationAt)+30*DAY);
  check(start===activationAt && end===finish,'Vesting interval differs from trading activation');
  check(Array.isArray(leaves) && leaves.length>=40 && leaves.length<=16_384,'Missing or unsupported vesting leaves');
  for (const leaf of leaves) {
    const payload=leaf?.payload;
    check(typeof payload==='string' && /^[0-9a-f]{114}$/.test(payload),'Invalid vesting payload');
    const {schedule}=decodeRecordedLeafPayload(Buffer.from(payload,'hex'));
    check(schedule.startsAtSeconds===String(activationAt) && schedule.endsAtSeconds===String(finish),
      'Vesting leaf differs from trading activation');
  }
}
