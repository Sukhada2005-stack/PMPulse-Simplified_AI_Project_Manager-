import 'dotenv/config';
import jwt from 'jsonwebtoken';
import db from '../db/database.js';

export function getJwtSecret() {
    const secret = String(process.env.JWT_SECRET || '').trim();
    if (secret.length < 32) {
        throw new Error('SECURITY CONFIGURATION ERROR: process.env.JWT_SECRET must be set (minimum 32 characters).');
    }
    return secret;
}

// Fail fast on startup if JWT_SECRET is missing or weak
getJwtSecret();

export function authenticateToken(req, res, next) {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
        return res.status(401).json({ error: 'Access token required' });
    }

    jwt.verify(token, getJwtSecret(), (err, user) => {
        if (err) {
            return res.status(401).json({ error: 'Session expired or invalid', is_expired: true });
        }

        // Fetch fresh user record with organization metadata
        const userRecord = db.prepare(`
            SELECT u.id, u.email, u.full_name, u.role_title, u.user_type, u.status, u.avatar_url,
                   u.organization_id,
                   o.name as organization_name,
                   o.primary_domains as organization_domains,
                   o.data_residency as organization_residency,
                   o.company_size as organization_size,
                   COALESCE(o.status, 'active') as organization_status
            FROM users u
            LEFT JOIN organization o ON u.organization_id = o.id
            WHERE u.id = ?
        `).get(user.id);
        if (!userRecord || userRecord.status !== 'active') {
            return res.status(403).json({ error: 'User account is inactive or not found' });
        }

        req.user = userRecord;
        next();
    });
}

export function requirePM(req, res, next) {
    if (!req.user || (req.user.user_type !== 'pm' && req.user.user_type !== 'superuser')) {
        return res.status(403).json({ error: 'Administrative PM authorization required for this resource' });
    }
    next();
}

export function requireSuperuser(req, res, next) {
    if (!req.user || req.user.user_type !== 'superuser') {
        return res.status(403).json({ error: 'Superuser authorization required for this resource' });
    }
    next();
}

export function requireAdmin(req, res, next) {
    if (!req.user || req.user.user_type !== 'admin') {
        return res.status(403).json({ error: 'Platform Admin authorization required for this resource' });
    }
    next();
}

export function signToken(user) {
    return jwt.sign(
        { id: user.id, email: user.email, user_type: user.user_type, organization_id: user.organization_id ?? null },
        getJwtSecret(),
        { expiresIn: '1h' }
    );
}
