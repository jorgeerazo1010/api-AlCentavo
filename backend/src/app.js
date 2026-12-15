const express = require('express');
const pool = require('./config/db');
const authRoutes = require('./routes/auth.routes');
const { notFound, errorHandler } = require('./middlewares/error');

const app = express();

app.use(express.json({ limit: '1mb' }));

app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', db: 'ok' });
  } catch {
    res.status(503).json({ status: 'error', db: 'unreachable' });
  }
});

app.use('/auth', authRoutes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;