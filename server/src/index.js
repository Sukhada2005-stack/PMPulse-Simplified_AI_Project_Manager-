import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import apiRouter from './routes/api.js';
import db from './db/database.js';
import { seedDatabase } from './db/seed.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors({
    origin: '*',
    credentials: true
}));

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Request logging middleware (suppress noisy successful chat polling logs)
app.use((req, res, next) => {
    const isPollingChat =
        req.method === 'GET' &&
        /^\/api\/projects\/\d+\/messages(\/unread-count|\?.*afterId=)/.test(req.originalUrl);

    res.on('finish', () => {
        if (isPollingChat && res.statusCode < 400) return;
        console.log(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl}`);
    });
    next();
});

// Mount REST API endpoints
app.use('/api', apiRouter);

// Guarantee structured JSON responses for unknown /api routes
app.use('/api', (req, res) => {
    res.status(404).json({ error: `API route not found: ${req.method} ${req.originalUrl}` });
});

// Global Express JSON error middleware (handles malformed JSON bodies & uncaught route errors)
app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const statusCode = err?.status || err?.statusCode || 500;
    const message = err?.type === 'entity.parse.failed'
        ? 'Invalid JSON request payload'
        : (err?.message || 'Internal server error');
    res.status(statusCode).json({ error: message });
});

// Health check endpoint
app.get('/health', (req, res) => {
    res.json({
        status: 'healthy',
        platform: 'PulsePM Lightweight AI Project & Employee Management Platform',
        timestamp: new Date().toISOString()
    });
});

// Auto-seed database if empty
const userCount = db.prepare('SELECT COUNT(*) as count FROM users').get().count;
if (userCount === 0) {
    console.log('Database empty. Running seed...');
    seedDatabase();
}

// Serve compiled React static files from client/dist if present
const distPath = path.resolve(__dirname, '../../client/dist');
if (fs.existsSync(distPath)) {
    app.use(express.static(distPath));

    // Wildcard fallback for client-side React SPA routing
    app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api') || req.path === '/health') {
            return next();
        }
        res.sendFile(path.resolve(distPath, 'index.html'));
    });
}

app.listen(PORT, () => {
    console.log(`🚀 PulsePM Backend Server running on http://localhost:${PORT}`);
});
