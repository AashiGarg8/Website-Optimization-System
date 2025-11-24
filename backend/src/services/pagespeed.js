const axios = require('axios');
const cheerio = require('cheerio');
const { URL } = require('url');

const KNOWN_CDN_HOSTS = [
    'cloudflare.net', 'cloudflare.com', 'cloudflare',
    'akamai', 'fastly', 'cdn', 'jsdelivr', 'stackpath', 'cloudfront.net',
    'netlify', 'azureedge', 'googleusercontent', 'googleapis', 'gstatic'
];

const isLikelyCDNByHost = (host) => {
    if (!host) return false;
    return KNOWN_CDN_HOSTS.some((p) => host.includes(p));
};

const analyze = async (targetUrl) => {
    const apiKey = process.env.PAGESPEED_API_KEY || '';
    const apiUrl = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent(
        targetUrl
    )}&category=PERFORMANCE&strategy=mobile${apiKey ? `&key=${apiKey}` : ''}`;

    const response = await axios.get(apiUrl);
    const lighthouse = response.data.lighthouseResult || {};

    const score = Math.round((lighthouse.categories?.performance?.score || 0) * 100);

    // Basic numeric metrics (fallback to audit numeric values when available)
    const metrics = {
        fcp: lighthouse.audits?.['first-contentful-paint']?.displayValue || 'N/A',
        lcp: lighthouse.audits?.['largest-contentful-paint']?.displayValue || 'N/A',
        tti: lighthouse.audits?.interactive?.displayValue || 'N/A',
        cls: lighthouse.audits?.['cumulative-layout-shift']?.displayValue || 'N/A',
        tbt: lighthouse.audits?.['total-blocking-time']?.displayValue || 'N/A'
    };

    // Try to gather network requests from Lighthouse details
    const networkRequests =
        lighthouse.audits?.['network-requests']?.details?.items || [];

    // Also fetch the page and inspect asset tags to check headers directly
    const assets = [];
    try {
        const pageResp = await axios.get(targetUrl, { timeout: 10000 });
        const $ = cheerio.load(pageResp.data);

        // Find images, scripts, stylesheets
        $('img').each((i, el) => {
            const src = $(el).attr('src') || $(el).attr('data-src');
            const loading = $(el).attr('loading') || '';
            if (src) assets.push({ url: src, tag: 'img', loading });
        });
        $('script[src]').each((i, el) => {
            assets.push({ url: $(el).attr('src'), tag: 'script' });
        });
        $('link[rel="stylesheet"]').each((i, el) => {
            assets.push({ url: $(el).attr('href'), tag: 'css' });
        });
    } catch (err) {
        // continue, we still have lighthouse data
        console.warn('Failed to fetch page HTML for deeper analysis:', err.message);
    }

    // Normalize and limit asset checks to avoid long runs
    const uniqueAssets = [];
    const seen = new Set();
    for (const a of assets) {
        try {
            const full = new URL(a.url, targetUrl).toString();
            if (!seen.has(full)) {
                seen.add(full);
                uniqueAssets.push({ ...a, url: full });
            }
        } catch (e) {
            // skip invalid URLs
        }
        if (uniqueAssets.length >= 25) break;
    }

    const checked = [];
    for (const asset of uniqueAssets) {
        try {
            // HEAD for headers; fallback to GET if HEAD not allowed
            let headResp;
            try {
                headResp = await axios.head(asset.url, { timeout: 8000, maxRedirects: 3 });
            } catch (e) {
                headResp = await axios.get(asset.url, { timeout: 8000, maxRedirects: 3 });
            }

            const headers = headResp.headers || {};
            const contentType = headers['content-type'] || '';
            const cacheControl = headers['cache-control'] || '';
            const server = headers['server'] || '';
            const via = headers['via'] || headers['x-cache'] || '';

            const urlObj = new URL(asset.url);
            const isCDN = isLikelyCDNByHost(urlObj.host) || isLikelyCDNByHost(server) || isLikelyCDNByHost(via);
            const isImage = contentType.startsWith('image/') || asset.tag === 'img';
            const isModernImage = /webp|avif|jpegxl|jxl/i.test(contentType) || /\.webp$|\.avif$/.test(asset.url);

            checked.push({
                url: asset.url,
                tag: asset.tag,
                loading: asset.loading || '',
                contentType,
                cacheControl,
                server,
                via,
                isCDN,
                isImage,
                isModernImage
            });
        } catch (err) {
            // Skip assets that fail
        }
    }

    // Heuristics: list images that need optimization
    const imagesToOptimize = checked.filter((c) => c.isImage && !c.isModernImage).slice(0, 10);

    // Detect unminified CSS/JS roughly by checking if the file contains many newlines (simplified)
    const unminified = { css: [], js: [] };
    for (const item of checked) {
        try {
            if (item.tag === 'css' || /\.css$/.test(item.url)) {
                const resp = await axios.get(item.url, { timeout: 8000, maxRedirects: 3 });
                const text = (resp.data || '').toString();
                const newlines = (text.match(/\n/g) || []).length;
                if (newlines > 20) unminified.css.push(item.url);
            }
            if (item.tag === 'script' || /\.js$/.test(item.url)) {
                const resp = await axios.get(item.url, { timeout: 8000, maxRedirects: 3 });
                const text = (resp.data || '').toString();
                const newlines = (text.match(/\n/g) || []).length;
                if (newlines > 20) unminified.js.push(item.url);
            }
        } catch (e) {
            // ignore fetch errors for individual assets
        }
    }

    // Summarize caching: if many assets have cache-control and max-age > 3600 then caching is good
    const cacheCounts = checked.reduce(
        (acc, c) => {
            if (c.cacheControl) {
                const m = c.cacheControl.match(/max-age=(\d+)/i);
                if (m && parseInt(m[1], 10) > 3600) acc.cached += 1;
                else acc.uncached += 1;
            } else acc.missing += 1;
            return acc;
        },
        { cached: 0, uncached: 0, missing: 0 }
    );

    const cdnDetected = checked.some((c) => c.isCDN);

    return {
        score,
        metrics,
        lighthouseRaw: lighthouse,
        resourcesChecked: checked.length,
        cdnDetected,
        cachingSummary: cacheCounts,
        imagesToOptimize,
        unminified,
        audits: {
            lighthouse: {
                caching: lighthouse.audits?.['uses-long-cache-ttl'] || null,
                images: lighthouse.audits?.['modern-image-formats'] || null,
                unminifiedCSS: lighthouse.audits?.['unminified-css'] || null,
                unminifiedJS: lighthouse.audits?.['unminified-javascript'] || null,
                renderBlocking: lighthouse.audits?.['render-blocking-resources'] || null
            }
        },
        screenshot: lighthouse.audits?.['final-screenshot']?.details?.data || null
    };
};

module.exports = { analyze };