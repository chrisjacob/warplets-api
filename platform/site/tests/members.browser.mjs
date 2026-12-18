import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {chromium} from 'playwright-core';
import {createStudio} from '../../studio/server.mjs';

// Each test gets a private in-memory server. The second browser context
// represents another device, with no shared cookies or stored credentials.
async function lab(t) {
  const start = Date.now();
  const now = () => Date.UTC(2026,11,16,8,0) + Date.now() - start;
  const server = createStudio({accessFile:null,now});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch(process.env.BROWSER_EXE ?
    {executablePath:process.env.BROWSER_EXE,headless:true} : {channel:'chrome',headless:true});
  const errors = [];
  t.after(async () => {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
    assert.deepEqual(errors, []);
  });
  async function device() {
    const page = await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
    // The server uses a moving fixture clock. A wall-clock browser otherwise
    // rejects every fresh session once the fixture date is a day in the past.
    await page.clock.install({time:new Date(now())});
    page.setDefaultTimeout(8000);
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', msg => { if (/Content Security Policy/i.test(msg.text())) errors.push(msg.text()); });
    await page.route('**/*',route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin || /wallet-adapters|\/api\/v1\/auth/.test(url.pathname) ||
        (request.method() !== 'GET' && url.pathname !== '/api/studio/community')) {
        errors.push('Unexpected request to ' + url.pathname);
        return route.abort();
      }
      return route.continue();
    });
    return page;
  }
  return {device,origin};
}

const button = (page, name) => page.getByRole('button', {name,exact:true});
async function fit(page) {
  await page.evaluate(() => document.fonts.ready);
  for (const [width,scale] of [[320,1],[320,1.5],[390,1],[768,1],[1440,1]]) {
    await page.setViewportSize({width,height:880});
    const spill = await page.evaluate(factor => {
      const area = document.querySelector('.member-page, .earn-results');
      area.style.fontSize = factor * 100 + '%';
      return [...area.querySelectorAll('*')].filter(e => {
        const box = e.getBoundingClientRect();
        // Only the clipped 4×4 sheet may extend beyond its on-screen frame.
        if (e.matches('.profile-avatar > img') && getComputedStyle(e.parentElement).overflow==='hidden') {
          const frame = e.parentElement.getBoundingClientRect();
          if (frame.width>0 && frame.left>=0 && frame.right<=window.innerWidth &&
            Math.abs(box.width-4*frame.width)<0.5 && Math.abs(box.height-4*frame.height)<0.5) return false;
        }
        return box.right > window.innerWidth + 0.5 || box.left < -0.5;
      }).map(e => [e.tagName,e.className]);
    },scale);
    assert.deepEqual(spill,[],width + 'px at ' + scale + '×');
  }
}

async function signIn(page, alias, method = 'email', recover = false) {
  await page.getByLabel('Username').fill(alias);
  const adult=page.getByRole('checkbox',{name:'I am at least 18 years old.'});
  assert.equal(await adult.isChecked(),false);
  for (const path of ['Google','email'])assert.equal(await button(page,'Continue with '+path).isDisabled(),true);
  await adult.check();
  if (recover) await page.getByLabel(/Recover an existing/).check();
  await button(page,'Continue with ' + method).click();
  const confirm = button(page,'Confirm code');
  await confirm.waitFor();
  assert.equal(await confirm.evaluate(e => e === document.activeElement), true);
  await page.keyboard.press('Enter');
  await page.waitForURL(url => url.pathname !== '/social/join');
}

test('T01, T02, T21 · sign-in returns to the creator, follows persist, inbox remains without push', async t => {
  const {device,origin} = await lab(t);
  const page = await device();
  await page.goto(origin + '/social/creator/studio-0');
  const profile = page.locator('.member-story');
  await profile.getByRole('link',{name:'Follow MoonCircuit'}).click();
  await page.locator('#member-alias').waitFor();
  await fit(page);
  await signIn(page,'SkySketch','Google');
  assert.equal(page.url(),origin + '/social/creator/studio-0#follow-studio-0');
  await page.locator('.member-heading .member-follow:focus').waitFor();
  await button(profile,'Follow MoonCircuit').click();
  await profile.locator('button[aria-pressed=true]').waitFor();
  await fit(page);
  const second = await device();
  await second.goto(origin + '/social/join?next=%2Fsocial%3Ffeed%3Dfollowing');
  await signIn(second,'SkySketch','Google');
  await second.getByRole('article',{name:'Post by MoonCircuit'}).first().waitFor();
  await second.goto(origin + '/social/profile#preferences');
  await second.locator('#preferences[open]').waitFor();
  const form = second.locator('#preferences');
  await form.getByLabel('Email',{exact:true}).check();
  await form.getByLabel('Push permission').selectOption('denied');
  assert.equal(await form.getByLabel('Push notifications').isDisabled(),true);
  await form.getByLabel(/Quiet mode/).check();
  await button(form,'Save preferences').click();
  await form.getByText('Preferences saved.').waitFor();
  await second.goto(origin + '/social/inbox#preferences');
  await form.getByLabel('Push permission').waitFor();
  assert.equal(await form.getByLabel('Push permission').inputValue(),'denied');
  assert.equal(await form.getByLabel('Email',{exact:true}).isChecked(),true);
  await fit(second);
  await second.goto(origin + '/social/creator/studio-0');
  await second.locator('.member-story summary[aria-label="Manage MoonCircuit"]').click();
  await button(second.locator('.member-story'),'Block').click();
  await second.getByText('Profile unavailable',{exact:false}).first().waitFor();
  await second.goto(origin + '/social/profile#controls');
  await button(second,'Unblock').click();
  await second.locator('#controls').getByText(/blocked creators · 0/).waitFor();
  await second.goto(origin + '/social/profile#trust');
  const trust = second.locator('#trust');
  await trust.getByLabel(/link a social identity/).check();
  await button(trust,'Add social proof').click();
  await button(trust,'Remove social proof').waitFor();
  await fit(second);
  await second.goto(origin + '/social/profile#close-profile');
  const closing = second.locator('#close-profile');
  await closing.locator('input').fill('OtherAlias');
  assert.equal(await button(closing,'Close profile permanently').isDisabled(),true);
  await closing.locator('input').fill('SkySketch');
  await button(closing,'Close profile permanently').click();
  await second.waitForURL(origin + '/social');
  await page.goto(origin + '/social/profile');
  await page.locator('#member-alias').waitFor();
  assert.equal(await page.locator('.member-story').count(),0);
});

test('T02, T11, T16, T17 · one native article, a public sample wallet and recoverable claims', async t => {
  const {device,origin} = await lab(t);
  const page = await device();
  await page.goto(origin + '/social/join?next=%2Fsocial%2Fcompose%3Ftag%3D10x');
  await signIn(page,'BlueSkies');
  await button(page,'Article').click();
  await page.getByLabel('Your contribution').fill('Solar kites on the far side of the Moon carry letters home from the new observatory.');
  await page.locator('.assent input').check();
  await button(page,'Publish post').click();
  await page.getByRole('link',{name:'View score',exact:true}).click();
  await page.locator('.earn-personal details[open]').getByText(/Default 1X/).waitFor();
  await page.locator('.earn-board li[data-self=true]').waitFor();
  await button(page,'Daily').click();
  await page.getByText(/Recognition only/).waitFor();
  await button(page,'Weekly').click();
  await fit(page);
  await button(page,'Explore award history').click();
  await page.locator('.earn-lines input').first().check();
  assert.equal(await button(page,/Review costs/).isDisabled(),true);
  await page.goto(origin + '/social/profile#wallet');
  const wallet = page.locator('#wallet');
  await wallet.getByRole('combobox',{name:'Wallet',exact:true}).selectOption('Aurora');
  assert.equal(await button(wallet,'Review link').isDisabled(),true);
  await wallet.getByLabel(/linked wallet and holdings/).check();
  await button(wallet,'Review link').click();
  await wallet.getByText(/Link Aurora/).waitFor();
  await button(wallet,'Confirm link').click();
  await wallet.getByText(/Aurora verified/).waitFor();
  await wallet.getByRole('combobox',{name:'Wallet',exact:true}).selectOption('Comet');
  await wallet.getByText(/Replacement available/).waitFor();
  await fit(page);
  await page.locator('.member-finance a').click();
  await page.getByText(/Wallet ID · Aurora/).waitFor();
  await page.getByText(/\$700\.00 estimated/).waitFor();
  await page.goto(origin + '/social/inbox');
  await button(page,'Mark as read').click();
  await button(page,'Mark as read').waitFor({state:'detached'});
  await page.locator('.member-list a').filter({hasText:'awards are ready'}).click();
  await page.locator('.earn-lines input').first().check();
  await button(page,/Review costs/).click();
  const review = page.locator('.earn-quote');
  await review.getByText('2,000,000 lamports',{exact:true}).waitFor();
  await fit(page);
  await review.getByText('Interrupted claims').click();
  await button(review,'Leave pending').click();
  await button(page,'Reconcile batch').waitFor();
  await page.goto(origin + '/social/profile#close-profile');
  const close = page.locator('#close-profile');
  await close.locator('input').fill('BlueSkies');
  await button(close,'Close profile permanently').click();
  await page.getByRole('alert').filter({hasText:/claim is pending/i}).waitFor();
  await fit(page);
  await close.getByRole('link',{name:'Check claims in Earn'}).click();
  await button(page,'Reconcile batch').waitFor();
  await page.reload();
  await button(page,'Reconcile batch').click();
  await button(page,'Reconcile batch').waitFor({state:'detached'});
  await button(page,'Past').click();
  await page.locator('.earn-lines').getByText(/Confirmed/).first().waitFor();
  await button(page,'Open').click();
  await page.getByLabel('Filter by token').selectOption('token-15');
  await page.locator('.earn-lines summary').first().click();
  await page.locator('.earn-lines').getByText(/extended by 60 hours/).first().waitFor();
  await button(page.locator('.earn-lines li').first(),'Request deadline review').click();
  await page.getByText(/Deadline review requested/).waitFor();
  await page.getByLabel('Filter by token').selectOption('');
  await button(page,/Select all/).click();
  await button(page,/Review costs/).click();
  await review.getByLabel('Review a batch').waitFor();
  await button(review,'Confirm example claim').click();
  await review.waitFor({state:'detached'});
  await fit(page);
  await page.goto(origin + '/social/profile#queue');
  await page.getByText(/Deadline review · token-15/).waitFor();
  await page.goto(origin + '/earn#claims');
  await page.locator('.earn-awards').waitFor();
  const second = await device();
  await second.goto(origin + '/social/join?next=%2Fearn%23claims');
  await signIn(second,'BlueSkies','email',true);
  await second.getByText('Verify your wallet again').waitFor();
  await page.reload();
  await page.getByText('Sign in to see awards',{exact:false}).waitFor();
  assert.equal(await page.locator('.earn-lines').count(),0);
});

test('T02, T17 · an unused demo code cannot reopen a recovered profile', async t => {
  const {device,origin} = await lab(t);
  const create = await device();
  const join = origin + '/social/join?next=%2Fearn%23claims';
  await create.goto(join);
  await signIn(create,'CloudYard');
  await button(create,'Explore award history').click();
  await create.locator('.earn-lines input').first().waitFor();

  const stale = await device();
  await stale.goto(join);
  await stale.getByLabel('Username').fill('CloudYard');
  await stale.getByLabel('I am at least 18 years old.').check();
  await button(stale,'Continue with email').click();
  await button(stale,'Confirm code').waitFor();
  const recovery = await device();
  await recovery.goto(join);
  await signIn(recovery,'CloudYard','email',true);
  await recovery.locator('.earn-lines input').first().waitFor();

  await button(stale,'Confirm code').click();
  await stale.getByRole('alert').waitFor();
  await stale.locator('#member-alias').waitFor();
  await stale.goto(origin + '/earn#claims');
  await stale.getByText('Sign in to see awards',{exact:false}).waitFor();
  assert.equal(await stale.locator('.earn-lines').count(),0);
});

test('T02 · avatar changes are explicit, durable and scoped to one creator', async t => {
  const {device,origin} = await lab(t);
  const owner = await device(), visitor = await device();
  const portrait = '.profile-avatar[data-avatar]';
  const heading = page => page.locator('.member-heading '+portrait);
  async function image(avatar) {
    await avatar.scrollIntoViewIfNeeded();
    const rendered = await avatar.evaluate(async el => {
      const img = el.matches('img') ? el : el.querySelector('img');
      if (!img) throw Error('Missing portrait image');
      await img.decode();
      const frame = el.getBoundingClientRect(), sheet = img.getBoundingClientRect();
      return {id:el.dataset.avatar,src:img.currentSrc,
        column:Math.round((frame.left-sheet.left)/frame.width),row:Math.round((frame.top-sheet.top)/frame.height)};
    });
    assert.match(rendered.id,/^(?:[0-9]|1[0-5])$/);
    assert.equal(rendered.column,Number(rendered.id)%4);
    assert.equal(rendered.row,Math.floor(Number(rendered.id)/4));
    return rendered;
  }
  async function bylines() {
    await visitor.goto(origin+'/social');
    const links = visitor.locator('.stream .idea .byline');
    await links.first().waitFor();
    const authors = new Map();
    for (const link of await links.all()) {
      const path = await link.getAttribute('href');
      const avatar = await image(link.locator(portrait));
      if (authors.has(path)) assert.deepEqual(avatar,authors.get(path),path);
      authors.set(path,avatar);
    }
    assert.ok(authors.size>1,'Expected multiple seeded authors');
    assert.equal(new Set([...authors.values()].map(a=>a.id)).size,authors.size,'Distinct seeded portraits');
    return authors;
  }
  const seeded = await bylines();
  await owner.goto(origin+'/social/join?next=%2Fsocial%2Fprofile');
  await signIn(owner,'OrbitPainter');
  const change = button(owner.locator('.member-heading'),'Change avatar');
  const picker = owner.getByRole('dialog',{name:'Choose an avatar',exact:true});
  const choices = picker.locator('input[type=radio][name=portrait]');
  const original = await image(heading(owner));
  const target = original.id==='15'?'0':'15';
  const option = choices.and(picker.locator('[value="'+target+'"]'));
  await change.click();
  await picker.waitFor();
  assert.equal(await picker.evaluate(el=>el.matches('dialog[open]')),true);
  assert.deepEqual(await choices.evaluateAll(inputs=>inputs.map(i=>Number(i.value)).sort((a,b)=>a-b)),
    Array.from({length:16},(_,i)=>i));
  await option.locator('..').click();
  assert.equal(await option.isChecked(),true);
  await button(picker,'Cancel').click();
  await picker.waitFor({state:'hidden'});
  assert.deepEqual(await image(heading(owner)),original);

  await change.click();
  assert.equal(await picker.locator('input[name=portrait]:checked').inputValue(),original.id);
  await option.locator('..').click();
  await button(picker,'Save avatar').click();
  await picker.waitFor({state:'hidden'});
  await owner.locator('.member-heading '+portrait+'[data-avatar="'+target+'"]').waitFor();
  const saved = await image(heading(owner));
  assert.notEqual(saved.id,original.id);
  await owner.reload();
  assert.deepEqual(await image(heading(owner)),saved);

  const path = await owner.getByRole('link',{name:'Public view',exact:true}).getAttribute('href');
  assert.match(path,/^\/social\/creator\//);
  const read = visitor.waitForResponse(r=>r.url()===origin+'/api/studio/community'&&r.request().method()==='POST');
  await visitor.goto(origin+path);
  assert.deepEqual(await image(heading(visitor)),saved);
  assert.equal(await visitor.locator('.member-heading h1 bdi').textContent(),'OrbitPainter');
  assert.equal(await button(visitor,'Change avatar').count(),0);
  assert.equal(await visitor.locator('input[name=portrait], .member-sections').count(),0);
  const publicView = await (await read).json();
  assert.ok(!publicView.me);
  assert.equal(publicView.creator.name,'OrbitPainter');
  assert.equal(publicView.creator.avatar,Number(target));
  for (const key of ['settings','bank','breakdown','limit','used','cards','recovered'])
    assert.equal(Object.hasOwn(publicView.creator,key),false,key+' in public creator');
  assert.deepEqual(await bylines(),seeded,'Changing one avatar must leave the other creators untouched');
});
