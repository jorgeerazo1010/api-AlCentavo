const { z } = require('zod');

// Error with HTTP status, handled by the error middleware
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const idSchema = z.coerce.number().int().positive();
const money = z.coerce.number().positive().max(999999999999).transform((v) => Math.round(v * 100) / 100);
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

// Rejects non-numeric :id params with 400 before reaching the controller
const validateIdParam = (req, res, next, value) => {
  if (!idSchema.safeParse(value).success) {
    return res.status(400).json({ error: 'Invalid id' });
  }
  next();
};

module.exports = { HttpError, idSchema, money, dateStr, validateIdParam };
