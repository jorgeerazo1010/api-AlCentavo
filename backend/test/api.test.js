// Integration test. Needs the API + database running:
//   API_URL=http://localhost:3000 npm test
const { test } = require('node:test');
const assert = require('node:assert/strict');

const BASE = process.env.API_URL || 'http://localhost:3000';
const email = `test_${Date.now()}@example.com`;
let token;

const api = async (method, path, body, tk = token) => {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(tk ? { Authorization: `Bearer ${tk}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
};

test('auth: register, duplicate, login, me', async () => {
  const r = await api('POST', '/auth/register', { name: 'Test User', email, password: 'password123' }, null);
  assert.equal(r.status, 201);
  token = r.body.token;
  assert.equal((await api('POST', '/auth/register', { name: 'Test User', email, password: 'password123' }, null)).status, 409);
  assert.equal((await api('POST', '/auth/login', { email, password: 'wrong-pass' }, null)).status, 401);
  assert.equal((await api('POST', '/auth/login', { email, password: 'password123' }, null)).status, 200);
  assert.equal((await api('GET', '/auth/me')).body.email, email);
  assert.equal((await api('GET', '/accounts', null, null)).status, 401);
});

test('new user gets default categories and a cash account', async () => {
  const cats = await api('GET', '/categories');
  assert.equal(cats.body.length, 13);
  const accs = await api('GET', '/accounts');
  assert.equal(accs.body.length, 1);
  assert.equal(accs.body[0].name, 'Efectivo');
});

test('transactions, balance, budgets, reports and transfers', async () => {
  const cash = (await api('GET', '/accounts')).body[0];
  const bank = (await api('POST', '/accounts', { name: 'Banco', type: 'bank', initial_balance: 500 })).body;
  assert.equal(bank.balance, 500);
  assert.equal((await api('POST', '/accounts', { name: 'Banco' })).status, 409);

  const cats = (await api('GET', '/categories')).body;
  const food = cats.find((c) => c.name === 'Alimentación');
  const salary = cats.find((c) => c.name === 'Salario');

  const inc = await api('POST', '/transactions', { account_id: cash.id, category_id: salary.id, type: 'income', amount: 1000 });
  assert.equal(inc.status, 201);
  const exp = await api('POST', '/transactions', { account_id: cash.id, category_id: food.id, type: 'expense', amount: 40.5, description: 'Super' });
  assert.equal(exp.status, 201);

  // category type must match
  assert.equal((await api('POST', '/transactions', { account_id: cash.id, category_id: salary.id, type: 'expense', amount: 5 })).status, 400);
  assert.equal((await api('POST', '/transactions', { account_id: cash.id, type: 'expense', amount: -5 })).status, 400);

  const upd = await api('PUT', `/transactions/${exp.body.id}`, { amount: 50 });
  assert.equal(upd.body.amount, 50);

  const tr = await api('POST', '/transactions/transfer', { from_account_id: cash.id, to_account_id: bank.id, amount: 200 });
  assert.equal(tr.status, 201);
  assert.equal((await api('PUT', `/transactions/${tr.body.from.id}`, { amount: 1 })).status, 400);

  const accs = (await api('GET', '/accounts')).body;
  assert.equal(accs.find((a) => a.id === cash.id).balance, 750); // 1000 - 50 - 200
  assert.equal(accs.find((a) => a.id === bank.id).balance, 700);

  const list = await api('GET', '/transactions?type=expense&search=super');
  assert.equal(list.body.total, 1);

  const now = new Date();
  const budget = await api('POST', '/budgets', { category_id: food.id, amount_limit: 100, month: now.getMonth() + 1, year: now.getFullYear() });
  assert.equal(budget.status, 201);
  const budgets = (await api('GET', '/budgets')).body;
  assert.equal(budgets[0].spent, 50);
  assert.equal(budgets[0].percent, 50);

  const sum = (await api('GET', '/reports/summary')).body;
  assert.equal(sum.income, 1000); // transfers are not counted
  assert.equal(sum.expense, 50);
  assert.equal(sum.total_balance, 1450);
  assert.equal((await api('GET', '/reports/monthly')).body.months.length, 12);

  // Deleting one side of a transfer removes both
  assert.equal((await api('DELETE', `/transactions/${tr.body.from.id}`)).status, 204);
  assert.equal((await api('GET', '/accounts')).body.find((a) => a.id === bank.id).balance, 500);
});

test('data is isolated between users', async () => {
  const other = await api('POST', '/auth/register', { name: 'Other', email: `o_${email}`, password: 'password123' }, null);
  const mine = (await api('GET', '/accounts')).body[0];
  assert.equal((await api('DELETE', `/accounts/${mine.id}`, null, other.body.token)).status, 404);
  assert.equal((await api('POST', '/transactions', { account_id: mine.id, type: 'expense', amount: 1 }, other.body.token)).status, 404);
  assert.equal((await api('GET', '/accounts/abc')).status, 400);
});
