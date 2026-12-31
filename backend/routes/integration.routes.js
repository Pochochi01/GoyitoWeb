const router      = require('express').Router()
const ctrl        = require('../controllers/integrationController')
const auth        = require('../middlewares/authMiddleware')
const requireRole = require('../middlewares/roleMiddleware')

// Ver el estado y verificar: ambos administradores.
// Cambiar la cuenta que recibe el dinero o las credenciales: solo admin general.
const viewers = requireRole('admin', 'admin_complejo')
const owners  = requireRole('admin')

router.get ('/mercadopago',            auth, viewers, ctrl.status)
router.post('/mercadopago/verify',     auth, viewers, ctrl.verify)
router.put ('/mercadopago/app',        auth, owners,  ctrl.saveApp)
router.post('/mercadopago/connect',    auth, owners,  ctrl.connect)
router.post('/mercadopago/disconnect', auth, owners,  ctrl.disconnect)
router.get ('/mercadopago/audit',      auth, owners,  ctrl.auditLog)

// Sin JWT: es la redirección del navegador desde Mercado Pago. Se protege con
// el state cifrado en cookie httpOnly (ligado al admin que inició el flujo).
router.get ('/mercadopago/callback',   ctrl.callback)

module.exports = router
