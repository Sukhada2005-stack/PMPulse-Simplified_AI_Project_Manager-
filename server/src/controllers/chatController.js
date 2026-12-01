import db from '../db/database.js';

// Ensure table exists
db.exec(`
CREATE TABLE IF NOT EXISTS project_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    message TEXT NOT NULL,
    message_type TEXT NOT NULL DEFAULT 'text',
    metadata TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_project_messages_project ON project_messages(project_id, created_at);

CREATE TABLE IF NOT EXISTS project_message_views (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    message_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    viewed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(message_id, user_id),
    FOREIGN KEY (message_id) REFERENCES project_messages(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_project_message_views_msg ON project_message_views(message_id);
`);

/** Normalize SQLite UTC timestamps ("YYYY-MM-DD HH:MM:SS") to ISO-8601 UTC ("...Z"). */
const toIsoUtc = (ts) => {
    if (!ts) return ts;
    const str = String(ts).trim();
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/.test(str)) {
        return `${str.replace(' ', 'T')}Z`;
    }
    return str;
};

const parseMetadata = (raw) => {
    if (!raw) return null;
    try {
        return typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch {
        return null;
    }
};

const mapViewRow = (v) => ({
    user_id: v.user_id,
    full_name: v.full_name,
    role_title: v.role_title,
    avatar_url: v.avatar_url,
    user_type: v.user_type,
    viewed_at: toIsoUtc(v.viewed_at)
});

// Lightweight unread message count for dashboard badge polling
export const getProjectUnreadCount = (req, res) => {
    try {
        const projectId = parseInt(req.params.id, 10);
        const userId = Number(req.user?.id);
        const lastReadId = Math.max(0, parseInt(req.query.lastReadId, 10) || 0);

        if (!projectId) {
            return res.status(400).json({ error: 'Valid Project ID is required' });
        }

        const project = db.prepare('SELECT id FROM projects WHERE id = ?').get(projectId);
        if (!project) {
            return res.status(404).json({ error: 'Project not found' });
        }

        const stats = db.prepare(`
            SELECT
                COUNT(*) as unread_count,
                COALESCE(MAX(id), 0) as latest_message_id
            FROM project_messages
            WHERE project_id = ? AND user_id != ? AND id > ?
        `).get(projectId, userId, lastReadId);

        res.json({
            unread_count: stats?.unread_count || 0,
            latest_message_id: stats?.latest_message_id || 0
        });
    } catch (err) {
        console.error('getProjectUnreadCount error:', err);
        res.status(500).json({ error: err.message });
    }
};

// Get all messages (or incremental delta after afterId) for a specific project
export const getProjectMessages = (req, res) => {
    try {
        const projectId = parseInt(req.params.id, 10);
        const requesterId = Number(req.user?.id);
        const afterId = Math.max(0, parseInt(req.query.afterId, 10) || 0);
        const infoMessageId = Math.max(0, parseInt(req.query.infoMessageId, 10) || 0);

        if (!projectId) {
            return res.status(400).json({ error: 'Valid Project ID is required' });
        }

        const project = db.prepare('SELECT id, title, description, status FROM projects WHERE id = ?').get(projectId);
        if (!project) {
            return res.status(404).json({ error: 'Project not found' });
        }

        const messages = db.prepare(`
            SELECT 
                pm.id,
                pm.project_id,
                pm.user_id,
                pm.message,
                pm.message_type,
                pm.metadata,
                pm.created_at,
                u.full_name as sender_name,
                u.role_title as sender_role,
                COALESCE(NULLIF(up.avatar_url, ''), NULLIF(u.avatar_url, '')) as sender_avatar,
                u.user_type as sender_type,
                u.email as sender_email
            FROM project_messages pm
            JOIN users u ON pm.user_id = u.id
            LEFT JOIN user_profiles up ON up.user_id = u.id
            WHERE pm.project_id = ? AND pm.id > ?
            ORDER BY pm.created_at ASC, pm.id ASC
        `).all(projectId, afterId);

        // Fetch read-receipt views scoped to returned messages (excluding self-views)
        const views = messages.length > 0 ? db.prepare(`
            SELECT
                pmv.message_id,
                pmv.user_id,
                pmv.viewed_at,
                u.full_name,
                u.role_title,
                COALESCE(NULLIF(up.avatar_url, ''), NULLIF(u.avatar_url, '')) as avatar_url,
                u.user_type
            FROM project_message_views pmv
            JOIN project_messages pm ON pmv.message_id = pm.id
            JOIN users u ON pmv.user_id = u.id
            LEFT JOIN user_profiles up ON up.user_id = u.id
            WHERE pm.project_id = ? AND pm.id > ? AND pmv.user_id != pm.user_id
            ORDER BY pmv.viewed_at ASC, pmv.id ASC
        `).all(projectId, afterId) : [];

        const viewsByMessage = new Map();
        const seenByRequester = new Set();
        for (const v of views) {
            if (Number(v.user_id) === requesterId) {
                seenByRequester.add(v.message_id);
            }
            if (!viewsByMessage.has(v.message_id)) {
                viewsByMessage.set(v.message_id, []);
            }
            viewsByMessage.get(v.message_id).push(mapViewRow(v));
        }

        // Parse metadata if present; expose viewed_by strictly to each message's sender
        const parsedMessages = messages.map(m => {
            const isSender = Number(m.user_id) === requesterId;
            return {
                ...m,
                created_at: toIsoUtc(m.created_at),
                metadata: parseMetadata(m.metadata),
                has_viewed: isSender || seenByRequester.has(m.id),
                viewed_by: isSender ? (viewsByMessage.get(m.id) || []) : []
            };
        });

        // Incremental poll response: return only new messages (+ optional live viewers for open "i" drawer)
        if (afterId > 0) {
            const responsePayload = {
                is_incremental: true,
                messages: parsedMessages
            };

            if (infoMessageId > 0) {
                const infoViews = db.prepare(`
                    SELECT
                        pmv.message_id,
                        pmv.user_id,
                        pmv.viewed_at,
                        u.full_name,
                        u.role_title,
                        COALESCE(NULLIF(up.avatar_url, ''), NULLIF(u.avatar_url, '')) as avatar_url,
                        u.user_type
                    FROM project_message_views pmv
                    JOIN project_messages pm ON pmv.message_id = pm.id
                    JOIN users u ON pmv.user_id = u.id
                    LEFT JOIN user_profiles up ON up.user_id = u.id
                    WHERE pm.id = ? AND pm.project_id = ? AND pm.user_id = ? AND pmv.user_id != pm.user_id
                    ORDER BY pmv.viewed_at ASC, pmv.id ASC
                `).all(infoMessageId, projectId, requesterId);
                responsePayload.info_viewed_by = infoViews.map(mapViewRow);
            }

            return res.json(responsePayload);
        }

        // Full load: also fetch project members for context
        const members = db.prepare(`
            SELECT u.id, u.full_name, u.role_title, COALESCE(NULLIF(up.avatar_url, ''), NULLIF(u.avatar_url, '')) as avatar_url, u.user_type
            FROM project_members pmem
            JOIN users u ON pmem.user_id = u.id
            LEFT JOIN user_profiles up ON up.user_id = u.id
            WHERE pmem.project_id = ?
        `).all(projectId);

        res.json({
            project,
            members,
            messages: parsedMessages
        });
    } catch (err) {
        console.error('getProjectMessages error:', err);
        res.status(500).json({ error: err.message });
    }
};

// Send a new message in a project chat
export const sendProjectMessage = (req, res) => {
    try {
        const projectId = parseInt(req.params.id, 10);
        const { message, message_type = 'text', metadata = null } = req.body;
        const userId = req.user.id;

        if (!projectId) {
            return res.status(400).json({ error: 'Valid Project ID is required' });
        }

        if (!message || !message.trim()) {
            return res.status(400).json({ error: 'Message content cannot be empty' });
        }

        const project = db.prepare('SELECT id, title FROM projects WHERE id = ?').get(projectId);
        if (!project) {
            return res.status(404).json({ error: 'Project not found' });
        }

        // Stringify metadata if object
        const metaStr = metadata ? (typeof metadata === 'object' ? JSON.stringify(metadata) : metadata) : null;

        const insert = db.prepare(`
            INSERT INTO project_messages (project_id, user_id, message, message_type, metadata, created_at)
            VALUES (?, ?, ?, ?, ?, datetime('now'))
        `);

        const result = insert.run(projectId, userId, message.trim(), message_type, metaStr);
        const messageId = result.lastInsertRowid;

        const createdMessage = db.prepare(`
            SELECT 
                pm.id,
                pm.project_id,
                pm.user_id,
                pm.message,
                pm.message_type,
                pm.metadata,
                pm.created_at,
                u.full_name as sender_name,
                u.role_title as sender_role,
                COALESCE(NULLIF(up.avatar_url, ''), NULLIF(u.avatar_url, '')) as sender_avatar,
                u.user_type as sender_type,
                u.email as sender_email
            FROM project_messages pm
            JOIN users u ON pm.user_id = u.id
            LEFT JOIN user_profiles up ON up.user_id = u.id
            WHERE pm.id = ?
        `).get(messageId);

        let parsedMeta = null;
        if (createdMessage.metadata) {
            try {
                parsedMeta = JSON.parse(createdMessage.metadata);
            } catch {
                parsedMeta = null;
            }
        }

        res.status(201).json({
            message: {
                ...createdMessage,
                created_at: toIsoUtc(createdMessage.created_at),
                metadata: parsedMeta,
                has_viewed: true,
                viewed_by: []
            }
        });
    } catch (err) {
        console.error('sendProjectMessage error:', err);
        res.status(500).json({ error: err.message });
    }
};

// Mark project messages as viewed by the current authenticated user
export const markProjectMessagesSeen = (req, res) => {
    try {
        const projectId = parseInt(req.params.id, 10);
        const userId = req.user.id;
        const { messageIds } = req.body;

        if (!projectId) {
            return res.status(400).json({ error: 'Valid Project ID is required' });
        }

        if (!Array.isArray(messageIds) || messageIds.length === 0) {
            return res.json({ marked: 0 });
        }

        const validIds = [...new Set(
            messageIds.map(id => parseInt(id, 10)).filter(id => Number.isInteger(id) && id > 0)
        )];

        if (validIds.length === 0) {
            return res.json({ marked: 0 });
        }

        const project = db.prepare('SELECT id FROM projects WHERE id = ?').get(projectId);
        if (!project) {
            return res.status(404).json({ error: 'Project not found' });
        }

        const insertView = db.prepare(`
            INSERT OR IGNORE INTO project_message_views (message_id, user_id, viewed_at)
            SELECT pm.id, ?, datetime('now')
            FROM project_messages pm
            WHERE pm.id = ? AND pm.project_id = ? AND pm.user_id != ?
        `);

        const markAll = db.transaction((ids) => {
            let count = 0;
            for (const msgId of ids) {
                const info = insertView.run(userId, msgId, projectId, userId);
                count += info.changes;
            }
            return count;
        });

        const marked = markAll(validIds);
        res.json({ marked });
    } catch (err) {
        console.error('markProjectMessagesSeen error:', err);
        res.status(500).json({ error: err.message });
    }
};
