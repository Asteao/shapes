// Headless test harness: loads script.js in a stub DOM and drives the
// game's own functions. Run with: node tests/test-game.js
const fs=require('fs'), vm=require('vm'), assert=require('assert');
class El{
 constructor(tag='div'){this.tagName=tag;this.children=[];this.style={setProperty(k,v){this[k]=v;}};this.dataset={};this._classes=new Set(['hidden']);this.listeners={};this.textContent='';this._innerHTML='';}
 get classList(){const s=this._classes;return{add:(...c)=>c.forEach(x=>s.add(x)),remove:(...c)=>c.forEach(x=>s.delete(x)),toggle:(c,f)=>{f===undefined?(s.has(c)?s.delete(c):s.add(c)):(f?s.add(c):s.delete(c))},contains:c=>s.has(c)};}
 set innerHTML(v){this._innerHTML=v;if(v==='')this.children=[];}
 get innerHTML(){return this._innerHTML;}
 appendChild(c){this.children.push(c);return c;}
 addEventListener(t,f){(this.listeners[t]??=[]).push(f);}
 remove(){this.removed=true;}
 querySelector(sel){const cls=sel.replace('.','');const walk=el=>{for(const c of el.children){if(c._classes.has(cls))return c;const r=walk(c);if(r)return r;}return null;};return walk(this);}
 querySelectorAll(){return [];}
 getBoundingClientRect(){return{left:0,top:0,right:100,bottom:100,width:100,height:100};}
 contains(){return false;}
 setPointerCapture(){}
}
const byId={};
const store=new Map();
const seed={version:1,shapes:[{id:'a',x:10,y:10,color:'red',sides:3,attributes:[]}],stats:{red:{3:1}},lastActiveTime:Date.now(),rngSlots:[{color:'red',sides:2,attributes:['spawner']},null,null],hexSlot:null,trashSlot:null};
store.set('game_state',JSON.stringify(seed));
let alerts=[],prompts=[],confirms=[],clipboardText=null,clipboardFail=false,promptAnswer=null,confirmAnswer=true;
const ctx={
 console, URLSearchParams, Math, JSON, Date, Set, Map, CompressionStream, DecompressionStream, Blob, Response, btoa, atob, Uint8Array,
 window:{location:{search:''},innerWidth:800,innerHeight:600,addEventListener(){}},
 document:{getElementById:id=>byId[id]??=new El(),createElement:t=>new El(t),addEventListener(){},visibilityState:'visible'},
 localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},
 navigator:{clipboard:{writeText:async t=>{if(clipboardFail)throw new Error('denied');clipboardText=t;}}},
 alert:m=>alerts.push(m),
 prompt:(m,d)=>{prompts.push([m,d]);return promptAnswer;},
 confirm:m=>{confirms.push(m);return confirmAnswer;},
 setInterval:()=>1,clearInterval:()=>{},setTimeout:(f,ms)=>setTimeout(f,ms),
};
ctx.globalThis=ctx;
vm.createContext(ctx);
const code=fs.readFileSync(__dirname + '/../script.js','utf8')+';globalThis.__game=game;globalThis.__polygonClipPath=polygonClipPath;';
vm.runInContext(code,ctx);
const game=ctx.__game;
(async()=>{
 assert.strictEqual(game.state.shapes.length,1);
 // export round-trip through prepareImport
 const exported=await game.exportSaveText(); assert.ok(exported.startsWith('SHAPES1:'));
 const rt=await game.prepareImport(exported);
 assert.strictEqual(rt.shapes.length,1); assert.strictEqual(rt.shapes[0].color,'red');
 // green shapes, duplicate ids
 const old=JSON.stringify({shapes:[
   {id:'dup',x:1,y:2,color:'green',sides:2,attributes:[]},
   {id:'dup',x:3,y:4,color:'blue',sides:6,attributes:['spawner']},
   {id:'e1',x:5,y:6,color:'red',sides:2,attributes:[]},
   {id:'e2',x:7,y:8,color:'yellow',sides:2,attributes:[]}],
  stats:{green:{2:5},yellow:{2:1}},lastActiveTime:1000,
  rngSlots:[{color:'green',sides:2,attributes:['spawner']},null,null],
  hexSlot:{color:'red',sides:6,attributes:[]},trashSlot:null});
 const before=Date.now();
 const imported=await game.prepareImport(old);
 assert.strictEqual(imported.shapes.length,4);
 assert.strictEqual(new Set(imported.shapes.map(s=>s.id)).size,4,'ids re-keyed');
 assert.strictEqual(imported.shapes[0].color,'green','green stays green');
 assert.strictEqual(imported.stats.green[2],5);
 assert.strictEqual(imported.rngSlots.length,3);
 assert.ok(imported.lastActiveTime>=before,'no offline-spawn debt');
 const stateRef=game.state;
 game.applyImportedState(imported);
 assert.strictEqual(game.state,stateRef,'state object identity kept for UI refs');
 assert.strictEqual(game.slots.state,game.state);
 assert.strictEqual(game.runtimeShapes.size,4);
 assert.strictEqual(JSON.parse(store.get('game_state')).shapes.length,4,'persisted');
 // invalid inputs leave board untouched
 for(const bad of ['', 'not json', '{"shapes":"x"}', 
   '{"shapes":[{"x":0,"y":0,"color":"pink","sides":2}]}',
   '{"shapes":[{"x":0,"y":0,"color":"red","sides":1}]}',
   '{"shapes":[],"stats":{"red":{"2":"lots"}}}']){
   await assert.rejects(()=>game.prepareImport(bad),e=>!!e.message,bad);
 }
 assert.strictEqual(game.state.shapes.length,4);
 // UI: export via clipboard, then fallback
 const click=async id=>{for(const f of byId[id].listeners.click)await f({stopPropagation(){}});};
 await click('export-btn');
 assert.ok(clipboardText.startsWith('SHAPES1:')); assert.strictEqual((await game.prepareImport(clipboardText)).shapes.length,4);
 assert.ok(alerts.at(-1).includes('copied'));
 clipboardFail=true; await click('export-btn');
 assert.strictEqual(prompts.at(-1)[0],'Copy your Shapes save:');
 assert.strictEqual((await game.prepareImport(prompts.at(-1)[1])).shapes.length,4);
 // UI: import declined, then accepted, then invalid
 promptAnswer=JSON.stringify({shapes:[{id:'z',x:5,y:5,color:'yellow',sides:2,attributes:[]}],stats:{},rngSlots:[null,null,null]});
 confirmAnswer=false; await click('import-btn');
 assert.strictEqual(game.state.shapes.length,4,'declined import keeps board');
 assert.ok(confirms.at(-1).includes('4 shapes')&&confirms.at(-1).includes('1 shapes'));
 confirmAnswer=true; await click('import-btn');
 assert.strictEqual(game.state.shapes.length,1);
 assert.strictEqual(game.runtimeShapes.size,1);
 promptAnswer='garbage'; await click('import-btn');
 assert.ok(alerts.at(-1).includes('does not look like'));
 assert.strictEqual(game.state.shapes.length,1);
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 // --- forge upgrades ---
 assert.strictEqual(JSON.stringify(game.state.forgeEdges),JSON.stringify([]));
 game.state.hexSlot={color:'red',sides:6,attributes:['spawner']};
 game.forge.render();
 assert.ok(game.forge.awaitingConversion);
 game.forge.animateConversion();
 await sleep(750);
 assert.strictEqual(JSON.stringify(game.state.forgeEdges,['red']),JSON.stringify(['red']));
 assert.strictEqual(game.state.hexSlot,null,'spawner hex absorbed');
 assert.strictEqual(JSON.stringify(JSON.parse(store.get('game_state')).forgeEdges),'["red"]');
 game.forge.render();
 assert.ok(byId['spawner-overlay'].children[1].children[0]._innerHTML.includes('#FF4757'),'slot shows red edge');
 assert.ok(byId['hexagon-btn']._innerHTML.includes('#FF4757'),'corner button shows red edge');
 // repeat colour: converts to spawner circle instead of wasting it
 game.state.hexSlot={color:'red',sides:6,attributes:['spawner']};
 game.forge.render(); game.forge.animateConversion();
 await sleep(550);
 assert.strictEqual(game.state.hexSlot.sides,2,'repeat red converts to circle');
 assert.strictEqual(JSON.stringify(game.state.forgeEdges),JSON.stringify(['red']));
 // plain hex still converts, edges untouched
 game.state.hexSlot={color:'blue',sides:6,attributes:[]};
 game.forge.render(); game.forge.animateConversion();
 await sleep(550);
 assert.strictEqual(game.state.hexSlot.sides,2);
 assert.ok(game.state.hexSlot.attributes.includes('spawner'));
 assert.strictEqual(JSON.stringify(game.state.forgeEdges),JSON.stringify(['red']));
 // import carries edges, dedupes, rejects bogus
 const imp=await game.prepareImport(JSON.stringify({shapes:[],forgeEdges:['blue','blue','purple']}));
 assert.strictEqual(JSON.stringify(imp.forgeEdges),JSON.stringify(['blue','purple']));
 await assert.rejects(()=>game.prepareImport(JSON.stringify({shapes:[],forgeEdges:['pink']})),/forge/);
 // reset clears edges
 game.applyImportedState(imp);
 assert.strictEqual(JSON.stringify(game.state.forgeEdges),JSON.stringify(['blue','purple']));
 game.reset();
 assert.strictEqual(JSON.stringify(game.state.forgeEdges),JSON.stringify([]));
 // --- mixable colours ---
 const board=()=>game.state.shapes.map(s=>s.color+':'+s.sides+':'+s.attributes.join('+')).sort().join(',');
 const put=(color,sides,attrs)=>game.spawnShape(200,200,color,sides,attrs,false);
 const drop=s=>game.checkMerge(s);
 game.reset();
 let a=put('red',2,['mixable']); put('blue',2,['mixable']); drop(a);
 assert.strictEqual(board(),'purple:2:','red+blue mixable -> plain purple');
 game.reset();
 a=put('red',2,['mixable']); put('orange',2,['mixable']); drop(a);
 assert.strictEqual(game.state.shapes.length,2,'adjacent colours do nothing');
 game.reset();
 a=put('red',2,['mixable']); put('green',2,['mixable']); drop(a);
 assert.strictEqual(game.state.shapes.length,2,'opposite colours do nothing');
 game.reset();
 a=put('orange',2,['mixable']); put('green',2,['mixable']); drop(a);
 assert.strictEqual(board(),'yellow:2:','orange+green -> yellow');
 game.reset();
 a=put('red',2,['mixable']); put('red',2,['mixable']); drop(a);
 assert.strictEqual(board(),'red:3:mixable','same colour -> mixable triangle');
 game.reset();
 a=put('red',2,['mixable']); put('red',2,[]); drop(a);
 assert.strictEqual(game.state.shapes.length,2,'mixable + plain same colour: no merge');
 game.reset();
 a=put('red',2,['spawner','mixable']); put('blue',2,['mixable']); drop(a);
 assert.strictEqual(game.state.shapes.length,2,'spawner+mixable never colour-mixes');
 game.reset();
 a=put('red',2,['spawner','mixable']); put('red',2,['spawner','mixable']); drop(a);
 assert.strictEqual(board(),'red:3:spawner+mixable','spawner+mixable merges up with its own kind');
 game.reset();
 a=put('red',3,['mixable']); put('blue',3,['mixable']); drop(a);
 assert.strictEqual(game.state.shapes.length,2,'mixable triangles do not colour-mix');
 game.reset();
 let first=null;
 for(let i=0;i<11;i++){const s=put('yellow',11,[]); if(!first)first=s;}
 drop(first);
 assert.strictEqual(board(),'yellow:2:mixable','11-sided merge wraps to mixable circle');
 // green is just a colour now: no migration
 const g=await game.prepareImport(JSON.stringify({shapes:[{id:'g',x:1,y:1,color:'green',sides:2,attributes:[]}]}));
 assert.strictEqual(g.shapes[0].color,'green','green stays green');
 // stats show six colours
 game.counter.renderStats();
 assert.strictEqual(game.counter.overlay.children.length,6,'six stat columns');
 game.reset();
 // --- forge wheel ---
 const wheelEvent=(x,y,ts)=>({clientX:x,clientY:y,pointerId:7,timeStamp:ts,stopPropagation(){}});
 const spinWheel=(ui,stepMs)=>{
   // overlay stub rect is 0..100, centre 50,50; walk the rim clockwise
   ui.onWheelDown(wheelEvent(95,50,0));
   const pts=[[50,95],[5,50],[50,5],[95,50]];
   pts.forEach(([x,y],i)=>ui.onWheelMove(wheelEvent(x,y,(i+1)*stepMs)));
   ui.onWheelUp(wheelEvent(95,50,4*stepMs));
 };
 game.reset();
 game.state.hexSlot={color:'red',sides:6,attributes:[]};
 game.forge.render();
 spinWheel(game.forge,600); // slow full turn: converts, stays seated
 assert.strictEqual(game.state.hexSlot.sides,2,'slow wheel turn converts');
 assert.ok(game.state.hexSlot.attributes.includes('spawner'));
 game.reset();
 game.state.hexSlot={color:'blue',sides:6,attributes:[]};
 game.forge.render();
 const boardBefore=game.state.shapes.length;
 spinWheel(game.forge,30); // fling: converts and ejects onto board
 assert.strictEqual(game.state.hexSlot,null,'flung wheel ejects');
 assert.strictEqual(game.state.shapes.length,boardBefore+1,'ejected shape on board');
 const ejected=game.state.shapes.at(-1);
 assert.strictEqual(ejected.color,'blue');
 assert.strictEqual(ejected.sides,2,'ejected shape is converted circle');
 assert.ok(ejected.attributes.includes('spawner'));
 game.reset();
 game.state.hexSlot={color:'yellow',sides:6,attributes:['spawner']};
 game.forge.render();
 spinWheel(game.forge,30); // spawner hex: absorbed into edge, no eject
 assert.strictEqual(game.state.hexSlot,null);
 assert.ok(game.state.forgeEdges.includes('yellow'),'wheel spin fills forge edge');
 assert.strictEqual(game.state.shapes.length,0,'nothing ejected on upgrade');
 game.reset();
 // dragging a board shape moves it (exercises drop highlights,
 // which touch every panel button)
 const dragged=game.spawnShape(100,100,'red',2,[]);
 game.draggedShape=dragged; game.dragPointerId=9;
 game.dragOffset={x:40,y:40}; game.dragStart={x:100,y:100}; game.dragSource=null;
 game.onPointerMove({clientX:300,clientY:260,pointerId:9});
 assert.strictEqual(dragged.x,260,'drag moves shape x');
 assert.strictEqual(dragged.y,220,'drag moves shape y');
 game.clearDropHighlights();
 game.draggedShape=null;
 game.reset();
 // odd-sided polygons are bounding-box centred, not floating high
 const tri=ctx.__polygonClipPath(3);
 assert.ok(tri.includes('50.0% 12.5%'),'triangle apex shifted down: '+tri);
 assert.ok(tri.includes('87.5%'),'triangle base centred: '+tri);
 const hex=ctx.__polygonClipPath(6);
 assert.ok(hex.includes('50.0% 0.0%'),'hexagon unchanged: '+hex);
console.log('ALL TESTS PASSED');
})().catch(e=>{console.error(e);process.exit(1);});
