const cents=n=>Math.round((n+Number.EPSILON)*100)/100;
export function bcTaxPolicy(q){
 const p=q.accuracyInput?.procurement??{};
 const applies=/vancouver|burnaby|surrey|richmond|coquitlam|langley|new westminster|north van|west van|british columbia|\bbc\b/i.test(q.location??'');
 if(!applies)return {applies:false,rate:p.taxPercent??null,materialRate:0,inputGstRate:0,label:'Entered tax',assumed:!p.taxConfirmed};
 const mode=p.bcTaxMode??'installed';
 const registration=p.gstRegistration??'unknown';
 const gst=registration==='not_registered'?0:5;
 const pst=mode==='goods'?7:0;
 const custom=mode==='custom';
 return {applies:true,mode,registration,rate:custom?p.taxPercent??null:gst+pst,
  materialRate:mode==='installed' && !p.materialPricesIncludePst?7:0,
  inputGstRate:mode==='installed' && registration==='not_registered'?5:0,
  label:custom?'Entered tax':pst?(gst?'GST 5% + PST 7%':'PST 7%'):gst?'GST 5%':'No GST charged',
  assumed:registration==='unknown' || custom&&!p.taxConfirmed,
  note:custom?'Using your entered tax rate.':mode==='goods'?'Goods-only sale: PST applies to the taxable selling price.':registration==='not_registered'?'No customer GST. Supplier taxes remain job costs.':'Installed carpentry: GST on the customer price; material PST is a job cost.',
  sources:['https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/gst-hst-businesses/charge-collect-which-rate.html','https://www2.gov.bc.ca/assets/gov/taxes/sales-taxes/publications/pst-132-building-home-improvement-stores.pdf'],
 };
}
export function taxComparison(before,policy){
 if(before==null || policy.rate==null)return {before:before??null,tax:null,after:null};
 const subtotal=cents(before),tax=cents(subtotal*policy.rate/100);
 return {before:subtotal,tax,after:cents(subtotal+tax)};
}
