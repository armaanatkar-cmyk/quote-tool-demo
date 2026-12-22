import { indexSource, resolveOffer } from "./catalog.mjs";
import { scrape } from "./scrape.mjs";
import { priceListSource, carriedByPriceList, sourceFresh } from "./price-list.mjs";
export { scrape };
// Sample Lumber' price list is read first. Only materials it does not carry go on to the web and other stores.
export async function research(plan, store, collector = scrape, { priceList = priceListSource() } = {}) {
  const sample = priceList && sourceFresh(priceList) ? priceList : null;
  const materials=(plan.materials??[]).filter(m=>m.item?.trim());
  const cached=(await store.sources()).filter(s=>Date.now()-Date.parse(s.fetchedAt)<86400000 && Array.isArray(s.offers) && s.catalogVersion===2);
  const reused=new Map(cached.filter(s=>(plan.urls??[]).includes(s.url)).map(s=>[s.id??s.url,s]));
  const unresolved=[];const refreshUrls=[];
  const fromPriceList=new Set();
  for(const material of materials){
    if(sample && !plan.forceSearch && carriedByPriceList(material.item,sample)){fromPriceList.add(material.item);continue;}
    const candidates=await store.findMaterialSources?.(material.item,{limit:16})??[];
    for(const source of candidates)reused.set(source.id??source.url,source);
    const strong=new Set((await store.findMaterials?.(material.item,{limit:50})??[]).filter(r=>r.score>=.8).map(r=>r.offerId));
    const exact=candidates.some(source=>source.offers?.some(offer=>(!store.findMaterials || strong.has(offer.id)) && resolveOffer({item:material.item,unit:offer.purchaseUnit??(offer.packSize>1?'pack':'each'),offerId:offer.id,matchStatus:'matched'},source).accepted));
    if(!exact || plan.forceSearch){
      unresolved.push(material);
      for(const source of await store.findMaterialSources?.(material.item,{includeStale:true,limit:3})??[])refreshUrls.push(source.url);
    }
  }
  const urls=[...new Set([...(plan.urls??[]).filter(url=>!cached.some(s=>s.url===url)),...refreshUrls])].slice(0,8);
  const queries=plan.queries??[];
  let result={pages:[],errors:[]};
  // Cache-only material lookups need no network. General labor research still runs when requested.
  if(queries.length || urls.length || unresolved.length || !materials.length){
    const batches=Math.max(1,Math.ceil(unresolved.length/6));
    // One research budget for the whole quote: later batches get what earlier ones left.
    const deadlineAt=collector.budgetMs?Date.now()+collector.budgetMs:undefined;
    for(let batch=0;batch<batches;batch++){
      try{
        const collected=await collector({queries:batch===0?queries:[],materialQueries:unresolved.slice(batch*6,batch*6+6).map(m=>m.query?.trim() || m.item+' price CAD Canada'),urls:batch===0?urls:[],deadlineAt});
        result.pages.push(...(collected.pages??[]));result.errors.push(...(collected.errors??[]));
      }catch(error){result.errors.push({error:error.message});}
    }
  }
  for(const source of result.pages??[]){const saved=await store.saveSource(indexSource(source));reused.set(saved.id??saved.url,saved);}
  const sources=[...(sample?[sample]:[]),...[...reused.values()].filter(s=>s.id!==sample?.id)];
  const upstreamFailure=(result.errors??[]).length>0;
  for(const material of materials){
    const matches=await store.findMaterials?.(material.item,{limit:20})??[];
    const exact=sources.some(source=>source.offers?.some(offer=>resolveOffer({item:material.item,unit:offer.purchaseUnit??(offer.packSize>1?'pack':'each'),offerId:offer.id,matchStatus:'matched'},source).accepted));
    const status=exact?'candidates_found':upstreamFailure?'lookup_failed':'no_confirmed_match';
    await store.recordMaterialLookup?.({item:material.item,query:material.query??material.item,status,candidates:matches.length,errors:result.errors??[]});
    if(!exact)result.errors.push({material:material.item,error:result.errors.length?'Supplier lookup did not confirm an exact CAD product; some pages or searches were unavailable.':'No exact CAD product match found. The material remains estimated or unpriced.'});
  }
  return {sources,errors:result.errors??[],catalogStats:await store.materialStats?.()??null};
}
