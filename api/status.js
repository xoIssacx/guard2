'use strict';
const ORIGIN = 'https://www.primeguardsecuritynetwork.app';
const TIMEOUT = 4500;
async function probe(url,options = {}) {
  const start=Date.now();
  try {
    const r=await fetch(url,{...options,redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(TIMEOUT)});
    return {ok:r.ok,code:r.status,ms:Date.now()-start};
  } catch {return {ok:false,code:null,ms:Date.now()-start};}
}
function item(id,label,probeResult,detail) {
  const ok=probeResult?.ok===true;
  return {id,name:label,status:ok?'operational':'disrupted',detail:ok?detail.ok:detail.bad,responseMs:probeResult?.ms??null};
}
module.exports=async function handler(req,res){
  res.setHeader('Content-Type','application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Cache-Control','public, max-age=0, s-maxage=30, stale-while-revalidate=30');
  if(req.method!=='GET')return res.status(405).json({error:'Method not allowed'});
  const base=process.env.PG_SUPABASE_URL;
  const key=process.env.PG_SUPABASE_KEY;
  const configured=!!(base&&key&&/^https:\/\//.test(base));
  const work=[
    probe(ORIGIN+'/',{headers:{Accept:'text/html'}}),
    probe(ORIGIN+'/api/auth?action=me',{headers:{Accept:'application/json'}}),
    configured?probe(base.replace(/\/$/,'')+'/rest/v1/pg_dashboard_jobs?select=id&limit=1',{headers:{apikey:key,Authorization:'Bearer '+key,Accept:'application/json'}}):Promise.resolve(null),
    probe('https://discord.com/api/v10/gateway',{headers:{Accept:'application/json'}})
  ];
  const [website,auth,queue,discord]=await Promise.all(work);
  const services=[
    item('website','Website',website,{ok:'Homepage responding',bad:'Homepage check failed'}),
    item('auth','Discord sign-in',auth,{ok:'Authentication endpoint responding',bad:'Authentication endpoint unavailable'}),
    configured?item('dashboard','Dashboard database',queue,{ok:'Dashboard job queue responding',bad:'Dashboard job queue check failed'}):{id:'dashboard',name:'Dashboard database',status:'unknown',detail:'Monitoring is not configured',responseMs:null},
    item('discord','Discord API',discord,{ok:'Discord gateway API responding',bad:'Discord gateway API check failed'}),
    {id:'bot',name:'PrimeGuard bot',status:'unknown',detail:'Live bot heartbeat not configured; online state cannot be verified',responseMs:null}
  ];
  const observable=services.filter(s=>s.status!=='unknown');
  const good=observable.filter(s=>s.status==='operational').length;
  const state=observable.length===0?'unknown':good===observable.length?'operational':good===0?'major_outage':'partial_outage';
  return res.status(200).json({status:state,checkedAt:new Date().toISOString(),refreshSeconds:60,summary:{healthy:good,checked:observable.length,unmonitored:services.length-observable.length},services,notice:'Checks measure endpoint availability, not complete feature functionality. Bot presence cannot be inferred from the database alone.',historicalUptimeAvailable:false});
};