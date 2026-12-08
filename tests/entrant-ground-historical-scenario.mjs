// Historical ground-review UI scenario only; never modify competition files.
// The separate Python and JS evidence checks continue to use current canonical data.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
export async function routeHistoricalGroundScenario(page){
 const bytes=readFileSync(process.env.TFFC_ENTRANT_GROUND_HISTORICAL||'/tmp/tffc-entrant-ground-historical.json');
 assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),
  '42f9a8893e2cc5245094250ecbbea3ca84b3f331','Historical competition snapshot bytes changed');
 const data=JSON.parse(bytes);
 assert.equal(data.season,'2026-27');
 assert.equal(data.source_round,'Second Round Proper');
 assert.ok(Object.values(data.fixtures).some(f=>f.round==='Second Round Proper'&&f.home==='Port Vale'&&f.away==='Leyton Orient'));
 await page.route(url=>url.origin==='http://127.0.0.1:8765'&&/\/(competition|competition-fallback)\.json$/.test(url.pathname),
  route=>route.fulfill({status:200,contentType:'application/json',body:bytes}));
}
