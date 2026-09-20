const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/auth');
const OnboardingController = require('../controllers/endpoints/controller_onboarding');

router.get(
    '/api/v1/onboarding',
    authMiddleware.checkAuthenticated,
    OnboardingController.getEtapa
);

router.post(
    '/api/v1/onboarding/avancar',
    authMiddleware.checkAuthenticated,
    OnboardingController.avancar
);

router.post(
    '/api/v1/onboarding/pular',
    authMiddleware.checkAuthenticated,
    OnboardingController.pular
);

router.post(
    '/api/v1/onboarding/reiniciar',
    authMiddleware.checkAuthenticated,
    OnboardingController.reiniciar
);

module.exports = router;
