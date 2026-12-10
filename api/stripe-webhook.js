'use strict';
const crypto=require('node:crypto');
const seenStatus=new Set(['active','trialing','past_due','unpaid','incomplete','incomplete_expired','paused','canceled']);
const GUILD=/^\d{17,20}$/;
const SIG_TOLERANCE=300;
async function bodyBytes(req){
 const chunks=[];let length=0;
 for await(const c of req){const b=Buffer.isBuffer(c)?c:Buffer.from(c);length+=b.length;if(length>1024*1024)throw Error('Webhook too large');chunks.push(b);}
 return Buffer.concat(chunks);
}
function verified(payload,header,secret){
 if(!header||!secret)return false;
 const bits=header.split(',').map(x=>x.trim());
 const time=bits.find(x=>x.startsWith('t='))?.slice(2);
 const signatures=bits.filter(x=>x.startsWith('v1=')).map(x=>x.slice(3));
 if(!/^\d+$/.test(time||'')||Math.abs(Math.floor(Date.now()/1000)-Number(time))>SIG_TOLERANCE)return false;
 const expected=crypto.createHmac('sha256',secret).update(time+'.').update(payload).digest();
 return signatures.some(hex=>{
  if(!/^[a-f0-9]{64}$/i.test(hex))return false;
  return crypto.timingSafeEqual(Buffer.from(hex,'hex'),expected);
 });
}
async function stripeGet(path){
 const r=await fetch('https://api.stripe.com/v1/'+path,{headers:{Authorization:'Bearer '+process.env.STRIPE_SECRET_KEY},signal:AbortSignal.timeout(12000)});
 if(!r.ok)throw Error('Stripe subscription lookup failed');
 return r.json();
}
async function save(guild,sub){
 const base=process.env.PG_SUPABASE_URL,key=process.env.PG_SUPABASE_KEY;
 if(!base||!key)throw Error('Supabase not configured');
 const current=Number(sub.items?.data?.[0]?.current_period_end||sub.current_period_end||0);
 const data={
   guild_id:guild,stripe_subscription_id:sub.id,
   stripe_customer_id:typeof sub.customer==='string'?sub.customer:sub.customer?.id,
   discord_user_id:sub.metadata?.discord_user_id||'',
   status:sub.status,
   current_period_end:current>0?new Date(current*1000).toISOString():null,
   updated_at:new Date().toISOString()
 };
 const r=await fetch(base.replace(/\/$/,'')+'/rest/v1/pg_stripe_subscriptions?on_conflict=guild_id',{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json',Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(data),signal:AbortSignal.timeout(9000)});
 if(!r.ok)throw Error('Subscription database update failed: '+r.status);
}
const handler=async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 if(req.method!=='POST')return res.status(405).end();
 if(!process.env.STRIPE_WEBHOOK_SECRET||!process.env.STRIPE_SECRET_KEY||!process.env.STRIPE_PRICE_ID)return res.status(503).end();
 let raw;
 try{raw=await bodyBytes(req);}catch{return res.status(400).end();}
 if(!verified(raw,req.headers['stripe-signature'],process.env.STRIPE_WEBHOOK_SECRET))return res.status(400).json({error:'Invalid Stripe signature'});
 let evt;try{evt=JSON.parse(raw.toString('utf8'));}catch{return res.status(400).end();}
 if(!['checkout.session.completed','customer.subscription.created','customer.subscription.updated','customer.subscription.deleted','checkout.session.async_payment_succeeded'].includes(evt.type))return res.status(200).json({received:true});
 try{
  const obj=evt.data?.object;
  let sub;
  if(evt.type.startsWith('checkout.session')){
    if(obj?.mode!=='subscription'||!obj.subscription)return res.status(200).json({received:true});
    const id=typeof obj.subscription==='string'?obj.subscription:obj.subscription.id;
    sub=await stripeGet('subscriptions/'+encodeURIComponent(id));
  }else{
    if(!obj?.id?.startsWith('sub_'))throw Error('Invalid subscription');
    sub=await stripeGet('subscriptions/'+encodeURIComponent(obj.id));
  }
  const guild=sub.metadata?.guild_id;
  const payer=sub.metadata?.discord_user_id;
  if(!GUILD.test(guild||'')||!GUILD.test(payer||''))throw Error('Missing subscription association');
  if(!seenStatus.has(sub.status))throw Error('Unknown subscription status');
  if(sub.items?.data?.[0]?.price?.id!==process.env.STRIPE_PRICE_ID)throw Error('Unexpected Stripe price');
  await save(guild,sub);
  return res.status(200).json({received:true});
 }catch(e){console.error('PrimeGuard webhook:',e.message);return res.status(500).json({error:'Unable to process billing event'});}
};
handler.config={api:{bodyParser:false}};
module.exports=handler;
