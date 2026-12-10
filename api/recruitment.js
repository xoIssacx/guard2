'use strict';
const crypto=require('node:crypto');
const zlib=require('node:zlib');

const ORIGIN='https://www.primeguardsecuritynetwork.app';
const IDS=/^[0-9]{17,20}$/;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROLES=[
  'Director of Internal Affairs',
  'Deputy Director of Human Resources',
  'Deputy Director of Investigations',
  'Junior Human Resources Officer',
  'Director of Security',
  'Junior Security Agent',
  'Junior Investigations Officer'
];
function constantEqual(a,b){
 return typeof a==='string'&&typeof b==='string'&&
  Buffer.byteLength(a)===Buffer.byteLength(b)&&
  crypto.timingSafeEqual(Buffer.from(a),Buffer.from(b));
}
function getSession(req){
 try{
  const secret=process.env.SESSION_SECRET;
  if(!secret||secret.length<32)return null;
  const raw=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('__Host-pg_session='))?.slice('__Host-pg_session='.length);
  if(!raw)return null;
  const [payload,mac,...extra]=raw.split('.');
  if(extra.length||!payload||!constantEqual(mac,crypto.createHmac('sha256',secret).update(payload).digest('base64url')))return null;
  const bytes=payload.startsWith('z')?zlib.inflateRawSync(Buffer.from(payload.slice(1),'base64url'),{maxOutputLength:20000}):Buffer.from(payload,'base64url');
  const data=JSON.parse(bytes.toString('utf8'));
  return data.exp>Date.now()&&IDS.test(data.user?.id)&&typeof data.user?.name==='string'?data:null;
 }catch{return null;}
}
function config(){
 const url=process.env.PG_SUPABASE_URL,key=process.env.PG_SUPABASE_KEY;
 if(!url||!/^https:\/\//.test(url)||!key)throw Error('Recruitment database is not configured');
 return {url:url.replace(/\/$/,'')+'/rest/v1/pg_recruitment_applications',positionsUrl:url.replace(/\/$/,'')+'/rest/v1/pg_recruitment_positions',key};
}
async function query(path='',method='GET',body){
 const {url,key}=config();
 const headers={apikey:key,Authorization:'Bearer '+key,Accept:'application/json','Content-Type':'application/json',Prefer:'return=representation'};
 const response=await fetch(url+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(9000)});
 if(response.status===409)return {conflict:true};
 if(!response.ok)throw Error('Database request failed: '+response.status);
 return {rows:await response.json()};
}

async function positionsQuery(path='',method='GET',body){
 const {positionsUrl,key}=config();
 const r=await fetch(positionsUrl+path,{method,
   headers:{apikey:key,Authorization:'Bearer '+key,Accept:'application/json','Content-Type':'application/json',Prefer:'return=representation'},
   body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(9000)});
 if(r.status===409)return {conflict:true};
 if(!r.ok)throw Error('Vacancies database request failed: '+r.status);
 return {rows:await r.json()};
}
const UUID_CHECK=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WORK_MODES=['Remote','Hybrid','On-site'];
const EMPLOYMENT_TYPES=['Volunteer','Full-time','Part-time','Contract','Internship'];
function validatePosition(data){
 const p={
  title:clean(data.title,3,100),department:clean(data.department,2,80),
  work_mode:data.work_mode,employment_type:data.employment_type,
  location:clean(data.location||'',0,120),summary:clean(data.summary,10,350),
  description:clean(data.description||'',0,5000),
  requirements:clean(data.requirements||'',0,3000)
 };
 if(Object.values(p).some(x=>x===null)||!WORK_MODES.includes(p.work_mode)||!EMPLOYMENT_TYPES.includes(p.employment_type))return null;
 if(typeof data.is_open!=='boolean')return null;
 p.is_open=data.is_open;
 return p;
}
const clean=(value,min,max)=>typeof value==='string'&&value.trim().length>=min&&value.trim().length<=max&&value.length<=max+100?value.trim():null;
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','no-store');
 res.setHeader('X-Content-Type-Options','nosniff');
 const fail=(status,error)=>res.status(status).json({error});
 if(req.method==='GET'&&req.query.action==='positions'){
  try{
   const r=await positionsQuery('?is_open=eq.true&select=id,title,department,work_mode,employment_type,location,summary,description,requirements&order=created_at.asc&limit=100');
   return res.json({positions:r.rows});
  }catch(e){console.error('PrimeGuard positions:',e.message);return fail(503,'Vacancies temporarily unavailable.');}
 }
 if(req.method!=='POST'||req.headers.origin!==ORIGIN)return fail(403,'Forbidden');
 if(!req.headers['content-type']?.startsWith('application/json'))return fail(415,'JSON request required');
 if(Number(req.headers['content-length'])>16000)return fail(413,'Application is too large');
 const session=getSession(req);
 if(!session)return fail(401,'Sign in with Discord to continue.');
 const actor=session.user.id;
 const adminId=process.env.PG_RECRUITMENT_ADMIN_ID;
 const admin=!!(IDS.test(adminId||'')&&constantEqual(actor,adminId));
 const data=req.body&&typeof req.body==='object'&&!Array.isArray(req.body)?req.body:{};
 const action=data.action;
 if(action==='access')return res.json({admin,configured:IDS.test(adminId||''),user:{id:actor,name:session.user.name}});
 try{
  if(action==='mine'){
   const result=await query('?discord_user_id=eq.'+actor+'&select=id,role,status,created_at,reviewed_at&order=created_at.desc&limit=30');
   return res.json({applications:result.rows});
  }
  if(action==='submit'){
   const positionId=typeof data.positionId==='string'?data.positionId:'';
   if(!UUID_CHECK.test(positionId))return fail(400,'Select an open vacancy from the list.');
   const available=await positionsQuery('?id=eq.'+positionId+'&is_open=eq.true&select=id,title&limit=1');
   const position=available.rows[0];
   if(!position)return fail(409,'This vacancy is closed or no longer available. Refresh the page.');
   const experience=clean(data.experience,20,1800);
   const motivation=clean(data.motivation,30,1800);
   const availability=clean(data.availability,5,400);
   const extra=clean(data.extra||'',0,800);
   if(experience===null||motivation===null||availability===null||extra===null)return fail(400,'Complete the experience, motivation and availability fields within their length limits.');
   const record={discord_user_id:actor,discord_name:String(session.user.name).slice(0,120),
    role:position.title,position_id:position.id,experience,motivation,availability,extra,status:'pending'};
   const result=await query('?select=id,role,status,created_at','POST',record);
   if(result.conflict)return fail(409,'You have already applied for this vacancy.');
   return res.status(201).json({application:result.rows[0]});
  }
  if(!admin)return fail(403,'Only the recruitment administrator can access these applications.');
  if(action==='positionList'){
   const r=await positionsQuery('?select=id,title,department,work_mode,employment_type,location,summary,description,requirements,is_open,created_at,updated_at&order=created_at.desc&limit=200');
   return res.json({positions:r.rows});
  }
  if(action==='positionCreate'){
   const p=validatePosition(data.position||{});
   if(!p)return fail(400,'Check the job title, department, category and information fields.');
   const r=await positionsQuery('?select=id,title,is_open','POST',p);
   return res.status(201).json({position:r.rows[0]});
  }
  if(action==='positionUpdate'){
   if(!UUID_CHECK.test(data.id||''))return fail(400,'Invalid vacancy ID.');
   const p=validatePosition(data.position||{});
   if(!p)return fail(400,'Check the job title, department, category and information fields.');
   const r=await positionsQuery('?id=eq.'+data.id+'&select=id,title,is_open','PATCH',{...p,updated_at:new Date().toISOString()});
   if(!r.rows.length)return fail(404,'Vacancy not found.');
   return res.json({position:r.rows[0]});
  }
  if(action==='positionToggle'){
   if(!UUID_CHECK.test(data.id||'')||typeof data.is_open!=='boolean')return fail(400,'Invalid vacancy status.');
   const r=await positionsQuery('?id=eq.'+data.id+'&select=id,title,is_open','PATCH',
    {is_open:data.is_open,updated_at:new Date().toISOString()});
   if(!r.rows.length)return fail(404,'Vacancy not found.');
   return res.json({position:r.rows[0]});
  }
  if(action==='positionDelete'){
   if(!UUID_CHECK.test(data.id||''))return fail(400,'Invalid vacancy ID.');
   const r=await positionsQuery('?id=eq.'+data.id+'&select=id,title','DELETE');
   if(!r.rows.length)return fail(404,'Vacancy not found.');
   return res.json({deleted:true});
  }
  if(action==='list'){
   const page=Number.isInteger(data.page)&&data.page>=0&&data.page<=100?data.page:0;
   const result=await query('?select=id,discord_user_id,discord_name,role,experience,motivation,availability,extra,status,created_at,reviewed_at,review_note&order=created_at.desc&limit=100&offset='+(page*100));
   return res.json({applications:result.rows,page,hasMore:result.rows.length===100});
  }
  if(action==='review'){
   const id=data.id,decision=data.decision;
   if(!UUID.test(id||'')||!['approved','denied'].includes(decision))return fail(400,'Invalid review decision.');
   const note=clean(data.note||'',0,500);
   if(note===null)return fail(400,'Review notes must be 500 characters or fewer.');
   const result=await query('?id=eq.'+id+'&status=eq.pending&select=id,role,status,reviewed_at','PATCH',
    {status:decision,review_note:note,reviewed_at:new Date().toISOString(),reviewer_id:actor});
   if(!result.rows.length)return fail(409,'Application was already reviewed or could not be found.');
   return res.json({application:result.rows[0]});
  }
  return fail(400,'Unknown action');
 }catch(e){
  console.error('PrimeGuard recruitment:',e.message);
  return fail(503,'Recruitment service unavailable. Check database setup or try again later.');
 }
};