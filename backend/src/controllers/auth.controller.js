const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const pool = require('../config/db');

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Minimum 2 characters').max(100),
  email: z.string().trim().toLowerCase().email('Invalid email').max(255),
  password: z
    .string()
    .min(8, 'Minimum 8 characters')
    .max(72, 'Maximum 72 characters'),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Invalid email'),
  password: z.string().min(1, 'Required'),
});

const signToken = (userId) =>
  jwt.sign({ sub: String(userId) }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  });

// Starter data so a new user can record transactions right away
const DEFAULT_CATEGORIES = [
  ['Alimentación', 'expense'], ['Transporte', 'expense'], ['Vivienda', 'expense'],
  ['Servicios', 'expense'], ['Salud', 'expense'], ['Entretenimiento', 'expense'],
  ['Educación', 'expense'], ['Compras', 'expense'], ['Otros gastos', 'expense'],
  ['Salario', 'income'], ['Freelance', 'income'], ['Regalos', 'income'], ['Otros ingresos', 'income'],
];

const register = async (req, res, next) => {
  const client = await pool.connect();
  try {
    const { name, email, password } = req.body;
    const passwordHash = await bcrypt.hash(password, 12);

    await client.query('BEGIN');
    const { rows } = await client.query(
      `INSERT INTO users (name, email, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id, name, email, created_at`,
      [name, email, passwordHash]
    );
    const user = rows[0];

    await client.query(
      `INSERT INTO categories (user_id, name, type)
       SELECT $1, n, t FROM unnest($2::text[], $3::text[]) AS c(n, t)`,
      [user.id, DEFAULT_CATEGORIES.map((c) => c[0]), DEFAULT_CATEGORIES.map((c) => c[1])]
    );
    await client.query(`INSERT INTO accounts (user_id, name, type) VALUES ($1, 'Efectivo', 'cash')`, [user.id]);
    await client.query('COMMIT');

    res.status(201).json({ user, token: signToken(user.id) });
  } catch (err) {
    await client.query('ROLLBACK');
    // 23505 = unique violation (email already exists)
    if (err.code === '23505') {
      return res.status(409).json({ error: 'That email is already registered' });
    }
    next(err);
  } finally {
    client.release();
  }
};

const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    const { rows } = await pool.query(
      'SELECT id, name, email, password_hash FROM users WHERE email = $1',
      [email]
    );

    const user = rows[0];
    // Same message for a wrong email or a wrong password,
    // so the API doesn't reveal which accounts exist
    const valid = user && (await bcrypt.compare(password, user.password_hash));
    if (!valid) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    res.json({
      user: { id: user.id, name: user.name, email: user.email },
      token: signToken(user.id),
    });
  } catch (err) {
    next(err);
  }
};

const getProfile = async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      'SELECT id, name, email, created_at FROM users WHERE id = $1',
      [req.user.id]
    );

    if (!rows[0]) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
};

module.exports = { registerSchema, loginSchema, register, login, getProfile };