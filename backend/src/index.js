const express = require('express');
const cors = require('cors');
const auditRoutes = require('./routes/audit');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json());

// Routes
app.use('/api', auditRoutes);

// Health Check
app.get('/', (req, res) => {
    res.send('Website Optimizer API is running');
});

// Start Server
app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
//console.log(process.env.OPENAI_API_KEY);
