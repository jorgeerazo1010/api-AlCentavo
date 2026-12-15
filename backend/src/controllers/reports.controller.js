const { z } = require('zod');
const pool = require('../config/db');

const querySchema = z.object({
  month: z.coerce.number().int().min(1).max(12).optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
});

// Monthly summary: totals, expenses by category and balance across all accounts
const summary = async (req, res) => {
  const now = new Date();
  const m = req.valid.month ?? now.getMonth() + 1;
  const y = req.valid.year ?? now.getFullYear();
  const range = `t.transaction_date >= make_date($2,$3,1)
                 AND t.transaction_date < make_date($2,$3,1) + INTERVAL '1 month'
                 AND t.transfer_id IS NULL`;

  const [totals, byCategory, balance] = await Promise.all([
    pool.query(
      `SELECT COALESCE(SUM(t.amount) FILTER (WHERE t.type='income'),0) AS income,
              COALESCE(SUM(t.amount) FILTER (WHERE t.type='expense'),0) AS expense
       FROM transactions t JOIN accounts a ON a.id = t.account_id
       WHERE a.user_id = $1 AND ${range}`,
      [req.user.id, y, m]
    ),
    pool.query(
      `SELECT t.category_id, COALESCE(c.name,'Sin categoría') AS category_name, SUM(t.amount) AS total
       FROM transactions t JOIN accounts a ON a.id = t.account_id
       LEFT JOIN categories c ON c.id = t.category_id
       WHERE a.user_id = $1 AND t.type='expense' AND ${range}
       GROUP BY t.category_id, c.name ORDER BY total DESC`,
      [req.user.id, y, m]
    ),
    pool.query(
      `SELECT COALESCE(SUM(a.initial_balance),0) + COALESCE((
          SELECT SUM(CASE WHEN t.type='income' THEN t.amount ELSE -t.amount END)
          FROM transactions t JOIN accounts a2 ON a2.id = t.account_id WHERE a2.user_id = $1),0) AS total_balance
       FROM accounts a WHERE a.user_id = $1`,
      [req.user.id]
    ),
  ]);

  const { income, expense } = totals.rows[0];
  res.json({
    month: m,
    year: y,
    income,
    expense,
    net: income - expense,
    total_balance: balance.rows[0].total_balance,
    expenses_by_category: byCategory.rows,
  });
};

// Income and expenses for each month of a year (12 entries, zero-filled)
const monthly = async (req, res) => {
  const y = req.valid.year ?? new Date().getFullYear();
  const { rows } = await pool.query(
    `SELECT EXTRACT(MONTH FROM t.transaction_date)::int AS month,
            COALESCE(SUM(t.amount) FILTER (WHERE t.type='income'),0) AS income,
            COALESCE(SUM(t.amount) FILTER (WHERE t.type='expense'),0) AS expense
     FROM transactions t JOIN accounts a ON a.id = t.account_id
     WHERE a.user_id = $1 AND t.transfer_id IS NULL
       AND t.transaction_date >= make_date($2,1,1) AND t.transaction_date < make_date($2+1,1,1)
     GROUP BY 1`,
    [req.user.id, y]
  );
  const byMonth = new Map(rows.map((r) => [r.month, r]));
  res.json({
    year: y,
    months: Array.from({ length: 12 }, (_, i) => byMonth.get(i + 1) ?? { month: i + 1, income: 0, expense: 0 }),
  });
};

module.exports = { querySchema, summary, monthly };
