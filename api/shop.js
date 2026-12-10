'use strict';
const crypto=require('node:crypto');
const zlib=require('node:zlib');
const ORIGIN='https://www.primeguardsecuritynetwork.app';
const GUILD=/^\d{17,20}$/;
const eq=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&crypto.timingSafeEqual(Buffer.from(a),Buffer.from(b));
function session(req){
 try{
 const key=process.env.SESSION_SECRET;if(!key||key.length<32)return null;
 const raw=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('__Host-pg_session='))?.slice(18);
 if(!raw)return null;
 const [v,s,...extra]=raw.split('.');if(extra.length||!v||!eq(s,crypto.createHmac('sha256',key).update(v).digest('base64url')))return null;
 const data=v.startsWith('z')?zlib.inflateRawSync(Buffer.from(v.slice(1),'base64url'),{maxOutputLength:20000}):Buffer.from(v,'base64url');
 const obj=JSON.parse(data.toString('utf8'));
 return obj.exp>Date.now()&&GUILD.test(obj.user?.id)&&Array.isArray(obj.guilds)?obj:null;
 }catch{return null;}
}
async function stripe(path,params){
 const key=process.env.STRIPE_SECRET_KEY;
 const r=await fetch('https://api.stripe.com/v1/'+path,{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(params),signal:AbortSignal.timeout(12000)});
 const json=await r.json().catch(()=>({}));if(!r.ok)throw Error(json.error?.message||'Stripe request failed');
 return json;
}
async function getSubscription(guild){
 const base=process.env.PG_SUPABASE_URL,key=process.env.PG_SUPABASE_KEY;
 if(!base||!key)throw Error('Subscription database is not configured');
 const url=base.replace(/\/$/,'')+'/rest/v1/pg_stripe_subscriptions?guild_id=eq.'+guild+'&select=guild_id,stripe_customer_id,stripe_subscription_id,status,discord_user_id,current_period_end&limit=1';
 const r=await fetch(url,{headers:{apikey:key,Authorization:'Bearer '+key},signal:AbortSignal.timeout(8000)});
 if(!r.ok)throw Error('Subscription database is not ready');
 const rows=await r.json();return rows[0]||null;
}
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 const fail=(code,message)=>res.status(code).json({error:message});
 if(req.method!=='POST'||req.headers.origin!==ORIGIN)return fail(403,'Forbidden');
 const user=session(req);if(!user)return fail(401,'Sign in with Discord to continue');
 const action=req.body?.action,guild=req.body?.guild;
 if(!GUILD.test(guild||''))return fail(400,'Enter a valid Discord server ID');
 if(!user.guilds.includes(guild))return fail(403,'This server is not in your Discord Manage Server list. Sign in again or choose another server.');
 if(!['checkout','portal','status'].includes(action))return fail(400,'Invalid shop action');
 if(action==='status'){
  try{const sub=await getSubscription(guild);return res.json({ready:!!(process.env.STRIPE_SECRET_KEY&&process.env.STRIPE_PRICE_ID&&process.env.STRIPE_WEBHOOK_SECRET&&process.env.PG_STRIPE_FULFILLMENT_READY==='1'),subscription:sub?{status:sub.status,active:['active','trialing'].includes(sub.status),periodEnd:sub.current_period_end}:null});}
  catch{return fail(503,'Subscription lookup is not available');}
 }
 if(!process.env.STRIPE_SECRET_KEY||!process.env.STRIPE_PRICE_ID||!process.env.STRIPE_WEBHOOK_SECRET||process.env.PG_STRIPE_FULFILLMENT_READY!=='1')return fail(503,'Stripe checkout is not yet activated. Please contact PrimeGuard support.');
 try{
  const current=await getSubscription(guild);
  if(action==='portal'){
   if(!current?.stripe_customer_id||current.discord_user_id!==user.user.id)return fail(403,'Billing management is available to the original subscriber only');
   const r=await stripe('billing_portal/sessions',{customer:current.stripe_customer_id,return_url:ORIGIN+'/shop.html'});
   if(!/^https:\/\/billing\.stripe\.com\//.test(r.url||''))throw Error('Invalid Stripe portal URL');
   return res.json({url:r.url});
  }
  if(current&&['active','trialing','past_due','unpaid','incomplete'].includes(current.status))return fail(409,'This server already has a Stripe subscription. The subscriber can manage billing instead.');
  const priceRes=await fetch('https://api.stripe.com/v1/prices/'+encodeURIComponent(process.env.STRIPE_PRICE_ID),{headers:{Authorization:'Bearer '+process.env.STRIPE_SECRET_KEY},signal:AbortSignal.timeout(8000)});
  if(!priceRes.ok)throw Error('Stripe price could not be verified');
  const price=await priceRes.json();
  if(!price.active||price.currency!=='usd'||price.unit_amount!==499||price.type!=='recurring'||price.recurring?.interval!=='month'||price.recurring?.interval_count!==1)throw Error('Configured Stripe price is not the USD 4.99 monthly plan');
  const params={mode:'subscription','line_items[0][price]':process.env.STRIPE_PRICE_ID,'line_items[0][quantity]':'1',
   success_url:ORIGIN+'/shop.html?checkout=success',
   cancel_url:ORIGIN+'/shop.html?checkout=cancelled',
   client_reference_id:guild,
   'metadata[guild_id]':guild,'metadata[discord_user_id]':user.user.id,
   'subscription_data[metadata][guild_id]':guild,'subscription_data[metadata][discord_user_id]':user.user.id,
   'subscription_data[metadata][product]':'primeguard_plus',
   'allow_promotion_codes':'false'};
  const r=await stripe('checkout/sessions',params);
  if(!/^https:\/\/checkout\.stripe\.com\//.test(r.url||''))throw Error('Invalid Stripe Checkout URL');
  return res.json({url:r.url});
 }catch(e){console.error('PrimeGuard shop:',e.message);return fail(503,'Unable to start Stripe billing. Please try again later.');}
};