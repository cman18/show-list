const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const js=fs.readFileSync(require('node:path').join(__dirname,'../public/sheets-sync.js'),'utf8');
const source=js.slice(js.indexOf('  function mountMobileFilters()'),js.indexOf('  // An unavailable image'));
const events=()=>({listeners:{},addEventListener(name,fn){(this.listeners[name]??=[]).push(fn)},fire(name,event={}){for(const fn of this.listeners[name]??[]) fn(event)}});
const input=events(), selects=['Movies & shows','All services','Any availability'].map(textContent=>({textContent,id:'',attrs:{'aria-expanded':'false'},getAttribute(k){return this.attrs[k]}}));
let button, mobile=true;
const search={querySelector:()=>input,after(b){button=b}};
const filter={...events(),dataset:{},querySelector(q){return q==='.search'?search:button},querySelectorAll:()=>selects};
const document={querySelector:q=>q==='.filters'?filter:null,createElement:()=>({...events(),style:{},attrs:{},setAttribute(k,v){this.attrs[k]=v},getAttribute(k){return this.attrs[k]},focus(){this.isFocused=true}})};
const context={document,window:{matchMedia:()=>({matches:mobile})}};
vm.createContext(context);vm.runInContext(source,context);
context.mountMobileFilters();
assert.equal(button.getAttribute('aria-expanded'),'false');
assert.equal(button.getAttribute('aria-controls'),'mobile-filter-option-0 mobile-filter-option-1 mobile-filter-option-2');
input.fire('focus');assert.equal(filter.dataset.filtersExpanded,'true');
button.fire('click');assert.equal(filter.dataset.filtersExpanded,'false');
input.fire('click');assert.equal(filter.dataset.filtersExpanded,'true');
selects[0].textContent='Movies';context.mountMobileFilters();assert.equal(button.textContent,'Filters (1)');
button.fire('click');assert.equal(filter.dataset.filtersExpanded,'false');assert.equal(selects[0].textContent,'Movies');
button.fire('click');assert.equal(filter.dataset.filtersExpanded,'true');
const e={key:'Escape',preventDefault(){this.prevented=true}};filter.fire('keydown',e);assert(e.prevented);assert(button.isFocused);assert.equal(filter.dataset.filtersExpanded,'false');
selects[1].textContent='Netflix';context.mountMobileFilters();assert.equal(button.textContent,'Filters (2)');
mobile=false;input.fire('focus');assert.equal(filter.dataset.filtersExpanded,'false');assert.equal(input.listeners.focus.length,1);
assert.match(js,/@media \(max-width:650px\)\s*\{[\s\S]*?\.filters\[data-filters-expanded="false"\] > \.filter-select \{ display:none !important; \}/);
assert.match(js,/\.mobile-filter-toggle \{ display:none; \}/);
console.log('PASS: mobile search focus/tap, collapse/reopen, filters retained and counted, keyboard escape, desktop focus unaffected, CSS breakpoint, no duplicate listeners');

(async () => {
  const panel = {
    ...events(), attrs: {}, hidden: true, id: "",
    setAttribute(k,v){this.attrs[k]=v},
    contains(node){return node===this || node===refresh},
    querySelector(){return refresh}
  };
  const refresh={...events(), disabled:false, textContent:"Refresh"};
  const badge={
    ...events(), tagName:"BUTTON", attrs:{},
    setAttribute(k,v){this.attrs[k]=v},
    contains(node){return node===this},
    focus(){this.focused=true}
  };
  let attached=false, syncCalls=0;
  const header={
    querySelector(q){return q==="#version-tracker"?badge:attached?panel:null},
    appendChild(el){assert.equal(el,panel);attached=true}
  };
  const menuDocument={
    ...events(),
    querySelector(){return header},
    createElement(){return panel}
  };
  const status=[];
  const menuContext={
    document:menuDocument,
    window:{__showlistSyncStatus:{text:"Notion checked · Dec 19, 7:15 AM",live:true}},
    FORCE_SYNC_URL:"https://github.com/cman18/show-list/actions/workflows/notion-watchlist-sync.yml",
    RELEASE_HISTORY_URL:"https://github.com/cman18/show-list/commits/gh-pages",
    forceSync:async()=>{syncCalls++},
    announce:(text,live)=>status.push({text,live})
  };
  vm.createContext(menuContext);
  vm.runInContext(source,menuContext);
  menuContext.mountSyncMenu();
  assert(attached);
  assert.equal(panel.hidden,true);
  assert.equal(badge.attrs["aria-expanded"],"false");
  assert.equal(badge.attrs["aria-controls"],"watchlist-sync-panel");
  assert.equal(status[0].live,true);
  for(const label of ["Refresh","Force sync","Release history"]) assert(panel.innerHTML.includes(label));
  const click={preventDefault(){this.prevented=true}};
  badge.fire("click",click);assert(click.prevented);assert(!panel.hidden);
  assert.equal(badge.attrs["aria-expanded"],"true");
  refresh.fire("click");assert(refresh.disabled);await new Promise(setImmediate);assert.equal(syncCalls,1);assert(!refresh.disabled);assert(!panel.hidden);
  menuDocument.fire("pointerdown",{target:refresh});assert(!panel.hidden);
  menuDocument.fire("pointerdown",{target:{}});assert(panel.hidden);
  badge.fire("click",click);assert(!panel.hidden);
  const escape={key:"Escape",preventDefault(){this.prevented=true}};
  menuDocument.fire("keydown",escape);assert(escape.prevented);assert(panel.hidden);assert(badge.focused);
  badge.fire("click",click);badge.fire("click",click);assert(panel.hidden);
  menuContext.mountSyncMenu();assert.equal(badge.listeners.click.length,1);
  assert.match(js,/\.results-line \{ display:none !important; \}/);
  assert.match(js,/#watchlist-sync-panel\[hidden\] \{ display:none !important; \}/);
  console.log("PASS: version sync menu hidden by default, opens/closes, refresh stays accessible, outside tap/Escape close, no duplicate listeners");
})().catch(error=>{console.error(error);process.exitCode=1});
