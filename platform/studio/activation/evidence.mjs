// Offline receipt boundary. The independent pin is part of the sale policy.
// Never accept a receipt's own bundled digest as evidence of its provenance.
import {isDeepStrictEqual} from 'node:util';
import {canonicalJson,utf8} from '../../security/canonical.mjs';
import {sha256Sync} from '../../security/node-crypto.mjs';
import {decode58} from '../../server/base58.mjs';
import {fields,requireInput as check} from '../access/validation.mjs';
import {requireTime,RESERVES,SOL,SUPPLY} from '../economics.mjs';

export const DAMM = 'cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG';
export const IMAGE = '82bb9375921bb8007551cb65f9ca43b191597496cc9922926468b36671081ec2';
export const WSOL = 'So11111111111111111111111111111111111111112';
export const PROFILE = Object.freeze({
  mode:'linear-timestamp',periods:10,secondsPerPeriod:9,cliff:900_000_000,reduction:89_000_000,
  dynamicFee:false,compoundingBps:5000,protocolPercent:20,
});

export const receiptDigest = receipt => sha256Sync(utf8(canonicalJson(receipt)));
const hash = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const keys = ['mint','creator','trader','pool','position','positionMint','tokenAVault','tokenBVault'];
function quantity(value) {
  check(typeof value === 'string' && /^[1-9][0-9]{0,38}$/.test(value), 'Noncanonical amount.');
  const amount = BigInt(value);
  check(amount < (1n<<128n), 'Oversized amount.');
  return amount;
}

export function checkActivation(receipt, expected) {
  fields(expected,['saleId','at','lpQuote','lpTokens','mint','receiptSha256']);
  fields(receipt,['format','saleId','at','createdAt',...keys,'quoteMint','program','programSha256',
    'lpQuote','lpTokens','supply','decimals','mintAuthority','freezeAuthority','feeProfile',
    'sqrtPriceX64','liquidity','deadLiquidity','lockedLiquidity','unlockedLiquidity','vestedLiquidity',
    'buyTokens','creationSha256','swapSha256','postStateSha256','chainVerified','custodyVerified','executable']);
  const {at,createdAt,saleId,mint,pool,position} = receipt;
  check(receipt.format === '10x.offline.damm.activation.v1' && receipt.program === DAMM &&
    receipt.programSha256 === IMAGE && receipt.quoteMint === WSOL && receipt.chainVerified === false &&
    receipt.custodyVerified === false && receipt.executable === false,'Unexpected evidence scope.');
  check(typeof saleId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(saleId) &&
    saleId === expected.saleId && at === expected.at && mint === expected.mint &&
    requireTime(createdAt) < requireTime(at),'Wrong sale, mint or activation time.');
  for (const key of keys) {
    check(typeof receipt[key] === 'string','Invalid address.');
    decode58(receipt[key],32);
  }
  check(new Set([...keys.map(k=>receipt[k]),WSOL,DAMM]).size === keys.length+2,'Conflicting addresses.');
  const lpTokens = quantity(receipt.lpTokens), lpQuote = quantity(receipt.lpQuote);
  check(lpTokens === expected.lpTokens && lpTokens === RESERVES.liquidity && lpQuote === expected.lpQuote &&
    lpQuote < (1n<<64n) && receipt.supply === String(SUPPLY) && receipt.decimals === 9 &&
    receipt.mintAuthority === null && receipt.freezeAuthority === null,'Unexpected supply or reserves.');
  check(isDeepStrictEqual(receipt.feeProfile,PROFILE),'Unexpected fee profile.');
  const root = quantity(receipt.sqrtPriceX64);
  const price = (lpQuote<<128n)/lpTokens;
  check(root*root <= price && (root+1n)*(root+1n) > price,'Incorrect initial price.');
  const total = quantity(receipt.liquidity);
  const dead = quantity(receipt.deadLiquidity);
  check(total === root*lpTokens && dead === (100n<<64n) &&
    quantity(receipt.lockedLiquidity)+dead === total &&
    receipt.unlockedLiquidity === '0' && receipt.vestedLiquidity === '0','Incomplete permanent lock.');
  const net = SOL/10n; // Synthetic 1 SOL public-style swap at the 90% cliff.
  check(quantity(receipt.buyTokens) === lpTokens*net/(lpQuote+net),'Incorrect activation output.');
  const hashes = [receipt.creationSha256,receipt.swapSha256,receipt.postStateSha256];
  check(hashes.every(hash) && new Set(hashes).size === 3,'Invalid evidence hashes.');
  const receiptSha256 = receiptDigest(receipt);
  check(hash(expected.receiptSha256) && receiptSha256 === expected.receiptSha256,'Activation receipt pin mismatch.');
  return Object.freeze({saleId,at,lpQuote,lpTokens,mint,pool,position,receiptSha256,
    executable:false,chainVerified:false,custodyVerified:false});
}
