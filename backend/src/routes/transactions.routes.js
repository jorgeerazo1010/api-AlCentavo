const { Router } = require('express');
const validate = require('../middlewares/validate');
const { validateIdParam } = require('../utils/http');
const c = require('../controllers/transactions.controller');

const router = Router();
router.param('id', validateIdParam);

router.get('/', validate(c.querySchema, 'query'), c.list);
router.post('/', validate(c.createSchema), c.create);
// Must be declared before /:id
router.post('/transfer', validate(c.transferSchema), c.transfer);
router.put('/:id', validate(c.updateSchema), c.update);
router.delete('/:id', c.remove);

module.exports = router;
