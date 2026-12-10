'use strict';
const crypto=require('node:crypto'),zlib=require('node:zlib');
const SN=/^\d{17,20}$/,GN=/^\d{1,20}$/,UUID=/^[a-f0-9-]{36}$/i;
const ORIGIN='https://www.primeguardsecuritynetwork.app';
function auth(req){
 try{
  const key=process.env.SESSION_SECRET;if(!key||key.length<32)return null;
  const c=(req.headers.cookie||'').split(';').map(v=>v.trim()).find(v=>v.startsWith('__Host-pg_session='))?.slice('__Host-pg_session='.length);
  if(!c)return null;const [v,s,...rest]=c.split('.');const expected=crypto.createHmac('sha256',key).update(v).digest('base64url');
  if(rest.length||!s||s.length!==expected.length||!crypto.timingSafeEqual(Buffer.from(s),Buffer.from(expected)))return null;
  const bytes=v.startsWith('z')?zlib.inflateRawSync(Buffer.from(v.slice(1),'base64url'),{maxOutputLength:20000}):Buffer.from(v,'base64url');
  const x=JSON.parse(bytes.toString());return x.exp>Date.now()&&SN.test(x.user?.id)&&Array.isArray(x.guilds)?x:null;
 }catch{return null;}
}
async function db(table,filter='',method='GET',data,prefer='return=representation'){
 const base=process.env.PG_SUPABASE_URL,key=process.env.PG_SUPABASE_KEY;
 if(!base?.startsWith('https://')||!key)throw Error('Database is not configured');
 const r=await fetch(base.replace(/\/$/,'')+'/rest/v1/'+table+filter,{method,headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json',Prefer:prefer},
 body:data===undefined?undefined:JSON.stringify(data),signal:AbortSignal.timeout(8500)});
 if(!r.ok)throw Error('Database '+r.status);
 return prefer==='return=minimal'?[]:r.json();
}
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 const fail=(status,error)=>res.status(status).json({error});
 if(req.method!=='POST'||req.headers.origin!==ORIGIN)return fail(403,'Forbidden');
 const user=auth(req);if(!user)return fail(401,'Sign in with Discord');
 const b=req.body||{},guild=b.guild;
 if(!SN.test(guild||'')||!user.guilds.includes(guild))return fail(403,'Manage Server access required. Sign out and sign in again if your permissions changed.');
 try{
  if(b.action==='get'){
   const cfg=await db('pg_roblox_guild_configs','?guild_id=eq.'+guild+'&select=*&limit=1');
   const binds=await db('pg_roblox_role_bindings','?guild_id=eq.'+guild+'&select=id,roblox_group_id,min_rank,max_rank,discord_role_id&order=created_at.asc&limit=100');
   return res.json({config:cfg[0]||null,bindings:binds});
  }
  if(b.action==='save'){
   const config=b.config||{};
   if(typeof config.enabled!=='boolean'||typeof config.sync_nickname!=='boolean')return fail(400,'Invalid verification options');
   if(!['{roblox_username}','{roblox_display}','{roblox_username} | {discord_username}'].includes(config.nickname_format))return fail(400,'Unsupported nickname format');
   if(config.verified_role_id!==null&&config.verified_role_id!==''&&!SN.test(config.verified_role_id||''))return fail(400,'Invalid verified role');
   const row={guild_id:guild,enabled:config.enabled,sync_nickname:config.sync_nickname,nickname_format:config.nickname_format,verified_role_id:config.verified_role_id||null,updated_at:new Date().toISOString()};
   const rows=await db('pg_roblox_guild_configs','?on_conflict=guild_id','POST',row,'resolution=merge-duplicates,return=representation');
   return res.json({config:rows[0]});
  }
  if(b.action==='bind'){
   if(!GN.test(b.groupId||'')||!SN.test(b.roleId||'')||!Number.isInteger(b.minRank)||!Number.isInteger(b.maxRank)||b.minRank<1||b.maxRank>255||b.minRank>b.maxRank)return fail(400,'Invalid group, rank range or role ID');
   // Require a configuration before adding role bindings.
   const cfg=await db('pg_roblox_guild_configs','?guild_id=eq.'+guild+'&select=guild_id&limit=1');
   if(!cfg.length)return fail(409,'Save the verification settings first');
   const rows=await db('pg_roblox_role_bindings','?select=id','POST',{guild_id:guild,roblox_group_id:b.groupId,min_rank:b.minRank,max_rank:b.maxRank,discord_role_id:b.roleId});
   return res.status(201).json({binding:rows[0]});
  }
  if(b.action==='unbind'){
   if(!UUID.test(b.id||''))return fail(400,'Invalid binding');
   const deleted=await db('pg_roblox_role_bindings','?id=eq.'+b.id+'&guild_id=eq.'+guild+'&select=id','DELETE');
   if(!deleted.length)return fail(404,'Binding not found');
   return res.json({deleted:true});
  }
  return fail(400,'Unknown action');
 }catch(e){console.error('Roblox configuration:',e.message);return fail(503,'Verification database unavailable or request failed');}
};