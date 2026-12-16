import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {collect,sync} from './sync.mjs';
const cats=Array.from({length:7},(_,i)=>({name:`group ${i}`,enabled:true,id:i+1}));
const fixture = async path=>path==='categories'?{ok:true,data:cats}:{ok:true,meta:{page:1,total:7,pageSize:48,totalPages:1},data:cats.map(c=>({slug:String(c.id),published:true,nameZh:'Test',shortDescription:'Test',url:'https://example.org',categories:[c],tags:[]}))};
test('Reject incomplete pages, duplicates and large drops', async()=>{
  assert.equal((await collect(fixture)).sites.length,7);
  await assert.rejects(collect(fixture,8),/降幅/);
  for(const change of [a=>a.pop(),a=>a[1]=a[0]])await assert.rejects(collect(async p=>{const r=await fixture(p); if(p!=='categories')change(r.data);return r;}));
});
test('Network failure keeps the published snapshot',async()=>{
  const before=await readFile('README.md','utf8');
  await assert.rejects(sync(async()=>{throw new Error('offline')}),/offline/);
  assert.equal(await readFile('README.md','utf8'),before);
});
