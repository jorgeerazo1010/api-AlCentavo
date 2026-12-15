const { Router } = require('express');
const validate = require('../middlewares/validate');
const auth = require('../middlewares/auth');
const controller = require('../controllers/auth.controller');

const router = Router();

router.post('/register', validate(controller.registerSchema), controller.register);
router.post('/login', validate(controller.loginSchema), controller.login);
router.get('/me', auth, controller.getProfile);

module.exports = router;