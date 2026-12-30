import { sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { RELEASES } from '../src/core/news';

const API = 'https://api.appstoreconnect.apple.com/v1/';
const APP_ID = 'com.milanblaz.beastdash';
const WAIT_MS = 45 * 60_000;
const EVERY_MS = 20_000;

const { ASC_KEY_ID, ASC_ISSUER_ID } = process.env;
const [version, code] = process.argv.slice(2);
if (!version || !code) throw new Error('Usage: bun tools/testers.ts <TestFlight build number> <versionCode>');
if (!ASC_KEY_ID || !ASC_ISSUER_ID) throw new Error('ASC_KEY_ID and ASC_ISSUER_ID are needed: add the build to every TestFlight group by hand');
const release = RELEASES.find(r => r.build === Number(code));
if (!release) throw new Error(`No entry for build ${code} in src/core/news.ts`);

const key = readFileSync(path.join(homedir(), `.appstoreconnect/private_keys/AuthKey_${ASC_KEY_ID}.p8`));
const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

function token() {
  const now = Math.floor(Date.now() / 1000);
  const body = `${part({ alg: 'ES256', kid: ASC_KEY_ID, typ: 'JWT' })}.${part({ iss: ASC_ISSUER_ID, iat: now, exp: now + 600, aud: 'appstoreconnect-v1' })}`;
  return `${body}.${sign('sha256', Buffer.from(body), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
}

async function call(method: string, url: string, data?: object) {
  const reply = await fetch(API + url, {
    method,
    headers: { authorization: `Bearer ${token()}`, 'content-type': 'application/json' },
    body: data && JSON.stringify({ data }),
  });
  const text = await reply.text();
  if (!reply.ok) throw new Error(`${method} ${url}: ${reply.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

const app = (await call('GET', `apps?filter[bundleId]=${APP_ID}`)).data[0].id;
const until = Date.now() + WAIT_MS;
const find = async () => (await call('GET', `builds?filter[app]=${app}&filter[version]=${version}`)).data[0];
let build = await find();
while (!build || build.attributes.processingState === 'PROCESSING') {
  if (Date.now() > until) throw new Error(`Apple is still processing ${version}: run this again later`);
  await Bun.sleep(EVERY_MS);
  build = await find();
}
if (build.attributes.processingState !== 'VALID') throw new Error(`Apple did not accept ${version}: ${build.attributes.processingState}`);

const whatsNew = release.items.map(item => `${item.title}: ${item.text}`).join('\n');
const notes = (await call('GET', `builds/${build.id}/betaBuildLocalizations`)).data.find((n: any) => n.attributes.locale === 'en-US');
if (notes) await call('PATCH', `betaBuildLocalizations/${notes.id}`, { type: 'betaBuildLocalizations', id: notes.id, attributes: { whatsNew } });
else await call('POST', 'betaBuildLocalizations', { type: 'betaBuildLocalizations', attributes: { locale: 'en-US', whatsNew }, relationships: { build: { data: { type: 'builds', id: build.id } } } });

const groups = (await call('GET', `apps/${app}/betaGroups?limit=200`)).data;
const missing = groups.filter((g: any) => !g.attributes.hasAccessToAllBuilds);
if (missing.length) await call('POST', `builds/${build.id}/relationships/betaGroups`, missing.map((g: any) => ({ type: 'betaGroups', id: g.id })));

const state = async () => (await call('GET', `builds/${build.id}/buildBetaDetail`)).data.attributes.externalBuildState;
if ((await state()) === 'READY_FOR_BETA_SUBMISSION') {
  await call('POST', 'betaAppReviewSubmissions', { type: 'betaAppReviewSubmissions', relationships: { build: { data: { type: 'builds', id: build.id } } } });
}
console.log(`TestFlight build ${version}: ${groups.map((g: any) => g.attributes.name).join(', ')}. External testers: ${await state()}`);
