import bcrypt from 'bcryptjs';
import db from '../db/database.js';
import { recordAuditLog, buildAuditEventSummary } from '../utils/auditLogger.js';
import { sendPMCredentialsEmail } from '../utils/mailer.js';
import { parseSprintConfig } from './projectController.js';

const EMAIL_FORMAT_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const createPM = async (req, res) => {
    try {
        if (String(req.user?.organization_status || 'active').toLowerCase() === 'inactive') {
            return res.status(403).json({
                error: 'Access Denied by Admin',
                code: 'ORG_INACTIVE',
            });
        }

        const {
            full_name,
            email,
            gmail_id,
            password,
            role_title,
            designation,
            employment_type,
            login_url,
        } = req.body;
        if (!full_name || !email || !gmail_id || !password) {
            return res.status(400).json({ error: 'Full name, work email, personal GmailId, and password are required' });
        }

        const cleanEmail = String(email).trim().toLowerCase();
        const cleanGmail = String(gmail_id).trim().toLowerCase();
        if (!EMAIL_FORMAT_REGEX.test(cleanGmail)) {
            return res.status(400).json({ error: 'Please enter a valid personal GmailId' });
        }

        const existing = db.prepare('SELECT id FROM users WHERE LOWER(TRIM(email)) = ?').get(cleanEmail);
        if (existing) {
            return res.status(409).json({ error: 'A user with this email already exists' });
        }

        const password_hash = bcrypt.hashSync(password, 10);
        const rawDesig = role_title !== undefined ? role_title : designation;
        const cleanDesignation = String(rawDesig || '').trim();
        const rawEmpType = String(employment_type || '').trim().toLowerCase();
        const cleanEmploymentType = (rawEmpType.includes('contract') || rawEmpType.includes('external'))
            ? 'Contract / External Contributor'
            : 'Full Time Contributor';
        
        const stmt = db.prepare(`
            INSERT INTO users (email, gmail_id, password_hash, full_name, role_title, employment_type, user_type, status, is_first_login, organization_id)
            VALUES (?, ?, ?, ?, ?, ?, 'pm', 'active', 1, ?)
        `);
        const result = stmt.run(cleanEmail, cleanGmail, password_hash, full_name.trim(), cleanDesignation, cleanEmploymentType, req.user.organization_id ?? null);
        const newPMId = result.lastInsertRowid;

        // Initialize personal profile with PM's full_name and designation pre-filled
        db.prepare(`
            INSERT INTO user_profiles (user_id, full_name, role_title, experience, about, resume_name, resume_data, skills)
            VALUES (?, ?, ?, '', '', NULL, NULL, '[]')
        `).run(newPMId, full_name.trim(), cleanDesignation);

        const newPM = db.prepare(`
            SELECT id, email, gmail_id, full_name, role_title, employment_type, user_type, status, created_at 
            FROM users WHERE id = ?
        `).get(newPMId);

        const resolvedLoginUrl = String(
            login_url ||
            process.env.APP_LOGIN_URL ||
            process.env.FRONTEND_URL ||
            req.headers.origin ||
            `${req.protocol}://${req.get('host')}`
        ).trim().replace(/\/+$/, '');

        const mailResult = await sendPMCredentialsEmail({
            to: cleanGmail,
            fullName: newPM.full_name,
            workEmail: newPM.email,
            temporaryPassword: password,
            loginUrl: resolvedLoginUrl,
        });

        recordAuditLog({
            actor: req.user,
            actionType: 'PM_CREATED',
            actionLabel: 'Created',
            actionCategory: 'created',
            targetType: 'PM',
            targetId: newPM.id,
            targetName: newPM.full_name,
            summary: buildAuditEventSummary({
                actionType: 'PM_CREATED',
                actor: req.user,
                fallbackActorName: 'Superuser',
                targetName: newPM.full_name,
            }),
            details: {
                pm_id: newPM.id,
                email: newPM.email,
                gmail_id: newPM.gmail_id,
                designation: newPM.role_title || 'NULL',
                job_type: newPM.employment_type,
                status: newPM.status,
                credentials_emailed: Boolean(mailResult?.sent),
            },
        });

        res.status(201).json({
            message: 'Project Manager created successfully',
            pm: newPM,
            mail: mailResult,
        });
    } catch (err) {
        console.error('Create PM error:', err);
        res.status(500).json({ error: err.message });
    }
};

export const getPMs = (req, res) => {
    try {
        const orgId = req.user?.organization_id ?? null;
        const pms = orgId != null
            ? db.prepare(`
                SELECT id, email, full_name, role_title, user_type, status, organization_id, created_at
                FROM users
                WHERE user_type = 'pm' AND organization_id = ?
                ORDER BY full_name ASC
            `).all(orgId)
            : db.prepare(`
                SELECT id, email, full_name, role_title, user_type, status, organization_id, created_at
                FROM users
                WHERE user_type = 'pm'
                ORDER BY full_name ASC
            `).all();

        res.json({ pms });
    } catch (err) {
        console.error('Get PMs error:', err);
        res.status(500).json({ error: err.message });
    }
};

export const deletePM = (req, res) => {
    try {
        const { id } = req.params;
        const pm = db.prepare('SELECT id, full_name, email, role_title, employment_type, user_type, status, organization_id FROM users WHERE id = ?').get(id);
        if (!pm) return res.status(404).json({ error: 'User not found' });
        if (pm.user_type !== 'pm') return res.status(400).json({ error: 'User is not a Project Manager' });
        if (req.user?.organization_id != null && pm.organization_id !== req.user.organization_id) {
            return res.status(403).json({ error: 'Access denied: Project Manager belongs to a different organization' });
        }
        
        db.prepare('DELETE FROM users WHERE id = ?').run(id);

        recordAuditLog({
            actor: req.user,
            actionType: 'PM_REMOVED',
            actionLabel: 'Removed',
            actionCategory: 'deleted',
            targetType: 'PM',
            targetId: pm.id,
            targetName: pm.full_name,
            summary: buildAuditEventSummary({
                actionType: 'PM_REMOVED',
                actor: req.user,
                fallbackActorName: 'Superuser',
                targetName: pm.full_name,
            }),
            details: {
                pm_id: pm.id,
                email: pm.email,
                designation: pm.role_title || 'NULL',
                job_type: pm.employment_type || 'Full Time Contributor',
                status: pm.status,
            },
        });

        res.json({ message: 'Project Manager deleted successfully' });
    } catch (err) {
        console.error('Delete PM error:', err);
        res.status(500).json({ error: err.message });
    }
};

export const updatePM = (req, res) => {
    try {
        const { id } = req.params;
        const { full_name, email, status, role_title } = req.body;

        const pm = db.prepare('SELECT id, full_name, email, role_title, employment_type, user_type, status, organization_id FROM users WHERE id = ?').get(id);
        if (!pm) return res.status(404).json({ error: 'User not found' });
        if (pm.user_type !== 'pm') return res.status(400).json({ error: 'User is not a Project Manager' });
        if (req.user?.organization_id != null && pm.organization_id !== req.user.organization_id) {
            return res.status(403).json({ error: 'Access denied: Project Manager belongs to a different organization' });
        }

        if (email) {
            const cleanEmail = String(email).trim().toLowerCase();
            const existing = db.prepare('SELECT id FROM users WHERE LOWER(TRIM(email)) = ? AND id != ?').get(cleanEmail, id);
            if (existing) {
                return res.status(409).json({ error: 'A user with this email already exists' });
            }
        }

        const updates = [];
        const params = [];

        if (full_name !== undefined) {
            updates.push('full_name = ?');
            params.push(String(full_name).trim());
        }
        if (email !== undefined) {
            updates.push('email = ?');
            params.push(String(email).trim());
        }
        if (status !== undefined) {
            const normStatus = String(status).trim().toLowerCase() === 'inactive' ? 'inactive' : 'active';
            updates.push('status = ?');
            params.push(normStatus);
        }
        if (role_title !== undefined) {
            updates.push('role_title = ?');
            params.push(String(role_title).trim());
        }

        if (updates.length > 0) {
            params.push(id);
            db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...params);
            if (full_name !== undefined) {
                db.prepare('UPDATE user_profiles SET full_name = ? WHERE user_id = ?').run(String(full_name).trim(), id);
            }
        }

        const updatedPM = db.prepare(`
            SELECT id, email, full_name, role_title, employment_type, user_type, status, created_at 
            FROM users WHERE id = ?
        `).get(id);

        const changes = [];
        if (updatedPM.full_name !== pm.full_name) {
            changes.push({ field: 'Full Name', oldValue: pm.full_name, newValue: updatedPM.full_name });
        }
        if (updatedPM.email !== pm.email) {
            changes.push({ field: 'Email', oldValue: pm.email, newValue: updatedPM.email });
        }
        if ((updatedPM.role_title || '') !== (pm.role_title || '')) {
            changes.push({ field: 'Role Title', oldValue: pm.role_title || 'NULL', newValue: updatedPM.role_title || 'NULL' });
        }
        if (updatedPM.status !== pm.status) {
            changes.push({ field: 'Status', oldValue: pm.status, newValue: updatedPM.status });
        }

        if (changes.length > 0) {
            recordAuditLog({
                actor: req.user,
                actionType: 'PM_UPDATED',
                actionLabel: 'Updated',
                actionCategory: 'updated',
                targetType: 'PM',
                targetId: updatedPM.id,
                targetName: updatedPM.full_name,
                summary: buildAuditEventSummary({
                    actionType: 'PM_UPDATED',
                    actor: req.user,
                    fallbackActorName: 'Superuser',
                    targetName: updatedPM.full_name,
                    changes,
                }),
                details: {
                    pm_id: updatedPM.id,
                    changes,
                },
            });
        }

        res.json({ message: 'Project Manager updated successfully', pm: updatedPM });
    } catch (err) {
        console.error('Update PM error:', err);
        res.status(500).json({ error: err.message });
    }
};

export const getPMProjects = (req, res) => {
    try {
        const { id } = req.params;
        const pm = db.prepare('SELECT id, full_name, user_type, organization_id FROM users WHERE id = ?').get(id);
        if (!pm) return res.status(404).json({ error: 'Project Manager not found' });
        if (req.user?.organization_id != null && pm.organization_id !== req.user.organization_id) {
            return res.status(403).json({ error: 'Access denied: Project Manager belongs to a different organization' });
        }

        const projects = db.prepare(`
            SELECT 
                p.*,
                (SELECT COUNT(*) FROM project_members pm_members WHERE pm_members.project_id = p.id) as member_count,
                (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id) as task_count,
                (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.status = 'in_progress') as active_task_count
            FROM projects p
            WHERE p.manager_id = ?
            ORDER BY p.created_at DESC
        `).all(id);

        const projectIds = projects.map(p => p.id);
        let rawTaskRows = [];
        if (projectIds.length > 0) {
            const placeholders = projectIds.map(() => '?').join(',');
            rawTaskRows = db.prepare(`
                SELECT t.*, u.full_name as assignee_name, ta.user_id as assignee_user_id
                FROM tasks t
                LEFT JOIN task_assignees ta ON t.id = ta.task_id
                LEFT JOIN users u ON ta.user_id = u.id
                WHERE t.project_id IN (${placeholders})
            `).all(...projectIds);
        }

        const taskById = new Map();
        rawTaskRows.forEach(row => {
            if (!taskById.has(row.id)) {
                const { assignee_name, assignee_user_id, ...taskFields } = row;
                taskById.set(row.id, {
                    ...taskFields,
                    assignees: assignee_name ? [assignee_name] : [],
                    assignee_ids: assignee_user_id != null ? [assignee_user_id] : [],
                });
            } else {
                const existing = taskById.get(row.id);
                if (row.assignee_name && !existing.assignees.includes(row.assignee_name)) {
                    existing.assignees.push(row.assignee_name);
                }
                if (row.assignee_user_id != null && !existing.assignee_ids.includes(row.assignee_user_id)) {
                    existing.assignee_ids.push(row.assignee_user_id);
                }
            }
        });

        const tasksByProject = new Map();
        taskById.forEach(t => {
            if (!tasksByProject.has(t.project_id)) {
                tasksByProject.set(t.project_id, []);
            }
            tasksByProject.get(t.project_id).push({
                ...t,
                assignee: t.assignees.length > 0 ? t.assignees.join(', ') : 'Unassigned',
                assignee_id: t.assignee_ids[0] ?? null,
            });
        });

        const enrichedProjects = projects.map(p => ({
            ...p,
            sprintConfig: parseSprintConfig(p.sprint_config),
            tasks: tasksByProject.get(p.id) || []
        }));

        res.json({ projects: enrichedProjects });
    } catch (err) {
        console.error('Get PM projects error:', err);
        res.status(500).json({ error: err.message });
    }
};

export const getPMWorkforce = (req, res) => {
    try {
        const { id } = req.params;
        const pm = db.prepare('SELECT id, full_name, user_type, organization_id FROM users WHERE id = ?').get(id);
        if (!pm) return res.status(404).json({ error: 'Project Manager not found' });
        if (req.user?.organization_id != null && pm.organization_id !== req.user.organization_id) {
            return res.status(403).json({ error: 'Access denied: Project Manager belongs to a different organization' });
        }

        const employees = db.prepare(`
            SELECT 
                u.id, u.email, u.gmail_id, u.full_name, u.role_title, u.employment_type, u.user_type, u.status, u.avatar_url, u.created_at,
                (SELECT COUNT(*) FROM project_members pm_members JOIN projects p ON pm_members.project_id = p.id WHERE pm_members.user_id = u.id AND p.manager_id = ?) as project_count,
                (SELECT COUNT(*) FROM task_assignees ta JOIN tasks t ON ta.task_id = t.id WHERE ta.user_id = u.id AND t.manager_id = ? AND LOWER(TRIM(t.status)) NOT IN ('completed', 'done', 'archived', 'closed', 'remove')) as active_task_count
            FROM users u
            WHERE u.user_type = 'employee'
              AND (
                  u.manager_id = ?
                  OR EXISTS (SELECT 1 FROM pm_workforce pw WHERE pw.user_id = u.id AND pw.manager_id = ?)
              )
            ORDER BY u.full_name ASC
        `).all(id, id, id, id);

        res.json({ employees });
    } catch (err) {
        console.error('Get PM workforce error:', err);
        res.status(500).json({ error: err.message });
    }
};

const ALLOWED_ORG_USER_TYPES = new Set(['superuser', 'pm', 'employee']);
const GMAIL_ALPHANUM_REGEX = /^[a-zA-Z0-9._+-]+(@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})?$/;

export const getOrganizationWorkforce = (req, res) => {
    try {
        const orgId = req.user?.organization_id ?? null;
        const whereClause = orgId != null
            ? "WHERE u.user_type != 'admin' AND u.organization_id = ?"
            : "WHERE u.user_type != 'admin'";
        const params = orgId != null ? [orgId] : [];

        const members = db.prepare(`
            SELECT
                u.id,
                u.email,
                u.gmail_id,
                u.full_name,
                u.dob,
                u.hometown,
                u.role_title,
                u.employment_type,
                u.salary,
                u.user_type,
                u.status,
                u.avatar_url,
                u.manager_id,
                u.organization_id,
                u.created_at,
                m.full_name AS manager_name
            FROM users u
            LEFT JOIN users m ON u.manager_id = m.id
            ${whereClause}
            ORDER BY
                CASE u.user_type
                    WHEN 'superuser' THEN 1
                    WHEN 'pm' THEN 2
                    ELSE 3
                END ASC,
                u.created_at DESC,
                u.full_name ASC
        `).all(...params);

        const summary = {
            total: members.length,
            superusers: members.filter(m => m.user_type === 'superuser').length,
            pms: members.filter(m => m.user_type === 'pm').length,
            contributors: members.filter(m => m.user_type === 'employee').length,
        };

        res.json({ members, summary });
    } catch (err) {
        console.error('Get organization workforce error:', err);
        res.status(500).json({ error: err.message });
    }
};

export const createOrganizationEmployee = (req, res) => {
    try {
        const {
            full_name,
            dob,
            hometown,
            role_title,
            employment_type,
            salary,
            gmail_id,
            email,
            user_type,
            manager_id,
            password,
        } = req.body;

        const cleanName = String(full_name || '').trim();
        const cleanDesignation = String(role_title || '').trim();
        const cleanHometown = String(hometown || '').trim();
        const cleanGmail = String(gmail_id || '').trim();
        const cleanJobType = String(employment_type || '').trim() || 'Full Time Contributor';
        const cleanDob = String(dob || '').trim();

        if (!cleanName || !cleanHometown || !cleanDob || !cleanGmail) {
            return res.status(400).json({
                error: 'Name, DOB, HomeTown, Salary, and gmailId are required',
            });
        }

        if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDob) || isNaN(new Date(cleanDob).getTime())) {
            return res.status(400).json({ error: 'DOB must be a valid date (YYYY-MM-DD)' });
        }

        if (!GMAIL_ALPHANUM_REGEX.test(cleanGmail)) {
            return res.status(400).json({
                error: 'gmailId must be alphanumeric (e.g. john.doe25 or john.doe25@gmail.com)',
            });
        }

        if (salary === undefined || salary === null || String(salary).trim() === '') {
            return res.status(400).json({ error: 'Salary is required' });
        }
        const parsedSalary = Number(salary);
        if (!Number.isFinite(parsedSalary) || parsedSalary < 0) {
            return res.status(400).json({ error: 'Salary must be a valid non-negative decimal number' });
        }
        const normalizedSalary = Math.round(parsedSalary * 100) / 100;

        const normalizedUserType = ALLOWED_ORG_USER_TYPES.has(String(user_type || '').trim().toLowerCase())
            ? String(user_type).trim().toLowerCase()
            : 'employee';

        const derivedLoginEmail = String(email || '').trim().toLowerCase()
            || (cleanGmail.includes('@')
                ? cleanGmail.toLowerCase()
                : `${cleanGmail.replace(/[^a-zA-Z0-9._+-]/g, '').toLowerCase()}@gmail.com`);

        const existingEmail = db.prepare('SELECT id FROM users WHERE LOWER(TRIM(email)) = ?').get(derivedLoginEmail);
        if (existingEmail) {
            return res.status(409).json({ error: 'A user with this login email already exists' });
        }

        const existingGmail = db.prepare('SELECT id FROM users WHERE LOWER(TRIM(gmail_id)) = ?').get(cleanGmail.toLowerCase());
        if (existingGmail) {
            return res.status(409).json({ error: 'A user with this gmailId already exists' });
        }

        let resolvedManagerId = null;
        if (normalizedUserType === 'employee' && manager_id != null && String(manager_id).trim() !== '') {
            const mgr = db.prepare("SELECT id, user_type, organization_id FROM users WHERE id = ?").get(Number(manager_id));
            if (!mgr || (mgr.user_type !== 'pm' && mgr.user_type !== 'superuser')) {
                return res.status(400).json({ error: 'Selected reporting manager was not found' });
            }
            if (req.user?.organization_id != null && mgr.organization_id !== req.user.organization_id) {
                return res.status(403).json({ error: 'Selected reporting manager belongs to a different organization' });
            }
            resolvedManagerId = mgr.id;
        }

        const rawPassword = String(password || '').trim() || 'password123';
        const password_hash = bcrypt.hashSync(rawPassword, 10);

        const stmt = db.prepare(`
            INSERT INTO users (
                email, gmail_id, password_hash, full_name, dob, hometown,
                role_title, employment_type, salary, user_type, status,
                manager_id, organization_id, is_first_login
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, 0)
        `);
        const result = stmt.run(
            derivedLoginEmail,
            cleanGmail,
            password_hash,
            cleanName,
            cleanDob,
            cleanHometown,
            cleanDesignation,
            cleanJobType,
            normalizedSalary,
            normalizedUserType,
            resolvedManagerId,
            req.user?.organization_id ?? null
        );
        const newUserId = result.lastInsertRowid;

        db.prepare(`
            INSERT INTO user_profiles (user_id, full_name, role_title, experience, about, resume_name, resume_data, skills)
            VALUES (?, ?, ?, '', '', NULL, NULL, '[]')
        `).run(newUserId, cleanName, cleanDesignation);

        const member = db.prepare(`
            SELECT
                u.id, u.email, u.gmail_id, u.full_name, u.dob, u.hometown,
                u.role_title, u.employment_type, u.salary, u.user_type, u.status,
                u.avatar_url, u.manager_id, u.created_at, m.full_name AS manager_name
            FROM users u
            LEFT JOIN users m ON u.manager_id = m.id
            WHERE u.id = ?
        `).get(newUserId);

        if (member.user_type === 'pm') {
            recordAuditLog({
                actor: req.user,
                actionType: 'PM_CREATED',
                actionLabel: 'Created',
                actionCategory: 'created',
                targetType: 'PM',
                targetId: member.id,
                targetName: member.full_name,
                summary: buildAuditEventSummary({
                    actionType: 'PM_CREATED',
                    actor: req.user,
                    fallbackActorName: 'Superuser',
                    targetName: member.full_name,
                }),
                details: {
                    pm_id: member.id,
                    email: member.email,
                    designation: member.role_title || 'NULL',
                    job_type: member.employment_type,
                    source: 'Organization Workforce',
                },
            });
        } else {
            recordAuditLog({
                actor: req.user,
                actionType: 'WORKFORCE_CREATED',
                actionLabel: 'Created',
                actionCategory: 'created',
                targetType: member.user_type === 'superuser' ? 'Superuser' : 'Contributor',
                targetId: member.id,
                targetName: member.full_name,
                summary: buildAuditEventSummary({
                    actionType: 'WORKFORCE_CREATED',
                    actor: req.user,
                    fallbackActorName: 'Superuser',
                    memberName: member.full_name,
                }),
                details: {
                    user_id: member.id,
                    email: member.email,
                    designation: member.role_title || 'NULL',
                    job_type: member.employment_type,
                    manager_name: member.manager_name || null,
                    source: 'Organization Workforce',
                },
                managerId: member.manager_id ?? null,
            });
        }

        res.status(201).json({
            message: 'Organization workforce member added successfully',
            member,
        });
    } catch (err) {
        console.error('Create organization employee error:', err);
        res.status(500).json({ error: err.message });
    }
};

export const updateOrganizationEmployee = (req, res) => {
    try {
        const { id } = req.params;
        const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
        if (!existing) {
            return res.status(404).json({ error: 'Workforce member not found' });
        }
        if (req.user?.organization_id != null && existing.organization_id !== req.user.organization_id) {
            return res.status(403).json({ error: 'Access denied: Member belongs to a different organization' });
        }

        const {
            full_name,
            dob,
            hometown,
            role_title,
            employment_type,
            salary,
            gmail_id,
            user_type,
            manager_id,
            status,
        } = req.body;

        const updates = [];
        const params = [];

        if (full_name !== undefined) {
            const cleanName = String(full_name).trim();
            if (!cleanName) return res.status(400).json({ error: 'Name cannot be empty' });
            updates.push('full_name = ?');
            params.push(cleanName);
        }

        if (dob !== undefined) {
            const cleanDob = String(dob || '').trim();
            if (cleanDob && (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDob) || isNaN(new Date(cleanDob).getTime()))) {
                return res.status(400).json({ error: 'DOB must be a valid date (YYYY-MM-DD)' });
            }
            updates.push('dob = ?');
            params.push(cleanDob || null);
        }

        if (hometown !== undefined) {
            updates.push('hometown = ?');
            params.push(String(hometown || '').trim() || null);
        }

        if (role_title !== undefined) {
            const cleanDesig = String(role_title || '').trim();
            updates.push('role_title = ?');
            params.push(cleanDesig);
        }

        if (employment_type !== undefined) {
            updates.push('employment_type = ?');
            params.push(String(employment_type || '').trim() || 'Full Time Contributor');
        }

        if (salary !== undefined) {
            if (salary === null || String(salary).trim() === '') {
                updates.push('salary = ?');
                params.push(null);
            } else {
                const parsedSalary = Number(salary);
                if (!Number.isFinite(parsedSalary) || parsedSalary < 0) {
                    return res.status(400).json({ error: 'Salary must be a valid non-negative decimal number' });
                }
                updates.push('salary = ?');
                params.push(Math.round(parsedSalary * 100) / 100);
            }
        }

        if (gmail_id !== undefined) {
            const cleanGmail = String(gmail_id || '').trim();
            if (cleanGmail && !GMAIL_ALPHANUM_REGEX.test(cleanGmail)) {
                return res.status(400).json({ error: 'gmailId must be alphanumeric (e.g. name123 or name123@gmail.com)' });
            }
            if (cleanGmail) {
                const dup = db.prepare('SELECT id FROM users WHERE LOWER(TRIM(gmail_id)) = ? AND id != ?').get(cleanGmail.toLowerCase(), id);
                if (dup) {
                    return res.status(409).json({ error: 'Another user already uses this gmailId' });
                }
            }
            updates.push('gmail_id = ?');
            params.push(cleanGmail || null);
        }

        let effectiveUserType = existing.user_type;
        if (user_type !== undefined) {
            const normType = String(user_type).trim().toLowerCase();
            if (!ALLOWED_ORG_USER_TYPES.has(normType)) {
                return res.status(400).json({ error: 'Invalid role user_type' });
            }
            effectiveUserType = normType;
            updates.push('user_type = ?');
            params.push(normType);
        }

        if (manager_id !== undefined || user_type !== undefined) {
            if (effectiveUserType !== 'employee') {
                updates.push('manager_id = ?');
                params.push(null);
            } else if (manager_id !== undefined) {
                if (manager_id === null || String(manager_id).trim() === '') {
                    updates.push('manager_id = ?');
                    params.push(null);
                } else {
                    const mgr = db.prepare('SELECT id, user_type FROM users WHERE id = ?').get(Number(manager_id));
                    if (!mgr || (mgr.user_type !== 'pm' && mgr.user_type !== 'superuser')) {
                        return res.status(400).json({ error: 'Selected reporting manager was not found' });
                    }
                    updates.push('manager_id = ?');
                    params.push(mgr.id);
                }
            }
        }

        if (status !== undefined) {
            const normStatus = String(status).trim().toLowerCase() === 'inactive' ? 'inactive' : 'active';
            updates.push('status = ?');
            params.push(normStatus);
        }

        if (updates.length > 0) {
            params.push(id);
            db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...params);

            if (full_name !== undefined) {
                db.prepare('UPDATE user_profiles SET full_name = ? WHERE user_id = ?').run(String(full_name).trim(), id);
            }
            if (role_title !== undefined) {
                db.prepare('UPDATE user_profiles SET role_title = ? WHERE user_id = ?').run(String(role_title).trim(), id);
            }
        }

        const member = db.prepare(`
            SELECT
                u.id, u.email, u.gmail_id, u.full_name, u.dob, u.hometown,
                u.role_title, u.employment_type, u.salary, u.user_type, u.status,
                u.avatar_url, u.manager_id, u.created_at, m.full_name AS manager_name
            FROM users u
            LEFT JOIN users m ON u.manager_id = m.id
            WHERE u.id = ?
        `).get(id);

        const changes = [];
        if (member.full_name !== existing.full_name) {
            changes.push({ field: 'Name', oldValue: existing.full_name, newValue: member.full_name });
        }
        if ((member.role_title || '') !== (existing.role_title || '')) {
            changes.push({ field: 'Designation', oldValue: existing.role_title || 'NULL', newValue: member.role_title || 'NULL' });
        }
        if ((member.employment_type || '') !== (existing.employment_type || '')) {
            changes.push({ field: 'Job Type', oldValue: existing.employment_type || '—', newValue: member.employment_type || '—' });
        }
        if (member.status !== existing.status) {
            changes.push({ field: 'Status', oldValue: existing.status, newValue: member.status });
        }
        if (member.salary !== existing.salary) {
            changes.push({ field: 'Salary', oldValue: existing.salary ?? 'Not set', newValue: member.salary ?? 'Not set' });
        }
        if ((member.hometown || '') !== (existing.hometown || '')) {
            changes.push({ field: 'Home Town', oldValue: existing.hometown || 'Not set', newValue: member.hometown || 'Not set' });
        }
        if ((member.dob || '') !== (existing.dob || '')) {
            changes.push({ field: 'DOB', oldValue: existing.dob || 'Not set', newValue: member.dob || 'Not set' });
        }
        if ((member.gmail_id || '') !== (existing.gmail_id || '')) {
            changes.push({ field: 'gmailId', oldValue: existing.gmail_id || existing.email, newValue: member.gmail_id || member.email });
        }
        if (member.user_type !== existing.user_type) {
            changes.push({ field: 'User Role', oldValue: existing.user_type, newValue: member.user_type });
        }
        if ((member.manager_id ?? null) !== (existing.manager_id ?? null)) {
            changes.push({ field: 'Reporting Manager', oldValue: existing.manager_id ?? 'Not set', newValue: member.manager_id ?? 'Not set' });
        }

        if (changes.length > 0) {
            const isPMTarget = existing.user_type === 'pm' || member.user_type === 'pm';
            const actionType = isPMTarget ? 'PM_UPDATED' : 'WORKFORCE_UPDATED';
            recordAuditLog({
                actor: req.user,
                actionType,
                actionLabel: 'Updated',
                actionCategory: 'updated',
                targetType: isPMTarget ? 'PM' : (member.user_type === 'superuser' ? 'Superuser' : 'Contributor'),
                targetId: member.id,
                targetName: member.full_name,
                summary: buildAuditEventSummary({
                    actionType,
                    actor: req.user,
                    fallbackActorName: 'Superuser',
                    targetName: member.full_name,
                    memberName: member.full_name,
                    changes,
                }),
                details: { ...(isPMTarget ? { pm_id: member.id } : { user_id: member.id }), changes },
                managerId: member.manager_id ?? null,
            });
        }

        res.json({ message: 'Workforce record updated successfully', member });
    } catch (err) {
        console.error('Update organization employee error:', err);
        res.status(500).json({ error: err.message });
    }
};

// Permanently delete a workforce member (Contributor or PM) from the entire organization (Superuser only)
export const deleteOrganizationEmployee = (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);
        if (!Number.isInteger(id) || id <= 0) {
            return res.status(400).json({ error: 'Invalid workforce member ID' });
        }

        const existing = db.prepare('SELECT id, full_name, email, user_type, manager_id, organization_id FROM users WHERE id = ?').get(id);
        if (!existing) {
            return res.status(404).json({ error: 'Workforce member not found' });
        }
        if (req.user?.organization_id != null && existing.organization_id !== req.user.organization_id) {
            return res.status(403).json({ error: 'Access denied: Member belongs to a different organization' });
        }

        if (existing.user_type === 'superuser' || existing.id === req.user.id) {
            return res.status(403).json({ error: 'Superuser accounts cannot be deleted here' });
        }

        db.prepare('DELETE FROM users WHERE id = ?').run(id);

        const isPMTarget = existing.user_type === 'pm';
        const actionType = isPMTarget ? 'PM_REMOVED' : 'WORKFORCE_REMOVED';
        recordAuditLog({
            actor: req.user,
            actionType,
            actionLabel: 'Removed',
            actionCategory: 'deleted',
            targetType: isPMTarget ? 'PM' : 'Contributor',
            targetId: existing.id,
            targetName: existing.full_name,
            summary: buildAuditEventSummary({
                actionType,
                actor: req.user,
                fallbackActorName: 'Superuser',
                targetName: existing.full_name,
                memberName: existing.full_name,
            }),
            details: {
                ...(isPMTarget ? { pm_id: existing.id } : { user_id: existing.id }),
                email: existing.email,
                user_type: existing.user_type,
            },
            managerId: existing.manager_id ?? null,
        });

        res.json({ message: `"${existing.full_name}" permanently removed from the organization.` });
    } catch (err) {
        console.error('Delete organization employee error:', err);
        res.status(500).json({ error: err.message });
    }
};
