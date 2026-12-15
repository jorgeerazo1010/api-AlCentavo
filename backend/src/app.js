const express = require('express');
const { rateLimit } = require('express-rate-limit');
const pool = require('./config/db');
const auth = require('./middlewares/auth');
const authRoutes = require('./routes/auth.routes');
const accountRoutes = require('./routes/accounts.routes');
const categoryRoutes = require('./routes/categories.routes');
const transactionRoutes = require('./routes/transactions.routes');
const budgetRoutes = require('./routes/budgets.routes');
const reportRoutes = require('./routes/reports.routes');
const { notFound, errorHandler } = require('./middlewares/error');

const app = express();

// The API runs behind the nginx container, so trust its X-Forwarded-For header
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', db: 'ok' });
  } catch {
    res.status(503).json({ status: 'error', db: 'unreachable' });
  }
});

// Brute-force protection on login/register
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: process.env.NODE_ENV === 'test' ? 10000 : 50,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts, try again later' },
});

app.use('/auth', authLimiter, authRoutes);
app.use('/accounts', auth, accountRoutes);
app.use('/categories', auth, categoryRoutes);
app.use('/transactions', auth, transactionRoutes);
app.use('/budgets', auth, budgetRoutes);
app.use('/reports', auth, reportRoutes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
