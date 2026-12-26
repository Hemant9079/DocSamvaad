// Run against the local test database and dev server only.
import assert from 'node:assert/strict';
import test from 'node:test';

const origin = 'http://127.0.0.1:3000';
const versions = '/api/resume/versions';

test('version access, retention, duplicate suppression and exact source', async t => {
  const request = (cookie, path, data) => fetch(origin + path, {
    headers: { origin, cookie, 'content-type':'application/json' },
    method:data ? 'POST':'GET', body:JSON.stringify(data),
  });
  async function account() {
    const email = crypto.randomUUID()+'@example.com', password = crypto.randomUUID();
    const response = await request('', '/api/auth/sign-up/email', {email,password,name:'Local version test'});
    assert.equal(response.ok,true);
    const cookie = response.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');
    t.after(async()=>assert.equal((await request(cookie,'/api/auth/delete-user',{password})).ok,true));
    return cookie;
  }
  assert.equal((await request('',versions)).status,401);
  const a = await account(), b = await account();
  const cv = i => ({name:'Sample',style:{},latex:'Revision '+i});
  assert.equal((await request(a,versions,{})).status,400);
  for (let i=0;i<22;i++) assert.equal((await request(a,versions,cv(i))).ok,true);
  assert.deepEqual(await (await request(b,versions)).json(),[]);
  const read = async()=> (await request(a,versions)).json();
  const list = await read();
  assert.deepEqual(list.map(v=>v.cv.latex),Array.from({length:20},(_,i)=>cv(21-i).latex));
  await request(a,versions,cv(21));
  assert.deepEqual(await read(),list);
  const latex = 'A'.repeat(1000);
  await request(a,versions,{...cv(22),latex,data:{name:'Test',summary:latex,contacts:[],sections:[]}});
  const latest = (await read())[0].cv;
  assert.equal(latest.latex,latex);
  assert.equal(latest.data,null);
});
