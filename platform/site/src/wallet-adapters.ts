import { getWallets } from '@wallet-standard/app';
import { decode58, encode58 } from '../../server/base58.mjs';
import type { Challenge } from '../../contracts/client.mjs';

type StandardWallet=ReturnType<ReturnType<typeof getWallets>['get']>[number];
type Account=StandardWallet['accounts'][number];
export type Connection={address:string;sign:(message:Uint8Array)=>Promise<Uint8Array>;watch:(changed:(address:string|null)=>void)=>()=>void};
export type Adapter={name:string;connect:()=>Promise<Connection[]>;disconnect?:()=>Promise<void>};
type Injected={
  disconnect?:()=>Promise<void>;
  connect():Promise<{publicKey:{toString():string}}>;
  publicKey?:{toString():string};
  on?:(event:string,handler:(account?:{toString():string}|null)=>void)=>void;
  removeListener?:(event:string,handler:(account?:{toString():string}|null)=>void)=>void;
  signMessage(bytes:Uint8Array,enc:'utf8'):Promise<{signature:Uint8Array}>;
};
function standardAdapter(wallet:StandardWallet):Adapter|null{
  const connect=wallet.features['standard:connect'] as {connect?:()=>Promise<{accounts:readonly Account[]}>}|undefined;
  const sign=wallet.features['solana:signMessage'] as {signMessage?:(input:{account:Account;message:Uint8Array})=>Promise<Array<{signedMessage:Uint8Array;signature:Uint8Array}>>}|undefined;
  if(!connect?.connect || !sign?.signMessage || !wallet.chains.some(chain=>chain.startsWith('solana:')))return null;
  const disconnect=wallet.features['standard:disconnect'] as {disconnect?:()=>Promise<void>}|undefined;
  return {name:wallet.name,disconnect:disconnect?.disconnect?()=>disconnect.disconnect!():undefined,async connect(){
    const {accounts}=await connect.connect!();
    const eligible=accounts.filter(a=>a.features.includes('solana:signMessage')&&a.chains.some(c=>c.startsWith('solana:')));
    if(!eligible.length)throw Error('Choose a Solana account that supports sign-in messages.');
    return eligible.map((account):Connection=>{
      const address=account.address;
      const selected=()=>account.address===address && wallet.accounts.some(a=>a.address===address);
      return {address,watch(changed){
        const events=wallet.features['standard:events'] as {on?:(event:'change',listener:(props:{accounts?:readonly Account[]})=>void)=>()=>void}|undefined;
        const off=events?.on?.('change',props=>{
          if(props.accounts && !props.accounts.some(a=>a.address===address))changed(null);
        });
        const unregister=getWallets().on('unregister',(...removed)=>{if(removed.includes(wallet))changed(null);});
        return ()=>{off?.();unregister();};
      },async sign(message){
        if(!selected())throw Error('The wallet account changed. Reconnect.');
        // Keep the reviewed bytes separate even when a provider edits its input in place.
        const results=await sign.signMessage!({account,message:message.slice()});
        const [result]=results;
        if(!selected() || results.length!==1 || !(result?.signedMessage instanceof Uint8Array)
          || result.signedMessage.length!==message.length || !result.signedMessage.every((b,i)=>b===message[i]))
          throw Error('The wallet changed the sign-in message.');
        return result.signature;
      }};
    });
  }};
}
export function discoverWallets():Adapter[]{
  const standard=getWallets().get().map(standardAdapter).filter((x):x is Adapter=>x!==null);
  const host=window as unknown as {phantom?:{solana?:Injected};solana?:Injected};
  const injected=host.phantom?.solana??host.solana;
  if(injected && typeof injected.connect==='function' && typeof injected.signMessage==='function'
    && (!standard.length || !host.phantom?.solana || !standard.some(a=>a.name.toLowerCase().includes('phantom')))){
    standard.push({name:'Solana wallet',disconnect:injected.disconnect?()=>injected.disconnect!():undefined,async connect(){
      const connected=await injected.connect();
      const address=connected.publicKey.toString();
      return [{address,watch(changed){
        const account=(value?:{toString():string}|null)=>changed(value?.toString()??null);
        const disconnect=()=>changed(null);
        injected.on?.('accountChanged',account);injected.on?.('disconnect',disconnect);
        return ()=>{injected.removeListener?.('accountChanged',account);injected.removeListener?.('disconnect',disconnect);};
      },async sign(bytes){
        if(injected.publicKey?.toString()!==address)throw Error('The wallet account changed. Reconnect.');
        const input=bytes.slice();
        const result=await injected.signMessage(input,'utf8');
        if(injected.publicKey?.toString()!==address || input.length!==bytes.length || !input.every((b,i)=>b===bytes[i]))
          throw Error('The wallet account or message changed. Reconnect.');
        return result.signature;
      }}];
    }});
  }
  return standard;
}
export function onWalletsChanged(update:()=>void){
  const wallets=getWallets();
  const off=[wallets.on('register',update),wallets.on('unregister',update)];
  return ()=>off.forEach(unsubscribe=>unsubscribe());
}
export function checkChallenge(challenge:Challenge,address:string,origin:string,now=Date.now()){
  // Both preview issuers use one canonical five-minute UTC interval. Rebuild
  // all seven lines so the server cannot add free text to a reviewed field.
  if(typeof address!=='string')throw Error('Invalid address.');
  decode58(address,32);
  const {expiresAt,nonce,message}=challenge;
  const expires=Date.parse(expiresAt),issued=expires-300_000;
  if(typeof nonce!=='string' || !/^[\w-]{43}$/.test(nonce) || !(issued<=now && now<expires)
    || expiresAt!==new Date(expires).toISOString()
    || message!==[origin+' requests a 10X.MEME wallet signature.','Action: Sign in to the local preview',
      'Chain: solana','Wallet: '+address,'Nonce: '+nonce,'Issued: '+new Date(issued).toISOString(),
      'Expires: '+expiresAt].join('\n')){
    throw Error('This sign-in message is invalid or expired. Reconnect your wallet.');
  }
}
export function signature58(bytes:Uint8Array){
  if(!(bytes instanceof Uint8Array)||bytes.length!==64)throw Error('The wallet returned an invalid signature.');
  return encode58(bytes);
}
