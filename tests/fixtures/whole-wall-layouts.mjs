// Whole-wall designs used by the sketch tests: every object, where it sits and what it is attached to.
const base={source:'sketch.png',issues:[]};
export const accentWall={...base,title:'Accent wall with fireplace',arrangement:'composed',overall:{width:144,height:108,depth:18,unit:'in'},parts:[
 {label:'Left cabinet',kind:'cabinet',group:'Base unit',width:36,height:26,depth:18,unit:'in',quantity:1,fronts:{kind:'doors',count:2},place:[{rel:'on_floor'},{rel:'align_left',ref:'wall'}]},
 {label:'Fireplace cabinet',kind:'cabinet',group:'Base unit',width:72,height:26,depth:18,unit:'in',quantity:1,fronts:{kind:'panel',count:1}},
 {label:'Right cabinet',kind:'cabinet',group:'Base unit',width:36,height:26,depth:18,unit:'in',quantity:1,fronts:{kind:'doors',count:2}},
 {label:'Electric fireplace insert',kind:'fireplace',inQuote:false,width:60,height:18,depth:10,unit:'in',quantity:1,place:[{rel:'inside',ref:'Fireplace cabinet'}]},
 {label:'Wood slat accent wall',kind:'slat_wall',width:144,height:82,depth:1.5,unit:'in',quantity:1,place:[{rel:'on_top_of',ref:'Base unit'},{rel:'align_left',ref:'wall'}]},
 {label:'TV',kind:'tv',inQuote:false,width:65,height:37,depth:2,unit:'in',quantity:1,place:[{rel:'center_x',ref:'wall'},{rel:'on_top_of',ref:'Fireplace cabinet',gap:18}]},
 {label:'Floating shelves',kind:'shelf',width:24,height:2,depth:8,unit:'in',quantity:2,spacing:12,place:[{rel:'right_of',ref:'TV',gap:4},{rel:'on_top_of',ref:'Fireplace cabinet',gap:30}]},
]};
export const kitchenWall={...base,title:'Kitchen wall',arrangement:'composed',overall:{width:120,height:96,depth:24,unit:'in'},parts:[
 {label:'Sink base',kind:'cabinet',group:'Bases',width:36,height:34.5,depth:24,unit:'in',quantity:1,fronts:{kind:'doors',count:2}},
 {label:'Range opening',kind:'appliance',inQuote:false,group:'Bases',width:30,height:36,depth:24,unit:'in',quantity:1},
 {label:'Drawer base',kind:'cabinet',group:'Bases',width:18,height:34.5,depth:24,unit:'in',quantity:2,fronts:{kind:'drawers',count:3}},
 {label:'Countertop',kind:'countertop',width:36,height:1.5,depth:25,unit:'in',quantity:1,place:[{rel:'on_top_of',ref:'Sink base'},{rel:'align_left',ref:'Sink base'}]},
 {label:'Upper cabinets',kind:'cabinet',width:36,height:30,depth:12,unit:'in',quantity:1,fronts:{kind:'doors',count:2},place:[{rel:'on_wall'},{rel:'align_left',ref:'Sink base'},{rel:'above',ref:'Sink base',gap:19.5}]},
]};
export const bookcase={...base,title:'Bookcase with shelves either side',arrangement:'composed',overall:{width:96,height:96,depth:14,unit:'in'},parts:[
 {label:'Bookcase',kind:'cabinet',width:48,height:84,depth:14,unit:'in',quantity:1,fronts:{kind:'open',count:5},place:[{rel:'on_floor'},{rel:'center_x',ref:'wall'}]},
 {label:'Left shelves',kind:'shelf',width:20,height:1.5,depth:10,unit:'in',quantity:3,spacing:14,place:[{rel:'left_of',ref:'Bookcase',gap:2},{rel:'on_floor',gap:36}]},
 {label:'Right shelves',kind:'shelf',width:20,height:1.5,depth:10,unit:'in',quantity:3,spacing:14,place:[{rel:'right_of',ref:'Bookcase',gap:2},{rel:'align_bottom',ref:'Left shelves'}]},
]};
export const windowSeat={...base,title:'Window seat',arrangement:'composed',overall:{width:72,height:84,depth:20,unit:'in'},parts:[
 {label:'Window',kind:'window',inQuote:false,width:48,height:48,depth:4,unit:'in',quantity:1,place:[{rel:'center_x',ref:'wall'},{rel:'on_floor',gap:24}]},
 {label:'Seat base',kind:'cabinet',width:72,height:18,depth:20,unit:'in',quantity:1,fronts:{kind:'drawers',count:3}},
]};
