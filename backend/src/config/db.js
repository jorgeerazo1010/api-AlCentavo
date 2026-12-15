const { Pool, types } = require('pg');

// BIGINT -> number, NUMERIC -> number, DATE stays as 'YYYY-MM-DD' string
types.setTypeParser(20, (v) => Number(v));
types.setTypeParser(1700, (v) => Number(v));
types.setTypeParser(1082, (v) => v);

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

module.exports = pool;
