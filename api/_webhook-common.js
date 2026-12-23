'use strict';
const crypto=require('node:crypto');
const zlib=require('node:zlib');
const ORIGIN='https://www.primeguardsecuritynetwork.app';
const GUILD=/^\d{17,20}$/;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function equal(a,b){return typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&crypto.timingSafeEqual(Buffer.from(a),Buffer.from(b));}
function session(req){
 try{
 const key=process.env.SESSION_SECRET;if(!key||key.length<32)return null;
 const c=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('__Host-pg_session='))?.slice('__Host-pg_session='.length);
 if(!c)return null;const [value,signature,...extra]=c.split('.');
 if(extra.length||!value||!equal(signature,crypto.createHmac('sha256',key).update(value).digest('base64url')))return null;
 const bytes=value.startsWith('z')?zlib.inflateRawSync(Buffer.from(value.slice(1),'base64url'),{maxOutputLength:20000}):Buffer.from(value,'base64url');
 const s=JSON.parse(bytes.toString('utf8'));
 return s.exp>Date.now()&&GUILD.test(s.user?.id)&&Array.isArray(s.guilds)?s:null;
 }catch{return null;}
}
function config(){const url=process.env.PG_SUPABASE_URL,key=process.env.PG_SUPABASE_KEY;if(!url?.startsWith('https://')||!key)throw Error('Database unavailable');return {url:url.replace(/\/$/,''),key};}
async function rest(path,options={}){
 const {url,key}=config();
 const method=options.method||'GET';
 const r=await fetch(url+'/rest/v1/'+path,{method,headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json',Prefer:options.prefer||'return=representation'},body:options.body===undefined?undefined:JSON.stringify(options.body),signal:AbortSignal.timeout(8000)});
 const data=await r.json().catch(()=>null);
 if(!r.ok){console.error('Webhook database error',r.status, data?.code||'');throw Error('Database request failed');}
 return data;
}
function encryptionKey(){
 if(process.env.PG_WEBHOOK_ENCRYPTION_KEY){
  const key=Buffer.from(process.env.PG_WEBHOOK_ENCRYPTION_KEY,'base64');
  if(key.length!==32)throw Error('PG_WEBHOOK_ENCRYPTION_KEY must be 32 random base64-decoded bytes');
  return key;
 }
 const sessionSecret=process.env.SESSION_SECRET;
 if(!sessionSecret||sessionSecret.length<32)throw Error('Webhook encryption is not configured');
 return Buffer.from(crypto.hkdfSync('sha256',Buffer.from(sessionSecret),Buffer.from('PrimeGuard Webhook Proxy'),Buffer.from('discord-webhook-destination-v1'),32));
}
function encrypt(value){
 const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',encryptionKey(),iv);
 const ciphertext=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);
 return Buffer.concat([iv,cipher.getAuthTag(),ciphertext]).toString('base64url');
}
function decrypt(value){
 const raw=Buffer.from(value,'base64url');if(raw.length<29)throw Error('Invalid encrypted webhook');
 const decipher=crypto.createDecipheriv('aes-256-gcm',encryptionKey(),raw.subarray(0,12));decipher.setAuthTag(raw.subarray(12,28));
 return Buffer.concat([decipher.update(raw.subarray(28)),decipher.final()]).toString('utf8');
}
const digest=s=>crypto.createHash('sha256').update(s,'utf8').digest('hex');
function webhookUrl(raw){
 try{
 const u=new URL(raw);
 if(u.protocol!=='https:'||u.hostname!=='discord.com'||u.port||u.username||u.password||u.hash||u.search)return null;
 const parts=u.pathname.split('/');
 if(parts.length!==5||parts[1]!=='api'||parts[2]!=='webhooks'||!GUILD.test(parts[3])||!(/^[\w-]{30,200}$/).test(parts[4]))return null;
 return u.toString();
 }catch{return null;}
}
async function validateGuildWebhook(raw,guild){
 const r=await fetch(raw,{headers:{Accept:'application/json', 'User-Agent':'PrimeGuard-Webhook-Proxy/1.0'},redirect:'error',signal:AbortSignal.timeout(8500)});
 if(!r.ok)return false;
 const data=await r.json().catch(()=>null);
 return data?.guild_id===guild&&data?.type===1;
}
module.exports={ORIGIN,GUILD,UUID,session,rest,encrypt,decrypt,digest,webhookUrl,validateGuildWebhook};
