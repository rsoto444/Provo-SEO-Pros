// Regenerates lib/sitemap-dates.json from git history. Run from website/:
//   node scripts/generate-sitemap-dates.cjs
// Dates are saved as static data because hosting builds may not have full git history.
const {execFileSync}=require('child_process');
const fs=require('fs'),path=require('path');
const ts=require('typescript');
const site='psp';
const web=path.resolve(__dirname,'..');
const repo=path.resolve(web,'..');
const g=(...args)=>execFileSync('git',args,{cwd:repo,encoding:'utf8',maxBuffer:100*1024*1024});
if(g('rev-parse','--is-shallow-repository').trim()==='true')throw new Error('Full git history is required.');

const parsed=new Map();
const normalize=p=>!p?'/':('/'+p.replace(/^\/+|\/+$/g,'')).replace(/^\/$/,'/');

function reader(h){
 const files=new Map();
 if(h!=='WORK'){
   for(const line of g('ls-tree','-r',h,'--','website').trim().split('\n')){
     const m=line.match(/^\S+ blob (\S+)\twebsite\/(.*)$/);
     if(m)files.set(m[2],m[1]);
   }
 }
 const blobs=new Map(),mods=new Map();
 function read(f){
   if(blobs.has(f))return blobs.get(f);
   let v=null;
   try{
     if(h==='WORK')v=fs.readFileSync(path.join(web,f),'utf8');
     else if(files.has(f)){
       const sha=files.get(f);
       if(!blobCache.has(sha))blobCache.set(sha,g('cat-file','blob',sha));
       v=blobCache.get(sha);
     }
   }catch(e){v=null;}
   blobs.set(f,v);return v;
 }
 function resolve(base,dir){
   let p;
   if(base.startsWith('@/'))p=base.slice(2);
   else if(base.startsWith('.'))p=path.posix.normalize(path.posix.join(dir,base));
   else return null;
   for(const c of [p,p+'.ts',p+'.tsx',p+'.json',p+'/index.ts',p+'/index.tsx']){
     if(h==='WORK'){const fp=path.join(web,c);if(fs.existsSync(fp)&&fs.statSync(fp).isFile())return c;}
     else if(files.has(c))return c;
   }
   return null;
 }
 function L(f){
   if(mods.has(f))return mods.get(f);
   const src=read(f);
   if(src===null)return {};
   try{
     if(f.endsWith('.json')){const v={default:JSON.parse(src),__esModule:true};mods.set(f,v);return v;}
     let out=parsed.get(src);
     if(!out){out=ts.transpileModule(src,{fileName:f,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,esModuleInterop:true,jsx:ts.JsxEmit.ReactJSX}}).outputText;parsed.set(src,out);}
     const m={exports:{}};mods.set(f,m.exports);
     const req=n=>{const r=resolve(n,path.posix.dirname(f));return r?L(r):{};};
     new Function('require','module','exports',out)(req,m,m.exports);
     mods.set(f,m.exports);return m.exports;
   }catch(e){mods.set(f,{});return {};}
 }
 return {read,L};
}
const blobCache=new Map();

function snapshot(h){
 const {read,L}=reader(h);
 const pages=new Map();
 const sm=L('app/sitemap.ts').default;
 if(!sm)return pages;
 let entries;
 try{entries=sm();}catch(e){if(h==='WORK')throw e;return pages;}
 const wp=site==='psp'?(L('lib/wp-pages.ts').wpPages||[]):site==='sgs'?(L('lib/pages.ts').wpPages||[]):[];
 const pm=L('lib/blog-posts.ts');
 let posts=[];
 try{posts=site==='sgs'?(pm.publishedPosts?pm.publishedPosts():[]):(pm.blogPosts||[]);}catch(e){}
 for(const e of entries){
   const p=normalize(new URL(e.url).pathname);
   let c=null;
   if(site!=='shoplocal'){
     const src=read(p==='/'?'app/page.tsx':'app'+p+'/page.tsx');
     if(src!==null)c={page:src};
     const w=wp.find(x=>normalize(x.path)===p);
     if(!c&&w)c={page:w};
     if(!c&&site==='psp'){const post=posts.find(x=>x.path&&normalize(x.path)===p);if(post)c={page:post};}
     if(site==='sgs'&&p.startsWith('/blog/')){const post=posts.find(x=>'/blog/'+x.slug===p);if(post)c={page:post};}
     if(p==='/blog')c={page:src,posts:posts.filter(x=>!x.draft),carried:wp.filter(x=>x.kind==='post').map(x=>({path:x.path,title:x.title,description:x.description,date:x.date}))};
     if(site==='psp'&&p==='/pricing'&&c)c.services=(L('lib/site.config.ts').site||{}).services;
     if(site==='psp'&&c){
       const key=p==='/'?'/':p+'/';
       const faq=(L('lib/faq-schema.json').default||{})[key];
       if(faq)c.faq=faq;
       const fn=L('lib/seo-additions.ts').withSeoAdditions;
       if(fn){const base='</section>';const a=fn(key,base);if(a!==base)c.extra=a;}
     }
   }else{
     const listings=L('lib/directory.ts').listings||[];
     if(p.startsWith('/business/')){
       const slug=p.slice(10);
       c={template:read('app/(directory)/business/[slug]/page.tsx'),listing:listings.find(l=>l.slug===slug),detail:(L('data/listing-details.json').default||{})[slug]};
     }else if(p.startsWith('/category/')){
       const slug=p.slice(10);
       c={template:read('app/(directory)/category/[slug]/page.tsx'),category:(L('lib/categories.ts').categories||[]).find(x=>x.slug===slug),listings:listings.filter(l=>(l.categories||[]).includes(slug))};
     }else{
       const src=read(p==='/'?'app/(directory)/page.tsx':'app/(directory)'+p+'/page.tsx');
       if(src!==null){c={page:src};if(p==='/'||p==='/categories')c.listings=listings;}
     }
   }
   // Ignore sitemap configuration itself: loading it is only used to discover URLs.
   pages.set(p,c===null?null:JSON.stringify(c));
 }
 return pages;
}

const fmt=d=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Denver',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(d));
const outFile=path.join(web,'lib/sitemap-dates.json');
// Avoid depending on the previously generated dates when loading old sitemaps.
const logs=g('log','--first-parent','--reverse','--format=%H %cI').trim().split('\n').map(l=>{const [h,d]=l.split(' ');return {h,d};});
let prev=new Map(),result={},active=false;
function update(cur,d){
 for(const [p,c] of cur){
   if(c===null){delete result[p];continue;}
   if(!prev.has(p)||prev.get(p)!==c||!result[p])result[p]=fmt(d);
 }
 if(cur.size)prev=cur;
}
const changedCommits=new Set(g('log','--first-parent','--format=%H','--diff-merges=first-parent','--','website/app','website/lib','website/data').trim().split('\n'));
for(const {h,d} of logs){
 if(!changedCommits.has(h))continue;
 if(!active){try{g('cat-file','-e',h+':website/app/sitemap.ts');active=true;}catch(e){continue;}}
 update(snapshot(h),d);
}
const cur=snapshot('WORK');
update(cur,new Date());
const final={};
for(const p of [...cur.keys()].sort())if(result[p])final[p]=result[p];
fs.writeFileSync(outFile,JSON.stringify(final,null,2)+'\n');
console.log(site,Object.keys(final).length,'dated pages of',cur.size);
console.log(JSON.stringify(final));
