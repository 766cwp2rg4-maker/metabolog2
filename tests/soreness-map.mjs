import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');

function fixture() {
  class El {
    constructor(tag) {
      this.tagName = tag.toUpperCase(); this.dataset = {}; this.attrs = {}; this.children = [];
      this.listeners = {}; this.classes = new Set();
      this.classList = {toggle:(key,on)=>on ? this.classes.add(key) : this.classes.delete(key)};
    }
    setAttribute(key,value) { this.attrs[key]=value; if(key==='data-sm-zone')this.dataset.smZone=value; }
    append(el) { this.children.push(el); }
    replaceChildren(...els) { this.children=els; }
    addEventListener(name,fn) { this.listeners[name]=fn; }
    click() { this.listeners.click(); }
  }
  const svg = new El('svg'), list = new El('div'), strong = new El('strong'), span = new El('span');
  const buttons = ['front','back'].map(view=>Object.assign(new El('button'),{dataset:{smView:view}}));
  const host = {
    addEventListener() {},
    querySelector: selector=>({'svg':svg,'.sm-zones':list,'.sm-result':{querySelector:s=>s==='strong'?strong:span}})[selector],
    querySelectorAll: selector=>selector==='[data-sm-view]'?buttons:[...svg.children,...list.children].filter(x=>x.dataset.smZone),
  };
  const document = {querySelector:s=>s==='#soreness-map'?host:null,createElement:t=>new El(t),createElementNS:(_,t)=>new El(t)};
  vm.runInNewContext(read('soreness-map.js'),{document});
  return {svg,list,buttons,strong,span};
}

test('front figure tap identifies quadriceps and exposes selection by accessible button',()=>{
  const {svg,list,strong,span}=fixture();
  const quads=svg.children.filter(p=>p.dataset.smZone==='quad');
  assert.equal(quads.length,2);
  quads[0].click();
  assert.match(strong.textContent,/大腿四頭筋/);
  assert.match(span.textContent,/レッグエクステンション/);
  assert.ok(quads.every(p=>p.classes.has('sm-selected')));
  assert.equal(list.children.find(b=>b.dataset.smZone==='quad').attrs['aria-pressed'],'true');
});
test('switching to the back clears selection and an accessible button highlights hamstrings',()=>{
  const {svg,list,buttons,strong,span}=fixture();
  list.children.find(b=>b.dataset.smZone==='quad').click();
  buttons[1].click();
  assert.equal(buttons[0].attrs['aria-pressed'],'false');
  assert.equal(buttons[1].attrs['aria-pressed'],'true');
  assert.equal(list.children.length,7);
  assert.equal(svg.children.some(x=>x.classes.has('sm-selected')),false);
  list.children.find(b=>b.dataset.smZone==='ham').click();
  assert.match(strong.textContent,/ハムストリングス/);
  assert.match(span.textContent,/レッグカール/);
  assert.equal(svg.children.filter(x=>x.classes.has('sm-selected')).length,2);
});
test('feature is in the training tab and included in the versioned offline assets',()=>{
  const html=read('index.html'), worker=read('sw.js');
  assert.match(html, /data-page="training"[\s\S]*?id="soreness-map"[\s\S]*?id="workout-history"/);
  assert.match(html, /<script defer src="\.\/soreness-map\.js">/);
  assert.match(worker, /"\.\/soreness-map\.js"/);
  assert.doesNotMatch(worker, /e98cf1102c7bd731/);
});

