'use strict';
const crypto=require('node:crypto');
const {ORIGIN,GUILD,UUID,session,rest,encrypt,decrypt,digest,webhookUrl,validateGuildWebhook}=require('./_webhook-common');
const fail=(res,s,m)=>res.status(s).json({error:m});
function publicRow(row){return {id:row.id,label:row.label,enabled:row.enabled,created_at:row.created_at,last_used_at:row.last_used_at,last_status:row.last_status,sent_count:row.sent_count,url:ORIGIN+'/hooks/'+row.id+'/'+decrypt(row.public_token_ciphertext)};}
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','no-store, private');res.setHeader('X-Content-Type-Options','nosniff');
 if(req.method!=='POST')return fail(res,405,'Method not allowed');
 if(req.headers.origin!==ORIGIN)return fail(res,403,'Invalid request origin');
 const s=session(req);if(!s)return fail(res,401,'Sign in with Discord');
 const b=req.body||{},guild=b.guild;
 if(typeof guild!=='string'||!GUILD.test(guild)||!s.guilds.includes(guild))return fail(res,403,'Manage Server access is required for this Discord server');
 try{
  if(b.action==='list'){
   const rows=await rest('pg_webhook_proxies?guild_id=eq.'+guild+'&select=id,label,enabled,created_at,last_used_at,last_status,sent_count,public_token_ciphertext&order=created_at.desc&limit=50');
   return res.json({proxies:rows.map(publicRow),server:guild});
  }
  if(b.action==='create'){
   if(typeof b.label!=='string'||b.label.trim().length<1||b.label.trim().length>60)return fail(res,400,'Enter a name (1–60 characters)');
   const url=webhookUrl(b.webhookUrl);
   if(!url)return fail(res,400,'Enter a standard https://discord.com/api/webhooks/... URL');
   const rows=await rest('pg_webhook_proxies?guild_id=eq.'+guild+'&select=id&limit=21');
   if(rows.length>=20)return fail(res,409,'Maximum 20 proxies per server');
   if(!await validateGuildWebhook(url,guild))return fail(res,400,'Discord webhook is invalid or does not belong to the selected server');
   const token=crypto.randomBytes(32).toString('base64url');
   const inserted=await rest('pg_webhook_proxies?select=id,label,enabled,created_at,last_used_at,last_status,sent_count,public_token_ciphertext',{method:'POST',body:{guild_id:guild,created_by:s.user.id,label:b.label.trim(),discord_webhook_ciphertext:encrypt(url),token_sha256:digest(token),public_token_ciphertext:encrypt(token)}});
   return res.status(201).json({proxy:publicRow(inserted[0])});
  }
  if(!UUID.test(b.id||''))return fail(res,400,'Invalid proxy ID');
  const filters='?id=eq.'+b.id+'&guild_id=eq.'+guild;
  const rows=await rest('pg_webhook_proxies'+filters+'&select=id,label,enabled,created_at,last_used_at,last_status,sent_count,public_token_ciphertext');
  const row=rows[0];if(!row)return fail(res,404,'Proxy not found in your server');
  if(b.action==='toggle'){
   if(typeof b.enabled!=='boolean')return fail(res,400,'Invalid enabled status');
   const updated=await rest('pg_webhook_proxies'+filters+'&select=id,label,enabled,created_at,last_used_at,last_status,sent_count,public_token_ciphertext',{method:'PATCH',body:{enabled:b.enabled,updated_at:new Date().toISOString()}});
   return res.json({proxy:publicRow(updated[0])});
  }
  if(b.action==='rotate'){
   const token=crypto.randomBytes(32).toString('base64url');
   const updated=await rest('pg_webhook_proxies'+filters+'&select=id,label,enabled,created_at,last_used_at,last_status,sent_count,public_token_ciphertext',{method:'PATCH',body:{token_sha256:digest(token),public_token_ciphertext:encrypt(token),updated_at:new Date().toISOString()}});
   return res.json({proxy:publicRow(updated[0])});
  }
  if(b.action==='delete'){
   await rest('pg_webhook_proxies'+filters,{method:'DELETE',prefer:'return=minimal'});
   return res.json({deleted:true});
  }
  return fail(res,400,'Unknown action');
 }catch(e){console.error('Webhook proxy management:',e.message);return fail(res,503,'Webhook proxy database or service unavailable');}
};