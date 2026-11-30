import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import {appendFile, mkdtemp, rm} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import readline from 'node:readline';
import {checkInstalledHandover} from './keep-magic-install-browser.mjs';

const {chromium} = createRequire(import.meta.url)('playwright');
const root = process.cwd();
const tmp = await mkdtemp(join(tmpdir(), 'tffc-preview-browser-'));
const state = join(tmp, 'state');
const shedRepo = join(tmp, 'shed');
const cli = (...args) => execFileSync('python3', ['-m', 'updater.preview_release_delivery',
  '--state', state, ...args], {encoding:'utf8'});
const git = (...args) => execFileSync('git', args, {encoding:'utf8'});
const startKey='tinFoilFACupJourney_v7';
const app = page => page.frameLocator('#phoneApp');
let delivery;
let browser;

try {
  cli('stage', 'approved');
  cli('activate', 'approved', '--expect', '-');
  git('clone', '--quiet', '--shared', '--no-checkout', '--', root, shedRepo);
  git('-C', shedRepo, 'checkout', '--quiet', '--detach', git('rev-parse','HEAD').trim());
  await appendFile(join(shedRepo, 'beta/phone-frame-launch.js'),
    "\ndocument.documentElement.dataset.shedMarker='unpromoted';\n");
  git('-C',shedRepo,'add','beta/phone-frame-launch.js');
  git('-C',shedRepo,'-c','user.name=Preview test','-c','user.email=preview@example.invalid',
    'commit','-qm','Synthetic Shed-only change');

  // A second, distinguishable approved slot exists only in this test's state.
  execFileSync('python3', ['-c', `
from pathlib import Path
import json, shutil, sys
from updater.build_public_release import json_bytes, sha256
from updater.preview_release_delivery import Releases
state, fixture = map(Path, sys.argv[1:])
store = Releases(state)
base = store.bundles / 'approved'
shutil.copytree(base / 'site', fixture)
target = fixture / 'beta/phone-frame-launch.js'
target.write_bytes(target.read_bytes() + b"\\ndocument.documentElement.dataset.releaseRehearsal='successor';\\n")
inventory = json.loads((base / 'inventory.json').read_bytes())
inventory['release_id'] = 'synthetic-browser-rehearsal'
data = target.read_bytes()
inventory['files']['beta/phone-frame-launch.js'] = {'sha256':sha256(data),'bytes':len(data)}
lock = json_bytes(inventory)
store.stage('successor', fixture, lock, sha256(lock))
`, state, join(tmp, 'successor')]);

  delivery = spawn('python3', ['-m', 'updater.preview_release_delivery', '--state', state,
    'serve', '--public-port', '0', '--shed-port', '0', '--shed-repo', shedRepo, '--device-fixture'],
    {stdio:['ignore','pipe','inherit']});
  const lines=readline.createInterface({input:delivery.stdout});
  const [line]=await Promise.race([once(lines,'line'),once(delivery,'exit').then(([code])=>{
    throw Error('Preview exited before binding: '+code);
  })]);
  const {public:publicURL,shed:shedURL}=JSON.parse(line);
  browser = await chromium.launch({executablePath:process.env.TFFC_CHROMIUM || undefined});
  const unexpected=[];
  async function isolated(options={}){
    // Every external call is intercepted even when testing production contract paths.
    const context=await browser.newContext({...options,bypassCSP:true});
    await context.route('https://**/*',route=>route.abort());
    context.on('request',request=>{
      const url=new URL(request.url());
      if(url.origin===publicURL && /shed-splash|astral-portal|website_audit_queue|verified_batch|\/beta\/competition\.json/.test(url.pathname)){
        unexpected.push(url.pathname);
      }
    });
    return context;
  }
  const cold=await isolated();
  const shed=await cold.newPage();
  await shed.goto(shedURL+'/beta/');
  await shed.locator('html[data-shed-marker="unpromoted"]').waitFor();
  const page=await cold.newPage();
  const response=await page.goto(publicURL+'/?release=shed');
  assert.equal(response.headers()['x-tffc-preview-release'],'approved');
  assert.equal(await page.locator('[data-shed-marker]').count(),0);
  await app(page).getByRole('link',{name:'Start Campaign',exact:true}).waitFor();
  const bodies=await Promise.all([publicURL,shedURL].map(async origin=>{
    const result=await cold.request.get(origin+'/competition.json');
    assert.equal(result.headers()['x-tffc-preview-release'],'shared-canonical');
    return result.body();
  }));
  assert.deepEqual(...bodies);
  console.log('PASS: real Public and Shed listeners stay isolated and consume identical canonical bytes');

  const warm=await isolated();
  await warm.route('https://api.postcodes.io/**',route=>route.fulfill({
    headers:{'access-control-allow-origin':'*'},
    json:{status:200,result:{postcode:'DL5 4RQ',latitude:54.618,longitude:-1.571}}
  }));
  await warm.route('https://tffac-clubfinder-counter.anvilspringstien.workers.dev/**',route=>{
    throw Error('Restoring an existing Campaign must not allocate a new number');
  });
  const owner=await warm.newPage();
  await owner.goto(publicURL+'/');
  await owner.goto(publicURL+'/__preview__/test-campaign');
  await owner.getByRole('button',{name:'Prepare test Campaign'}).click();
  await owner.getByText('Test Campaign ready.').waitFor();
  await owner.getByRole('button',{name:'Prepare test Campaign'}).click();
  await owner.getByText('Existing preview Campaign retained.').waitFor();
  await owner.goto(publicURL+'/clubfinder.html?compat=1#kept');
  await owner.waitForURL(url=>url.pathname==='/beta/phone-frame.html'&&url.searchParams.get('compat')==='1');
  assert.equal(new URL(owner.url()).hash,'#kept');
  await app(owner).locator('.chosen-campaign-current').waitFor();
  await owner.goto(publicURL+'/beta/club-details.html?club=Trafford');
  await owner.locator('#details').waitFor();
  assert.equal(await owner.locator('#website a').count(),0);
  await owner.goto(publicURL+'/beta/index.html?cached=1');
  await owner.waitForURL(publicURL+'/?cached=1');
  assert.equal(await owner.locator('[data-shed-marker]').count(),0);
  await owner.goto(publicURL+'/beta/phone-frame.html?view=boot-room');
  await app(owner).getByRole('heading',{name:/isolated service fixture/}).waitFor();

  const before=await owner.evaluate(key=>localStorage.getItem(key),startKey);
  cli('activate','successor','--expect','approved');
  await owner.goto(publicURL+'/');
  await owner.locator('html[data-release-rehearsal="successor"]').waitFor();
  cli('rollback','--expect','successor');
  await owner.reload();
  await app(owner).getByRole('link',{name:'My Campaign',exact:true}).waitFor();
  assert.equal(await owner.locator('[data-release-rehearsal],[data-shed-marker]').count(),0);
  assert.equal(await owner.evaluate(key=>localStorage.getItem(key),startKey),before);
  await shed.reload();
  await shed.locator('html[data-shed-marker="unpromoted"]').waitFor();
  console.log('PASS: direct links, warm routes, isolated Room fixture and rollback without losing saved Campaign');

  await checkInstalledHandover({newContext:isolated},publicURL);
  assert.deepEqual(unexpected,[]);
  console.log('PASS: simulated pre-existing Campaign and cookie-only installed handover on the real router');
} finally {
  if(browser)await browser.close();
  if(delivery && delivery.exitCode===null){
    delivery.kill('SIGTERM');
    await once(delivery,'exit');
  }
  await rm(tmp,{force:true,recursive:true});
}
