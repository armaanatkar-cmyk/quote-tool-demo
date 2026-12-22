import {accentWall} from './fixtures/whole-wall-layouts.mjs';
import {FLOATING_L_STAIR,STRAIGHT_FIRST_READING} from './fixtures/stair-gallery.mjs';
import {chatControlAgent} from './fixtures/chat-control-agent.mjs';
import {readFileSync} from "node:fs";
import {layoutReview,applyLayoutEdits,layoutQuestion} from "../src/measured-layout.mjs";
import {stairShapeEdit} from '../src/recipe-check.mjs';
import {requestsDemo,projectMessage,demoDraft} from '../src/demo.mjs';
import { applyRevision } from "../src/revision.mjs";
import { createApp } from "../src/server.mjs";
import { createStore } from "../src/store.mjs";
import { calculateQuote } from "../src/quote.mjs";
import { priceListSource, preferPriceList } from "../src/price-list.mjs";
import { answer, learnFromEdit } from "../src/agent.mjs";
import { learnRules, withLearnedPrices } from "../src/learning.mjs";
const store = await createStore(":memory:");
// Other tests type prices and hours all the time; only the learning spec switches learning on, so they never leak into each other.
await store.saveLearningEnabled(false);
const sample = {
  title: "Wood slat accent wall",
  location: "Burnaby",
  assumptions: ["12 × 8 ft, clear finish; site measure required"],
  labor: [
    {
      task: "Prepare and install slats",
      hoursLow: 12,
      hoursHigh: 20,
      basis: "Starter range; not company history",
      sourceId: null,
      excerpt: null,
    },
  ],
  materials: [
    {
      item: "Cedar slats",
      quantity: 28,
      unit: "boards",
      unitPrice: 18.4,
      currency: "CAD",
      sourceId: "fixture-product",
      excerpt: "Price is CAD $18.40 per board.",
    },
  ],
};
const fixtureSources = [
  {
    id: "fixture-product",
    url: "https://example.com/products/cedar",
    title: "Cedar board — supplier listing",
    fetchedAt: new Date().toISOString(),
    text: "Price is CAD $18.40 per board. UNRELATED SCRAPED NAVIGATION NOISE",
    offers: [
      {
        name: "8 ft cedar board",
        price: 18.4,
        currency: "CAD",
        url: "https://example.com/products/cedar?variant=8ft",
      },
    ],
  },
  {
    id: "fixture-background",
    url: "https://example.com/guides/wall",
    title: "Other project guide",
    fetchedAt: new Date().toISOString(),
    text: "UNRELATED BACKGROUND PAGE TEXT",
  },
];
createApp({
  store,
  agent: async (args) => {
    args.onProgress("Testing source research");
    await new Promise((r) => setTimeout(r, 100));
    const chatControls=args.chat.messages.some(m=>m.role==='user'&&m.text==='Chat controls storage');
    if(chatControls&&args.chat.messages.some(m=>m.quote))return chatControlAgent(args);
    if(chatControls&&args.generateQuote){
      const measurementLayout={...layoutReview({source:'Provided cabinet dimensions',title:'Storage sketch',issues:[],arrangement:'side_by_side',overall:{width:84,height:75,depth:24,unit:'in'},parts:['Left cabinet','Middle cabinet','Right cabinet'].map(label=>({label,width:28,height:75,depth:24,unit:'in',quantity:1,fronts:{kind:'doors',count:1}}))}),confirmed:true};
      const quote=calculateQuote({...sample,measurementLayout},fixtureSources,args.settings);
      return {stage:'quoted',text:'Your quote.',quote,measurementLayout,questions:[],sources:fixtureSources};
    }
    if(/^The staircase /.test(args.text)){
      // Uses the real staircase-shape code, exactly as the live agent does.
      const shown=args.chat.messages.findLast(m=>m.measurementLayout)?.measurementLayout;
      const edit=shown&&stairShapeEdit(shown.layout,args.text);
      if(edit?.layout){const next=layoutReview(edit.layout);return {stage:'layout',intakeMode:'dynamic',layoutReply:true,text:`${edit.reply} ${layoutQuestion(next.layout)??'Check the updated drawing, then confirm it.'}`,measurementLayout:next,photoAnalysis:null,questions:[],quote:null,sources:[]};}
    }
    // Messages the real quote assistant handles from the saved quote; a rule-based stand-in plays the router model.
    if(args.chat.messages.some(m=>m.quote&&!m.quote.demo)&&!args.generateQuote&&!args.revision&&/^(?:Show the|Where do the prices|What did you assume|What should I double|put profit|use \d+% profit|labour is|remove the|cedar slats cost|install takes)/i.test(args.text))
      return answer({...args,store},{structured:async(schema)=>{
        const t=args.text,n=Number(t.match(/\d+(?:\.\d+)?/)?.[0]);
        if(/profit/i.test(t))return {action:'quote',settings:{marginPercent:n}};
        if(/labour is/i.test(t))return {action:'quote',settings:{hourlyRate:n}};
        if(/^cedar slats cost/i.test(t))return {action:'quote',materials:[{rowId:args.chat.messages.findLast(m=>m.quote).quote.materials[0].id,unitPrice:n}]};
        if(/^install takes/i.test(t)){const [lo,hi]=t.match(/\d+(?:\.\d+)?/g).map(Number);return {action:'quote',labor:[{rowId:args.chat.messages.findLast(m=>m.quote).quote.labor[0].id,hoursLow:lo,hoursHigh:hi}]};}
        if(/^remove the/i.test(t))return {action:'quote',removeMaterials:[args.chat.messages.findLast(m=>m.quote).quote.materials[0].id]};
        throw Error('Unexpected generation');
      },research:()=>{throw Error('The quick edit must not research');}});
    if (args.text === "fail") throw Error("test failure");
    if(args.text==='Long question test')return {stage:'clarify',text:'A few questions to confirm.',questions:[{label:'The sketch labels the tall unit with two heights, 202 cm and 228 cm. What does each number measure, and which one is the total cabinet height?',placeholder:'Answer',options:[]}],quote:null,sources:[]};
    if(requestsDemo(args.text) && projectMessage(args.chat))return demoDraft(projectMessage(args.chat));
    if(args.text==='Paused measured intake')return {stage:'explanation',measurementLayout:{...layoutReview(JSON.parse(readFileSync(new URL('./fixtures/under-stair-layout.json',import.meta.url),'utf8'))),confirmed:true},text:'These sizes are examples.',questions:[],sources:[],quote:null};
    if(args.photos?.some(p=>p.name.startsWith('dimension-sketch-turn')))return {stage:'layout',intakeMode:'dynamic',text:`I’ve drawn the design from your photos. One question first: ${layoutQuestion(layoutReview(STRAIGHT_FIRST_READING).layout)} Tell me in chat, or fix it in the drawing and confirm.`,measurementLayout:layoutReview(STRAIGHT_FIRST_READING),photoAnalysis:null,questions:[],quote:null,sources:[]};
    if(args.photos?.some(p=>p.name.startsWith('dimension-sketch-stair')))return {stage:'layout',intakeMode:'dynamic',text:'Check this measurement schematic.',measurementLayout:layoutReview(FLOATING_L_STAIR.layout),photoAnalysis:null,questions:[],quote:null,sources:[]};
    if(args.photos?.some(p=>p.name.startsWith('dimension-sketch-wall')))return {stage:'layout',intakeMode:'dynamic',text:'Check this measurement schematic.',measurementLayout:layoutReview(accentWall),photoAnalysis:null,questions:[],quote:null,sources:[]};
    if(args.photos?.some(p=>p.name.startsWith('dimension-sketch'))){const stair=JSON.parse(readFileSync(new URL('./fixtures/under-stair-layout.json',import.meta.url),'utf8'));stair.parts[2].depth=null;return {stage:'layout',intakeMode:'dynamic',text:'Check this measurement schematic.',measurementLayout:layoutReview(stair),photoAnalysis:null,questions:[],quote:null,sources:[]};}
    if(args.photos?.some(p=>p.name==='dimensions.webp'))return {stage:'layout',intakeMode:'dynamic',text:'Check this measurement schematic.',measurementLayout:layoutReview({source:'dimensions.webp',title:'Measured storage layout',arrangement:'side_by_side',overall:{width:120,height:90,depth:24,unit:'in'},parts:[{label:'Left pull-out',width:40,height:90,depth:null,unit:'in',quantity:3}],issues:['Confirm the number of drawers inside each box.']}),photoAnalysis:null,questions:[],quote:null,sources:[]};
    if(args.layoutConfirmation){
      const prior=args.chat.messages.findLast(m=>m.measurementLayout)?.measurementLayout;
      const layout=args.layoutReplacement??(args.layoutEdits?applyLayoutEdits(prior.layout,args.layoutEdits):null);
      const measurementLayout=layout?{...layoutReview(layout),confirmed:true}:{...prior,confirmed:true};
      // A drawing whose intake still has open questions: Done edits the drawing and keeps asking the same ones.
      if(args.chat.messages.some(m=>m.photos?.some(p=>p.name.includes('questions'))))return {stage:'clarify',intakeMode:'dynamic',text:'How many drawers inside each box?',measurementLayout,summary:'Storage',questions:[{label:'How many drawers inside each box?',placeholder:'Type your answer',options:[]}],quote:null,sources:[]};
      return {stage:'ready',intakeMode:'dynamic',text:'Layout reviewed; missing details remain unknown.',measurementLayout,summary:'Three storage sections, 40 inches wide each; depth and internal drawers need confirmation.',questions:[],quote:null,sources:[]};
    }
    if(args.photos?.length)return {
      stage:'clarify',text:'Let’s confirm what you want to build.',summary:'Slat wall from reference photos; measurements unconfirmed.',
      photoAnalysis:{summary:'A slat wall is visible in the reference photo.',observations:['Vertical slats on a backing surface.'],needsConfirmation:['Confirm the wall width, height and finish.']},
      questions:[{label:'How wide and high is the wall?',placeholder:'Measurements, or Not sure',options:[]}],quote:null,sources:[],check:{status:'test fixture'},
    };
    if(!args.generateQuote && (args.text==='Dynamic storage intake' || args.text.startsWith('Additional project details to include before quoting:'))){
      const extra=args.text.startsWith('Additional project');
      return {stage:'ready',intakeMode:'dynamic',text:'Project details reviewed.',summary:extra?'Three pull-outs, each containing two internal drawers. '+args.text:'Pull-out storage; counts, sizes and internal drawers discussed.',questions:[],quote:null,sources:[]};
    }
    if (!args.generateQuote && !args.selected.length) {
      const needsDetails = args.text === "Staircase rebuild";
      return {
        ...(args.text==="Dynamic stair rebuild"?{intakeMode:"dynamic"}:{}),
        stage: needsDetails ? "clarify" : "ready",
        text: needsDetails
          ? "Let’s confirm a few details first."
          : "Your project details are ready.",
        summary: /stair|tread/i.test(args.text)?"Staircase rebuild, 13 steps. Railing details not confirmed.":"Wood slat accent wall, clear finish.",
        quote: null,
        questions: needsDetails
          ? [
              {
                label: "How many steps?",
                placeholder: "For example, 13",
                options: [],
              },
              {
                label: "What needs replacing?",
                placeholder: "",
                options: ["Whole staircase", "Treads only"],
              },
              {
                label: "Include the railing?",
                placeholder: "",
                options: ["Yes", "No"],
              },
            ]
          : [],
        sources: [],
        check: { status: "not requested" },
      };
    }
    // A staircase quote, either after the project questions ("Dynamic stair rebuild") or from a quick text request.
    if(args.generateQuote&&args.chat.messages.some(m=>m.role==='user'&&/^(?:Dynamic|Quick) stair rebuild$/.test(m.text))){
      const quote=calculateQuote({...sample,title:'Staircase rebuild'},fixtureSources,args.settings);
      return {stage:'quoted',text:'Here is a draft.',quote,questions:[],sources:fixtureSources,check:{status:'test fixture'}};
    }
    // A quote whose sheet goods come from Sample Lumber' price list, built by the same code the live agent uses.
    if(args.generateQuote&&args.chat.messages.some(m=>m.role==='user'&&m.text==='Sample Lumber plywood cabinet')){
      const sample=priceListSource();
      const draft={title:'Plywood cabinet',location:'Sampletown',assumptions:[],labor:[{task:'Build the cabinet',hoursLow:6,hoursHigh:8,basis:'AI estimate',sourceId:null,excerpt:null}],materials:[
        {item:'3/4 inch birch plywood 4x8',quantity:4,unit:'sheets',unitPrice:null,currency:'unknown',sourceId:null,excerpt:null,matchStatus:'matched'},
        {item:'3/4 inch MDF 4x8',quantity:2,unit:'sheets',unitPrice:null,currency:'unknown',sourceId:null,excerpt:null,matchStatus:'matched'}]};
      const quote=calculateQuote({...draft,materials:preferPriceList(draft.materials,sample).materials},[sample,...fixtureSources],args.settings);
      return {stage:'quoted',text:'Here is a draft priced from Sample Lumber.',quote,questions:[],sources:[sample],check:{status:'test fixture'}};
    }
    // The same learning steps the real agent runs: the owner's saved prices are used, and what they just changed is remembered.
    let quote=null;
    if(!args.selected.length){
      const previous=args.chat.messages.findLast(m=>m.quote);
      const learned=learnRules(await store.corrections(),{chatId:args.chat.id,enabled:await store.learningEnabled()});
      const draft={...applyRevision(structuredClone(sample),args.revision,previous?.quote),accuracyInput:args.accuracyInput};
      quote=calculateQuote(draft, fixtureSources, args.settings, withLearnedPrices(args.revision?.materials??[],draft.materials,learned));
      await learnFromEdit({quote,previous,revision:args.revision,approvedSnapshot:null,inventory:null,chat:args.chat,learned,store});
    }
    return {
      stage: args.selected.length ? "explanation" : "quoted",
      text: args.selected.length
        ? "These are provisional worker-hours. No matching outside source was found."
        : "Here is a draft. Missing costs stay blank.",
      quote,
      questions: [],
      sources: fixtureSources,
      check: { status: "test fixture — not a real model review" },
    };
  },
  // Stand-in for the drawing model, so the workshop change line can be tested without a live model.
  layoutEditor: async (current, request, _summary, _generate, photos = []) => {
    const names = (request.match(/Selected pieces: ([^\n.]+)/)?.[1] ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (/\bremove\b/i.test(request)) {
      const parts = current.parts.filter((p) => !names.includes(p.label.toLowerCase()));
      const removed = current.parts.filter((p) => names.includes(p.label.toLowerCase())).map((p) => p.label);
      if (!removed.length || !parts.length) return { request: true, reply: 'Tell me which piece to remove.', layout: null };
      return { request: true, reply: `Removed ${removed.join(', ')}.`, layout: { ...current, parts, issues: [] } };
    }
    if (/float a box/i.test(request)) return { request: true, reply: 'I put a box in mid-air.', layout: { ...current, issues: [], parts: [...current.parts, { label: 'Loose box', kind: 'cabinet', width: 20, height: 20, depth: 12, unit: 'in', quantity: 1, place: [{ rel: 'on_floor', gap: 50 }] }] } };
    if (/add a shelf/i.test(request)) {
      const fromPhoto = photos.length > 0;
      return { request: true, reply: fromPhoto ? 'Added a shelf from your photo. Type a size if you know it.' : 'Added a shelf.', layout: { ...current, issues: [], parts: [...current.parts, { label: 'Photo shelf', kind: 'shelf', inQuote: true, width: fromPhoto ? null : 24, height: fromPhoto ? null : 2, depth: fromPhoto ? null : 8, unit: current.overall.unit, quantity: 1, place: [{ rel: 'on_wall' }, { rel: 'right_of', ref: 'TV', gap: 4 }] }] } };
    }
    return { request: false, reply: '', layout: null };
  },
}).listen(55011, "127.0.0.1");
