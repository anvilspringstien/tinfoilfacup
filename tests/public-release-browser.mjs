import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {resolve, extname, sep} from 'node:path';
import {checkInstalledHandover} from './keep-magic-install-browser.mjs';

const {chromium} = createRequire(import.meta.url)('playwright');
const candidate = resolve(process.argv[2]);
const manifest = JSON.parse(await readFile('releases/public-stage-2.json'));
const inventory = JSON.parse(await readFile('releases/public-stage-2.inventory.json'));
const revision = manifest.baseline.revision;
const shared = new Map(Object.entries(manifest.shared_routes)
  .filter(([path]) => !path.endsWith('/'))
  .map(([path, {source}]) => [path, execFileSync('git', ['show', revision + ':' + source], {maxBuffer:16 * 1024 * 1024})]));
const contentTypes = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.webmanifest':'application/manifest+json',
  '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml',
};
const missing = new Set();
const server = createServer(async (request, response) => {
  const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  try {
    const candidatePath = resolve(candidate, '.' + pathname + (pathname.endsWith('/') ? 'index.html' : ''));
    assert(candidatePath.startsWith(candidate + sep));
    const contents = shared.get(pathname) ?? await readFile(candidatePath);
    response.writeHead(200, {'content-type': contentTypes[extname(candidatePath)]});
    response.end(contents);
  } catch {
    if (pathname !== '/favicon.ico') missing.add(pathname);
    response.writeHead(404).end();
  }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({executablePath: process.env.TFFC_CHROMIUM || undefined});
const app = page => page.frameLocator('#phoneApp');
const journeyKey = 'tinFoilFACupJourney_v7';
const saved = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), journeyKey);
const fixture = {postcode:'DL5 4RQ', origin:'Newton Aycliffe FC', number:18765};
const forbidden = /astral-portal|floating-cup|shed-splash|club_website_(?:audit_queue|verified_batch)|\/beta\/competition\.json|phone-frame-shed\.html/;
const leaks = [];

for (const [path, spec] of Object.entries(inventory.files)) {
  const bytes = await readFile(resolve(candidate, path));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), spec.sha256, path);
}
assert.equal(Object.keys(inventory.files).some(path => forbidden.test('/' + path)), false);

async function context() {
  const chromiumContext = await browser.newContext({viewport:{width:1024,height:780}, reducedMotion:'reduce'});
  chromiumContext.setDefaultTimeout(17000);
  chromiumContext.on('page', tab=>tab.on('pageerror', error=>console.error('Page error:',error)));
  chromiumContext.on('request', req => {
    if (forbidden.test(new URL(req.url()).pathname)) leaks.push(req.url());
  });
  let allocations = 0;
  await chromiumContext.route('https://**/*', route => route.abort());
  await chromiumContext.route('https://api.postcodes.io/**', async route => {
    const url = new URL(route.request().url());
    const point = postcode => ({postcode,latitude:54.618,longitude:-1.571});
    const match = url.pathname.split('/').at(-1);
    const result = route.request().method()==='POST'
      ? route.request().postDataJSON().postcodes.map(query => ({query,result:point(query)}))
      : point(decodeURIComponent(match));
    await route.fulfill({headers:{'access-control-allow-origin':'*'},json:{status:200,result}});
  });
  await chromiumContext.route('https://tffac-clubfinder-counter.anvilspringstien.workers.dev/increment', route => {
    assert.equal(route.request().method(),'POST');
    allocations++;
    return route.fulfill({headers:{'access-control-allow-origin':'*'},json:{number:fixture.number}});
  });
  await chromiumContext.route('https://tinfoilfacup.com/beta/boot-room/api/doors', route => {
    assert.equal(route.request().method(),'GET');
    assert.equal(route.request().headers().cookie,undefined);
    return route.fulfill({headers:{'access-control-allow-origin':'*'},json:{open:false,until:0}});
  });
  await chromiumContext.route('**/beta/boot-room/?frame=campaign', route => {
    assert.equal(route.request().method(),'GET');
    return route.fulfill({contentType:'text/html',body:'<h1>Boot Room · isolated service fixture</h1>'});
  });
  return {chromiumContext, allocations:()=>allocations};
}

try {
  const {chromiumContext,allocations} = await context();
  const page = await chromiumContext.newPage();
  await page.goto(origin+'/?likePreview=1');
  await app(page).getByRole('link',{name:'Start Campaign',exact:true}).click();
  const laws = app(page).frameLocator('.tffc-exact-master-frame');
  await laws.getByRole('heading',{name:'The Four Laws'}).waitFor();
  await laws.locator('#postcode').fill(fixture.postcode);
  await laws.getByRole('button',{name:'Find My Club'}).click();
  await app(page).getByRole('button',{name:'Make Tin Foil FA Cup Campaign 1 my Campaign'}).click();
  await app(page).locator('.chosen-campaign-current').waitFor();
  assert.equal(await app(page).locator('.campaign-origin-name').textContent(),fixture.origin);
  assert.match(await app(page).locator('.chosen-campaign-current').innerText(),/AFC Fylde/);
  assert.equal(await app(page).getByRole('link',{name:/Support Tin Foil FA Cup/}).getAttribute('href'),
    'https://buy.stripe.com/dRm28s2yZdhAgBG4L36EU01');
  assert.match(await app(page).getByRole('link',{name:/Next Round on The FA/}).first().getAttribute('href'),
    /^https:\/\/www\.thefa\.com\//);
  const pigeon = app(page).getByRole('textbox',{name:'Pigeon name',exact:true});
  await pigeon.fill('Boundary Pigeon');
  await pigeon.press('Tab');
  await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)).pigeonName==='Boundary Pigeon',journeyKey);
  assert.equal(allocations(),1);
  const before = await saved(page);
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('tffc.like.shed')),null);
  console.log('PASS: fresh Campaign, custody, allocation and disabled Likes preview');

  await page.goto(origin+'/');
  const crest = app(page).getByRole('img',{name:'Tin Foil FA Cup crest'});
  assert.equal(await crest.evaluate(async img=>{await img.decode();return img.naturalWidth}),900);
  await app(page).getByRole('link',{name:'My Campaign',exact:true}).click();
  await app(page).locator('.chosen-campaign-current').waitFor();
  assert.equal(await pigeon.inputValue(),'Boundary Pigeon');
  assert.equal((await saved(page)).searchNumber,before.searchNumber);
  assert.equal(allocations(),1);

  await app(page).getByRole('button',{name:'My Stats',exact:true}).click();
  const popupPromise=page.waitForEvent('popup');
  await app(page).getByRole('button',{name:'Got It!',exact:true}).click();
  const popup=await popupPromise;
  const report=app(popup);
  await report.getByRole('button',{name:'← My Campaign',exact:true}).waitFor();
  await popup.reload();
  await report.getByRole('button',{name:'← My Campaign',exact:true}).waitFor();
  const pdf=report.getByRole('button',{name:'Share PDF'});
  await pdf.waitFor();
  await report.locator('.stats-share:not([disabled])').waitFor().catch(async error=>{
    console.error('Stats state:',await report.locator('body').evaluate(()=>[document.querySelector('.stats-share-status').textContent,location.href,[...document.images].map(i=>[i.currentSrc,i.complete,i.naturalWidth])]));
    console.error('Missing paths:',[...missing]);
    throw error;
  });
  assert.equal(await report.locator('.stats-share-status').textContent(),'');
  await popup.emulateMedia({media:'print'});
  assert.equal(await report.locator('.stats-actions').isVisible(),false);
  await popup.emulateMedia({media:'screen'});
  const download=popup.waitForEvent('download');
  await pdf.click();
  const reportFile=await download;
  assert.match(reportFile.suggestedFilename(),/\.pdf$/i);
  assert.equal((await readFile(await reportFile.path())).subarray(0,5).toString(),'%PDF-');
  const returnButton=report.getByRole('button',{name:'← My Campaign',exact:true});
  const hasOpener=await returnButton.evaluate(()=>!!window.opener&&!window.opener.closed);
  if(hasOpener){
    const closed=popup.waitForEvent('close');
    await returnButton.click().catch(error=>{if(!popup.isClosed())throw error;});
    await closed;
  }else{
    await returnButton.click();
    await app(popup).locator('.chosen-campaign-current').waitFor();
    await popup.close();
  }
  console.log('PASS: returning Campaign, framed Stats, print CSS and PDF export');

  await app(page).getByRole('button',{name:'My Challenges',exact:true}).click();
  const intro=app(page).getByRole('button',{name:'Got It!',exact:true});
  const returnFromChallenges=app(page).getByRole('button',{name:'← My Campaign',exact:true});
  await Promise.race([intro.waitFor(),returnFromChallenges.waitFor()]);
  if(await intro.isVisible())await intro.click();
  await returnFromChallenges.click();
  await app(page).locator('.chosen-campaign-current').waitFor();

  await app(page).getByRole('button',{name:'Share the Magic',exact:true}).click();
  const share=app(page).frameLocator('iframe[title="Share Tin Foil FA Cup"]');
  await share.getByRole('heading',{name:'Share the Magic',exact:true}).waitFor();
  await share.getByRole('button',{name:'Keep the Magic',exact:true}).click();
  await share.getByRole('heading',{name:'Keep the Magic',exact:true}).waitFor();
  await share.getByRole('button',{name:'Back to Share',exact:true}).click();
  await share.getByRole('button',{name:'Close',exact:true}).click();

  await app(page).getByRole('button',{name:/The Boot Room/}).click();
  await page.waitForURL(url=>url.pathname==='/beta/phone-frame.html'&&url.searchParams.get('view')==='boot-room');
  await app(page).getByRole('heading',{name:/isolated service fixture/}).waitFor();
  assert.match(decodeURIComponent(new URL(page.url()).hash),/18765/);

  const seenCompetition = [];
  page.on('request', request=>{
    const path=new URL(request.url()).pathname;
    if(path.includes('competition'))seenCompetition.push(path);
  });
  await page.route('**/competition.json*',route=>route.abort());
  await page.goto(origin+'/beta/barry-air/?shell=shed');
  await page.locator('.field[aria-busy="false"]').waitFor();
  assert.equal(await page.locator('#pigeon-name').innerText(),'Boundary Pigeon');
  assert.equal(await page.locator('#call-sign').innerText(),'TF2AC 18765');
  assert(seenCompetition.includes('/competition.json'));
  assert(seenCompetition.includes('/beta/competition-fallback.json'));
  await page.unroute('**/competition.json*');
  console.log('PASS: Challenges return, Keep/Share, Boot Room route, Barry Air canonical fallback');

  await page.goto(origin+'/clubfinder.html?compat=1#keep');
  await page.waitForURL(url=>url.pathname==='/beta/phone-frame.html'&&url.searchParams.get('view')==='campaign');
  assert.equal(new URL(page.url()).searchParams.get('compat'),'1');
  assert.equal(new URL(page.url()).hash,'#keep');
  await page.goto(origin+'/clubfinder.html?stats=1&shell=shed');
  await page.waitForURL('**/clubfinder-beta.html?stats=1&shell=shed');
  await page.getByRole('button',{name:'← My Campaign',exact:true}).click();
  await page.waitForURL('**/beta/phone-frame.html?view=campaign');
  await page.goto(origin+'/beta/stats-beta.html');
  await page.waitForURL('**/clubfinder-beta.html?stats=1');
  await page.getByRole('button',{name:'← My Campaign',exact:true}).waitFor();
  for (const [name, website] of [['Woking FC',null],['Trafford',null],['Trafford FC',null],
                               ['Maidstone United FC','https://maidstoneunited.co.uk/']]){
    await page.goto(origin+'/beta/club-details.html?club='+encodeURIComponent(name));
    await page.locator('#details').waitFor();
    assert.equal(await page.locator('#website a').count(),website?1:0,name);
    if(website)assert.equal(await page.locator('#website a').getAttribute('href'),website);
    assert.equal(await page.getByRole('link',{name:'Explore Tin Foil FA Cup'}).first().getAttribute('href'),'/');
  }
  const oldSnapshot='tffc.clubfinderReturnSnapshot.v1';
  await page.evaluate(key=>sessionStorage.setItem(key,JSON.stringify({
    resultsHtml:'<a href="https://wokingfc.co.uk/" id="unpromoted-shed-marker">Shed-only website</a>',
  })),oldSnapshot);
  await page.goto(origin+'/beta/clubfinder-journey.html?from=challenges-exit-v3');
  await page.locator('.chosen-campaign-current').waitFor();
  assert.equal(await page.locator('#unpromoted-shed-marker').count(),0);
  assert.equal(allocations(),1);
  await page.goto(origin+'/beta/clubfinder-beta.html?geometryProof=1&crestReport=1&singleFrame=0&viewportFit=1');
  assert.equal(await page.locator('html.tffc-geometry-proof, html.tffc-opening-fit').count(),0);
  await page.locator('.chosen-campaign-current').waitFor();
  assert.equal(allocations(),1);
  assert.equal((await saved(page)).pigeonName,before.pigeonName);
  await page.goto(origin+'/beta/index.html?old=1#kept');
  await page.waitForURL(origin+'/?old=1#kept');
  assert.equal(await app(page).locator('.crest').evaluate(img=>img.getAttribute('src')),'tffc-splash-logo-q80.webp');
  await chromiumContext.close();
  console.log('PASS: bookmarked routes, direct facts, withheld aliases and cached Shed HTML isolation');

  await checkInstalledHandover({newContext:async options=>{
    const isolated=await browser.newContext(options);
    await isolated.route('https://**/*', route=>route.abort());
    isolated.on('request',req=>{if(forbidden.test(new URL(req.url()).pathname))leaks.push(req.url());});
    return isolated;
  }},origin);
  console.log('PASS: simulated cookie-only Keep installation, restore and no new allocation');
  assert.deepEqual(leaks,[]);
  assert.deepEqual([...missing],[]);
} finally {
  await browser.close();
  server.close();
}
