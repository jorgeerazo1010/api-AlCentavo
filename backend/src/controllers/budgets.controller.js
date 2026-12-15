const { z } = require('zod');
const pool = require('../config/db');
const { HttpError, idSchema, money } = require('../utils/http');

const month = z.coerce.number().int().min(1).max(12);
const year = z.coerce.number().int().min(2000).max(2100);

const upsertSchema = z.object({
  category_id: idSchema,
  amount_limit: money,
  month,
  year,
});
const updateSchema = z.object({ amount_limit: money });
const querySchema = z.object({ month: month.optional(), year: year.optional() });

const list = async (req, res) => {
  const now = new Date();
  const m = req.valid.month ?? now.getMonth() + 1;
  const y = req.valid.year ?? now.getFullYear();

  // spent = expenses of the category in that month (transfers excluded)
  const { rows } = await pool.query(
    `SELECT b.id, b.category_id, c.name AS category_name, b.amount_limit, b.month, b.year,
            COALESCE((
              SELECT SUM(t.amount) FROM transactions t
              JOIN accounts a ON a.id = t.account_id
              WHERE a.user_id = b.user_id AND t.category_id = b.category_id AND t.type = 'expense'
                AND t.transfer_id IS NULL
                AND t.transaction_date >= make_date(b.year, b.month, 1)
                AND t.transaction_date <  make_date(b.year, b.month, 1) + INTERVAL '1 month'
            ), 0) AS spent
     FROM budgets b JOIN categories c ON c.id = b.category_id
     WHERE b.user_id = $1 AND b.month = $2 AND b.year = $3
     ORDER BY c.name`,
    [req.user.id, m, y]
  );
  res.json(rows.map((r) => ({ ...r, remaining: r.amount_limit - r.spent, percent: Math.round((r.spent / r.amount_limit) * 100) })));
};

// Creates the budget or updates the limit if one already exists for that category/month/year
const upsert = async (req, res) => {
  const b = req.body;
  const cat = await pool.query('SELECT type FROM categories WHERE id = $1 AND user_id = $2', [b.category_id, req.user.id]);
  if (!cat.rowCount) throw new HttpError(404, 'Category not found');
  if (cat.rows[0].type !== 'expense') throw new HttpError(400, 'Budgets only apply to expense categories');

  const { rows } = await pool.query(
    `INSERT INTO budgets (user_id, category_id, amount_limit, month, year) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (user_id, category_id, month, year) DO UPDATE SET amount_limit = EXCLUDED.amount_limit
     RETURNING id, category_id, amount_limit, month, year`,
    [req.user.id, b.category_id, b.amount_limit, b.month, b.year]
  );
  res.status(201).json(rows[0]);
};

const update = async (req, res) => {
  const { rows } = await pool.query(
    `UPDATE budgets SET amount_limit = $3 WHERE id = $1 AND user_id = $2
     RETURNING id, category_id, amount_limit, month, year`,
    [req.params.id, req.user.id, req.body.amount_limit]
  );
  if (!rows[0]) throw new HttpError(404, 'Budget not found');
  res.json(rows[0]);
};

const remove = async (req, res) => {
  const { rowCount } = await pool.query('DELETE FROM budgets WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
  if (!rowCount) throw new HttpError(404, 'Budget not found');
  res.status(204).end();
};

module.exports = { upsertSchema, updateSchema, querySchema, list, upsert, update, remove };
