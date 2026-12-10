'use strict';
const crypto=require('node:crypto');
const zlib=require('node:zlib');
const ORIGIN='https://www.primeguardsecuritynetwork.app';
const REDIRECT=ORIGIN+'/api/roblox?action=callback';
const USER_ID=/^[0-9]{17,20}$/;
function secureEqual(a,b){return typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&crypto.timingSafeEqual(Buffer.from(a),Buffer.from(b));}
function seal(obj,key){const v=Buffer.from(JSON.stringify(obj)).toString('base64url');return v+'.'+crypto.createHmac('sha256',key).update(v).digest('base64url');}
function unseal(raw,key){try{const [v,mac,...extra]=raw.split('.');if(extra.length||!v||!secureEqual(mac,crypto.createHmac('sha256',key).update(v).digest('base64url')))return null;const x=JSON.parse(Buffer.from(v,'base64url').toString());return x.exp>Date.now()?x:null;}catch{return null;}}
function cookies(req){return Object.fromEntries((req.headers.cookie||'').split(';').map(s=>s.trim()).filter(s=>s.includes('=')).map(s=>[s.slice(0,s.indexOf('=')),s.slice(s.indexOf('=')+1)]));}
function session(req,key){try{const raw=cookies(req)['__Host-pg_session'];if(!raw)return null;const [v,mac,...e]=raw.split('.');if(e.length||!secureEqual(mac,crypto.createHmac('sha256',key).update(v).digest('base64url')))return null;const b=v.startsWith('z')?zlib.inflateRawSync(Buffer.from(v.slice(1),'base64url'),{maxOutputLength:20000}):Buffer.from(v,'base64url');const x=JSON.parse(b.toString());return x.exp>Date.now()&&USER_ID.test(x.user?.id)?x:null;}catch{return null;}}
function conf(){const url=process.env.PG_SUPABASE_URL,key=process.env.PG_SUPABASE_KEY;if(!url?.startsWith('https://')||!key)throw Error('Supabase not configured');return {url:url.replace(/\/$/,''),key};}
async function db(table,path='',method='GET',body,preferences='return=representation'){
 const {url,key}=conf();const r=await fetch(url+'/rest/v1/'+table+path,{method,headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json',Prefer:preferences},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(8500)});
 if(r.status===409)return {conflict:true};
 if(!r.ok)throw Error('Database '+r.status+' '+table);
 return {rows:preferences==='return=minimal'?[]:await r.json()};
}
async function queue(discordId){
 const {rows}=await db('pg_roblox_guild_configs','?enabled=eq.true&select=guild_id&limit=200');
 if(rows.length){
  const jobs=rows.map(x=>({guild_id:x.guild_id,discord_user_id:discordId,status:'pending'}));
  await db('pg_roblox_sync_jobs','','POST',jobs,'return=minimal');
 }
}
const safeProfile=x=>({roblox_id:String(x.roblox_id),username:x.username,display_name:x.display_name});
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 const fail=(status,error)=>res.status(status).json({error});
 const go=path=>{res.statusCode=303;res.setHeader('Location',path);return res.end();};
 const key=process.env.SESSION_SECRET,client=process.env.ROBLOX_CLIENT_ID,secret=process.env.ROBLOX_CLIENT_SECRET;
 if(!key||key.length<32)return fail(503,'Discord login is not configured');
 const user=session(req,key);
 const action=req.query.action;
 if(req.method==='GET'&&action==='status'){
  if(!user)return fail(401,'Please sign in with Discord');
  try{const {rows}=await db('pg_roblox_links','?discord_user_id=eq.'+user.user.id+'&select=roblox_id,username,display_name,linked_at&limit=1');
   return res.json({linked:!!rows[0],account:rows[0]?safeProfile(rows[0]):null});
  }catch(e){console.error('Roblox status:',e.message);return fail(503,'Roblox linking database unavailable');}
 }
 if(req.method==='POST'&&action==='unlink'){
  if(req.headers.origin!==ORIGIN||!user)return fail(403,'Forbidden');
  try{await db('pg_roblox_links','?discord_user_id=eq.'+user.user.id,'DELETE',undefined,'return=minimal');await queue(user.user.id);return res.json({unlinked:true});}
  catch(e){console.error('Roblox unlink:',e.message);return fail(503,'Unable to unlink Roblox account');}
 }
 if(req.method!=='GET')return fail(405,'Method not allowed');
 if(!user)return go('/api/auth?action=login&next=roblox');
 if(!client||!secret)return fail(503,'Roblox OAuth is not configured yet');
 if(action==='login'){
  const state=crypto.randomBytes(32).toString('base64url');
  const verifier=crypto.randomBytes(48).toString('base64url');
  const challenge=crypto.createHash('sha256').update(verifier).digest('base64url');
  const cookie=seal({state,verifier,discord:user.user.id,exp:Date.now()+600000},key);
  res.setHeader('Set-Cookie','__Host-pg_roblox_oauth='+cookie+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600');
  const url=new URL('https://apis.roblox.com/oauth/v1/authorize');
  url.search=new URLSearchParams({client_id:client,redirect_uri:REDIRECT,response_type:'code',scope:'openid profile',state,code_challenge:challenge,code_challenge_method:'S256'}).toString();
  return go(url.toString());
 }
 if(action==='callback'){
  res.setHeader('Set-Cookie','__Host-pg_roblox_oauth=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
  const state=unseal(cookies(req)['__Host-pg_roblox_oauth']||'',key);
  if(!state||state.discord!==user.user.id||!secureEqual(state.state,req.query.state)||typeof req.query.code!=='string'||req.query.code.length>2048)return go('/roblox.html?result=invalid');
  try{
   const r=await fetch('https://apis.roblox.com/oauth/v1/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:client,client_secret:secret,grant_type:'authorization_code',code:req.query.code,code_verifier:state.verifier,redirect_uri:REDIRECT}),signal:AbortSignal.timeout(10000)});
   if(!r.ok)throw Error('Roblox token exchange '+r.status);
   const tokens=await r.json();
   if(!tokens.access_token)throw Error('Missing OAuth access token');
   const p=await fetch('https://apis.roblox.com/oauth/v1/userinfo',{headers:{Authorization:'Bearer '+tokens.access_token},signal:AbortSignal.timeout(10000)});
   if(!p.ok)throw Error('Roblox userinfo '+p.status);
   const profile=await p.json();
   const robloxId=String(profile.sub||'');
   const username=profile.preferred_username,display=profile.name||profile.nickname||username;
   if(!/^[0-9]{1,20}$/.test(robloxId)||typeof username!=='string'||!username.trim()||username.length>50)throw Error('Invalid Roblox identity');
   const record={discord_user_id:user.user.id,roblox_id:robloxId,username:username.slice(0,50),display_name:String(display).slice(0,80),linked_at:new Date().toISOString()};
   const result=await db('pg_roblox_links','?on_conflict=discord_user_id','POST',record,'resolution=merge-duplicates,return=representation');
   if(result.conflict)return go('/roblox.html?result=in-use');
   try{await queue(user.user.id);}catch(e){console.error('Roblox sync queue:',e.message);return go('/roblox.html?result=linked-sync-pending');}
   return go('/roblox.html?result=linked');
  }catch(e){console.error('Roblox OAuth:',e.message);return go('/roblox.html?result=error');}
 }
 return fail(404,'Not found');
};