import db from '../db/database.js';
import { recordAuditLog, buildAuditEventSummary } from '../utils/auditLogger.js';

export const getMyProfile = (req, res) => {
    try {
        res.setHeader('Cache-Control', 'no-store');
        const userId = req.user.id;
        let profile = db.prepare('SELECT * FROM user_profiles WHERE user_id = ?').get(userId);

        if (!profile) {
            const isPM = req.user.user_type === 'pm';
            const isEmployee = req.user.user_type === 'employee';
            const initialRole = isPM ? '' : (isEmployee ? (req.user.role_title || '') : (req.user.role_title || ''));

            db.prepare(`
                INSERT INTO user_profiles (user_id, full_name, role_title, experience, about, resume_name, resume_data, skills, avatar_url)
                VALUES (?, ?, ?, '', '', NULL, NULL, '[]', ?)
            `).run(
                userId,
                req.user.full_name || '',
                initialRole,
                req.user.avatar_url || null
            );

            profile = db.prepare('SELECT * FROM user_profiles WHERE user_id = ?').get(userId);
        }

        // Clean up any legacy seeded fake data if present on existing profile
        let needClean = false;
        let cleanRole = profile.role_title || '';
        let cleanExp = profile.experience || '';
        let cleanAbout = profile.about || '';
        let cleanResumeName = profile.resume_name;
        let cleanResumeData = profile.resume_data;
        let cleanSkills = profile.skills || '[]';

        if (cleanAbout && (cleanAbout.includes('eager to gain hands-on experience in the tech industry') || cleanAbout.includes('dedicated to architecting scalable solutions'))) {
            cleanAbout = '';
            needClean = true;
        }
        if (cleanResumeName && cleanResumeName.endsWith('-resume') && !cleanResumeData) {
            cleanResumeName = null;
            needClean = true;
        }
        if (cleanSkills && cleanSkills.includes('C Programming Language') && cleanSkills.includes('Node.js')) {
            cleanSkills = '[]';
            needClean = true;
        }

        if (needClean) {
            db.prepare(`
                UPDATE user_profiles SET
                    role_title = ?,
                    experience = ?,
                    about = ?,
                    resume_name = ?,
                    skills = ?
                WHERE user_id = ?
            `).run(cleanRole, cleanExp, cleanAbout, cleanResumeName, cleanSkills, userId);
            profile = db.prepare('SELECT * FROM user_profiles WHERE user_id = ?').get(userId);
        }

        let parsedSkills = [];
        try {
            parsedSkills = JSON.parse(profile.skills || '[]');
        } catch {
            parsedSkills = (profile.skills || '').split(',').map(s => s.trim()).filter(Boolean);
        }

        res.json({
            profile: {
                ...profile,
                skills: parsedSkills
            }
        });
    } catch (err) {
        console.error('Error fetching user profile:', err);
        res.status(500).json({ error: 'Failed to fetch personal profile' });
    }
};

export const updateMyProfile = (req, res) => {
    try {
        const userId = req.user.id;
        const {
            full_name,
            role_title,
            experience,
            about,
            resume_name,
            resume_data,
            resume_type,
            resume_size,
            skills,
            avatar_url
        } = req.body;

        const skillsJson = Array.isArray(skills) ? JSON.stringify(skills) : (skills || '[]');

        // Check if profile exists
        const existing = db.prepare('SELECT * FROM user_profiles WHERE user_id = ?').get(userId);

        if (!existing) {
            db.prepare(`
                INSERT INTO user_profiles (
                    user_id, full_name, role_title, experience, about,
                    resume_name, resume_data, resume_type, resume_size, skills, avatar_url
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(
                userId,
                full_name || req.user.full_name,
                role_title !== undefined ? role_title : '',
                experience !== undefined ? experience : '',
                about || '',
                resume_name || null,
                resume_data || null,
                resume_type || null,
                resume_size || null,
                skillsJson,
                avatar_url || null
            );
        } else {
            db.prepare(`
                UPDATE user_profiles SET
                    full_name = COALESCE(?, full_name),
                    role_title = COALESCE(?, role_title),
                    experience = COALESCE(?, experience),
                    about = COALESCE(?, about),
                    resume_name = ?,
                    resume_data = ?,
                    resume_type = ?,
                    resume_size = ?,
                    skills = COALESCE(?, skills),
                    avatar_url = ?,
                    updated_at = CURRENT_TIMESTAMP
                WHERE user_id = ?
            `).run(
                full_name !== undefined ? String(full_name).trim() : existing.full_name,
                role_title !== undefined ? String(role_title).trim() : existing.role_title,
                experience !== undefined ? experience : existing.experience,
                about !== undefined ? about : existing.about,
                resume_name !== undefined ? resume_name : existing.resume_name,
                resume_data !== undefined ? resume_data : existing.resume_data,
                resume_type !== undefined ? resume_type : existing.resume_type,
                resume_size !== undefined ? resume_size : existing.resume_size,
                skills !== undefined ? skillsJson : existing.skills,
                avatar_url !== undefined ? avatar_url : existing.avatar_url,
                userId
            );
        }

        // Also sync full_name and role_title in users table if modified
        if (full_name && full_name.trim()) {
            db.prepare('UPDATE users SET full_name = ? WHERE id = ?').run(full_name.trim(), userId);
        }
        if (role_title && role_title.trim()) {
            db.prepare('UPDATE users SET role_title = ? WHERE id = ?').run(role_title.trim(), userId);
        }
        if (avatar_url !== undefined) {
            db.prepare('UPDATE users SET avatar_url = ? WHERE id = ?').run(avatar_url, userId);
        }

        const updated = db.prepare('SELECT * FROM user_profiles WHERE user_id = ?').get(userId);
        recordAuditLog({
            actor: req.user,
            actionType: 'PROFILE_UPDATED',
            actionLabel: 'Updated',
            actionCategory: 'updated',
            targetType: 'Profile',
            targetId: userId,
            targetName: updated.full_name || req.user.full_name,
            summary: buildAuditEventSummary({
                actionType: 'PROFILE_UPDATED',
                actor: req.user,
                fallbackActorName: 'User',
                targetName: updated.full_name || req.user.full_name,
            }),
            details: {
                user_id: userId,
                role_title: updated.role_title || null,
            },
            managerId: req.user.user_type === 'pm' ? userId : (db.prepare('SELECT manager_id FROM users WHERE id = ?').get(userId)?.manager_id ?? null),
        });

        let parsedSkills = [];
        try {
            parsedSkills = JSON.parse(updated.skills || '[]');
        } catch {
            parsedSkills = [];
        }

        res.json({
            message: 'Profile updated successfully',
            profile: {
                ...updated,
                skills: parsedSkills
            }
        });
    } catch (err) {
        console.error('Error updating user profile:', err);
        res.status(500).json({ error: 'Failed to update personal profile' });
    }
};

export const downloadMyResume = (req, res) => {
    try {
        const userId = req.user.id;
        const profile = db.prepare('SELECT resume_name, resume_data, resume_type FROM user_profiles WHERE user_id = ?').get(userId);
        if (!profile || !profile.resume_data) {
            return res.status(404).json({ error: 'No resume file uploaded yet' });
        }

        let mimeType = profile.resume_type || 'application/octet-stream';
        let buffer;
        const matches = profile.resume_data.match(/^data:(.+);base64,(.+)$/);
        if (matches) {
            mimeType = matches[1];
            buffer = Buffer.from(matches[2], 'base64');
        } else {
            buffer = Buffer.from(profile.resume_data, 'base64');
        }

        const fileName = profile.resume_name || 'Resume.pdf';
        res.setHeader('Content-Type', mimeType);
        res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(fileName)}"`);
        res.send(buffer);
    } catch (err) {
        console.error('Error downloading resume:', err);
        res.status(500).json({ error: 'Failed to download resume' });
    }
};

export const getUserProfileById = (req, res) => {
    try {
        res.setHeader('Cache-Control', 'no-store');
        const targetUserId = Number(req.params.userId);
        if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
            return res.status(400).json({ error: 'Invalid user ID' });
        }

        const targetUser = db.prepare(`
            SELECT id, full_name, email, gmail_id, role_title, employment_type, user_type, status, avatar_url, manager_id, organization_id
            FROM users
            WHERE id = ?
        `).get(targetUserId);

        if (!targetUser) {
            return res.status(404).json({ error: 'User not found' });
        }

        const requester = req.user;
        if (requester.user_type === 'superuser') {
            if (requester.organization_id != null && targetUser.organization_id !== requester.organization_id) {
                return res.status(403).json({
                    error: 'Access denied. User belongs to a different organization.'
                });
            }
            // Superuser records in Organization Workforce must not open a read-only profile pop-up
            if (targetUser.user_type === 'superuser') {
                return res.status(403).json({
                    error: 'Profile pop-up is disabled for superuser records.'
                });
            }
        } else if (requester.user_type === 'pm') {
            // Strictly prevent PMs from viewing other PMs, superusers, or contributors outside their workforce
            if (targetUser.user_type !== 'employee') {
                return res.status(403).json({
                    error: 'Access denied. Project managers can only view contributor profiles.'
                });
            }
            const inWorkforce =
                targetUser.manager_id === requester.id ||
                Boolean(db.prepare('SELECT 1 FROM pm_workforce WHERE manager_id = ? AND user_id = ?').get(requester.id, targetUserId)) ||
                Boolean(db.prepare(`
                    SELECT 1 FROM project_members pm
                    JOIN projects p ON pm.project_id = p.id
                    WHERE pm.user_id = ? AND p.manager_id = ?
                `).get(targetUserId, requester.id));

            if (!inWorkforce) {
                return res.status(403).json({
                    error: 'Access denied. Contributor is not in your workforce directory.'
                });
            }
        } else if (requester.id !== targetUserId) {
            return res.status(403).json({ error: 'Access denied.' });
        }

        const profile = db.prepare('SELECT * FROM user_profiles WHERE user_id = ?').get(targetUserId);

        let parsedSkills = [];
        const rawSkills = profile?.skills || '[]';
        if (rawSkills) {
            try {
                const decoded = JSON.parse(rawSkills);
                parsedSkills = Array.isArray(decoded) ? decoded : [];
            } catch {
                parsedSkills = String(rawSkills).split(',').map(s => s.trim()).filter(Boolean);
            }
        }

        const effectiveAvatar =
            profile && profile.avatar_url !== undefined
                ? (profile.avatar_url || targetUser.avatar_url || null)
                : (targetUser.avatar_url || null);

        res.json({
            user: {
                id: targetUser.id,
                full_name: (profile?.full_name && profile.full_name.trim()) || targetUser.full_name,
                email: targetUser.email,
                gmail_id: targetUser.gmail_id,
                role_title: (profile?.role_title && profile.role_title.trim()) || targetUser.role_title,
                employment_type: targetUser.employment_type,
                user_type: targetUser.user_type,
                status: targetUser.status || 'active',
                avatar_url: effectiveAvatar,
            },
            profile: {
                user_id: targetUser.id,
                full_name: (profile?.full_name && profile.full_name.trim()) || targetUser.full_name || '',
                role_title: (profile?.role_title && profile.role_title.trim()) || targetUser.role_title || '',
                experience: profile?.experience || '',
                about: profile?.about || '',
                resume_name: profile?.resume_data ? (profile.resume_name || null) : null,
                resume_data: profile?.resume_data || null,
                resume_type: profile?.resume_type || null,
                resume_size: profile?.resume_size || null,
                skills: parsedSkills,
                avatar_url: effectiveAvatar,
            }
        });
    } catch (err) {
        console.error('Error fetching user profile by ID:', err);
        res.status(500).json({ error: 'Failed to fetch user profile' });
    }
};
