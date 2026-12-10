'use strict';
const crypto=require('node:crypto'),zlib=require('node:zlib');
function session(req){try{
 const key=process.env.SESSION_SECRET;
 const raw=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('__Host-pg_session='))?.slice(18);
 const [v,s]=raw.split('.'),mac=crypto.createHmac('sha256',key).update(v).digest('base64url');
 if(!s||s.length!==mac.length||!crypto.timingSafeEqual(Buffer.from(s),Buffer.from(mac)))return null;
 const b=v.startsWith('z')?zlib.inflateRawSync(Buffer.from(v.slice(1),'base64url'),{maxOutputLength:20000}):Buffer.from(v,'base64url');
 const d=JSON.parse(b.toString('utf8'));return d.exp>Date.now()&&Array.isArray(d.guilds)?d:null;
 }catch{return null;}}
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','no-store');
 const fail=(n,error)=>res.status(n).json({error});
 if(req.method!=='POST'||req.headers.origin!=='https://www.primeguardsecuritynetwork.app')return fail(403,'Forbidden');
 const user=session(req);if(!user)return fail(401,'Sign in with Discord.');
 const b=req.body||{},guild=b.guild;
 if(typeof guild!=='string'||!/^\d{17,20}$/.test(guild)||!user.guilds.includes(guild))return fail(403,'Only verified Manage Server members may view recordings. Sign in again to refresh permissions.');
 const base=process.env.PG_SUPABASE_URL?.replace(/\/$/,'')||'',key=process.env.PG_SUPABASE_KEY;
 if(!base.startsWith('https://')||!key)return fail(503,'Storage not configured');
 const headers={apikey:key,Authorization:'Bearer '+key};
 const read=async(table,filter)=>{const r=await fetch(base+'/rest/v1/'+table+'?'+filter,{headers,signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error('Database '+r.status);return r.json();};
 try{
 if(b.action==='list'){
  const rows=await read('pg_voice_recordings','guild_id=eq.'+guild+'&select=id,channel_id,started_by,started_at,ended_at,status,note&order=started_at.desc&limit=50');
  return res.json({recordings:rows});
 }
 if(b.action==='tracks'){
  if(typeof b.id!=='string'||!/^[a-f0-9-]{36}$/i.test(b.id))return fail(400,'Invalid recording');
  const [recording]=await read('pg_voice_recordings','guild_id=eq.'+guild+'&id=eq.'+b.id+'&select=id,status&limit=1');
  if(!recording||recording.status!=='complete')return fail(404,'Completed recording not found');
  const rows=await read('pg_voice_recording_tracks','guild_id=eq.'+guild+'&recording_id=eq.'+b.id+'&select=id,speaker_id,object_path,bytes&limit=50');
  const tracks=[];
  for(const row of rows){
    if(!row.object_path.startsWith(recording.id+'/'))continue;
    const response=await fetch(base+'/storage/v1/object/sign/pg-voice-recordings/'+row.object_path,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({expiresIn:120}),signal:AbortSignal.timeout(8000)});
    if(!response.ok)throw Error('Signed URL '+response.status);
    const signed=await response.json();
    if(typeof signed.signedURL!=='string'||!signed.signedURL.startsWith('/'))throw Error('Invalid storage link');
    tracks.push({id:row.id,speaker_id:row.speaker_id,bytes:row.bytes,url:base+'/storage/v1'+signed.signedURL});
  }
  return res.json({tracks,expiresIn:120});
 }
 return fail(400,'Unknown action');
 }catch(e){console.error('PrimeGuard recordings:',e.message);return fail(503,'Recording library unavailable.');}
};