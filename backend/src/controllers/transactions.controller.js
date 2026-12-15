const { z } = require('zod');
const pool = require('../config/db');
const { HttpError, idSchema, money, dateStr } = require('../utils/http');

const createSchema = z.object({
  account_id: idSchema,
  category_id: idSchema.nullish(),
  type: z.enum(['income', 'expense']),
  amount: money,
  description: z.string().trim().max(255).nullish(),
  transaction_date: dateStr.optional(),
});
const updateSchema = createSchema
  .partial()
  .refine((o) => Object.keys(o).length > 0, 'Nothing to update');

const transferSchema = z
  .object({
    from_account_id: idSchema,
    to_account_id: idSchema,
    amount: money,
    description: z.string().trim().max(255).nullish(),
    transaction_date: dateStr.optional(),
  })
  .refine((o) => o.from_account_id !== o.to_account_id, {
    message: 'Accounts must be different',
    path: ['to_account_id'],
  });

const querySchema = z.object({
  account_id: idSchema.optional(),
  category_id: idSchema.optional(),
  type: z.enum(['income', 'expense']).optional(),
  from: dateStr.optional(),
  to: dateStr.optional(),
  search: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

const SELECT = `
  SELECT t.id, t.account_id, a.name AS account_name, t.category_id, c.name AS category_name,
         t.type, t.amount, t.description, t.transaction_date, t.transfer_id, t.created_at
  FROM transactions t
  JOIN accounts a ON a.id = t.account_id
  LEFT JOIN categories c ON c.id = t.category_id`;

// Checks that the account and category belong to the user and that the category type matches
const assertOwnership = async (client, userId, { account_id, category_id, type }) => {
  const acc = await client.query('SELECT 1 FROM accounts WHERE id = $1 AND user_id = $2', [account_id, userId]);
  if (!acc.rowCount) throw new HttpError(404, 'Account not found');
  if (category_id != null) {
    const cat = await client.query('SELECT type FROM categories WHERE id = $1 AND user_id = $2', [category_id, userId]);
    if (!cat.rowCount) throw new HttpError(404, 'Category not found');
    if (cat.rows[0].type !== type) throw new HttpError(400, 'Category type does not match the transaction type');
  }
};

const list = async (req, res) => {
  const q = req.valid;
  const where = ['a.user_id = $1'];
  const params = [req.user.id];
  const add = (sql, value) => {
    params.push(value);
    where.push(sql.replace('?', `$${params.length}`));
  };
  if (q.account_id) add('t.account_id = ?', q.account_id);
  if (q.category_id) add('t.category_id = ?', q.category_id);
  if (q.type) add('t.type = ?', q.type);
  if (q.from) add('t.transaction_date >= ?', q.from);
  if (q.to) add('t.transaction_date <= ?', q.to);
  if (q.search) add("t.description ILIKE ?", `%${q.search.replace(/[%_\\]/g, '\\$&')}%`);
  const clause = where.join(' AND ');

  const [data, total] = await Promise.all([
    pool.query(
      `${SELECT} WHERE ${clause}
       ORDER BY t.transaction_date DESC, t.id DESC LIMIT ${q.limit} OFFSET ${q.offset}`,
      params
    ),
    pool.query(
      `SELECT COUNT(*)::int AS n FROM transactions t JOIN accounts a ON a.id = t.account_id WHERE ${clause}`,
      params
    ),
  ]);
  res.json({ data: data.rows, total: total.rows[0].n, limit: q.limit, offset: q.offset });
};

const getById = async (userId, id, client = pool) => {
  const { rows } = await client.query(`${SELECT} WHERE t.id = $1 AND a.user_id = $2`, [id, userId]);
  return rows[0];
};

const create = async (req, res) => {
  const b = req.body;
  await assertOwnership(pool, req.user.id, b);
  const { rows } = await pool.query(
    `INSERT INTO transactions (account_id, category_id, type, amount, description, transaction_date)
     VALUES ($1,$2,$3,$4,$5,COALESCE($6::date, CURRENT_DATE)) RETURNING id`,
    [b.account_id, b.category_id ?? null, b.type, b.amount, b.description ?? null, b.transaction_date ?? null]
  );
  res.status(201).json(await getById(req.user.id, rows[0].id));
};

const update = async (req, res) => {
  const current = await getById(req.user.id, req.params.id);
  if (!current) throw new HttpError(404, 'Transaction not found');
  if (current.transfer_id) throw new HttpError(400, 'Transfers cannot be edited; delete and recreate it');

  const merged = { ...current, ...req.body };
  // Changing the type invalidates the old category unless a new one was sent
  if (req.body.type && req.body.type !== current.type && req.body.category_id === undefined) {
    merged.category_id = null;
  }
  await assertOwnership(pool, req.user.id, merged);
  await pool.query(
    `UPDATE transactions SET account_id=$2, category_id=$3, type=$4, amount=$5, description=$6, transaction_date=$7
     WHERE id = $1`,
    [current.id, merged.account_id, merged.category_id ?? null, merged.type, merged.amount, merged.description ?? null, merged.transaction_date]
  );
  res.json(await getById(req.user.id, current.id));
};

const remove = async (req, res) => {
  const current = await getById(req.user.id, req.params.id);
  if (!current) throw new HttpError(404, 'Transaction not found');
  // Deleting one side of a transfer deletes both
  if (current.transfer_id) {
    await pool.query('DELETE FROM transactions WHERE transfer_id = $1', [current.transfer_id]);
  } else {
    await pool.query('DELETE FROM transactions WHERE id = $1', [current.id]);
  }
  res.status(204).end();
};

const transfer = async (req, res) => {
  const b = req.body;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      'SELECT id, currency FROM accounts WHERE user_id = $1 AND id = ANY($2)',
      [req.user.id, [b.from_account_id, b.to_account_id]]
    );
    if (rows.length !== 2) throw new HttpError(404, 'Account not found');
    if (rows[0].currency !== rows[1].currency) throw new HttpError(400, 'Accounts must use the same currency');

    const desc = b.description || 'Transfer';
    const ins = `INSERT INTO transactions (account_id, type, amount, description, transaction_date, transfer_id)
                 VALUES ($1,$2,$3,$4,COALESCE($5::date, CURRENT_DATE),$6) RETURNING id`;
    const { rows: [{ id: transferId }] } = await client.query('SELECT gen_random_uuid() AS id');
    const out = await client.query(ins, [b.from_account_id, 'expense', b.amount, desc, b.transaction_date ?? null, transferId]);
    const inc = await client.query(ins, [b.to_account_id, 'income', b.amount, desc, b.transaction_date ?? null, transferId]);
    await client.query('COMMIT');
    res.status(201).json({
      transfer_id: transferId,
      from: await getById(req.user.id, out.rows[0].id),
      to: await getById(req.user.id, inc.rows[0].id),
    });
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

module.exports = { createSchema, updateSchema, transferSchema, querySchema, list, create, update, remove, transfer };
