import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "arena-end-"));
process.env.DB_PATH = join(dir, "test.sqlite");
process.env.ARENA_MATCH_MS = "1000";
process.env.ARENA_PROMO_IDLE_MS = "2000";
const { db, run, get } = await import("../server/db.mjs");
const arena = await import("../server/arena.mjs");
after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
for (const id of ["a", "b", "c"]) {
  run("INSERT INTO users(id,name,password,role,class) VALUES(?,?,?,'student','class')", id, id, "x");
  run("INSERT INTO arena_ranks(user_id,stars,tier,updated) VALUES(?,5,1,0)", id);
}
run("INSERT INTO arena_questions(topic,level,title,description,tests,source,created) VALUES('x',1,'x','x','[]','bank',0)");
function match(a, b = '', ai = 0, age = 0, status = 'play') {
  return Number(run("INSERT INTO arena_matches(user_a,user_b,ai,question_id,status,created) VALUES(?,?,?,1,?,?)", a, b, ai, status, Date.now() - age).lastInsertRowid);
}
const user = (id) => ({ id, name: id, role: 'student' });
const rank = (id) => get('SELECT stars,wins,losses FROM arena_ranks WHERE user_id=?', id);

test('认输鉴权、幂等、旧请求不影响新对局', async () => {
  const id = match('a', 'b');
  assert.throws(() => arena.surrender(user('c'), {matchId:id}), { status: 404 });
  assert.throws(() => arena.surrender(user('a'), {matchId:String(id)}), { status: 400 });
  const beforeA = rank('a'), beforeB = rank('b');
  assert.equal(arena.surrender(user('a'), {matchId:id}).status, 'over');
  assert.equal(arena.surrender(user('a'), {matchId:id}).status, 'over');
  assert.deepEqual({...rank('a')}, {...beforeA, losses:beforeA.losses+1});
  assert.deepEqual({...rank('b')}, {...beforeB, stars:beforeB.stars+1, wins:beforeB.wins+1});
  const next = match('a', '', 1);
  arena.surrender(user('a'), {matchId:id});
  assert.equal(get('SELECT status FROM arena_matches WHERE id=?', next).status, 'play');
  assert.equal((await arena.status(user('b'), id)).match.id, id);
  arena.surrender(user('a'), {matchId:next});
});

test('离线超时：双方未交不计，单方部分通过获胜，AI 未交记负不扣星', async () => {
  let a = rank('a'), b = rank('b');
  const empty = match('a','b',0,2000);
  arena.sweepExpired(); arena.sweepExpired();
  assert.equal(get('SELECT status FROM arena_matches WHERE id=?', empty).status, 'over');
  assert.deepEqual({...rank('a')}, {...a}); assert.deepEqual({...rank('b')}, {...b});
  const one = match('a','b',0,2000);
  run("INSERT INTO arena_answers(match_id,user_id,code,passed,total,created) VALUES(?,'a','x',1,3,?)", one, Date.now()-1500);
  arena.sweepExpired();
  assert.equal(get('SELECT winner FROM arena_matches WHERE id=?', one).winner, 'a');
  assert.equal(rank('a').wins, a.wins+1); assert.equal(rank('b').losses, b.losses+1);
  a = rank('a');
  const ai = match('a','',1,2000,'wait');
  arena.sweepExpired();
  assert.equal(get('SELECT status FROM arena_matches WHERE id=?', ai).status, 'over');
  assert.equal(rank('a').stars, a.stars); assert.equal(rank('a').losses, a.losses+1);
  await assert.rejects(arena.answer(user('a'), {matchId: ai, code:'x'}), {status:409});
  const expired = match('a','b',0,2000);
  a = rank('a'); b = rank('b');
  arena.surrender(user('a'), {matchId:expired});
  assert.deepEqual({...rank('a')}, {...a}); assert.deepEqual({...rank('b')}, {...b});
  const recovered = match('a','b',0,2000);
  run("INSERT INTO arena_answers(match_id,user_id,code,passed,total,created) VALUES(?,'a','x',1,3,?)", recovered, Date.now()-1500);
  run("INSERT INTO arena_answers(match_id,user_id,code,passed,total,created) VALUES(?,'b','x',2,3,?)", recovered, Date.now()-1400);
  arena.sweepExpired();
  assert.equal(get('SELECT winner FROM arena_matches WHERE id=?', recovered).winner, 'b');
});

const PROMO_Q = JSON.stringify([{ topic: 'x', level: 1, title: 't1', description: 'd', tests: [{ in: '', out: '' }] }]);
function promotion(userId, age = 0, status = 'play') {
  const t = Date.now() - age;
  return Number(run("INSERT INTO promotions(user_id,tier,status,correct,wrong,questions,created,last) VALUES(?,?,?,0,0,?,?,?)", userId, 0, status, PROMO_Q, t, t).lastInsertRowid);
}
function rankFull(id) { return get('SELECT stars,wins,losses,penalty FROM arena_ranks WHERE user_id=?', id); }

test('晋级赛主动放弃：立即结束、按失败扣 1 星、重复请求不重复扣星', async () => {
  const id = promotion('a');
  const before = { ...rankFull('a') };
  const v = arena.promotionLeave(user('a'));
  assert.equal(v.status, 'over');
  assert.match(v.result, /放弃/);
  const after = { ...rankFull('a') };
  assert.equal(after.stars, before.stars - 1);
  assert.equal(after.penalty, before.penalty + 1);
  assert.throws(() => arena.promotionLeave(user('a')), { status: 409 });
  assert.deepEqual({ ...rankFull('a') }, after);
  await assert.rejects(arena.promotionAnswer(user('a'), { promotionId: id, code: 'x' }), { status: 409 });
});

test('晋级赛超时不作答自动放弃；未作答时间够的不误伤', () => {
  const idle = promotion('b', 5000);
  const busy = promotion('c', 0);
  const b0 = { ...rankFull('b') }, c0 = { ...rankFull('c') };
  arena.sweepExpired();
  assert.equal(get('SELECT status FROM promotions WHERE id=?', idle).status, 'over');
  assert.equal(rankFull('b').stars, b0.stars - 1);
  assert.equal(get('SELECT status FROM promotions WHERE id=?', busy).status, 'play');
  assert.equal(rankFull('c').stars, c0.stars);
  // 学生离开很久后回来，看到已结束而不是卡在 play。
  const stale = promotion('b', 5000);
  assert.equal(arena.promotionInfo(user('b')).promotion, null);
  assert.equal(get('SELECT status FROM promotions WHERE id=?', stale).status, 'over');
  assert.match(get('SELECT result FROM promotions WHERE id=?', stale).result, /放弃/);
});
