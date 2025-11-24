const express = require('express');
const router = express.Router();
const pageSpeedService = require('../services/pagespeed');
const aiService = require('../services/ai');

// GET /api/audit?url=...
router.get('/audit', async (req, res) => {
    const { url } = req.query;

    if (!url) {
        return res.status(400).json({ error: 'URL is required' });
    }

    try {
        const data = await pageSpeedService.analyze(url);
        res.json(data);
    } catch (error) {
        console.error('Audit Error:', error.message);
        res.status(500).json({ error: error.message || 'Failed to analyze website' });
    }
});

// POST /api/advice
router.post('/advice', async (req, res) => {
    const { auditData } = req.body;

    if (!auditData) {
        return res.status(400).json({ error: 'Audit data is required' });
    }

    try {
        const advice = await aiService.generateAdvice(auditData);
        res.json({ advice });
    } catch (error) {
        console.error('AI Error:', error.message);
        res.status(500).json({ error: 'Failed to generate advice' });
    }
});

module.exports = router;