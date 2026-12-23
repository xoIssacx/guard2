const crypto = require('node:crypto');
const zlib = require('node:zlib');
const origin = 'https://www.primeguardsecuritynetwork.app';
const redirect = origin + '/api/auth?action=callback';
const client = '1578160309338636358';
const cookie = (name,value,age) => `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
const read = (req,name) => (req.headers.cookie || '').split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1);
const sign = (v,key) => crypto.createHmac('sha256',key).update(v).digest('base64url');
const equal = (a,b) => typeof a==='string' && typeof b==='string' && Buffer.byteLength(a)===Buffer.byteLength(b) && crypto.timingSafeEqual(Buffer.from(a),Buffer.from(b));
function seal(data,key){const json=Buffer.from(JSON.stringify(data));const v=json.length>1400?'z'+zlib.deflateRawSync(json).toString('base64url'):json.toString('base64url');return v+'.'+sign(v,key);}
function unseal(raw,key){try{const [v,s,...rest]=raw.split('.');if(rest.length||!equal(s,sign(v,key)))return null;const bytes=v.startsWith('z')?zlib.inflateRawSync(Buffer.from(v.slice(1),'base64url'),{maxOutputLength:20000}):Buffer.from(v,'base64url');const d=JSON.parse(bytes.toString('utf8'));return d.exp>Date.now()?d:null;}catch{return null;}}
module.exports = async (req,res) => {
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 const action=req.query.action; const key=process.env.SESSION_SECRET; const secret=process.env.DISCORD_CLIENT_SECRET;
 const go=(path)=>{res.statusCode=303;res.setHeader('Location',path);res.end();};
 if(!key||key.length<32||!secret){return res.status(503).json({error:'Discord sign-in is not configured.'});}
 if(action==='logout') {if(req.method!=='POST'||req.headers.origin!==origin)return res.status(403).end();res.setHeader('Set-Cookie',cookie('__Host-pg_session','',0));return go('/');}
 if(req.method!=='GET')return res.status(405).end();
 if(action==='me'){const session=unseal(read(req,'__Host-pg_session')||'',key);return res.json({user:session?.user||null,manageableGuildCount:Array.isArray(session?.guilds)?session.guilds.length:0});}
 if(action==='login'){
  const state=crypto.randomBytes(32).toString('base64url');res.setHeader('Set-Cookie',cookie('__Host-pg_state',seal({state,next:({shop:'/shop.html',vacancies:'/vacancies.html',recruitment:'/recruitment.html',roblox:'/roblox.html',webhooks:'/webhooks.html'})[req.query.next]||'/dashboard.html',exp:Date.now()+600000},key),600));
  return go('https://discord.com/oauth2/authorize?'+new URLSearchParams({client_id:client,redirect_uri:redirect,response_type:'code',scope:'identify guilds',state}));
 }
 if(action==='callback'){
  res.setHeader('Set-Cookie',cookie('__Host-pg_state','',0));
  const state=unseal(read(req,'__Host-pg_state')||'',key);
  if(!state||!equal(req.query.state,state.state)||typeof req.query.code!=='string')return go('/?auth=failed');
  try{
   const tokenRes=await fetch('https://discord.com/api/v10/oauth2/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:client,client_secret:secret,grant_type:'authorization_code',code:req.query.code,redirect_uri:redirect}),signal:AbortSignal.timeout(10000)});
   if(!tokenRes.ok)throw Error('token');const token=await tokenRes.json();
   const profile=await fetch('https://discord.com/api/v10/users/@me',{headers:{Authorization:'Bearer '+token.access_token},signal:AbortSignal.timeout(10000)});
   if(!profile.ok)throw Error('profile');const u=await profile.json();if(!/^\d{17,20}$/.test(u.id)||typeof u.username!=='string')throw Error('identity');
   const gr=await fetch('https://discord.com/api/v10/users/@me/guilds?limit=200',{headers:{Authorization:'Bearer '+token.access_token},signal:AbortSignal.timeout(10000)});if(!gr.ok)throw Error('guilds');const list=await gr.json();if(!Array.isArray(list))throw Error('guilds');const guilds=list.filter(g=>g&&typeof g.id==='string'&&/^\d{17,20}$/.test(g.id)&&(g.owner||(BigInt(g.permissions||'0')&40n)!==0n)).map(g=>g.id);
   const user={id:u.id,name:u.global_name||u.username,username:u.username,avatar:typeof u.avatar==='string'&&/^(a_)?[a-f0-9]+$/.test(u.avatar)?`https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=64`:null};
   res.setHeader('Set-Cookie',[cookie('__Host-pg_state','',0),cookie('__Host-pg_session',seal({user,guilds,exp:Date.now()+28800000},key),28800)]);return go(['/shop.html','/vacancies.html','/recruitment.html','/roblox.html','/webhooks.html'].includes(state.next)?state.next:'/dashboard.html');
  }catch{return go('/?auth=failed');}
 }
 return res.status(404).end();
};

