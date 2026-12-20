import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {guideManifest,guides,llms} from './publication.mjs';
import {origin,pages} from './catalog.mjs';
import archive from './archive.json' with {type:'json'};

test('Guide discovery covers only reviewed public paths, exact versions and exported bytes',()=>{
  const entries=guides();
  const text=guideManifest(entries);
  const output=JSON.parse(text);
  assert.deepEqual(Object.keys(output),['schema','origin','status','live','guides']);
  assert.equal(output.schema,'10x.guides.v1');
  assert.equal(output.origin,origin);
  assert.equal(output.status,'prelaunch');
  assert.equal(output.live,false);
  assert.equal(output.guides.length,pages.length);
  assert.equal(new Set(output.guides.map(p=>p.markdown)).size,pages.length);
  assert.equal(text,guideManifest(guides()),'The same catalogue must produce identical bytes');
  assert.equal(llms(entries).split('('+origin+'/guides.json)').length,2);
  for (const [i,page] of pages.entries()) {
    const archived=Object.hasOwn(archive,page.path);
    const entry=output.guides[i];
    assert.deepEqual(entry,{
      title:entries[i].title,path:page.path,markdown:page.markdown,
      versions:archived?[page.version]:[page.version,page.participation,page.founding],
      archived,sha256:createHash('sha256').update(entries[i].markdownBody,'utf8').digest('hex'),
    });
    if (archived)assert.equal(entry.sha256,archive[page.path]);
  }
});

test('Unknown metadata stays private. Missing, duplicate and changed archive entries are refused.',()=>{
  const entries=guides();
  assert.equal(guideManifest(entries.map(p=>({...p,unpublished:'never export'}))),guideManifest(entries));
  assert.throws(()=>guideManifest(entries.slice(1)),/complete/);
  assert.throws(()=>guideManifest([entries[0],...entries.slice(0,-1)]),/catalogue/);
  for (const change of [{path:'/extra/'},{markdown:'/extra.md'},{version:'new'},{title:'Other guide'}]) {
    assert.throws(()=>guideManifest([{...entries[0],...change},...entries.slice(1)]));
  }
  const changeArchive=edit=>entries.map(p=>Object.hasOwn(archive,p.path)?{...p,...edit(p)}:p);
  assert.throws(()=>guideManifest(changeArchive(()=>({participation:'participation-v3'}))),/catalogue/);
  assert.throws(()=>guideManifest(changeArchive(p=>({markdownBody:p.markdownBody+'extra\n'}))),/archive/);
});
