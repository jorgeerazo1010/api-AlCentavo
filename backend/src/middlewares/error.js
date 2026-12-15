const notFound = (req, res) => {
  res.status(404).json({ error: 'Route not found' });
};

// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Malformed JSON' });
  }
  // Postgres: unique violation / foreign key violation
  if (err.code === '23505') return res.status(409).json({ error: 'Already exists' });
  if (err.code === '23503') return res.status(400).json({ error: 'Invalid reference' });

  if (!err.status || err.status >= 500) console.error(err);
  res
    .status(err.status || 500)
    .json({ error: err.status ? err.message : 'Internal server error' });
};

module.exports = { notFound, errorHandler };
