const { z } = require('zod');
const pool = require('../config/db');
const { HttpError } = require('../utils/http');

const base = {
  name: z.string().trim().min(1).max(100),
  type: z.enum(['cash', 'bank', 'card', 'savings', 'other']).default('cash'),
  currency: z.string().trim().toUpperCase().length(3).default('USD'),
  initial_balance: z.coerce.number().min(-999999999999).max(999999999999).default(0),
};
const createSchema = z.object(base);
const updateSchema = z
  .object({
    name: base.name,
    type: z.enum(['cash', 'bank', 'card', 'savings', 'other']),
    currency: base.currency,
    initial_balance: base.initial_balance,
  })
  .partial()
  .refine((o) => Object.keys(o).length > 0, 'Nothing to update');

// balance = initial balance + incomes - expenses
const SELECT = `
  SELECT a.id, a.name, a.type, a.currency, a.initial_balance, a.created_at,
         a.initial_balance + COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount ELSE -t.amount END), 0) AS balance
  FROM accounts a
  LEFT JOIN transactions t ON t.account_id = a.id
  WHERE a.user_id = $1`;

const list = async (req, res) => {
  const { rows } = await pool.query(`${SELECT} GROUP BY a.id ORDER BY a.name`, [req.user.id]);
  res.json(rows);
};

const getOne = async (req, res) => {
  const { rows } = await pool.query(`${SELECT} AND a.id = $2 GROUP BY a.id`, [req.user.id, req.params.id]);
  if (!rows[0]) throw new HttpError(404, 'Account not found');
  res.json(rows[0]);
};

const create = async (req, res) => {
  const { name, type, currency, initial_balance } = req.body;
  const { rows } = await pool.query(
    `INSERT INTO accounts (user_id, name, type, currency, initial_balance)
     VALUES ($1,$2,$3,$4,$5) RETURNING id, name, type, currency, initial_balance, created_at, initial_balance AS balance`,
    [req.user.id, name, type, currency, initial_balance]
  );
  res.status(201).json(rows[0]);
};

const update = async (req, res) => {
  const fields = Object.keys(req.body);
  const sets = fields.map((f, i) => `${f} = $${i + 3}`).join(', ');
  const { rowCount } = await pool.query(
    `UPDATE accounts SET ${sets} WHERE id = $1 AND user_id = $2`,
    [req.params.id, req.user.id, ...fields.map((f) => req.body[f])]
  );
  if (!rowCount) throw new HttpError(404, 'Account not found');
  return getOne(req, res);
};

const remove = async (req, res) => {
  const { rowCount } = await pool.query('DELETE FROM accounts WHERE id = $1 AND user_id = $2', [
    req.params.id,
    req.user.id,
  ]);
  if (!rowCount) throw new HttpError(404, 'Account not found');
  res.status(204).end();
};

module.exports = { createSchema, updateSchema, list, getOne, create, update, remove };
