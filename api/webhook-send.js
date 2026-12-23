'use strict';
const {UUID,rest,decrypt,digest}=require('./_webhook-common');
const MAX=16000;
const fail=(res,status,error)=>res.status(status).json({error});
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Referrer-Policy','no-referrer');
 if(req.method!=='POST')return fail(res,405,'Only POST is supported');
 const id=req.query?.id,token=req.query?.token;
 if(typeof id!=='string'||!UUID.test(id)||typeof token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(token))return fail(res,404,'Unknown proxy URL');
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))return fail(res,415,'Send JSON with Content-Type: application/json');
 const len=Number(req.headers['content-length']||0);
 if(!Number.isFinite(len)||len>MAX)return fail(res,413,'Payload exceeds 16 KB');
 let body=req.body;
 if(typeof body==='string'){try{body=JSON.parse(body);}catch{return fail(res,400,'Invalid JSON');}}
 if(!body||typeof body!=='object'||Array.isArray(body))return fail(res,400,'Expected JSON object');
 if(Buffer.byteLength(JSON.stringify(body),'utf8')>MAX)return fail(res,413,'Payload exceeds 16 KB');
 if(body.content!==undefined&&(typeof body.content!=='string'||body.content.length>2000))return fail(res,400,'Content must be text of at most 2000 characters');
 if(body.embeds!==undefined&&(!Array.isArray(body.embeds)||body.embeds.length>10||body.embeds.some(e=>!e||typeof e!=='object'||Array.isArray(e))))return fail(res,400,'Invalid embeds');
 if(!body.content&&!body.embeds?.length)return fail(res,400,'Include content or embeds');
 const payload={allowed_mentions:{parse:[]}};
 if(body.content)payload.content=body.content;
 if(body.embeds)payload.embeds=body.embeds;
 if(typeof body.username==='string'&&body.username.length<=80)payload.username=body.username;
 if(typeof body.avatar_url==='string'&&/^https:\/\//i.test(body.avatar_url)&&body.avatar_url.length<=400)payload.avatar_url=body.avatar_url;
 try{
  const rows=await rest('rpc/pg_webhook_proxy_claim',{method:'POST',body:{p_id:id,p_token_sha256:digest(token)}});
  const claim=rows?.[0];
  if(!claim||claim.outcome==='invalid')return fail(res,404,'Unknown or disabled proxy');
  if(claim.outcome==='rate_limited'){res.setHeader('Retry-After','2');return fail(res,429,'Proxy rate limit exceeded; retry later');}
  if(claim.outcome!=='allowed'||!claim.encrypted_target)throw Error('Invalid proxy claim');
  const target=decrypt(claim.encrypted_target);
  const r=await fetch(target+'?wait=true',{method:'POST',headers:{'Content-Type':'application/json','User-Agent':'PrimeGuard-Webhook-Proxy/1.0'},body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(10000)});
  const status=r.status;
  try{await rest('pg_webhook_proxies?id=eq.'+id,{method:'PATCH',body:{last_used_at:new Date().toISOString(),last_status:status},prefer:'return=minimal'});}catch(e){console.error('Webhook proxy usage update:',e.message);}
  if(status===429){res.setHeader('Retry-After',String(Math.max(1,Math.min(60,Number(r.headers.get('retry-after'))||2))));return fail(res,429,'Discord webhook is rate limited');}
  if(status===404)return fail(res,502,'Discord webhook no longer exists; replace or delete this proxy');
  if(!r.ok)return fail(res,502,'Discord rejected the webhook payload ('+status+')');
  return res.status(200).json({ok:true,delivered:true});
 }catch(e){console.error('Webhook forwarding failed:',e.message);return fail(res,503,'Proxy forwarding temporarily unavailable');}
};