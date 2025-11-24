const axios = require('axios');

const buildPrompt = (auditData) => {
    return `You are a Website Performance Optimization Expert.\n\n` +
        `Website Performance Score: ${auditData.score}/100\n` +
        `Key Metrics: LCP=${auditData.metrics.lcp}, FCP=${auditData.metrics.fcp}, TBT=${auditData.metrics.tbt}, CLS=${auditData.metrics.cls}\n\n` +
        `Summary of automated findings:\n` +
        `- CDN detected: ${auditData.cdnDetected ? 'Yes' : 'No'}\n` +
        `- Resources checked: ${auditData.resourcesChecked}\n` +
        `- Caching summary: cached=${auditData.cachingSummary.cached}, uncached=${auditData.cachingSummary.uncached}, missing=${auditData.cachingSummary.missing}\n` +
        `- Images needing optimization (examples): ${auditData.imagesToOptimize.slice(0,5).map(i=>i.url).join(', ') || 'None'}\n` +
        `- Unminified CSS (examples): ${auditData.unminified.css.slice(0,5).join(', ') || 'None'}\n` +
        `- Unminified JS (examples): ${auditData.unminified.js.slice(0,5).join(', ') || 'None'}\n\n` +
        `Using the information above, provide a concise, human-friendly "Fix It" report with the following structure:\n` +
        `1) A two-sentence high-level summary of the situation.\n` +
        `2) A prioritized list of 5 recommended actionable fixes. For each fix include: a short explanation, the estimated impact (Low/Medium/High), and an actionable code snippet or exact plugin/tool recommendation when applicable (for WordPress, Nginx/Apache, Cloudflare, or build tooling).\n` +
        `3) A short section titled "Quick Wins" with 3 immediate steps the developer can apply in under 20 minutes.\n\n` +
        `Be specific and cite the relevant evidence from the audit (e.g., exact file names or headers). Keep the response in plain language for engineers and product owners.`;
};

const callOpenAI = async (prompt) => {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) throw new Error('OPENAI_API_KEY not set');

    const url = 'https://api.openai.com/v1/chat/completions';
    const payload = {
        model: 'gpt-3.5-turbo',
        messages: [
            { role: 'system', content: 'You are an expert web performance engineer.' },
            { role: 'user', content: prompt }
        ],
        max_tokens: 700,
        temperature: 0.2
    };

    const resp = await axios.post(url, payload, {
        headers: { Authorization: `Bearer ${apiKey}` }
    });

    return resp.data.choices[0].message.content;
};

const callGemini = async (prompt) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error('GEMINI_API_KEY not set');
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-09-2025:generateContent?key=${apiKey}`;
    const response = await axios.post(url, { contents: [{ parts: [{ text: prompt }] }] });
    return response.data.candidates[0].content.parts[0].text;
};

const generateAdvice = async (auditData) => {
    const prompt = buildPrompt(auditData);

    // Prefer OpenAI if key is provided, else fallback to Gemini
    if (process.env.OPENAI_API_KEY) {
        return await callOpenAI(prompt);
    }
    return await callGemini(prompt);
};

module.exports = { generateAdvice };