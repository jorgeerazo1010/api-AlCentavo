const { Router } = require('express');
const validate = require('../middlewares/validate');
const c = require('../controllers/reports.controller');

const router = Router();

router.get('/summary', validate(c.querySchema, 'query'), c.summary);
router.get('/monthly', validate(c.querySchema, 'query'), c.monthly);

module.exports = router;
