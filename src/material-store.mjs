import {resolveOffer} from './catalog.mjs';
import {createHash} from 'node:crypto';
export const CATALOG_MAX_AGE=86400000;
const normalize=s=>s.toLowerCase().replace(/\b(inches|inch)\b/g,'in').replace(/\b(feet|foot)\b/g,'ft').replace(/\bscrews\b/g,'screw').replace(/\bhinges\b/g,'hinge').replace(/\bpanels\b/g,'panel').replace(/\bboards\b/g,'board').replace(/[^a-z0-9/]+/g,' ').trim();
const words=s=>[...new Set(normalize(s).split(' ').filter(w=>w.length>2 && !/^(?:price|canada|canadian|vancouver|burnaby|cad|supplier|product|products|with|for|the|per|site|com|www|http|https|sheet|board|wood|material)$/.test(w)))];
const categories=[['filler',/filler|putty/],['glue',/glue|adhesive/],['finish',/finish|varnish|polyurethane|shellac|stain|\boil\b|coating/],['paint',/paint|primer/],['screws',/screw|fastener|\bnails?\b/],['hinges',/hinge/],['slides',/drawer.*slide/],['handles',/cabinet.*(?:pull|knob)|handle/],['shelf-hardware',/shelf.*(?:pin|support)|bracket/],['sandpaper',/sandpaper|sanding/],['sheet',/plywood|\bmdf\b|melamine|sheet/],['stairs',/tread|riser/],['slats',/slat|acoustic/],['trim',/moulding|molding|baseboard|\btrim\b/],['lumber',/lumber|cedar|oak|maple|birch|walnut|poplar|pine|timber/],['hardware',/hardware|table leg|table base|c channel|bolt|insert/],['doors',/\bdoor\b/]];
export const materialCategory=s=>categories.find(([,pattern])=>pattern.test(s.toLowerCase()))?.[0]??'other';
export const materialSchema=`CREATE TABLE IF NOT EXISTS material_products(id TEXT PRIMARY KEY,sourceId TEXT NOT NULL,searchText TEXT NOT NULL,category TEXT NOT NULL,checkedAt TEXT NOT NULL,data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS material_category ON material_products(category,checkedAt);
CREATE INDEX IF NOT EXISTS material_source ON material_products(sourceId);
CREATE TABLE IF NOT EXISTS material_price_history(productId TEXT NOT NULL,checkedAt TEXT NOT NULL,price REAL NOT NULL,currency TEXT NOT NULL,data TEXT NOT NULL,PRIMARY KEY(productId,checkedAt));
CREATE TABLE IF NOT EXISTS material_lookups(queryKey TEXT PRIMARY KEY,item TEXT NOT NULL,query TEXT NOT NULL,checkedAt TEXT NOT NULL,status TEXT NOT NULL,data TEXT NOT NULL);`;
export function createMaterialStore(db){
 const s=db.statement;
 // Replacing a page removes obsolete variants from current lookup, but retains price history.
 const indexStatements=source=>{
  const statements=[s('DELETE FROM material_products WHERE sourceId=?',[source.id])];
  if(source.catalogVersion!==2 || !Number.isFinite(Date.parse(source.fetchedAt)))return statements;
  for(const offer of source.offers??[]){
   if(offer.currency!=='CAD' || !Number.isFinite(offer.price) || offer.price<=0 || offer.price>100000 || !offer.id)continue;
   let url;try{url=new URL(offer.url);if(!['https:','http:'].includes(url.protocol))continue;}catch{continue;}
   if(/\/(?:search|collections|categories)(?:[/?]|$)/i.test(url.pathname))continue;
   const name=offer.productName??source.title;const specification=name+' '+offer.name;
   const id=createHash('sha256').update(JSON.stringify([offer.url,offer.sku??'',name,offer.name])).digest('hex').slice(0,24);
   const record={id,sourceId:source.id,offerId:offer.id,name,variant:offer.name,sku:offer.sku??null,price:offer.price,currency:'CAD',url:offer.url,supplier:source.supplierName??url.hostname,category:materialCategory(specification),availability:offer.availability??'unknown',packSize:offer.packSize??null,purchaseUnit:offer.purchaseUnit??null,checkedAt:source.fetchedAt,priceScope:source.priceScope??'online',storeId:source.storeId??null,region:source.region??'Canada online; Vancouver store price and availability unconfirmed',method:offer.method??'supplier-page'};
   statements.push(
    s('INSERT OR REPLACE INTO material_products VALUES(?,?,?,?,?,?)',[id,source.id,normalize(specification+' '+(offer.sku??'')),record.category,source.fetchedAt,JSON.stringify(record)]),
    // History records price changes; re-reading an unchanged price adds nothing.
    s('INSERT OR IGNORE INTO material_price_history SELECT ?,?,?,?,? WHERE (SELECT price FROM material_price_history WHERE productId=? ORDER BY checkedAt DESC LIMIT 1) IS NOT ?',[id,source.fetchedAt,offer.price,'CAD',JSON.stringify(record),id,offer.price]));
  }
  return statements;
 };
 const findMaterials=async(query,{includeStale=false,limit=20}={})=>{
  const tokens=words(query);if(!tokens.length)return [];
  const category=materialCategory(query);
  // Bound the SQL candidate set before ranking. All values are parameters, never SQL fragments from input.
  const conditions=tokens.slice(0,12).map(()=> 'searchText LIKE ?').join(' OR ');
  const candidates=await db.all('SELECT data,searchText,category FROM material_products WHERE ('+conditions+') '+(category!=='other'?'AND category=? ':'')+'ORDER BY checkedAt DESC LIMIT 1500',...tokens.slice(0,12).map(t=>'%'+t+'%'),...(category!=='other'?[category]:[]));
  return candidates.map(row=>{
    const data=JSON.parse(row.data);const matched=tokens.filter(t=>row.searchText.includes(t));
    const check=resolveOffer({item:query,unit:data.purchaseUnit??(data.packSize>1?'pack':'each'),offerId:data.offerId,matchStatus:'matched'},{offers:[{id:data.offerId,name:data.variant,productName:data.name,price:data.price,currency:data.currency,packSize:data.packSize,purchaseUnit:data.purchaseUnit,availability:data.availability,url:data.url}]});
    return {...data,specificationCheck:check.accepted?'compatible':'needs_review',specificationIssue:check.reason??null,stale:Date.now()-Date.parse(data.checkedAt)>CATALOG_MAX_AGE,score:matched.length/tokens.length};
  }).filter(r=>(includeStale || !r.stale) && !/outofstock|soldout|discontinued|backorder|preorder/i.test(r.availability) && r.score>=Math.min(.5,1/tokens.length)).sort((a,b)=>Number(b.specificationCheck==='compatible')-Number(a.specificationCheck==='compatible') || b.score-a.score || b.checkedAt.localeCompare(a.checkedAt)).slice(0,Math.min(100,Math.max(1,limit)));
 };
 const count=async(sql,...args)=>(await db.get(sql,...args)).n;
 return {
  indexStatements,findMaterials,
  findMaterialSources:async(query,options={})=>{
   const ids=[...new Set((await findMaterials(query,options)).map(r=>r.sourceId))];
   const rows=await Promise.all(ids.map(id=>db.get('SELECT data FROM sources WHERE id=?',id)));
   return rows.filter(Boolean).map(r=>JSON.parse(r.data));
  },
  stores:async()=>{
   const hosts=new Map();
   for(const row of await db.all("SELECT json_extract(data,'$.url') url,json_extract(data,'$.supplier') supplier FROM material_products")){
    let host;try{host=new URL(row.url).hostname.replace(/^www\./,'');}catch{continue;}
    const h=hosts.get(host)??{host,products:0,names:new Map()};h.products++;
    if(row.supplier && !/\.(?:com|ca|net|org)$/i.test(row.supplier))h.names.set(row.supplier,(h.names.get(row.supplier)??0)+1);
    hosts.set(host,h);
   }
   return [...hosts.values()].map(h=>({host:h.host,name:[...h.names].sort((a,b)=>b[1]-a[1])[0]?.[0]??h.host,products:h.products})).sort((a,b)=>b.products-a.products);
  },
  materialStats:async()=>({products:await count('SELECT count(*) n FROM material_products'),freshProducts:await count('SELECT count(*) n FROM material_products WHERE checkedAt>=?',new Date(Date.now()-CATALOG_MAX_AGE).toISOString()),sources:await count('SELECT count(DISTINCT sourceId) n FROM material_products'),suppliers:await db.all("SELECT json_extract(data,'$.supplier') supplier,count(*) products FROM material_products GROUP BY supplier ORDER BY products DESC"),categories:await db.all('SELECT category,count(*) products FROM material_products GROUP BY category ORDER BY products DESC'),priceHistory:await count('SELECT count(*) n FROM material_price_history'),lookups:await count('SELECT count(*) n FROM material_lookups'),scope:'CAD online prices; Vancouver store prices, stock and delivery are not confirmed'}),
  recordMaterialLookup:({item,query,status,errors=[],candidates=0})=>db.run('INSERT OR REPLACE INTO material_lookups VALUES(?,?,?,?,?,?)',normalize(item+' '+query),item,query,new Date().toISOString(),status,JSON.stringify({errors,candidates})),
  materialLookups:()=>db.all('SELECT * FROM material_lookups ORDER BY checkedAt DESC LIMIT 30'),
  staleSourceUrls:async(cutoff,limit)=>(await db.all("SELECT s.data FROM (SELECT sourceId, MIN(checkedAt) checkedAt FROM material_products GROUP BY sourceId HAVING MIN(checkedAt) < ? ORDER BY checkedAt ASC LIMIT ?) m JOIN sources s ON s.id=m.sourceId ORDER BY m.checkedAt ASC",cutoff,limit)).map(r=>JSON.parse(r.data).url),
 };
}
