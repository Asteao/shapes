// Headless test harness: loads script.js in a stub DOM and drives the
// game's own functions. Run with: node tests/test-game.js
const fs=require('fs'), vm=require('vm'), assert=require('assert');
class El{
 constructor(tag='div'){this.tagName=tag;this.children=[];this.style={setProperty(k,v){this[k]=v;}};this.dataset={};this._classes=new Set(['hidden']);this.listeners={};this.textContent='';this._innerHTML='';this.scrollTop=0;}
 get classList(){const s=this._classes;return{add:(...c)=>c.forEach(x=>s.add(x)),remove:(...c)=>c.forEach(x=>s.delete(x)),toggle:(c,f)=>{f===undefined?(s.has(c)?s.delete(c):s.add(c)):(f?s.add(c):s.delete(c))},contains:c=>s.has(c)};}
 set innerHTML(v){this._innerHTML=v;if(v===''){this.children=[];this.scrollTop=0;}}
 get innerHTML(){return this._innerHTML;}
 appendChild(c){c.parent=this;this.children.push(c);return c;}
 addEventListener(t,f){(this.listeners[t]??=[]).push(f);}
 setAttribute(k,v){(this.attrs??={})[k]=v;if(k==='class')v.split(' ').forEach(c=>this._classes.add(c));}
 remove(){this.removed=true;if(this.parent){const i=this.parent.children.indexOf(this);if(i>-1)this.parent.children.splice(i,1);}}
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
 console, queueMicrotask, URLSearchParams, Math, JSON, Date, Set, Map, CompressionStream, DecompressionStream, Blob, Response, btoa, atob, Uint8Array,
 window:{location:{search:''},innerWidth:800,innerHeight:600,addEventListener(){}},
 document:{body:new El('body'),getElementById:id=>byId[id]??=new El(),createElement:t=>new El(t),addEventListener(){},visibilityState:'visible'},
 localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},
 navigator:{clipboard:{writeText:async t=>{if(clipboardFail)throw new Error('denied');clipboardText=t;}}},
 alert:m=>alerts.push(m),
 prompt:(m,d)=>{prompts.push([m,d]);return promptAnswer;},
 confirm:m=>{confirms.push(m);return confirmAnswer;},
 setInterval:()=>1,clearInterval:()=>{},setTimeout:(f,ms)=>setTimeout(f,ms),clearTimeout:(id)=>clearTimeout(id),
};
ctx.globalThis=ctx;
vm.createContext(ctx);
const code=fs.readFileSync(__dirname + '/../script.js','utf8')+';globalThis.__game=game;globalThis.__polygonClipPath=polygonClipPath;';
vm.runInContext(code,ctx);
const game=ctx.__game;
// #game-container must not create a stacking context (no z-index),
// or board elements can never render above the UI layers — the
// forged bot in the wheel and the hungry shape vanished under it.
const css=fs.readFileSync(__dirname + '/../style.css','utf8');
const cssNoComments=css.replace(/\/\*[\s\S]*?\*\//g,'');
assert.ok(!/#game-container\s*\{[^}]*z-index\s*:/.test(cssNoComments),
  'game container has no z-index stacking context');
// Radial menu bounds are the circle, not its square layer box:
// the segments layer passes taps through, the paths take them.
assert.ok(/\.radial-segments\s*\{[^}]*pointer-events:\s*none/.test(cssNoComments),
  'radial segments layer passes corner taps through');
assert.ok(/\.radial-segment\s*\{[^}]*pointer-events:\s*auto/.test(cssNoComments),
  'radial segment paths take pointer events');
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
  stats:{'green|2|':5,'yellow|2|':1},lastActiveTime:1000,
  rngSlots:[{color:'green',sides:2,attributes:['spawner']},null,null],
  hexSlot:{color:'red',sides:6,attributes:[]},trashSlot:null});
 const before=Date.now();
 const imported=await game.prepareImport(old);
 assert.strictEqual(imported.shapes.length,4);
 assert.strictEqual(new Set(imported.shapes.map(s=>s.id)).size,4,'ids re-keyed');
 assert.strictEqual(imported.shapes[0].color,'green','green stays green');
 assert.strictEqual(imported.stats['green|2|'],5);
 assert.strictEqual(imported.rngSlots.length,3);
 assert.ok(imported.lastActiveTime>=before,'no offline-spawn debt');
 const stateRef=game.state;
 game.applyImportedState(imported);
 assert.strictEqual(game.state,stateRef,'state object identity kept for UI refs');
 assert.strictEqual(game.slots.state,game.state);
 assert.strictEqual(game.runtimeShapes.size,4);
 await Promise.resolve(); // saves coalesce into one microtask write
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
 // repeat colour: comes back out as a spawner hexagon
 game.state.hexSlot={color:'red',sides:6,attributes:['spawner']};
 game.forge.render(); game.forge.animateConversion();
 await sleep(550);
 assert.strictEqual(game.state.hexSlot.sides,6,'repeat red stays a hexagon');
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
 for(let i=0;i<9;i++){const s=put('yellow',9,[]); if(!first)first=s;}
 drop(first);
 assert.strictEqual(board(),'yellow:2:mixable','9-sided merge wraps to mixable circle');
 // green is just a colour now: no migration
 const g=await game.prepareImport(JSON.stringify({shapes:[{id:'g',x:1,y:1,color:'green',sides:2,attributes:[]}]}));
 assert.strictEqual(g.shapes[0].color,'green','green stays green');
 // stats and bank slots show only seen colours; Now counts the
 // board, Total is cumulative, attributes are separate pages
 game.reset();
 const statCols=()=>game.counter.overlay.children
   .filter(el=>el._classes.has('stat-column'));
 game.counter.renderStats();
 assert.strictEqual(statCols().length,3,'three primary stat columns');
 assert.ok(game.counter.overlay.style.gridTemplateColumns
   .startsWith('repeat(3,'),'explicit grid columns span the panel');
 assert.strictEqual(Object.keys(game.counter.bankSlotEls).length,3,
   'three primary bank slots');
 game.state.recordSeen({color:'green',sides:2,attributes:[]});
 game.counter.renderStats();
 assert.strictEqual(statCols().length,4,'seen secondary colour gets a column');
 assert.ok(game.counter.bankSlotEls.green,'seen colour gets a bank slot');
 game.reset();
 game.spawnShape(100,100,'red',2,[],false);
 game.spawnShape(220,100,'red',2,[],false);
 game.spawnShape(340,100,'red',6,['spawner'],false);
 game.counter.statsView='now'; game.counter.statsAttr='';
 assert.strictEqual(game.counter.statsCounts().get('red').get(2),2,
   'Now counts plain board shapes');
 assert.strictEqual(game.counter.statsCounts().get('red').get(6),undefined,
   'Now plain page excludes spawner shapes');
 game.counter.statsAttr='spawner';
 assert.strictEqual(game.counter.statsCounts().get('red').get(6),1,
   'spawner page counts spawner shapes');
 game.counter.statsView='total';
 assert.strictEqual(game.counter.statsCounts().get('red').get(6),1,
   'Total counts cumulative spawner shapes by attribute');
 assert.strictEqual(game.state.stats['red|2|'],2,'cumulative plain key');
 assert.strictEqual(game.state.stats['red|6|spawner'],1,
   'cumulative spawner key');
 game.counter.statsView='now'; game.counter.statsAttr='';
 // trash: first press opens for rescue, second press deletes
 game.reset();
 game.state.trashSlot={color:'red',sides:6,attributes:['spawner']};
 game.trashUI.render();
 game.trashUI.overlay.classList.add('hidden');
 game.trashUI.onButtonPress();
 assert.ok(!game.trashUI.overlay.classList.contains('hidden'),
   'first trash press opens the panel');
 assert.ok(game.state.trashSlot,'shape survives the opening press');
 game.trashUI.onButtonPress();
 await new Promise(r=>setTimeout(r,500));
 assert.strictEqual(game.state.trashSlot,null,
   'second trash press deletes');
 // bots in the trash behave like regular shapes: sit, pulse,
 // rescue with program intact, delete only on the second press
 game.reset();
 const trashBot=game.addBot(300,300);
 trashBot.data.program={color:'red',sides:6,attributes:[],
   destX:400,destY:400,destType:'forge'};
 game.botPress={bot:trashBot,pointerId:7,moved:true,
   startX:340,startY:340,offsetX:40,offsetY:40};
 game.draggedBot=trashBot;
 game.onPointerUp({clientX:50,clientY:50,pointerId:7});
 assert.strictEqual(game.state.bots.length,0,'bot leaves the board');
 assert.ok(game.state.trashBot,'bot sits in the trash, not deleted');
 assert.strictEqual(game.state.trashBot.program.destType,'forge',
   'program kept in the trash');
 game.trashUI.overlay.classList.add('hidden');
 game.trashUI.onButtonPress();
 assert.ok(!game.trashUI.overlay.classList.contains('hidden'),
   'first press opens for bot rescue');
 assert.ok(game.state.trashBot,'bot survives the opening press');
 // rescue: drag it back out
 game.onTrashShapeDown({clientX:50,clientY:50,pointerId:8,
   stopPropagation(){}});
 game.onPointerMove({clientX:400,clientY:300,pointerId:8});
 assert.strictEqual(game.state.trashBot,null,'rescue empties the trash');
 assert.strictEqual(game.state.bots.length,1,'bot back on the board');
 assert.strictEqual(game.state.bots[0].program.destType,'forge',
   'rescued bot keeps its program');
 game.onPointerUp({clientX:400,clientY:300,pointerId:8});
 game.closeRadialMenu();
 // delete path: second press with panel open
 game.state.trashBot={program:null};
 game.trashUI.render();
 game.trashUI.overlay.classList.remove('hidden');
 game.trashUI.onButtonPress();
 await new Promise(r=>setTimeout(r,500));
 assert.strictEqual(game.state.trashBot,null,
   'second press deletes the trash bot');
 // a shape dropped on a trash holding a bot is refused, like a bot
 // dropped on a trash holding a shape: one occupant at a time, so
 // nothing hides behind the bot preview
 game.state.trashBot={program:null};
 game.trashUI.render();
 const refusedShape=game.spawnShape(300,300,'blue',3,[],false);
 game.draggedShape=refusedShape; game.dragPointerId=9;
 game.dragOffset={x:40,y:40}; game.dragStart={x:300,y:300};
 game.dragSource=null;
 // stub geometry overlaps every panel; isolate the trash drop
 const realSlotsCheck=game.slots.checkDrop;
 game.slots.checkDrop=()=>-1;
 game.onPointerUp({clientX:50,clientY:50,pointerId:9});
 game.slots.checkDrop=realSlotsCheck;
 assert.strictEqual(game.state.trashSlot,null,
   'shape cannot enter a trash holding a bot');
 assert.ok(game.runtimeShapes.has(refusedShape.id),
   'refused shape stays on the board');
 // a save that already holds both (made before the refusal) deletes
 // what the panel shows — the bot — not the hidden shape
 game.state.trashSlot={color:'red',sides:6,attributes:[]};
 game.trashUI.render();
 game.trashUI.overlay.classList.remove('hidden');
 game.trashUI.onButtonPress();
 await new Promise(r=>setTimeout(r,500));
 assert.strictEqual(game.state.trashBot,null,
   'delete press removes the shown bot');
 assert.ok(game.state.trashSlot,'hidden shape survives to be shown next');
 // a hungry feeder with nothing to fetch waits close beside the
 // hungry shape (centres 90px apart), following its wander
 game.reset();
 game.addHungry(300,300);
 const followBot=game.addBot(100,100);
 followBot.data.program={color:'red',sides:9,attributes:[],
   destX:340,destY:340,destType:'hungry'};
 game.planBot(followBot,true);
 assert.strictEqual(followBot.data.x,390,
   'feeder waits 90px centre-to-centre from the hungry shape');
 assert.strictEqual(followBot.data.y,300);
 // pressing a carrying bot drops its shape right away
 game.reset();
 const pressBot=game.addBot(300,300);
 const pressCarried=game.spawnShape(300,300,'red',2,[],false);
 pressBot.carryingId=pressCarried.id;
 pressBot.phase='carry';
 pressCarried.element.classList.add('carried-shape');
 game.onPointerDown({clientX:340,clientY:340,pointerId:11,
   target:{closest:(sel)=>sel==='.bot-shape'
     ? {dataset:{botId:pressBot.data.id}} : null}});
 assert.strictEqual(pressBot.carryingId,null,
   'press drops the carried shape immediately');
 assert.ok(!pressCarried.element.classList.contains('carried-shape'),
   'dropped shape is clickable again');
 assert.strictEqual(pressCarried.x,300,'shape drops where the bot stands');
 game.onPointerUp({clientX:340,clientY:340,pointerId:11});
 game.closeRadialMenu();
 // a newly programmed bot pauses one tick before proceeding, so
 // it never flies to its target on a stale animation clock
 game.reset();
 const holdShape=game.spawnShape(500,100,'red',2,[],false);
 const holdBot=game.addBot(100,100);
 game.setBotProgram(holdBot,{color:'red',sides:2,attributes:[],
   destX:600,destY:400});
 game.planBot(holdBot,false);
 assert.strictEqual(holdBot.phase,'idle',
   'programmed bot holds instead of moving instantly');
 assert.strictEqual(holdBot.data.x,100,'held bot stays put');
 game.botTick(false);
 assert.strictEqual(holdBot.phase,'fetch',
   'held bot proceeds at the next tick');
 assert.strictEqual(holdBot.fromX,100,'move starts from the bot');
 // returning to the game holds a mid-move bot, then restarts its
 // move from where it is with a fresh clock
 holdBot.data.x=300; holdBot.animStart=Date.now()-99999;
 game.holdAllBots();
 game.botTick(false);
 assert.strictEqual(holdBot.fromX,300,
   'mid-move hold restarts from current position');
 assert.ok(Date.now()-holdBot.animStart<1000,
   'animation clock is fresh after the hold');
 // spawner as a bot destination: deposit into a free slot, or
 // sit under the spawner holding the shape until one frees up
 game.reset();
 game.state.rngSlots=[{color:'red',sides:2,attributes:['spawner']},
   null,{color:'yellow',sides:2,attributes:['spawner']}];
 const slotBot=game.addBot(300,300);
 game.destinationPick={botId:slotBot.data.id,
   program:{color:'blue',sides:6,attributes:['spawner']}};
 assert.ok(game.pickSpawnerDestination(),'spawner pick accepted');
 assert.strictEqual(slotBot.data.program.destType,'spawner');
 slotBot.holdTicks=0;
 const slotShape=game.spawnShape(300,300,'blue',6,['spawner'],false);
 slotBot.carryingId=slotShape.id;
 game.botDrop(slotBot,true);
 assert.strictEqual(game.state.rngSlots[1].color,'blue',
   'bot deposits into the empty slot');
 assert.strictEqual(slotBot.carryingId,null);
 // full spawner: bot waits under it holding the shape
 const waitShape=game.spawnShape(300,300,'blue',6,['spawner'],false);
 slotBot.carryingId=waitShape.id;
 slotBot.data.x=10; slotBot.data.y=110; // under the spawner button
 game.botDrop(slotBot,false);
 assert.strictEqual(slotBot.phase,'wait','full spawner: bot waits');
 assert.strictEqual(slotBot.carryingId,waitShape.id,
   'waiting bot keeps holding its shape');
 game.state.rngSlots[0]=null;
 game.botTick(false); // wait expires, deposits now a slot is free
 assert.strictEqual(game.state.rngSlots[0].color,'blue',
   'waiting bot deposits when a slot frees up');
 assert.strictEqual(slotBot.carryingId,null);
 // trash as a bot destination: shape goes in the trash (not
 // deleted), or the bot waits right above it until it is empty
 game.reset();
 const trashBotDest=game.addBot(300,300);
 game.destinationPick={botId:trashBotDest.data.id,
   program:{color:'red',sides:2,attributes:[]}};
 assert.ok(game.pickTrashDestination(),'trash pick accepted');
 assert.strictEqual(trashBotDest.data.program.destType,'trash');
 trashBotDest.holdTicks=0;
 const trashShape=game.spawnShape(300,300,'red',2,[],false);
 trashBotDest.carryingId=trashShape.id;
 game.botDrop(trashBotDest,true);
 assert.ok(game.state.trashSlot,'shape sits in the trash');
 assert.strictEqual(game.state.trashSlot.color,'red');
 assert.strictEqual(trashBotDest.carryingId,null);
 // trash full: bot waits above it holding the next shape
 const trashShape2=game.spawnShape(300,300,'red',2,[],false);
 trashBotDest.carryingId=trashShape2.id;
 game.botDrop(trashBotDest,false);
 assert.strictEqual(trashBotDest.phase,'wait','full trash: bot waits');
 assert.strictEqual(trashBotDest.carryingId,trashShape2.id);
 game.state.trashSlot=null; game.trashUI.render();
 game.botTick(false);
 assert.ok(game.state.trashSlot,'waiting bot trashes when empty');
 assert.strictEqual(trashBotDest.carryingId,null);
 // live stats: the per-tick rebuild must not reset the panel's
 // scroll position or eat a tap by replacing the tab under the
 // player's finger — refresh defers while a finger is on it
 game.reset();
 game.counter.overlay.classList.remove('hidden');
 game.counter.renderStats();
 game.counter.overlay.scrollTop=120;
 game.counter.renderStats();
 assert.strictEqual(game.counter.overlay.scrollTop,120,
   'live re-render keeps scroll position');
 const tabBefore=game.counter.overlay.children[0];
 for(const f of game.counter.overlay.listeners.pointerdown||[])
   f({pointerId:21});
 game.counter.scheduleStatsRefresh();
 await sleep(50);
 assert.strictEqual(game.counter.overlay.children[0],tabBefore,
   'refresh deferred while finger on panel');
 for(const f of game.counter.overlay.listeners.pointerup||[])
   f({pointerId:21});
 await sleep(50);
 assert.notStrictEqual(game.counter.overlay.children[0],tabBefore,
   'deferred refresh runs after finger lifts');
 game.counter.overlay.classList.add('hidden');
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
 // repeat spawner hex (edge already filled) comes back out as a
 // spawner hexagon, and stops awaiting conversion once seated
 game.reset();
 game.state.forgeEdges=['red'];
 game.state.hexSlot={color:'red',sides:6,attributes:['spawner']};
 game.forge.render();
 spinWheel(game.forge,600);
 assert.strictEqual(game.state.hexSlot.sides,6,
   'repeat spawner hex stays a hexagon');
 assert.ok(game.state.hexSlot.attributes.includes('spawner'));
 assert.ok(!game.forge.awaitingConversion,
   'converted repeat hex no longer awaits conversion');
 game.reset();
 game.state.forgeEdges=['red'];
 game.state.hexSlot={color:'red',sides:6,attributes:['spawner','mixable']};
 game.forge.render();
 spinWheel(game.forge,30); // fling: ejected unchanged
 assert.strictEqual(game.state.hexSlot,null,'flung repeat hex ejects');
 const repeatOut=game.state.shapes.at(-1);
 assert.strictEqual(repeatOut.sides,6,'ejected repeat shape is a hexagon');
 assert.deepStrictEqual([...repeatOut.attributes].sort(),
   ['mixable','spawner'],'attributes preserved');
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
 // --- bot shapes ---
 game.reset();
 game.state.forgeEdges=['red','blue','yellow'];
 assert.ok(game.forge.formulaActive,'formula active with primary edges');
 assert.strictEqual(game.forge.feedFormula({color:'orange',sides:6,attributes:[]},'red'),false,'wrong colour refused');
 assert.strictEqual(game.forge.feedFormula({color:'blue',sides:6,attributes:[]},'red'),false,'hex in wrong slot refused');
 assert.strictEqual(game.forge.feedFormula({color:'red',sides:6,attributes:['spawner']},'red'),false,'spawner hex refused');
 assert.ok(game.forge.feedFormula({color:'red',sides:6,attributes:[]},'red'));
 assert.ok(game.forge.feedFormula({color:'blue',sides:6,attributes:[]},'blue'));
 assert.ok(!game.forge.formulaReady);
 assert.ok(game.forge.feedFormula({color:'yellow',sides:6,attributes:[]},'yellow'));
 assert.ok(game.forge.formulaReady,'formula ready with three plain hexes');
 // fed hexes can be pulled back out of their slots
 game.onFormulaShapeDown('red',{clientX:0,clientY:0,pointerId:1,isPrimary:true});
 game.beginExtraction({clientX:200,clientY:200,pointerId:1});
 assert.ok(!game.state.formulaFed.includes('red'),'red hex removed from formula slot');
 assert.ok(game.draggedShape && game.draggedShape.color==='red' && game.draggedShape.sides===6,
   'extracted hex is being dragged');
 game.cancelDrag();
 assert.ok(game.state.formulaFed.includes('red'),'cancelled extraction returns hex to slot');
 game.forge.forgeBot();
 assert.strictEqual(game.state.bots.length,1,'bot forged');
 assert.strictEqual(game.state.forgeEdges.length,0,'primary edges consumed');
 assert.strictEqual(game.state.formulaFed.length,0,'fed hexes consumed');
 assert.strictEqual(game.state.botInForge,game.state.bots[0].id,'bot spawns in forge centre slot');
 const bot=[...game.bots.values()][0];
 game.leaveForge(bot);
 assert.strictEqual(game.state.botInForge,null,'moving bot off slot restores hex slot');
 // program: gather plain red circles to (500,400); two circles merge there
 const c1=game.spawnShape(100,100,'red',2,[],false);
 const c2=game.spawnShape(500,400,'red',2,[],false);
 game.setBotProgram(bot,{color:'red',sides:2,attributes:[],destX:500,destY:400});
 game.botTick(true); // plan + fetch start (instant: arrives)
 assert.strictEqual(bot.phase,'fetch');
 game.botTick(true); // pickup, carry starts
 assert.strictEqual(bot.phase,'carry');
 assert.strictEqual(bot.carryingId,c1.id,'nearest red circle picked up');
 game.botTick(true); // carry tick 1
 assert.strictEqual(bot.phase,'carry');
 game.botTick(true); // drop at destination, merges with c2, re-plans
 assert.ok(!game.state.shapes.some(s=>s.id===c1.id),'delivered circle merged away');
 assert.ok(game.state.shapes.some(s=>s.color==='red'&&s.sides===3),'red triangle at destination');
 // no match: bot returns home and waits
 for(let i=0;i<4;i++) game.botTick(true);
 assert.strictEqual(bot.phase,'idle','bot waits at destination with no match');
 // radial menu: undiscovered mixable leaves a gap option
 game.openRadialMenu(bot);
 const options=game.radialMenuEl.children.filter(el=>el._classes.has('radial-option'));
 assert.strictEqual(options.length,8+6+3,'three rings of options');
 // outer ring spans the full circle: last side option (9) sits
 // upper-left at 225deg, not leaving a two-segment gap
 assert.ok(Math.abs(parseFloat(options[7].style.left)+113.1)<0.2 &&
   Math.abs(parseFloat(options[7].style.top)+113.1)<0.2,
   'outer ring options divide the full circle');
 assert.ok(options.some(el=>el._classes.has('undiscovered')),'undiscovered options are gaps');
 game.closeRadialMenu();
 // radial menu stays on screen: corner bot clamps the centre inward
 const cornerBot=game.addBot(0,0);
 game.openRadialMenu(cornerBot);
 assert.strictEqual(game.radialMenuEl.style.left,'192px','menu centre clamped from left edge');
 assert.strictEqual(game.radialMenuEl.style.top,'192px','menu centre clamped from top edge');
 assert.strictEqual(game.radialMenuEl.style.transform,'','no scaling on a wide screen');
 game.closeRadialMenu();
 // narrow phone: 368px menu scales to fit 360px with an 8px margin
 ctx.window.innerWidth=360; ctx.window.innerHeight=780;
 cornerBot.data.x=320; cornerBot.data.y=700;
 game.openRadialMenu(cornerBot);
 assert.strictEqual(game.radialMenuEl.style.left,'180px','menu centred on a 360px screen');
 assert.strictEqual(game.radialMenuEl.style.top,'600px','menu centre clamped from bottom edge');
 assert.strictEqual(game.radialMenuEl.style.transform,'scale(0.935)','menu scaled to fit phone width');
 game.closeRadialMenu();
 ctx.window.innerWidth=800; ctx.window.innerHeight=600;
 game.removeBot(cornerBot);
 // radial pause button: clears the program, drops carried shape,
 // menu stays open; absent when there is no program
 const pauseBot=game.addBot(300,300);
 game.openRadialMenu(pauseBot);
 assert.ok(!game.radialMenuEl.children.some(el=>el._classes.has('radial-pause')),
   'no pause button without a program');
 game.closeRadialMenu();
 game.setBotProgram(pauseBot,{color:'red',sides:2,attributes:[],destX:600,destY:500});
 const carried=game.spawnShape(300,300,'red',2,[],false);
 pauseBot.carryingId=carried.id;
 carried.element.style.transition='none'; // as botPickup leaves it
 pauseBot.el.style.setProperty('--bot-rotate','18deg'); // mid-move travel tilt
 game.openRadialMenu(pauseBot);
 assert.strictEqual(pauseBot.el.style['--bot-rotate'],'0deg','menu opens on an upright bot');
 pauseBot.el.style.setProperty('--bot-rotate','18deg');
 const pauseBtn=game.radialMenuEl.children.find(el=>el._classes.has('radial-pause'));
 assert.ok(pauseBtn,'pause button shown for a programmed bot');
 for(const f of pauseBtn.listeners.click) f({stopPropagation(){}});
 assert.strictEqual(pauseBot.data.program,null,'pause clears the program');
 assert.strictEqual(pauseBot.carryingId,null,'pause drops the carried shape');
 assert.strictEqual(carried.element.style.transition,'','dropped shape regains its transition');
 assert.strictEqual(pauseBot.el.style['--bot-rotate'],'0deg','stopped bot sits upright, not frozen mid-tilt');
 assert.ok(game.radialMenuEl,'menu stays open after pausing');
 assert.ok(!game.radialMenuEl.children.some(el=>el._classes.has('radial-pause')),
   'pause button gone once stopped');
 game.closeRadialMenu();
 // trashing a bot mid-carry likewise restores the shape it drops
 pauseBot.carryingId=carried.id;
 carried.element.style.transition='none';
 game.removeBot(pauseBot);
 // bot targeting uses live positions: flying shapes are skipped, a
 // target that moved mid-fetch is not teleported into the bot's grip,
 // and the forge shape is fetched from the wheel centre
 game.reset();
 const flyBot=game.addBot(300,300);
 game.setBotProgram(flyBot,{color:'red',sides:2,attributes:['spawner'],destX:600,destY:500});
 const flying=game.spawnShape(100,100,'red',2,['spawner'],false);
 game.flyingShapes.set(flying,{}); flying.element.classList.add('flying');
 assert.strictEqual(game.botCandidates(flyBot).length,0,'flying shape is not a candidate');
 game.flyingShapes.delete(flying); flying.element.classList.remove('flying');
 flying.setPosition(500,100); // settled elsewhere; save still says 100,100
 const cands=game.botCandidates(flyBot);
 assert.strictEqual(cands.length,1,'settled shape is a candidate');
 assert.strictEqual(cands[0].x,500,'candidate uses live position, not saved launch point');
 // only the nearest candidate is returned, however many match
 const nearer=game.spawnShape(320,320,'red',2,['spawner'],false);
 const nearest=game.botCandidates(flyBot);
 assert.strictEqual(nearest.length,1,'nearest-only candidate list');
 assert.strictEqual(nearest[0].id,nearer.id,'nearest matching shape wins');
 game.removeShape(nearer);
 flyBot.targetId=flying.id;
 game.botPickup(flyBot,true);
 assert.strictEqual(flyBot.carryingId,null,'moved target is not teleported to the bot');
 assert.strictEqual(flying.x,500,'moved target stays where it is');
 flying.setPosition(560,460); // at the destination: left alone
 game.state.hexSlot={color:'red',sides:2,attributes:['spawner']};
 game.forge.btn.getBoundingClientRect=()=>({left:700,top:500,width:50,height:50});
 const forgeCand=game.botCandidates(flyBot).find(c=>c.id==='forge');
 assert.ok(forgeCand,'seated forge shape is a candidate');
 assert.strictEqual(forgeCand.x,10,'forge shape fetched from wheel centre x');
 assert.strictEqual(forgeCand.y,10,'forge shape fetched from wheel centre y');
 delete game.forge.btn.getBoundingClientRect;
 game.state.hexSlot=null;
 game.removeBot(flyBot);
 // instant (offline) launch resolves its flight synchronously, so
 // catch-up ticks don't stack circles at the wheel centre
 game.reset();
 game.ejectFromForge({color:'red',sides:2,attributes:['spawner']},800,0,400,300,true);
 const landed=game.state.shapes[0];
 assert.ok(landed.x>500,'instant flight lands away from the launch point');
 assert.strictEqual(landed.y,260,'instant flight keeps its line');
 const landedShape=game.runtimeShapes.get(landed.id);
 assert.ok(!landedShape.element.classList.contains('flying'),'instant flight is not left flying');
 assert.strictEqual(landedShape.x,landed.x,'saved position matches landing spot');
 assert.strictEqual(carried.element.style.transition,'','shape dropped by a trashed bot regains its transition');
 // forge destination: bot delivers a hexagon, wheel auto-spins and
 // launches the converted spawner circle
 game.reset();
 const fb=game.addBot(300,300);
 game.spawnShape(100,100,'red',6,[],false);
 game.setBotProgram(fb,{color:'red',sides:6,attributes:[],destX:50,destY:50,destType:'forge'});
 for(let i=0;i<4;i++) game.botTick(true);
 assert.strictEqual(game.state.hexSlot,null,'delivered hex converted and launched');
 assert.ok(game.state.shapes.some(s=>s.color==='red'&&s.sides===2&&s.attributes.includes('spawner')),
   'spawner circle launched from forge');
 // auto-spin panel: opens to show the spin, closes again if it was
 // closed before; stays open if the player already had it open
 game.reset();
 game.state.hexSlot={color:'red',sides:6,attributes:[]};
 game.forge.render();
 game.forge.overlay.classList.add('hidden');
 game.forge.autoSpinLaunch(false);
 assert.ok(!game.forge.overlay.classList.contains('hidden'),'auto-spin opens the panel');
 await new Promise(r=>setTimeout(r,700));
 assert.ok(game.forge.overlay.classList.contains('hidden'),'panel closes after auto-spin');
 assert.strictEqual(game.state.hexSlot,null,'hex converted and launched');
 game.state.hexSlot={color:'blue',sides:6,attributes:[]};
 game.forge.render();
 game.forge.overlay.classList.remove('hidden');
 game.forge.autoSpinLaunch(false);
 await new Promise(r=>setTimeout(r,700));
 assert.ok(!game.forge.overlay.classList.contains('hidden'),'panel stays open if it was open');
 game.forge.overlay.classList.add('hidden');
 // forge busy: bot holds the hexagon and retries instead of dropping it
 game.reset();
 const wb=game.addBot(300,300);
 game.state.hexSlot={color:'blue',sides:6,attributes:[]};
 game.forge.render();
 const whex=game.spawnShape(100,100,'red',6,[],false);
 game.setBotProgram(wb,{color:'red',sides:6,attributes:[],destX:50,destY:50,destType:'forge'});
 for(let i=0;i<4;i++) game.botTick(true);
 assert.strictEqual(wb.phase,'wait','bot waits while forge is occupied');
 assert.strictEqual(wb.carryingId,whex.id,'bot keeps holding the hexagon');
 game.state.hexSlot=null; game.forge.render();
 game.botTick(true);
 assert.strictEqual(game.state.hexSlot,null,'held hex delivered once forge frees up');
 assert.ok(game.state.shapes.some(s=>s.color==='red'&&s.sides===2&&s.attributes.includes('spawner')),
   'held hex converted and launched');
 // tapping the forge button while picking a destination selects the forge
 game.reset();
 const pb=game.addBot(300,300);
 game.destinationPick={botId:pb.data.id,program:{color:'red',sides:6,attributes:[]}};
 for(const f of byId['hexagon-btn'].listeners.click) f({stopPropagation(){}});
 assert.strictEqual(pb.data.program.destType,'forge','forge button tap sets forge destination');
 // offline: ticks step spawns and bots, capped
 game.reset();
 const ob=game.addBot(0,0);
 game.spawnShape(100,100,'blue',2,[],false);
 game.setBotProgram(ob,{color:'blue',sides:2,attributes:[],destX:600,destY:500});
 game.state.lastActiveTime=Date.now()-60*60*1000; // an hour away
 game.processOfflineSpawns();
 assert.ok(game.state.shapes.some(s=>s.color==='blue'&&Math.abs(s.x-560)<1),
   'offline bot delivered blue circle to destination');
 // destination off-screen resets program on rehydrate
 game.state.bots[0].program.destX=99999;
 game.rehydrateBots();
 assert.strictEqual(game.state.bots[0].program,null,'off-screen destination resets program');
 // offline cap is 1 hour: two hours away steps 1200 ticks, no more
 game.reset();
 let offlineTicks=0;
 const realTick=game.tick.bind(game);
 game.tick=(instant)=>{offlineTicks++; realTick(instant);};
 game.state.lastActiveTime=Date.now()-2*60*60*1000;
 game.processOfflineSpawns();
 game.tick=realTick;
 assert.strictEqual(offlineTicks,1200,'offline processing capped at 1 hour of ticks');
 // spawner button is a live miniature of the slots, dash for empty
 game.state.rngSlots=[{color:'red',sides:6,attributes:['spawner']},null,
   {color:'blue',sides:3,attributes:[]}];
 game.slots.render();
 const diceBtn=byId['dice-btn'];
 assert.strictEqual(diceBtn.children.length,3,'button shows one icon per slot');
 assert.ok(diceBtn.children[0]._classes.has('slot-icon')&&
   diceBtn.children[0]._classes.has('spawner'),'first icon is the red spawner hexagon');
 assert.ok(diceBtn.children[1]._classes.has('slot-icon-empty')&&
   diceBtn.children[1].textContent==='–','empty slot shows a dash');
 assert.ok(diceBtn.children[2]._classes.has('slot-icon')&&
   !diceBtn.children[2]._classes.has('spawner'),'third icon is the plain blue triangle');
 game.slots.clearSlot(0);
 assert.ok(byId['dice-btn'].children[0]._classes.has('slot-icon-empty'),
   'clearing a slot updates the button to a dash');
 // resize clamping pulls off-screen shapes and bots back into view
 game.reset();
 const off=game.spawnShape(2000,-50,'red',2,[],false);
 const inView=game.spawnShape(100,100,'blue',2,[],false);
 const ob2=game.addBot(1500,900);
 game.clampIntoView();
 assert.strictEqual(off.x,720,'off-screen shape clamped to right edge');
 assert.strictEqual(off.y,0,'off-screen shape clamped to top edge');
 assert.strictEqual(game.state.shapes.find(s=>s.id===off.id).x,720,
   'clamped position saved');
 assert.strictEqual(inView.x,100,'in-view shape untouched');
 assert.strictEqual(ob2.data.x,720,'off-screen bot clamped to right edge');
 assert.strictEqual(ob2.data.y,520,'off-screen bot clamped to bottom edge');
 // a bot destination off-screen after a resize clamps to the edge too,
 // so the bot does not carry shapes back out of view
 game.setBotProgram(ob2,{color:'red',sides:2,attributes:[],destX:2000,destY:-50});
 game.clampIntoView();
 assert.strictEqual(ob2.data.program.destX,760,'destination clamped to right edge');
 assert.strictEqual(ob2.data.program.destY,40,'destination clamped to top edge');
 // spawner+mixable slot spawns mixable shapes; plain spawner spawns plain
 game.reset();
 game.state.rngSlots=[0,1,2].map(()=>({color:'red',sides:2,attributes:['spawner','mixable']}));
 game.spawnRoll();
 assert.strictEqual(game.state.shapes.length,1,'spawner+mixable slot spawned');
 assert.deepStrictEqual(game.state.shapes[0].attributes,['mixable'],
   'spawned shape is mixable, not spawner');
 game.reset();
 game.state.rngSlots=[0,1,2].map(()=>({color:'red',sides:2,attributes:['spawner']}));
 game.spawnRoll();
 assert.deepStrictEqual(game.state.shapes[0].attributes,[],
   'plain spawner slot spawns plain shape');
 // --- hungry shape ---
 game.reset();
 // origin: 3rd bot consumes a forge-destination bot
 const hb1=game.addBot(100,100), hb2=game.addBot(200,100);
 game.setBotProgram(hb1,{color:'red',sides:6,attributes:[],destX:50,destY:550,destType:'forge'});
 game.state.botsCrafted=2;
 game.forgeBotResult(400,300);
 assert.ok(game.state.hungry,'hungry shape arrived at 3rd bot');
 assert.strictEqual(game.state.bots.length,1,'forge bot consumed, no new bot');
 assert.ok(game.state.bots[0].id===hb2.data.id,'other bot survives');
 assert.ok(game.state.hungry.menu.length>=4&&game.state.hungry.menu.length<=12,
   'menu length 4..12');
 // menu cravings are seen + affordable
 const budget=game.menuBudget();
 game.state.hungry.menu.forEach(item=>{
   assert.ok(game.state.seen.colors.includes(item.color),'craving colour seen');
   assert.ok(game.state.seen.sides.includes(item.sides),'craving sides seen');
 });
 // feeding: matching shape within merging distance is eaten
 const craving=game.state.hungry.menu[0];
 const meal=game.spawnShape(game.state.hungry.x,game.state.hungry.y,
   craving.color,craving.sides,[...craving.attributes],false);
 assert.strictEqual(game.tryFeedHungry(meal,false),true,'craving eaten');
 assert.strictEqual(game.state.hungry.index,1,'gauge advanced one shape');
 assert.strictEqual(game.state.hungry.cooldown,2,'digesting for 2 ticks');
 const nextCraving=game.state.hungry.menu[1];
 const earlyMeal=game.spawnShape(game.state.hungry.x,game.state.hungry.y,
   nextCraving.color,nextCraving.sides,[...nextCraving.attributes],false);
 assert.strictEqual(game.tryFeedHungry(earlyMeal,false),false,
   'refused while cooling down');
 earlyMeal.setPosition(0,0); // out of contact range
 game.tick(false); game.tick(false);
 assert.strictEqual(game.state.hungry.cooldown,0,'ready after 2 ticks');
 // feeding shakes off feeder bots: their programs reset
 const feederBot=game.addBot(600,500);
 game.setBotProgram(feederBot,{color:nextCraving.color,sides:nextCraving.sides,
   attributes:[...nextCraving.attributes],destX:0,destY:0,destType:'hungry'});
 assert.ok(feederBot.data.program,'feeder programmed while ready');
 earlyMeal.setPosition(game.state.hungry.x,game.state.hungry.y);
 assert.strictEqual(game.tryFeedHungry(earlyMeal,false),true,'next craving eaten');
 assert.strictEqual(feederBot.data.program,null,
   'feeder program reset by cooldown');
 // and a feeder can't be programmed mid-cooldown
 game.setBotProgram(feederBot,{color:'red',sides:2,attributes:[],
   destX:0,destY:0,destType:'hungry'});
 assert.strictEqual(feederBot.data.program,null,
   'no programming a feeder during cooldown');
 // wrong shape is not eaten
 const wrong=game.spawnShape(game.state.hungry.x,game.state.hungry.y,
   craving.color==='red'?'blue':'red',2,[],false);
 assert.strictEqual(game.tryFeedHungry(wrong,false),false,'wrong shape refused');
 // reward: downgraded but multiplied, value ratio 2
 const reward=game.buildReward([{color:'red',sides:6,attributes:[]}]);
 assert.strictEqual(reward.length,10,'hexagon returns 10 pentagons');
 assert.ok(reward.every(r=>r.sides===5&&r.color==='red'),'downgraded copies');
 // completing the menu bursts and starts a new menu
 game.state.hungry.menu=[{color:'red',sides:2,attributes:[]}];
 game.state.hungry.index=0;
 game.state.hungry.cooldown=0;
 const beforeBurst=game.state.shapes.length;
 const lastMeal=game.spawnShape(game.state.hungry.x,game.state.hungry.y,'red',2,[],false);
 game.tryFeedHungry(lastMeal,false);
 assert.ok(game.state.shapes.length>beforeBurst,'burst spawned shapes');
 assert.strictEqual(game.state.bursts,1,'burst counted in stats');
 assert.strictEqual(game.state.hungry.index,0,'new menu started');
 assert.strictEqual(game.state.hungry.menu.length,0,
   'no menu until after the burst cooldown');
 assert.strictEqual(game.state.hungry.cooldown,8,'burst cooldown 8 ticks');
 for(let i=0;i<7;i++) game.tick(false);
 assert.strictEqual(game.state.hungry.menu.length,0,
   'still no menu mid-cooldown');
 game.tick(false);
 assert.strictEqual(game.state.hungry.cooldown,0,'burst cooldown over');
 assert.ok(game.state.hungry.menu.length>=4,
   'menu generated after the cooldown');
 // offline completion waits for the player
 game.state.hungry.menu=[{color:'red',sides:2,attributes:[]}];
 game.state.hungry.index=0;
 game.state.hungry.cooldown=0;
 const offMeal=game.spawnShape(game.state.hungry.x,game.state.hungry.y,'red',2,[],false);
 game.tryFeedHungry(offMeal,true);
 assert.ok(game.state.hungry.pendingBurst,'offline burst pending');
 const beforeRelease=game.state.shapes.length;
 game.releasePendingBurst();
 assert.ok(game.state.shapes.length>beforeRelease,'pending burst released');
 assert.strictEqual(game.state.hungry.pendingBurst,null,'pending cleared');
 assert.strictEqual(game.state.hungry.menu.length,0,
   'released burst still waits out its cooldown for a menu');
 game.state.hungry.cooldown=1;
 game.tick(false);
 assert.ok(game.state.hungry.menu.length>=4,
   'menu generated when that cooldown expires');
 // bot destination follows the hungry shape
 game.state.hungry.cooldown=0;
 const feeder=game.addBot(600,100);
 game.setBotProgram(feeder,{color:'red',sides:2,attributes:[],
   destX:0,destY:0,destType:'hungry'});
 const dest=game.botDestination(feeder.data.program);
 assert.strictEqual(dest.x,game.state.hungry.x+40,'hungry destination follows');
 // hungry does not count toward bot cap; reset removes it
 game.reset();
 assert.strictEqual(game.state.hungry,null,'reset removes hungry shape');
 assert.strictEqual(game.state.botsCrafted,0,'reset clears crafted count');
 // 6th bot guarantee: random consumption without a forge bot
 for(let i=0;i<5;i++) game.addBot(100+i*90,100);
 game.state.botsCrafted=5;
 game.forgeBotResult(400,300);
 assert.ok(game.state.hungry,'hungry guaranteed by 6th bot');
 assert.strictEqual(game.state.bots.length,4,'one of five consumed');
 // tapping/dragging a bot pauses it and opens the menu; dismissing
 // resumes its action without an animation jump
 game.reset();
 const pauseBotTest=game.addBot(100,100);
 game.setBotProgram(pauseBotTest,{color:'red',sides:2,attributes:[],destX:400,destY:300});
 pauseBotTest.phase='carry'; pauseBotTest.ticksLeft=1; pauseBotTest.fromX=100; pauseBotTest.fromY=100;
 pauseBotTest.toX=360; pauseBotTest.toY=260; pauseBotTest.animStart=Date.now()-1000; pauseBotTest.animDuration=6000;
 const animBefore=pauseBotTest.animStart;
 game.openRadialMenu(pauseBotTest);
 assert.ok(pauseBotTest.pausedAt,'menu pauses bot');
 pauseBotTest.pausedAt=Date.now()-5000; // five seconds in the menu
 game.closeRadialMenu();
 assert.ok(pauseBotTest.animStart>=animBefore+4900,'animation clock shifted by pause');
 assert.strictEqual(pauseBotTest.phase,'carry','action preserved after dismiss');
 assert.strictEqual(pauseBotTest.pausedAt,null,'pause cleared on resume');
 // carried shapes don't block taps on the bot underneath
 game.reset();
 const carrier=game.addBot(100,100);
 game.setBotProgram(carrier,{color:'red',sides:2,attributes:[],destX:400,destY:300});
 const carriedShape=game.spawnShape(100,100,'red',2,[],false);
 carrier.targetId=carriedShape.id;
 game.botPickup(carrier,false);
 assert.ok(carriedShape.element._classes.has('carried-shape'),
   'carried shape marked pointer-transparent');
 carrier.phase='carry'; carrier.ticksLeft=0;
 game.botDrop(carrier,false);
 assert.ok(!carriedShape.element._classes.has('carried-shape'),
   'dropped shape clickable again');
 // menu colours follow the spawner slots
 game.reset();
 game.state.rngSlots=[0,1,2].map(()=>({color:'red',sides:6,attributes:['spawner']}));
 game.state.seen={colors:['red','blue','yellow'],sides:[2,3,4,5,6],attributes:['spawner']};
 for(let i=0;i<5;i++){
   const menu=game.generateMenu();
   assert.ok(menu.every(item=>item.color==='red'),'all-red slots, all-red menu');
 }
 // performance: transform positioning, shared flight loop,
 // shared flight loop
 game.reset();
 const perfShape=game.spawnShape(123,234,'red',2,[],false);
 assert.strictEqual(perfShape.element.style['--x'],'123px','shape positioned by transform var');
 perfShape.setPosition(200,300);
 assert.strictEqual(perfShape.data.x,200,'saved record follows setPosition');
 const rafQueue=[];
 ctx.requestAnimationFrame=f=>{rafQueue.push(f);return rafQueue.length;};
 const flyers=[0,1,2].map(i=>game.spawnShape(100+i*90,100,'blue',3,[],false));
 flyers.forEach(sh=>game.flyShape(sh,600,200,false));
 assert.strictEqual(game.flyingShapes.size,3,'three shapes in flight');
 assert.strictEqual(rafQueue.length,1,'one shared flight loop, not one per shape');
 rafQueue.shift()();
 assert.strictEqual(rafQueue.length,1,'flight loop reschedules once per frame');
 delete ctx.requestAnimationFrame;
 game.reset();
 assert.strictEqual(game.flyingShapes.size,0,'reset clears flights');
 // baked shadow sprites: one canvas render per shape kind, shared
 // by every shape; filter fallback when canvas is unavailable
 game.reset();
 let canvases=0;
 const realCreate=ctx.document.createElement;
 ctx.document.createElement=t=>{
   if(t!=='canvas')return realCreate(t);
   canvases++;
   return {width:0,height:0,
     getContext:()=>{const c={scale(){},beginPath(){},arc(){},moveTo(){},lineTo(){},
       closePath(){},stroke(){},fill(){},save(){},translate(){},restore(){}};
       (ctx.__shadowCtxs??=[]).push(c);return c;},
     toDataURL:()=>'data:image/png;base64,fake'+canvases};
 };
 const spriteA=game.spawnShape(100,100,'red',12,[],false);
 const spriteB=game.spawnShape(220,100,'blue',12,[],false);
 const spriteSpawner=game.spawnShape(100,240,'red',12,['spawner'],false);
 assert.strictEqual(canvases,2,'one sprite per kind (plain + spawner)');
 assert.ok(spriteA.element.style['--shadow-sprite'].includes('data:image/png'),'shadow sprite set');
 assert.strictEqual(spriteA.element.style['--shadow-sprite'],
   spriteB.element.style['--shadow-sprite'],'same kind shares the sprite');
 assert.notStrictEqual(spriteA.element.style['--shadow-sprite'],
   spriteSpawner.element.style['--shadow-sprite'],'spawner outline sprite differs');
 // shadow blur/offset are device pixels: scaled by hand, or the
 // plain shadow lands half a sprite to the left as an artifact
 assert.strictEqual(ctx.__shadowCtxs[0].shadowOffsetX,256,'shadow offset scaled');
 assert.strictEqual(ctx.__shadowCtxs[0].shadowBlur,20,'plain shadow blur scaled');
 assert.strictEqual(ctx.__shadowCtxs[1].shadowBlur,4,'spawner shadow blur scaled');
 assert.strictEqual(ctx.__shadowCtxs[1].lineWidth,6,'spawner outline 1px thicker');
 ctx.document.createElement=realCreate;
 // shape bank: one slot per colour under the stats columns,
 // storing a single shape of that colour, out of reach of bots
 game.reset();
 const bankHex=game.spawnShape(300,300,'red',6,['spawner','mixable'],false);
 assert.strictEqual(game.counter.bankEligible(bankHex,'red'),true,
   'matching colour can bank');
 assert.strictEqual(game.counter.bankEligible(bankHex,'blue'),false,
   'wrong colour cannot bank');
 assert.strictEqual(game.counter.depositBank(bankHex,'red'),true,'deposited');
 game.removeShape(bankHex);
 assert.deepStrictEqual([...game.state.shapeBank.red.attributes],
   ['spawner','mixable'],'bank preserves attributes exactly');
 const bankHex2=game.spawnShape(300,300,'red',6,['spawner'],false);
 assert.strictEqual(game.counter.depositBank(bankHex2,'red'),false,
   'occupied slot refuses');
 game.removeShape(bankHex2);
 const anyShape=game.spawnShape(300,300,'blue',9,[],false);
 assert.strictEqual(game.counter.depositBank(anyShape,'blue'),true,
   'any shape of the colour stores');
 game.removeShape(anyShape);
 assert.strictEqual(game.state.shapeBank.blue.sides,9,'stored shape kept');
 assert.strictEqual(game.totalShapes(),game.state.shapes.length,
   'stored shapes do not count toward the cap');
 const bankBot=game.addBot(600,100);
 game.setBotProgram(bankBot,{color:'red',sides:6,
   attributes:['spawner','mixable'],destX:0,destY:0});
 assert.strictEqual(game.botCandidates(bankBot).length,0,
   'bots cannot fetch from the bank');
 // extraction and cancel returns it to the bank
 game.onBankShapeDown('red',{clientX:50,clientY:10,pointerId:7,isPrimary:true});
 assert.ok(game.pendingExtraction,'bank extraction pending');
 game.beginExtraction({clientX:200,clientY:200,pointerId:7});
 assert.ok(game.draggedShape&&game.draggedShape.sides===6,'stored shape dragged out');
 assert.strictEqual(game.state.shapeBank.red,undefined,'bank slot emptied');
 game.cancelDrag();
 assert.ok(game.state.shapeBank.red,'cancelled drag returns shape to bank');
 // bank survives export/import; damaged bank rejected; the
 // forge-edge bank's save key migrates
 const bankImp=await game.prepareImport(JSON.stringify({shapes:[],
   shapeBank:{red:{color:'red',sides:6,attributes:['spawner']},
              green:{color:'green',sides:3,attributes:[]}}}));
 assert.ok(bankImp.shapeBank.red&&bankImp.shapeBank.green,'bank imported');
 const migrated=await game.prepareImport(JSON.stringify({shapes:[],
   hexBank:{red:{color:'red',sides:6,attributes:['spawner']}}}));
 assert.ok(migrated.shapeBank.red,'old hexBank key migrates');
 await assert.rejects(()=>game.prepareImport(JSON.stringify({shapes:[],
   shapeBank:{red:{color:'blue',sides:6,attributes:[]}}})),/shape bank/);
 // a hungry shape mid-burst-cooldown (empty menu) survives import
 const hungryImp=await game.prepareImport(JSON.stringify({shapes:[],
   hungry:{x:10,y:10,angle:0,menu:[],index:0,pendingBurst:null,cooldown:8}}));
 assert.ok(hungryImp.hungry,'empty-menu hungry shape preserved');
 assert.strictEqual(hungryImp.hungry.cooldown,8,'cooldown preserved');
 // a pre-wrap-at-10 menu craving 10/11-sided shapes: cravings still
 // to come cap at 9 (merging can no longer produce more), while the
 // one already eaten keeps its sides for the burst reward
 const legacyMenu=await game.prepareImport(JSON.stringify({shapes:[],
   hungry:{x:10,y:10,angle:0,index:1,pendingBurst:null,cooldown:0,
     menu:[{color:'red',sides:11,attributes:[]},
           {color:'blue',sides:10,attributes:[]},
           {color:'yellow',sides:9,attributes:['spawner']}]}}));
 assert.deepStrictEqual(legacyMenu.hungry.menu.map(m=>m.sides),[11,9,9],
   'remaining legacy cravings cap at 9 sides');
 // stats overlay updates live while open
 game.reset();
 game.counter.overlay.classList.remove('hidden');
 game.counter.renderStats();
 const bankElsBefore=game.counter.bankSlotEls;
 game.spawnShape(100,100,'red',2,[],false);
 assert.ok(game.counter.statsRefreshQueued,'live refresh queued');
 await Promise.resolve();
 assert.ok(!game.counter.statsRefreshQueued,'live refresh ran');
 assert.notStrictEqual(game.counter.bankSlotEls,bankElsBefore,
   'overlay re-rendered after board change');
 game.counter.overlay.classList.add('hidden');
 game.spawnShape(200,100,'red',2,[],false);
 assert.ok(!game.counter.statsRefreshQueued,
   'no refresh while overlay closed');
 game.reset();
 assert.deepStrictEqual({...game.state.shapeBank},{},'reset clears the bank');
console.log('ALL TESTS PASSED');
})().catch(e=>{console.error(e);process.exit(1);});
