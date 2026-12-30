const router      = require('express').Router()
const ctrl        = require('../controllers/settingsController')
const auth        = require('../middlewares/authMiddleware')
const requireRole = require('../middlewares/roleMiddleware')
const { upload }  = require('../services/imageService')

// Público — para que el botón de WA cargue el número sin login
router.get('/', ctrl.getAll)

// Solo admin
router.put('/', auth, requireRole('admin'), ctrl.update)

// Solo admin — imágenes del Hero (mismo pipeline WebP que productos)
router.post('/images', auth, requireRole('admin'), upload.single('imagen'), ctrl.uploadImage)

module.exports = router
