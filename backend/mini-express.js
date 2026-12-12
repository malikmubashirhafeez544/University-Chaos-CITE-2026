'use strict';
// Tiny Express-compatible fallback for offline judging environments. When Express is installed,
// server.js loads the real Express package instead. This fallback implements only the APIs used here.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

function miniExpress() {
  const middlewares=[]; const routes=[];
  const app=(req,res)=>{
    const parsed=new URL(req.url,'http://localhost');
    req.path=decodeURIComponent(parsed.pathname); req.query=Object.fromEntries(parsed.searchParams.entries());
    req.params={}; req.body={};
    res.status=function(code){res.statusCode=code;return res;};
    res.json=function(data){if(res.writableEnded)return;res.setHeader('Content-Type','application/json; charset=utf-8');res.end(JSON.stringify(data));return res;};
    res.send=function(data){if(res.writableEnded)return; if(Buffer.isBuffer(data)){res.end(data);}else{res.end(String(data));}return res;};
    res.set=function(name,value){res.setHeader(name,value);return res;};
    const readBody=async()=>{
      if(!['POST','PUT','PATCH','DELETE'].includes(req.method))return;
      const chunks=[];let bytes=0;
      for await(const chunk of req){bytes+=chunk.length;if(bytes>1024*1024)throw new Error('Request body too large');chunks.push(chunk);}
      const raw=Buffer.concat(chunks).toString('utf8');
      if(!raw)return;
      const ct=req.headers['content-type']||'';
      if(ct.includes('application/json')) req.body=JSON.parse(raw);
      else if(ct.includes('application/x-www-form-urlencoded')) req.body=Object.fromEntries(new URLSearchParams(raw));
    };
    const run=async()=>{
      try{await readBody();}catch(e){res.status(400).json({error:'Invalid request body.'});return;}
      let index=0;
      const nextMiddleware=()=>{
        if(res.writableEnded)return;
        if(index<middlewares.length){const fn=middlewares[index++];try{fn(req,res,nextMiddleware);}catch(e){console.error('Mini middleware error:',e.stack||e);res.status(500).json({error:'Internal server error.'});}return;}
        dispatchRoute();
      };
      const dispatchRoute=()=>{
        for(const route of routes){
          if(route.method!==req.method)continue;
          const names=[];const pattern=route.path.split('/').map(part=>part.startsWith(':')?(names.push(part.slice(1)),'([^/]+)'):part.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('/');
          const match=req.path.match(new RegExp(`^${pattern}/?$`)); if(!match)continue;
          req.params={};names.forEach((n,i)=>req.params[n]=decodeURIComponent(match[i+1]));
          let h=0;const nextHandler=()=>{if(res.writableEnded)return;if(h>=route.handlers.length){res.status(204).send('');return;}const fn=route.handlers[h++];try{fn(req,res,nextHandler);}catch(e){console.error('Mini route error:',e.stack||e);res.status(500).json({error:'Internal server error.'});}};
          nextHandler();return;
        }
        nextMiddlewareFallback();
      };
      const nextMiddlewareFallback=()=>{res.status(404).json({error:'Route not found.'});};
      nextMiddleware();
    };
    run();
  };
  app.use=fn=>{middlewares.push(fn);return app;};
  for(const method of ['get','post','patch','put','delete']) app[method]=(url,...handlers)=>{routes.push({method:method.toUpperCase(),path:url,handlers:handlers.flat(Infinity)});return app;};
  app.listen=(...args)=>http.createServer(app).listen(...args);
  return app;
}
miniExpress.json=()=>((req,res,next)=>next());
miniExpress.static=(root)=>((req,res,next)=>{
  if(req.method!=='GET'&&req.method!=='HEAD')return next();
  const base=path.resolve(root);let target=path.resolve(base,`.${req.path==='/'?'/index.html':req.path}`);
  if(!target.startsWith(base+path.sep)&&target!==base)return next();
  fs.stat(target,(err,stat)=>{
    if(err||!stat.isFile())return next();
    const ext=path.extname(target).toLowerCase();
    const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml','.json':'application/json'};
    res.setHeader('Content-Type',types[ext]||'application/octet-stream');
    if(req.method==='HEAD'){res.end();return;}
    fs.createReadStream(target).pipe(res);
  });
});
module.exports=miniExpress;
