const { z } = require('zod');
const pool = require('../config/db');
const { HttpError } = require('../utils/http');

const createSchema = z.object({
  name: z.string().trim().min(1).max(100),
  type: z.enum(['income', 'expense']),
});
// The type can't change: it would break existing transactions
const updateSchema = z.object({ name: z.string().trim().min(1).max(100) });
const querySchema = z.object({ type: z.enum(['income', 'expense']).optional() });

const list = async (req, res) => {
  const { type } = req.valid;
  const { rows } = await pool.query(
    `SELECT id, name, type FROM categories
     WHERE user_id = $1 AND ($2::text IS NULL OR type = $2) ORDER BY type, name`,
    [req.user.id, type ?? null]
  );
  res.json(rows);
};

const create = async (req, res) => {
  const { name, type } = req.body;
  const { rows } = await pool.query(
    'INSERT INTO categories (user_id, name, type) VALUES ($1,$2,$3) RETURNING id, name, type',
    [req.user.id, name, type]
  );
  res.status(201).json(rows[0]);
};

const update = async (req, res) => {
  const { rows } = await pool.query(
    'UPDATE categories SET name = $3 WHERE id = $1 AND user_id = $2 RETURNING id, name, type',
    [req.params.id, req.user.id, req.body.name]
  );
  if (!rows[0]) throw new HttpError(404, 'Category not found');
  res.json(rows[0]);
};

const remove = async (req, res) => {
  const { rowCount } = await pool.query('DELETE FROM categories WHERE id = $1 AND user_id = $2', [
    req.params.id,
    req.user.id,
  ]);
  if (!rowCount) throw new HttpError(404, 'Category not found');
  res.status(204).end();
};

module.exports = { createSchema, updateSchema, querySchema, list, create, update, remove };
