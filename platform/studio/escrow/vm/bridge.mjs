// Synthetic amount plan, then an independent readback of the measured transfers.
// Wallet labels are test ordinals. No executable instruction or signer material.
import {compare} from '../../settlement/cases.mjs';
import {replay} from '../exercise.mjs';

const args=process.argv.slice(2);
if(!args.length) {
  const {books}=await replay();
  console.log(JSON.stringify({books}));
} else if(args.length===1&&args[0]==='check') {
  const report=await compare(process.stdin);
  console.log(JSON.stringify(report));
  if(report.differences)process.exitCode=1;
} else throw Error('Expected no argument or check');
