import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test, { after } from "node:test";
import {
  AccountsDB,
  generatePassword,
  hashPassword,
  LoginThrottle,
  normalizeUsername,
  SESSION_TTL_SEC,
  verifyPassword,
} from "./accounts.ts";
import { AuthError, NotFoundError } from "./errors.ts";

const root = mkdtempSync(path.join(tmpdir(), "asl-accounts-tests-"));
after(() => rmSync(root, { recursive: true, force: true }));

function freshDb(now?: () => number): AccountsDB {
  const dir = mkdtempSync(path.join(root, "asl-accounts-"));
  return new AccountsDB({ dbPath: path.join(dir, "accounts.db"), now });
}

test("密码哈希加盐，同一密码两次结果不同且都能校验", async () => {
  const a = await hashPassword("correct horse");
  const b = await hashPassword("correct horse");
  assert.notEqual(a, b);
  assert.ok(a.startsWith("scrypt$"));
  assert.ok(!a.includes("correct horse"));
  assert.equal(await verifyPassword("correct horse", a), true);
  assert.equal(await verifyPassword("wrong", a), false);
  assert.equal(await verifyPassword("x", "not-a-hash"), false);
});

test("用户名规范化与校验", () => {
  assert.equal(normalizeUsername("  Learner.01 "), "learner.01");
  assert.throws(() => normalizeUsername("a"), AuthError);
  assert.throws(() => normalizeUsername("-bad"), AuthError);
  assert.throws(() => normalizeUsername("has space"), AuthError);
  assert.match(generatePassword(), /^[a-zA-Z2-9]{12}$/);
});

test("空库初始化 admin/admin，首次登录必须改密；重复初始化不覆盖密码", async () => {
  const db = freshDb();
  const boot = await db.ensureBootstrapAdmin();
  assert.ok(boot);
  assert.equal(boot.username, "admin");
  assert.equal(boot.is_admin, true);
  assert.equal(boot.must_change_password, true);
  assert.equal((await db.verifyLogin("admin", "admin")).id, boot.id);
  assert.equal(await db.ensureBootstrapAdmin(), null);
  await assert.rejects(db.changePassword(boot.id, "admin", "short"), /至少 8 位/);
  assert.equal(db.getUser(boot.id).must_change_password, true);
  assert.equal((await db.changePassword(boot.id, "admin", "new-password-1")).must_change_password, false);
  assert.equal(await db.ensureBootstrapAdmin(), null);
  assert.equal((await db.verifyLogin("admin", "new-password-1")).id, boot.id);
  await assert.rejects(db.verifyLogin("admin", "admin"), /用户名或密码错误/);
});

test("并发初始化只创建一个管理员；非空账号库不补建或修改用户", async () => {
  const db = freshDb();
  const results = await Promise.all([db.ensureBootstrapAdmin(), db.ensureBootstrapAdmin()]);
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(db.countUsers(), 1);
  assert.equal((await db.verifyLogin("admin", "admin")).must_change_password, true);

  const existingDb = freshDb();
  const existing = await existingDb.register({ username: "learner", password: "password-1" });
  assert.equal(await existingDb.ensureBootstrapAdmin(), null);
  assert.deepEqual(existingDb.listUsers(), [existing]);
});

test("bootstrap 初始密码例外不放宽管理员建号、自助注册和新密码长度要求", async () => {
  const db = freshDb();
  await assert.rejects(db.createUser({ username: "other-admin", password: "admin", isAdmin: true }), /至少 8 位/);
  await assert.rejects(db.register({ username: "learner", password: "admin" }), /至少 8 位/);
  assert.equal(db.countUsers(), 0);
});

test("管理员建号：随机密码可直接登录，无强制改密；重名报错", async () => {
  const db = freshDb();
  const { user, initialPassword } = await db.createUser({ username: "Learner.01" });
  assert.equal(user.username, "learner.01");
  assert.equal(Object.hasOwn(user, "display_name"), false);
  assert.equal(user.must_change_password, false);
  assert.equal(user.is_admin, false);
  assert.equal((await db.verifyLogin("LEARNER.01", initialPassword)).id, user.id);
  await assert.rejects(db.createUser({ username: "learner.01" }), /已存在/);
  const admin = await db.createUser({ username: "created-admin", isAdmin: true });
  assert.equal((await db.verifyLogin("created-admin", admin.initialPassword)).must_change_password, false);
});

test("自助注册只需用户名与密码；不保存姓名，重复用户名与短密码报错", async () => {
  const db = freshDb();
  const user = await db.register({ username: "A10086", password: "password-1" });
  assert.equal(user.username, "a10086");
  assert.equal(Object.hasOwn(user, "display_name"), false);
  assert.equal(user.must_change_password, false);
  assert.equal(user.is_admin, false);
  assert.ok(user.last_login_at);
  assert.equal((await db.verifyLogin("a10086", "password-1")).id, user.id);

  await assert.rejects(db.register({ username: "a10086", password: "password-1" }), /已存在/);
  await assert.rejects(db.register({ username: "a10087", password: "short" }), /至少 8 位/);
});

test("修改用户名保留账号 ID、密码、角色和会话，规范化并拒绝重名与无效输入", async () => {
  const db = freshDb();
  const { user } = await db.createUser({ username: "learner01", password: "password-1", isAdmin: true });
  const session = db.createSession(user.id);
  const updated = db.renameUser(user.id, "  Learner.New  ");
  assert.deepEqual(updated, { ...user, username: "learner.new" });
  assert.equal(db.userForSession(session.token)?.username, "learner.new");
  assert.equal((await db.verifyLogin("learner.new", "password-1")).id, user.id);
  await assert.rejects(db.verifyLogin("learner01", "password-1"), /用户名或密码错误/);
  await db.createUser({ username: "learner02" });
  assert.throws(() => db.renameUser(user.id, "LEARNER02"), /已存在/);
  assert.throws(() => db.renameUser(user.id, "has space"), AuthError);
  assert.throws(() => db.renameUser(9999, "missing01"), NotFoundError);
  assert.equal(db.getUser(user.id).username, "learner.new");
  assert.equal(db.renameUser(user.id, "LEARNER.NEW").id, user.id);
});

test("删除账号注销其所有会话，不影响其他账号，新建同名账号不会继承旧 ID", async () => {
  const dbPath = path.join(mkdtempSync(path.join(root, "asl-delete-account-")), "accounts.db");
  const db = new AccountsDB({ dbPath });
  const { user } = await db.createUser({ username: "remove01", password: "password-1" });
  const { user: other } = await db.createUser({ username: "keep01" });
  const first = db.createSession(user.id);
  const second = db.createSession(user.id);
  const keep = db.createSession(other.id);
  db.deleteUser(user.id);
  assert.throws(() => db.getUser(user.id), NotFoundError);
  assert.equal(db.userForSession(first.token), null);
  assert.equal(db.userForSession(second.token), null);
  assert.equal(db.userForSession(keep.token)?.id, other.id);
  const stored = new DatabaseSync(dbPath);
  assert.equal(stored.prepare("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?").get(user.id)?.n, 0);
  assert.equal(stored.prepare("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?").get(other.id)?.n, 1);
  stored.close();
  await assert.rejects(db.verifyLogin("remove01", "password-1"), /用户名或密码错误/);
  const replacement = await db.createUser({ username: "remove01" });
  assert.ok(replacement.user.id > user.id);
  assert.equal(db.userForSession(first.token), null);
  assert.throws(() => db.deleteUser(user.id), NotFoundError);
});

test("不能删除最后一个可用管理员，拒绝删除保留其会话", async () => {
  const db = freshDb();
  const { user: first } = await db.createUser({ username: "admin01", isAdmin: true });
  const firstSession = db.createSession(first.id);
  assert.throws(() => db.deleteUser(first.id), /最后一个管理员/);
  assert.equal(db.userForSession(firstSession.token)?.id, first.id);
  const { user: second } = await db.createUser({ username: "admin02", isAdmin: true });
  db.setDisabled(second.id, true);
  assert.throws(() => db.deleteUser(first.id), /最后一个管理员/);
  db.setDisabled(second.id, false);
  db.deleteUser(first.id);
  assert.equal(db.userForSession(firstSession.token), null);
  assert.equal(db.getUser(second.id).is_admin, true);
  assert.throws(() => db.deleteUser(second.id), /最后一个管理员/);
});

test("并发注册同一用户名：只有一个成功，另一个报已存在", async () => {
  const db = freshDb();
  const input = { username: "same", password: "password-1" };
  const results = await Promise.allSettled([db.register(input), db.register(input)]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const rejected = results.find((r) => r.status === "rejected");
  assert.match(String(rejected?.reason), /已存在/);
});

test("登录失败不区分用户不存在与密码错误", async () => {
  const db = freshDb();
  await db.createUser({ username: "wang", password: "password-1" });
  await assert.rejects(db.verifyLogin("wang", "nope"), /用户名或密码错误/);
  await assert.rejects(db.verifyLogin("ghost", "nope"), /用户名或密码错误/);
});

test("改密：校验旧密码与长度，成功后清除须改密标记，旧密码失效", async () => {
  const db = freshDb();
  const { user, initialPassword } = await db.createUser({ username: "zhao" });
  await assert.rejects(db.changePassword(user.id, "wrong", "new-password-1"), /当前密码不正确/);
  await assert.rejects(db.changePassword(user.id, initialPassword, "short"), /至少 8 位/);
  await assert.rejects(db.changePassword(user.id, initialPassword, initialPassword), /不能与当前密码相同/);
  const updated = await db.changePassword(user.id, initialPassword, "new-password-1");
  assert.equal(updated.must_change_password, false);
  await assert.rejects(db.verifyLogin("zhao", initialPassword), /用户名或密码错误/);
  assert.equal((await db.verifyLogin("zhao", "new-password-1")).id, user.id);
});

test("改密注销其它会话，保留当前会话", async () => {
  const db = freshDb();
  const { user, initialPassword } = await db.createUser({ username: "qian" });
  const current = db.createSession(user.id);
  const other = db.createSession(user.id);
  await db.changePassword(user.id, initialPassword, "new-password-1", AccountsDB.tokenHash(current.token));
  assert.equal(db.userForSession(current.token)?.id, user.id);
  assert.equal(db.userForSession(other.token), null);
});

test("会话：按 token 取用户，过期、退出、停用后失效", async () => {
  let now = 1_000_000;
  const db = freshDb(() => now);
  const { user } = await db.createUser({ username: "sun" });
  const s = db.createSession(user.id);
  assert.equal(db.userForSession(s.token)?.id, user.id);
  assert.equal(db.userForSession("forged-token"), null);
  assert.equal(db.userForSession(undefined), null);

  now += SESSION_TTL_SEC + 1;
  assert.equal(db.userForSession(s.token), null);

  const s2 = db.createSession(user.id);
  db.deleteSession(s2.token);
  assert.equal(db.userForSession(s2.token), null);

  const s3 = db.createSession(user.id);
  db.setDisabled(user.id, true);
  assert.equal(db.userForSession(s3.token), null);
  db.setDisabled(user.id, false);
  assert.equal(db.userForSession(s3.token), null, "停用时已删除会话，恢复后需重新登录");
});

test("停用账号无法登录；重置密码生成新初始密码并注销会话", async () => {
  const db = freshDb();
  const { user, initialPassword } = await db.createUser({ username: "zhou" });
  await db.changePassword(user.id, initialPassword, "new-password-1");
  db.setDisabled(user.id, true);
  await assert.rejects(db.verifyLogin("zhou", "new-password-1"), /已停用/);
  db.setDisabled(user.id, false);

  const s = db.createSession(user.id);
  const reset = await db.resetPassword(user.id);
  assert.equal(reset.user.must_change_password, false);
  assert.equal(db.userForSession(s.token), null);
  await assert.rejects(db.verifyLogin("zhou", "new-password-1"), /用户名或密码错误/);
  assert.equal((await db.verifyLogin("zhou", reset.initialPassword)).id, user.id);
});

test("系统初始管理员的随机密码仍要求修改，正常账号重置后直接登录", async () => {
  const db = freshDb();
  const bootstrap = await db.ensureBootstrapAdmin();
  assert.ok(bootstrap);
  const reset = await db.resetPassword(bootstrap.id);
  assert.equal(reset.user.must_change_password, true);
  assert.equal((await db.verifyLogin("admin", reset.initialPassword)).must_change_password, true);
  await db.changePassword(bootstrap.id, reset.initialPassword, "new-password-1");
  const next = await db.resetPassword(bootstrap.id);
  assert.equal((await db.verifyLogin("admin", next.initialPassword)).must_change_password, false);
});

test("至少保留一个可用管理员", async () => {
  const db = freshDb();
  const boot = await db.ensureBootstrapAdmin();
  assert.ok(boot);
  assert.throws(() => db.setDisabled(boot.id, true), /最后一个管理员/);
  assert.throws(() => db.setAdmin(boot.id, false), /至少需要保留一个管理员/);
  const { user: second } = await db.createUser({ username: "admin2", isAdmin: true });
  db.setAdmin(boot.id, false);
  assert.equal(db.getUser(boot.id).is_admin, false);
  assert.throws(() => db.setDisabled(second.id, true), /最后一个管理员/);
});

test("登录限速：连续失败锁定，锁定期内正确密码也拒绝，期满恢复", async () => {
  let ms = 0;
  const throttle = new LoginThrottle(3, 60_000, 30_000, () => ms);
  const dir = mkdtempSync(path.join(root, "asl-accounts-"));
  const db = new AccountsDB({ dbPath: path.join(dir, "accounts.db"), throttle });
  await db.createUser({ username: "wu", password: "password-1" });
  for (let i = 0; i < 3; i++) await assert.rejects(db.verifyLogin("wu", "bad"));
  await assert.rejects(db.verifyLogin("wu", "password-1"), /失败次数过多/);
  ms += 30_001;
  assert.equal((await db.verifyLogin("wu", "password-1")).username, "wu");
});
