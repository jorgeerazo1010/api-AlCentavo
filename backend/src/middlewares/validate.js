// Validates req.body (default) or req.query against a Zod schema.
// Body: replaces req.body. Query: result goes to req.valid (req.query is read-only in Express 5).
const validate = (schema, source = 'body') => (req, res, next) => {
  const result = schema.safeParse(req[source]);

  if (!result.success) {
    return res.status(400).json({
      error: 'Invalid data',
      details: result.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }

  if (source === 'body') req.body = result.data;
  else req.valid = result.data;
  next();
};

module.exports = validate;
