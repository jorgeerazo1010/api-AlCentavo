const { Router } = require('express');
const validate = require('../middlewares/validate');
const { validateIdParam } = require('../utils/http');
const c = require('../controllers/accounts.controller');

const router = Router();
router.param('id', validateIdParam);

router.get('/', c.list);
router.post('/', validate(c.createSchema), c.create);
router.get('/:id', c.getOne);
router.put('/:id', validate(c.updateSchema), c.update);
router.delete('/:id', c.remove);

module.exports = router;
