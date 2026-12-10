'use strict';
const handler=require('./roblox');
module.exports=(req,res)=>{
  if(req.method!=='GET')return res.status(405).end();
  req.query={...req.query,action:'callback'};
  return handler(req,res);
};
