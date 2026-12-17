import bcrypt from 'bcryptjs';
import db from '../db/database.js';
import { recordAuditLog, buildAuditEventSummary } from '../utils/auditLogger.js';
import { callGeminiAPI } from './copilotController.js';
import { sendContributorCredentialsEmail } from '../utils/mailer.js';

const GMAIL_ALPHANUM_REGEX = /^[a-zA-Z0-9._+-]+(@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})?$/;

// Retrieve organization pool of Contributors & Interns (PM only, strictly excludes PMs & Superusers)
export const getOrganizationContributorPool = (req, res) => {
    try {
        const managerId = req.user.id;
        const orgId = req.user?.organization_id ?? null;
        const rows = orgId != null
            ? db.prepare(`
                SELECT
                    u.id,
                    u.full_name,
                    u.role_title,
                    u.salary,
                    u.gmail_id,
                    u.email,
                    u.employment_type,
                    u.dob,
                    u.hometown,
                    u.avatar_url,
                    u.status,
                    CASE
                        WHEN u.manager_id = ? OR EXISTS (
                            SELECT 1 FROM pm_workforce pw WHERE pw.manager_id = ? AND pw.user_id = u.id
                        ) THEN 1
                        ELSE 0
                    END AS is_added
                FROM users u
                WHERE u.user_type = 'employee' AND u.organization_id = ?
                ORDER BY u.full_name ASC
            `).all(managerId, managerId, orgId)
            : db.prepare(`
                SELECT
                    u.id,
                    u.full_name,
                    u.role_title,
                    u.salary,
                    u.gmail_id,
                    u.email,
                    u.employment_type,
                    u.dob,
                    u.hometown,
                    u.avatar_url,
                    u.status,
                    CASE
                        WHEN u.manager_id = ? OR EXISTS (
                            SELECT 1 FROM pm_workforce pw WHERE pw.manager_id = ? AND pw.user_id = u.id
                        ) THEN 1
                        ELSE 0
                    END AS is_added
                FROM users u
                WHERE u.user_type = 'employee'
                ORDER BY u.full_name ASC
            `).all(managerId, managerId);

        const contributors = [];
        const interns = [];

        rows.forEach(row => {
            const jobType = String(row.employment_type || 'Full Time Contributor').trim().toLowerCase();
            if (jobType.includes('intern')) {
                interns.push(row);
            } else {
                contributors.push(row);
            }
        });

        res.json({ contributors, interns });
    } catch (err) {
        console.error('Get contributor pool error:', err);
        res.status(500).json({ error: err.message });
    }
};

// Assign an existing organization Contributor or Intern into the requesting PM's Workforce Directory
export const assignContributorToPM = (req, res) => {
    try {
        const managerId = req.user.id;
        const userId = parseInt(req.body?.user_id, 10);

        if (!userId || isNaN(userId)) {
            return res.status(400).json({ error: 'Valid user_id is required' });
        }

        const targetUser = db.prepare('SELECT id, full_name, user_type, manager_id, organization_id FROM users WHERE id = ?').get(userId);
        if (!targetUser) {
            return res.status(404).json({ error: 'Contributor not found in Organization Workforce' });
        }
        if (req.user?.organization_id != null && targetUser.organization_id !== req.user.organization_id) {
            return res.status(403).json({ error: 'Access denied: Contributor belongs to a different organization' });
        }

        if (targetUser.user_type !== 'employee') {
            return res.status(403).json({ error: 'Only Contributors and Interns can be added to a PM Workforce Directory' });
        }

        db.prepare('INSERT OR IGNORE INTO pm_workforce (manager_id, user_id) VALUES (?, ?)').run(managerId, userId);

        if (targetUser.manager_id == null) {
            db.prepare('UPDATE users SET manager_id = ? WHERE id = ?').run(managerId, userId);
        }

        recordAuditLog({
            actor: req.user,
            actionType: 'CONTRIBUTOR_ASSIGNED',
            actionLabel: 'Added',
            actionCategory: 'created',
            targetType: 'Contributor',
            targetId: userId,
            targetName: targetUser.full_name,
            summary: buildAuditEventSummary({
                actionType: 'CONTRIBUTOR_ASSIGNED',
                actor: req.user,
                fallbackActorName: 'PM',
                memberName: targetUser.full_name,
            }),
            details: {
                contributor_id: userId,
                contributor_name: targetUser.full_name,
                source: 'Organization Workforce',
            },
            managerId,
        });

        res.json({
            message: `${targetUser.full_name} added to your Workforce Directory`,
            user_id: userId,
        });
    } catch (err) {
        console.error('Assign contributor to PM error:', err);
        res.status(500).json({ error: err.message });
    }
};

// Create new employee (PM only)
export const createEmployee = async (req, res) => {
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
            role_title,
            password,
            avatar_url,
            employment_type,
            dob,
            gmail_id,
            login_url,
        } = req.body;

        const cleanName = String(full_name || '').trim();
        const cleanEmail = String(email || '').trim().toLowerCase();
        const cleanRoleTitle = String(role_title || '').trim();
        const cleanDob = String(dob || '').trim();
        const cleanGmail = String(gmail_id || '').trim();

        if (!cleanName || !cleanEmail || !cleanRoleTitle || !password || !cleanDob || !cleanGmail) {
            return res.status(400).json({
                error: 'Full name, email, role title, Date of Birth, Personal GmailId, and initial password are required',
            });
        }

        if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDob) || isNaN(new Date(cleanDob).getTime())) {
            return res.status(400).json({ error: 'Date of Birth must be a valid date (YYYY-MM-DD)' });
        }

        if (!/^[a-zA-Z0-9._+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(cleanGmail)) {
            return res.status(400).json({
                error: 'Personal GmailId must be a valid email address (e.g. maya.chen99@gmail.com)',
            });
        }

        // Prevent duplicate record creation if user already exists in users / Organization Workforce
        const existingUser = db.prepare(`
            SELECT id, full_name, email, gmail_id
            FROM users
            WHERE LOWER(TRIM(email)) = ?
               OR LOWER(TRIM(COALESCE(gmail_id, ''))) = ?
               OR LOWER(TRIM(email)) = ?
               OR LOWER(TRIM(COALESCE(gmail_id, ''))) = ?
               OR (LOWER(TRIM(full_name)) = ? AND TRIM(COALESCE(dob, '')) = ?)
        `).get(
            cleanEmail,
            cleanGmail.toLowerCase(),
            cleanGmail.toLowerCase(),
            cleanEmail,
            cleanName.toLowerCase(),
            cleanDob
        );

        if (existingUser) {
            return res.status(409).json({
                error: `User "${existingUser.full_name}" already exists in the Organization Workforce database. Duplicate records are not allowed — add them from the Organization Workforce list instead.`,
            });
        }

        const password_hash = bcrypt.hashSync(password, 10);
        const avatar = avatar_url || `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(cleanName)}`;
        const rawEmpType = String(employment_type || '').trim().toLowerCase();
        const empType = rawEmpType.includes('intern')
            ? 'Intern'
            : (rawEmpType.includes('contract') || rawEmpType.includes('external'))
                ? 'Contract/External Contributor'
                : 'Full Time Contributor';

        const stmt = db.prepare(`
            INSERT INTO users (email, gmail_id, password_hash, full_name, dob, role_title, employment_type, user_type, status, avatar_url, manager_id, organization_id, is_first_login)
            VALUES (?, ?, ?, ?, ?, ?, ?, 'employee', 'active', ?, ?, ?, 1)
        `);
        const result = stmt.run(cleanEmail, cleanGmail.toLowerCase(), password_hash, cleanName, cleanDob, cleanRoleTitle, empType, avatar, req.user.id, req.user?.organization_id ?? null);
        const newEmployeeId = result.lastInsertRowid;

        // Link to requesting PM in pm_workforce
        db.prepare('INSERT OR IGNORE INTO pm_workforce (manager_id, user_id) VALUES (?, ?)').run(req.user.id, newEmployeeId);

        // Initialize personal profile with Contributor's full_name and role_title pre-filled, and all other fields empty
        db.prepare(`
            INSERT INTO user_profiles (user_id, full_name, role_title, experience, about, resume_name, resume_data, skills, avatar_url)
            VALUES (?, ?, ?, '', '', NULL, NULL, '[]', ?)
        `).run(newEmployeeId, cleanName, cleanRoleTitle, avatar);

        const newUser = db.prepare(`
            SELECT id, email, gmail_id, full_name, dob, role_title, employment_type, salary, user_type, status, avatar_url, created_at 
            FROM users WHERE id = ?
        `).get(newEmployeeId);

        const resolvedLoginUrl = String(
            process.env.APP_LOGIN_URL ||
            process.env.FRONTEND_URL ||
            login_url ||
            'http://72.61.250.112:10050'
        ).trim().replace(/\/+$/, '');

        const mailResult = await sendContributorCredentialsEmail({
            to: newUser.gmail_id,
            fullName: newUser.full_name,
            workEmail: newUser.email,
            temporaryPassword: password,
            loginUrl: resolvedLoginUrl,
        });

        recordAuditLog({
            actor: req.user,
            actionType: 'CONTRIBUTOR_ONBOARDED',
            actionLabel: 'Created',
            actionCategory: 'created',
            targetType: 'Contributor',
            targetId: newUser.id,
            targetName: newUser.full_name,
            summary: buildAuditEventSummary({
                actionType: 'CONTRIBUTOR_ONBOARDED',
                actor: req.user,
                fallbackActorName: 'PM',
                memberName: newUser.full_name,
            }),
            details: {
                contributor_id: newUser.id,
                email: newUser.email,
                gmail_id: newUser.gmail_id,
                role: newUser.role_title,
                employment_type: newUser.employment_type,
                status: newUser.status,
                credentials_emailed: Boolean(mailResult?.sent),
            },
            managerId: req.user.id,
        });

        res.status(201).json({
            message: 'Employee profile created successfully',
            employee: newUser,
            mail: mailResult,
        });
    } catch (err) {
        console.error('Create employee error:', err);
        res.status(500).json({ error: err.message });
    }
};

// Retrieve workforce directory (full directory for PM, project teammates without sensitive HR fields for Contributor)
export const getEmployees = (req, res) => {
    try {
        const userId = req.user.id;
        const isContributor = req.user.user_type !== 'pm' && req.user.user_type !== 'superuser';

        const employees = isContributor
            ? db.prepare(`
                SELECT
                    u.id, u.full_name, u.role_title, u.employment_type, u.user_type, u.status, u.avatar_url, u.created_at,
                    (SELECT COUNT(DISTINCT pm2.project_id) FROM project_members pm2 WHERE pm2.user_id = u.id) as project_count,
                    (SELECT COUNT(*) FROM task_assignees ta JOIN tasks t ON ta.task_id = t.id WHERE ta.user_id = u.id AND LOWER(TRIM(t.status)) NOT IN ('completed', 'done', 'archived', 'closed', 'remove')) as active_task_count,
                    (SELECT COUNT(*) FROM daily_logs dl WHERE dl.user_id = u.id AND dl.has_worked = 1) as green_logs_count,
                    (SELECT COUNT(*) FROM daily_logs dl WHERE dl.user_id = u.id AND dl.has_worked = 0) as blocker_count
                FROM users u
                WHERE u.user_type = 'employee'
                  AND (
                      u.id = ?
                      OR EXISTS (
                          SELECT 1
                          FROM project_members pm_self
                          JOIN project_members pm_peer ON pm_self.project_id = pm_peer.project_id
                          WHERE pm_self.user_id = ? AND pm_peer.user_id = u.id
                      )
                  )
                ORDER BY u.full_name ASC
            `).all(userId, userId)
            : db.prepare(`
                SELECT 
                    u.id, u.email, u.gmail_id, u.full_name, u.dob, u.hometown, u.role_title, u.employment_type, u.salary, u.user_type, u.status, u.avatar_url, u.created_at,
                    (SELECT COUNT(*) FROM project_members pm JOIN projects p ON pm.project_id = p.id WHERE pm.user_id = u.id AND p.manager_id = ?) as project_count,
                    (SELECT COUNT(*) FROM task_assignees ta JOIN tasks t ON ta.task_id = t.id WHERE ta.user_id = u.id AND t.manager_id = ? AND LOWER(TRIM(t.status)) NOT IN ('completed', 'done', 'archived', 'closed', 'remove')) as active_task_count,
                    (SELECT COUNT(*) FROM daily_logs dl WHERE dl.user_id = u.id AND dl.manager_id = ? AND dl.has_worked = 1) as green_logs_count,
                    (SELECT COUNT(*) FROM daily_logs dl WHERE dl.user_id = u.id AND dl.manager_id = ? AND dl.has_worked = 0) as blocker_count
                FROM users u
                WHERE u.user_type = 'employee'
                  AND (
                      u.manager_id = ?
                      OR EXISTS (SELECT 1 FROM pm_workforce pw WHERE pw.user_id = u.id AND pw.manager_id = ?)
                  )
                ORDER BY u.full_name ASC
            `).all(userId, userId, userId, userId, userId, userId);

        // Calculate consistency scores
        const enhanced = employees.map(emp => {
            const totalLogs = emp.green_logs_count + emp.blocker_count;
            const consistencyScore = totalLogs > 0 ? Math.round((emp.green_logs_count / totalLogs) * 100) : 100;
            return {
                ...emp,
                consistency_score: consistencyScore
            };
        });

        res.json({ employees: enhanced });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

// Helper to synthesize telemetry data into a structured Module 4 executive profile via Gemini
const generateExecutiveProfileAI = async (dataPayload, options = {}) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || typeof apiKey !== 'string' || apiKey.trim() === '') {
        return null;
    }

    const {
        includeObservations = true,
        logFilter = 'both',
        scopeLabel = 'Overall Performance (All Projects)',
        timeframeLabel = 'Since Onboarding'
    } = options;

    const logScopeDesc = logFilter === 'active_only'
        ? 'Active Logs Only (focus strictly on productive/completed work submissions and task execution)'
        : logFilter === 'blockers_only'
        ? 'Blockers Only (focus strictly on blocker incidents, root causes across External Vendor / Internal Dept / Personal Leave, and unblocking)'
        : 'Both Active Logs and Blockers';

    const obsSchemaClause = includeObservations
        ? `"summary_bullet_points": [
    "Domain Execution: Concrete sentence citing their role and specific assigned task(s)/project(s).",
    "Operational Cadence: Concrete sentence citing their exact productive log count, blocker count, and consistency within the selected timeframe.",
    "Project Manager Action Plan: Concrete, actionable PM guidance grounded in their current scope, blockers, and workload."
  ],
  "pm_recommendations": "1 to 2 sentences of concrete next-step PM guidance tailored to this contributor."`
        : `"summary_bullet_points": [],
  "pm_recommendations": ""`;

    const systemInstruction = `You are a Senior Technical Project Management Analyst for PulsePM.
Your task is to synthesize verified contributor telemetry, assigned deliverables, and daily work logs into a structured, cohesive PM performance diagnostic profile.

APPLIED ANALYSIS PARAMETERS:
- Project Scope: ${scopeLabel}
- Timeframe Window: ${timeframeLabel}
- Log Filter Selection: ${logScopeDesc}
- Include PM Key Observations & Action Plan: ${includeObservations ? 'YES' : 'NO (return summary_bullet_points as [] and pm_recommendations as "")'}

CRITICAL CONSTRAINTS:
1. Use ONLY facts, numbers, dates, task names, project names, and blocker reasons explicitly present in the provided JSON data. Never invent or extrapolate any project, technology, task title, date, or metric not present.
2. Focus the analysis strictly on the selected Project Scope, Timeframe Window, and Log Filter Selection.
3. Output strictly valid JSON (no markdown fences, no extra prose) matching this exact schema:
{
  "executive_assessment": "Cohesive 4 to 6 sentence executive paragraph for the Project Manager analyzing allocation, timeframe cadence, specific task progress, and/or blockers matching the filter.",
  "core_strengths": ["3 to 4 concise competency/execution badges grounded strictly in their role, tasks, and work logs"],
  "key_milestone_delivery": "Single concise headline citing their primary active/completed task deliverable from the JSON",
  ${obsSchemaClause}
}`;

    const userPrompt = `Synthesize the following verified telemetry for ${dataPayload.employee?.name || 'the contributor'} (Scope: ${scopeLabel} | Timeframe: ${timeframeLabel} | Filter: ${logFilter}) into the structured JSON performance diagnostic:

${JSON.stringify(dataPayload, null, 2)}`;

    const primaryModel = process.env.GEMINI_REPORT_MODEL || 'gemini-3-flash-preview';
    const fallbackModel = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
    const baseOptions = {
        model: primaryModel,
        maxOutputTokens: 1800,
        responseMimeType: 'application/json',
        timeoutMs: 20000,
        temperature: 0.3,
        tracking: options.tracking,
    };

    try {
        let raw = await callGeminiAPI(systemInstruction, dataPayload, userPrompt, [], baseOptions);
        if ((!raw || typeof raw !== 'string' || raw.startsWith('⚠️')) && fallbackModel !== primaryModel) {
            raw = await callGeminiAPI(systemInstruction, dataPayload, userPrompt, [], {
                ...baseOptions,
                model: fallbackModel
            });
        }
        if (!raw || typeof raw !== 'string' || raw.startsWith('⚠️')) {
            return null;
        }
        const match = raw.trim().match(/\{[\s\S]*\}/);
        if (!match) return null;
        const parsed = JSON.parse(match[0]);
        if (!parsed || typeof parsed !== 'object') return null;
        return parsed;
    } catch (err) {
        console.warn('[Employee360 Gemini AI] Using grounded deterministic fallback:', err.message);
        return null;
    }
};

// Lightweight endpoint (zero AI calls) returning projects assigned to a contributor under requesting PM
export const getEmployeeProjects = (req, res) => {
    try {
        const employeeId = parseInt(req.params.id, 10);
        if (!Number.isInteger(employeeId) || employeeId <= 0) {
            return res.status(400).json({ error: 'Invalid employee ID' });
        }

        const isSuperuser = req.user.user_type === 'superuser';
        const managerId = req.user.id;
        const orgId = req.user?.organization_id ?? null;

        const employee = isSuperuser
            ? (orgId != null
                ? db.prepare("SELECT id, full_name, created_at FROM users WHERE id = ? AND user_type = 'employee' AND organization_id = ?").get(employeeId, orgId)
                : db.prepare("SELECT id, full_name, created_at FROM users WHERE id = ? AND user_type = 'employee'").get(employeeId))
            : db.prepare(`
                SELECT id, full_name, created_at
                FROM users u
                WHERE u.id = ?
                  AND u.user_type = 'employee'
                  AND (
                      u.manager_id = ?
                      OR EXISTS (SELECT 1 FROM pm_workforce pw WHERE pw.user_id = u.id AND pw.manager_id = ?)
                  )
            `).get(employeeId, managerId, managerId);

        if (!employee) {
            return res.status(404).json({ error: 'Employee not found or access denied' });
        }

        const projects = isSuperuser
            ? (orgId != null
                ? db.prepare(`
                    SELECT DISTINCT p.id, p.title, p.status, p.priority, p.category
                    FROM project_members pm
                    JOIN projects p ON pm.project_id = p.id
                    WHERE pm.user_id = ? AND p.organization_id = ?
                    ORDER BY p.title ASC
                `).all(employeeId, orgId)
                : db.prepare(`
                    SELECT DISTINCT p.id, p.title, p.status, p.priority, p.category
                    FROM project_members pm
                    JOIN projects p ON pm.project_id = p.id
                    WHERE pm.user_id = ?
                    ORDER BY p.title ASC
                `).all(employeeId))
            : db.prepare(`
                SELECT DISTINCT p.id, p.title, p.status, p.priority, p.category
                FROM project_members pm
                JOIN projects p ON pm.project_id = p.id
                WHERE pm.user_id = ? AND p.manager_id = ?
                ORDER BY p.title ASC
            `).all(employeeId, managerId);

        res.json({
            employee_id: employee.id,
            onboarding_date: employee.created_at ? String(employee.created_at).slice(0, 10) : null,
            projects
        });
    } catch (err) {
        console.error('Get employee projects error:', err);
        res.status(500).json({ error: err.message });
    }
};

// Employee 360° Deep Analysis Portal (PM View — runs strictly on demand with dynamic filters)
export const getEmployeeAnalytics = async (req, res) => {
    try {
        const employeeId = parseInt(req.params.id, 10);
        if (!Number.isInteger(employeeId) || employeeId <= 0) {
            return res.status(400).json({ error: 'Invalid employee ID' });
        }

        const isSuperuser = req.user.user_type === 'superuser';
        const managerId = req.user.id;
        const orgId = req.user?.organization_id ?? null;

        const opts = { ...(req.query || {}), ...(req.body || {}) };
        const rawProjectScope = opts.project_id;
        const parsedProjectId = (
            rawProjectScope !== undefined &&
            rawProjectScope !== null &&
            rawProjectScope !== '' &&
            rawProjectScope !== 'overall' &&
            rawProjectScope !== 'all'
        ) ? parseInt(rawProjectScope, 10) : null;
        const projectIdFilter = Number.isInteger(parsedProjectId) && parsedProjectId > 0 ? parsedProjectId : null;

        const disableTimeframe = Boolean(opts.disable_timeframe === true || opts.disable_timeframe === 'true');
        const dateFrom = (!disableTimeframe && opts.date_from) ? String(opts.date_from).trim().slice(0, 10) : null;
        const dateTo = (!disableTimeframe && opts.date_to) ? String(opts.date_to).trim().slice(0, 10) : null;
        const logFilter = ['active_only', 'blockers_only', 'both'].includes(opts.log_filter)
            ? opts.log_filter
            : 'both';
        const includeObservations = opts.include_observations === undefined
            ? true
            : !(opts.include_observations === false || opts.include_observations === 'false');

        // Verify the contributor exists and belongs to this PM's Workforce Directory (users.manager_id or pm_workforce)
        const employee = isSuperuser
            ? (orgId != null
                ? db.prepare(`
                    SELECT id, email, gmail_id, full_name, role_title, employment_type, user_type, status, avatar_url, created_at
                    FROM users
                    WHERE id = ? AND user_type = 'employee' AND organization_id = ?
                `).get(employeeId, orgId)
                : db.prepare(`
                    SELECT id, email, gmail_id, full_name, role_title, employment_type, user_type, status, avatar_url, created_at
                    FROM users
                    WHERE id = ? AND user_type = 'employee'
                `).get(employeeId))
            : db.prepare(`
                SELECT id, email, gmail_id, full_name, role_title, employment_type, user_type, status, avatar_url, created_at
                FROM users u
                WHERE u.id = ?
                  AND u.user_type = 'employee'
                  AND (
                      u.manager_id = ?
                      OR EXISTS (SELECT 1 FROM pm_workforce pw WHERE pw.user_id = u.id AND pw.manager_id = ?)
                  )
            `).get(employeeId, managerId, managerId);

        if (!employee) {
            return res.status(404).json({ error: 'Employee not found or access denied' });
        }

        // 1. Module 1: Allocated Projects & Active Tasks Breakdown (scoped to PM & optional project filter)
        const allEmployeeProjects = isSuperuser
            ? (orgId != null
                ? db.prepare(`
                    SELECT p.id, p.title, p.description, p.status, p.created_at, pm.assigned_at
                    FROM project_members pm
                    JOIN projects p ON pm.project_id = p.id
                    WHERE pm.user_id = ? AND p.organization_id = ?
                    ORDER BY p.created_at DESC
                `).all(employeeId, orgId)
                : db.prepare(`
                    SELECT p.id, p.title, p.description, p.status, p.created_at, pm.assigned_at
                    FROM project_members pm
                    JOIN projects p ON pm.project_id = p.id
                    WHERE pm.user_id = ?
                    ORDER BY p.created_at DESC
                `).all(employeeId))
            : db.prepare(`
                SELECT p.id, p.title, p.description, p.status, p.created_at, pm.assigned_at
                FROM project_members pm
                JOIN projects p ON pm.project_id = p.id
                WHERE pm.user_id = ? AND p.manager_id = ?
                ORDER BY p.created_at DESC
            `).all(employeeId, managerId);

        const projects = projectIdFilter
            ? allEmployeeProjects.filter(p => p.id === projectIdFilter)
            : allEmployeeProjects;

        const taskDateClauses = [];
        const taskDateParams = [];
        if (dateFrom) {
            taskDateClauses.push('dl.log_date >= ?');
            taskDateParams.push(dateFrom);
        }
        if (dateTo) {
            taskDateClauses.push('dl.log_date <= ?');
            taskDateParams.push(dateTo);
        }
        const taskDateSql = taskDateClauses.length ? ` AND ${taskDateClauses.join(' AND ')}` : '';

        const taskConditions = ['ta.user_id = ?'];
        const taskParams = [
            employeeId, ...taskDateParams,
            employeeId, ...taskDateParams,
            employeeId, ...taskDateParams,
            employeeId
        ];
        if (!isSuperuser) {
            taskConditions.push('p.manager_id = ?');
            taskParams.push(managerId);
        } else if (orgId != null) {
            taskConditions.push('p.organization_id = ?');
            taskParams.push(orgId);
        }
        if (projectIdFilter) {
            taskConditions.push('p.id = ?');
            taskParams.push(projectIdFilter);
        }

        const tasks = db.prepare(`
            SELECT 
                t.id, t.project_id, p.title as project_title, t.title, t.description, 
                t.start_date, t.end_date, t.status, t.created_at,
                (SELECT COUNT(*) FROM daily_logs dl WHERE dl.task_id = t.id AND dl.user_id = ?${taskDateSql}) as total_logged_days,
                (SELECT COUNT(*) FROM daily_logs dl WHERE dl.task_id = t.id AND dl.user_id = ? AND dl.has_worked = 1${taskDateSql}) as green_days,
                (SELECT COUNT(*) FROM daily_logs dl WHERE dl.task_id = t.id AND dl.user_id = ? AND dl.has_worked = 0${taskDateSql}) as blocker_days
            FROM task_assignees ta
            JOIN tasks t ON ta.task_id = t.id
            JOIN projects p ON t.project_id = p.id
            WHERE ${taskConditions.join(' AND ')}
            ORDER BY t.start_date DESC
        `).all(...taskParams);

        const isCompleted = (s) => ['done', 'completed', 'archived', 'closed', 'remove'].includes(String(s || '').trim().toLowerCase());
        const activeTasks = tasks.filter(t => !isCompleted(t.status));
        const activeTaskCount = activeTasks.length;
        
        let workloadStatus = 'Optimal Balanced Flow (2–3 concurrent tasks)';
        let workloadCapacityPct = 60;
        let workloadClass = 'text-emerald-800 bg-emerald-50 border-emerald-300';
        if (activeTaskCount === 0) {
            workloadStatus = 'Unassigned / Available (0 active tasks)';
            workloadCapacityPct = 0;
            workloadClass = 'text-gray-800 bg-gray-100 border-gray-300';
        } else if (activeTaskCount === 1) {
            workloadStatus = 'Single-Threaded Focus (1 active task)';
            workloadCapacityPct = 35;
            workloadClass = 'text-blue-800 bg-blue-50 border-blue-300';
        } else if (activeTaskCount >= 2 && activeTaskCount <= 3) {
            workloadStatus = `Optimal Balanced Flow (${activeTaskCount} concurrent tasks)`;
            workloadCapacityPct = activeTaskCount === 2 ? 65 : 85;
            workloadClass = 'text-emerald-800 bg-emerald-50 border-emerald-300';
        } else {
            workloadStatus = `Over-Allocated (${activeTaskCount} concurrent tasks — High Load)`;
            workloadCapacityPct = 100;
            workloadClass = 'text-red-800 bg-red-50 border-red-300';
        }

        // 2. Module 2: Complete Work History & Chronological Log Stream (scoped to PM, project, and timeframe)
        const logConditions = ['dl.user_id = ?'];
        const logParams = [employeeId];
        if (!isSuperuser) {
            logConditions.push('p.manager_id = ?');
            logParams.push(managerId);
        } else if (orgId != null) {
            logConditions.push('p.organization_id = ?');
            logParams.push(orgId);
        }
        if (projectIdFilter) {
            logConditions.push('p.id = ?');
            logParams.push(projectIdFilter);
        }
        if (dateFrom) {
            logConditions.push('dl.log_date >= ?');
            logParams.push(dateFrom);
        }
        if (dateTo) {
            logConditions.push('dl.log_date <= ?');
            logParams.push(dateTo);
        }

        const logs = db.prepare(`
            SELECT 
                dl.id, dl.task_id, t.title as task_title, p.id as project_id, p.title as project_title,
                dl.log_date, dl.work_text, dl.has_worked, dl.no_work_reason, dl.created_at
            FROM daily_logs dl
            JOIN tasks t ON dl.task_id = t.id
            JOIN projects p ON t.project_id = p.id
            WHERE ${logConditions.join(' AND ')}
            ORDER BY dl.log_date DESC, dl.created_at DESC
        `).all(...logParams);

        const greenLogs = logs.filter(l => l.has_worked === 1);
        const blockerLogs = logs.filter(l => l.has_worked === 0);
        const totalLogs = logs.length;
        const consistencyScore = totalLogs > 0 ? Math.round((greenLogs.length / totalLogs) * 100) : null;

        const displayedLogs = logFilter === 'active_only'
            ? greenLogs
            : logFilter === 'blockers_only'
            ? blockerLogs
            : logs;
        const includeBlockersSummary = logFilter !== 'active_only';

        const onboardingDateISO = employee.created_at ? String(employee.created_at).slice(0, 10) : null;
        const scopeLabel = projectIdFilter
            ? (projects[0]?.title || 'Selected Project')
            : 'Overall Performance';
        const timeframeLabel = disableTimeframe
            ? (onboardingDateISO ? `Since Onboarding (${onboardingDateISO} → Present)` : 'Since Onboarding → Present')
            : (dateFrom || dateTo ? `${dateFrom || 'Start'} → ${dateTo || 'Present'}` : 'All Time');

        // 3. Module 3: Impediment & Inactivity Categorization
        const categorizedBlockers = {
            external: [],
            internal: [],
            personal: []
        };

        blockerLogs.forEach(b => {
            const reason = (b.no_work_reason || '').toLowerCase();
            if (
                reason.includes('api') ||
                reason.includes('credential') ||
                reason.includes('oauth') ||
                reason.includes('token') ||
                reason.includes('client') ||
                reason.includes('third-party') ||
                reason.includes('third party') ||
                reason.includes('sandbox') ||
                reason.includes('vendor') ||
                reason.includes('external') ||
                reason.includes('gateway') ||
                reason.includes('webhook')
            ) {
                categorizedBlockers.external.push(b);
            } else if (
                reason.includes('waiting') ||
                reason.includes('backend') ||
                reason.includes('frontend') ||
                reason.includes('staging') ||
                reason.includes('review') ||
                reason.includes('pr') ||
                reason.includes('seed') ||
                reason.includes('design') ||
                reason.includes('internal') ||
                reason.includes('dependency') ||
                reason.includes('asset') ||
                reason.includes('deploy') ||
                reason.includes('env')
            ) {
                categorizedBlockers.internal.push(b);
            } else {
                categorizedBlockers.personal.push(b);
            }
        });

        // 4. Module 4: Grounded AI Executive Diagnostic (Gemini + Grounded Deterministic Fallback)
        const roleLabel = employee.role_title || 'Contributor';
        const recentTask = activeTasks[0] || tasks[0] || null;
        const blockerSummaryClause = blockerLogs.length > 0
            ? ` ${blockerLogs.length} blocker incident(s) were logged (latest: "${blockerLogs[0].no_work_reason || 'Impediment reported'}").`
            : ' Zero blockers or unexcused delays were recorded.';

        const fallbackAssessment = totalLogs > 0
            ? `${employee.full_name} is allocated as ${roleLabel} across ${projects.length} project(s) with ${activeTaskCount} active deliverable(s) (${tasks.length} total assigned). Daily log cadence stands at ${consistencyScore}% consistency across ${totalLogs} submission(s) (${greenLogs.length} productive work log(s), ${blockerLogs.length} blocker(s)).${recentTask ? ` Current primary deliverable focus includes "${recentTask.title}".` : ''}${blockerSummaryClause}`
            : `${employee.full_name} is allocated as ${roleLabel} across ${projects.length} project(s) with ${activeTaskCount} active deliverable(s) (${tasks.length} total assigned), and has not yet submitted daily logs in this workspace.${recentTask ? ` Assigned deliverable focus includes "${recentTask.title}".` : ''} Prompting initial daily standup logging is recommended for sprint visibility.`;

        const fallbackTrajectories = [
            `Domain Execution: Assigned as ${roleLabel} across ${projects.length} project(s)${recentTask ? `, with primary deliverable "${recentTask.title}" (${recentTask.status})` : ''}.`,
            `Operational Cadence: ${totalLogs > 0 ? `Recorded ${greenLogs.length} productive work log(s) and ${blockerLogs.length} blocker notice(s) (${consistencyScore}% consistency).` : 'No daily logs submitted yet in this workspace.'}`,
            `Project Manager Action Plan: ${blockerLogs.length > 0 ? `Unblock recent dependency ("${blockerLogs[0].no_work_reason || 'reported impediment'}") and monitor progress on active deliverables.` : activeTaskCount === 0 ? 'Contributor currently has 0 active tasks and is available for upcoming sprint assignments.' : 'Maintain regular daily log cadence and review progress on active tasks.'}`
        ];

        const fallbackStrengths = [
            `${roleLabel} Specialization`,
            greenLogs.length > 0 ? 'Consistent Work Logging' : 'Sprint Readiness',
            activeTaskCount > 0 ? 'Active Deliverable Ownership' : 'Bench Availability',
            blockerLogs.length > 0 ? 'Transparent Blocker Reporting' : 'Unblocked Execution'
        ];

        const fallbackMilestone = recentTask
            ? `${recentTask.title} (${recentTask.status || 'Active'})`
            : 'Ready for upcoming sprint deliverable allocation';

        const fallbackRecommendation = blockerLogs.length > 0
            ? `Follow up on the reported blocker ("${blockerLogs[0].no_work_reason || 'impediment'}") to restore full execution cadence.`
            : activeTaskCount === 0
            ? 'Assign upcoming sprint deliverables to utilize available contributor bandwidth.'
            : totalLogs === 0
            ? 'Encourage daily standup submissions to establish baseline consistency tracking.'
            : 'Maintain current task load and continue weekly milestone check-ins.';

        const dataPayload = {
            employee: {
                name: employee.full_name,
                role: roleLabel,
                employment_type: employee.employment_type,
                email: employee.email,
                status: employee.status,
                onboardingDate: onboardingDateISO
            },
            analysisScope: {
                projectScope: scopeLabel,
                timeframeWindow: timeframeLabel,
                logFilter,
                includeObservations
            },
            workload: {
                projectCount: projects.length,
                projectNames: projects.map(p => p.title),
                totalTasksAssigned: tasks.length,
                activeTaskCount,
                workloadStatus
            },
            tasks: tasks.map(t => ({
                title: t.title,
                project: t.project_title,
                status: t.status,
                loggedDays: t.total_logged_days,
                greenDays: t.green_days,
                blockerDays: t.blocker_days
            })),
            submissionMetrics: {
                totalLogsSubmitted: totalLogs,
                greenLogsCount: greenLogs.length,
                blockerLogsCount: blockerLogs.length,
                consistencyScorePct: consistencyScore
            },
            blockerBreakdown: includeBlockersSummary ? {
                externalVendorCount: categorizedBlockers.external.length,
                internalDeptCount: categorizedBlockers.internal.length,
                personalLeaveCount: categorizedBlockers.personal.length
            } : null,
            blockerRecords: includeBlockersSummary ? blockerLogs.map(b => ({
                date: b.log_date,
                taskTitle: b.task_title,
                project: b.project_title,
                reason: b.no_work_reason
            })) : [],
            recentWorkSubmissions: logFilter !== 'blockers_only' ? greenLogs.slice(0, 8).map(g => ({
                date: g.log_date,
                taskTitle: g.task_title,
                project: g.project_title,
                workSummary: g.work_text
            })) : []
        };

        const aiResult = await generateExecutiveProfileAI(dataPayload, {
            includeObservations,
            logFilter,
            scopeLabel,
            timeframeLabel,
            tracking: {
                organizationId: req.user?.organization_id ?? null,
                userId: req.user?.id ?? null,
                userType: req.user?.user_type || 'pm',
                feature: 'employee_360',
            }
        });

        const executiveAssessment = (typeof aiResult?.executive_assessment === 'string' && aiResult.executive_assessment.trim().length > 30)
            ? aiResult.executive_assessment.trim()
            : fallbackAssessment;
        const strengths = (Array.isArray(aiResult?.core_strengths) && aiResult.core_strengths.length > 0)
            ? aiResult.core_strengths.slice(0, 5).map(s => String(s).trim()).filter(Boolean)
            : fallbackStrengths;
        const keyMilestoneDelivery = (typeof aiResult?.key_milestone_delivery === 'string' && aiResult.key_milestone_delivery.trim())
            ? aiResult.key_milestone_delivery.trim()
            : fallbackMilestone;
        const technicalTrajectories = !includeObservations
            ? []
            : (Array.isArray(aiResult?.summary_bullet_points) && aiResult.summary_bullet_points.length > 0)
            ? aiResult.summary_bullet_points.slice(0, 4).map(s => String(s).trim()).filter(Boolean)
            : fallbackTrajectories;
        const pmRecommendation = !includeObservations
            ? null
            : (typeof aiResult?.pm_recommendations === 'string' && aiResult.pm_recommendations.trim())
            ? aiResult.pm_recommendations.trim()
            : fallbackRecommendation;

        const productivityScoreLabel = consistencyScore === null
            ? 'No Logs Yet'
            : consistencyScore >= 90
            ? 'Exceptional (A+)'
            : consistencyScore >= 75
            ? 'Strong (A)'
            : consistencyScore >= 50
            ? 'Moderate (B)'
            : 'Requires Attention (C)';

        const aiDiagnostic = {
            productivity_score: productivityScoreLabel,
            on_time_submission_rate: consistencyScore !== null ? `${consistencyScore}%` : 'No Logs',
            total_active_submissions: greenLogs.length,
            total_blocker_days: blockerLogs.length,
            executive_assessment: executiveAssessment,
            core_strengths: strengths,
            key_milestone_delivery: keyMilestoneDelivery,
            summary_bullet_points: technicalTrajectories,
            pm_recommendations: pmRecommendation,
            include_observations: includeObservations,
            ai_powered: Boolean(aiResult)
        };

        let dominantBlockerLabel = 'Unblocked execution';
        if (blockerLogs.length > 0) {
            const extLen = categorizedBlockers.external.length;
            const intLen = categorizedBlockers.internal.length;
            const perLen = categorizedBlockers.personal.length;
            if (extLen >= intLen && extLen >= perLen) {
                dominantBlockerLabel = 'External vendor / API / client dependencies';
            } else if (intLen >= extLen && intLen >= perLen) {
                dominantBlockerLabel = 'Internal team / environment dependencies';
            } else {
                dominantBlockerLabel = 'Personal / leave availability';
            }
        }

        res.json({
            employee,
            filters_applied: {
                project_scope: projectIdFilter || 'overall',
                scope_label: scopeLabel,
                disable_timeframe: disableTimeframe,
                date_from: dateFrom,
                date_to: dateTo,
                timeframe_label: timeframeLabel,
                log_filter: logFilter,
                include_observations: includeObservations,
                include_blockers_summary: includeBlockersSummary
            },
            module1_allocation: {
                projects,
                tasks,
                active_task_count: activeTaskCount,
                workload_status: workloadStatus,
                workload_capacity_pct: workloadCapacityPct,
                workload_class: workloadClass
            },
            module2_history: {
                logs: displayedLogs,
                total_logs_submitted: totalLogs,
                green_logs_count: greenLogs.length,
                blocker_logs_count: blockerLogs.length,
                consistency_score: consistencyScore
            },
            module3_inactivity: {
                blocker_logs: includeBlockersSummary ? blockerLogs : [],
                total_inactivity_days: blockerLogs.length,
                breakdown: {
                    external_count: categorizedBlockers.external.length,
                    internal_count: categorizedBlockers.internal.length,
                    personal_count: categorizedBlockers.personal.length,
                    categorized: categorizedBlockers
                },
                recurring_impediment_note: blockerLogs.length > 0 
                    ? `Employee recorded ${blockerLogs.length} blocker instance(s). Primary cause: ${dominantBlockerLabel}.`
                    : 'Zero recorded blockers or unexcused delays.'
            },
            module4_ai_profile: aiDiagnostic
        });
    } catch (err) {
        console.error('Employee analytics error:', err);
        res.status(500).json({ error: err.message });
    }
};

// Update contributor profile in PM's Workforce Directory (PM only)
export const updateEmployee = (req, res) => {
    try {
        const employeeId = parseInt(req.params.id, 10);
        const managerId = req.user.id;
        const { full_name, role_title, email, gmail_id, status } = req.body;

        const existing = db.prepare(`
            SELECT u.id, u.email, u.gmail_id, u.full_name, u.dob, u.hometown, u.role_title, u.employment_type, u.salary, u.user_type, u.status, u.avatar_url, u.manager_id, u.created_at
            FROM users u
            WHERE u.id = ?
              AND u.user_type = 'employee'
              AND (
                  u.manager_id = ?
                  OR EXISTS (SELECT 1 FROM pm_workforce pw WHERE pw.user_id = u.id AND pw.manager_id = ?)
              )
        `).get(employeeId, managerId, managerId);

        if (!existing) {
            return res.status(404).json({ error: 'Contributor not found in your Workforce Directory' });
        }

        const cleanName = full_name !== undefined ? String(full_name).trim() : existing.full_name;
        const cleanRoleTitle = role_title !== undefined ? String(role_title).trim() : existing.role_title;
        const cleanEmail = email !== undefined ? String(email).trim().toLowerCase() : existing.email;
        const cleanGmail = gmail_id !== undefined ? String(gmail_id || '').trim() : (existing.gmail_id || '');
        const normStatus = status !== undefined
            ? (String(status).trim().toLowerCase() === 'inactive' ? 'inactive' : 'active')
            : existing.status;

        if (!cleanName || !cleanRoleTitle || !cleanEmail) {
            return res.status(400).json({ error: 'Name, Role, and Work Email are required' });
        }

        const dupEmail = db.prepare('SELECT id FROM users WHERE LOWER(TRIM(email)) = ? AND id != ?').get(cleanEmail, employeeId);
        if (dupEmail) {
            return res.status(409).json({ error: 'Another user with this Work Email already exists' });
        }

        if (cleanGmail) {
            if (!GMAIL_ALPHANUM_REGEX.test(cleanGmail)) {
                return res.status(400).json({ error: 'Personal GmailId must be alphanumeric (e.g. maya.chen99@gmail.com)' });
            }
            const dupGmail = db.prepare('SELECT id FROM users WHERE LOWER(TRIM(COALESCE(gmail_id, \'\'))) = ? AND id != ?').get(cleanGmail.toLowerCase(), employeeId);
            if (dupGmail) {
                return res.status(409).json({ error: 'Another user already uses this Personal GmailId' });
            }
        }

        db.prepare(`
            UPDATE users
            SET full_name = ?, role_title = ?, email = ?, gmail_id = ?, status = ?
            WHERE id = ?
        `).run(cleanName, cleanRoleTitle, cleanEmail, cleanGmail || null, normStatus, employeeId);

        db.prepare(`
            UPDATE user_profiles
            SET full_name = ?, role_title = ?, updated_at = CURRENT_TIMESTAMP
            WHERE user_id = ?
        `).run(cleanName, cleanRoleTitle, employeeId);

        const updatedEmployee = db.prepare(`
            SELECT
                u.id, u.email, u.gmail_id, u.full_name, u.dob, u.hometown, u.role_title, u.employment_type, u.salary, u.user_type, u.status, u.avatar_url, u.created_at,
                (SELECT COUNT(*) FROM project_members pm JOIN projects p ON pm.project_id = p.id WHERE pm.user_id = u.id AND p.manager_id = ?) as project_count,
                (SELECT COUNT(*) FROM task_assignees ta JOIN tasks t ON ta.task_id = t.id WHERE ta.user_id = u.id AND t.manager_id = ? AND LOWER(TRIM(t.status)) NOT IN ('completed', 'done', 'archived', 'closed', 'remove')) as active_task_count,
                (SELECT COUNT(*) FROM daily_logs dl WHERE dl.user_id = u.id AND dl.manager_id = ? AND dl.has_worked = 1) as green_logs_count,
                (SELECT COUNT(*) FROM daily_logs dl WHERE dl.user_id = u.id AND dl.manager_id = ? AND dl.has_worked = 0) as blocker_count
            FROM users u
            WHERE u.id = ?
        `).get(managerId, managerId, managerId, managerId, employeeId);

        const totalLogs = (updatedEmployee.green_logs_count || 0) + (updatedEmployee.blocker_count || 0);
        const consistencyScore = totalLogs > 0 ? Math.round((updatedEmployee.green_logs_count / totalLogs) * 100) : 100;
        const enriched = { ...updatedEmployee, consistency_score: consistencyScore };

        const changes = [];
        if (updatedEmployee.full_name !== existing.full_name) {
            changes.push({ field: 'Name', oldValue: existing.full_name, newValue: updatedEmployee.full_name });
        }
        if ((updatedEmployee.role_title || '') !== (existing.role_title || '')) {
            changes.push({ field: 'Designation', oldValue: existing.role_title || 'Not set', newValue: updatedEmployee.role_title || 'Not set' });
        }
        if (updatedEmployee.email !== existing.email) {
            changes.push({ field: 'Email', oldValue: existing.email, newValue: updatedEmployee.email });
        }
        if ((updatedEmployee.gmail_id || '') !== (existing.gmail_id || '')) {
            changes.push({ field: 'Personal GmailId', oldValue: existing.gmail_id || 'Not set', newValue: updatedEmployee.gmail_id || 'Not set' });
        }
        if (updatedEmployee.status !== existing.status) {
            changes.push({ field: 'Status', oldValue: existing.status, newValue: updatedEmployee.status });
        }

        if (changes.length > 0) {
            recordAuditLog({
                actor: req.user,
                actionType: 'CONTRIBUTOR_UPDATED',
                actionLabel: 'Updated',
                actionCategory: 'updated',
                targetType: 'Contributor',
                targetId: updatedEmployee.id,
                targetName: updatedEmployee.full_name,
                summary: buildAuditEventSummary({
                    actionType: 'CONTRIBUTOR_UPDATED',
                    actor: req.user,
                    fallbackActorName: 'PM',
                    memberName: updatedEmployee.full_name,
                    changes,
                }),
                details: {
                    contributor_id: updatedEmployee.id,
                    changes,
                },
                managerId,
            });
        }

        res.json({ message: 'Contributor updated successfully', employee: enriched });
    } catch (err) {
        console.error('Update employee error:', err);
        res.status(500).json({ error: err.message });
    }
};

// Remove contributor strictly from requesting PM's Workforce Directory (organization record stays intact for Superuser & future projects)
export const deleteEmployee = (req, res) => {
    try {
        const employeeId = parseInt(req.params.id, 10);
        const managerId = req.user.id;

        const employee = db.prepare(`
            SELECT u.id, u.full_name, u.user_type, u.manager_id
            FROM users u
            WHERE u.id = ?
              AND (
                  u.manager_id = ?
                  OR EXISTS (SELECT 1 FROM pm_workforce pw WHERE pw.user_id = u.id AND pw.manager_id = ?)
              )
        `).get(employeeId, managerId, managerId);

        if (!employee) {
            return res.status(404).json({ error: 'Employee not found' });
        }

        if (employee.user_type !== 'employee') {
            return res.status(403).json({ error: 'Cannot remove a non-employee user' });
        }

        const removeEmployeeFromPMWorkspace = db.transaction(() => {
            db.prepare('DELETE FROM pm_workforce WHERE manager_id = ? AND user_id = ?').run(managerId, employeeId);

            // Clean up only this PM's scoped assignments, logs, and project memberships
            db.prepare(`
                DELETE FROM daily_logs
                WHERE user_id = ?
                  AND (manager_id = ? OR task_id IN (SELECT id FROM tasks WHERE manager_id = ?))
            `).run(employeeId, managerId, managerId);
            db.prepare('DELETE FROM task_assignees WHERE user_id = ? AND task_id IN (SELECT id FROM tasks WHERE manager_id = ?)').run(employeeId, managerId);
            db.prepare('DELETE FROM project_members WHERE user_id = ? AND project_id IN (SELECT id FROM projects WHERE manager_id = ?)').run(employeeId, managerId);

            // Reassign primary manager_id to another linked PM or clear to NULL — never delete from users
            if (employee.manager_id === managerId) {
                const remainingPM = db.prepare('SELECT manager_id FROM pm_workforce WHERE user_id = ? LIMIT 1').get(employeeId);
                db.prepare('UPDATE users SET manager_id = ? WHERE id = ?').run(
                    remainingPM ? remainingPM.manager_id : null,
                    employeeId
                );
            }
        });

        removeEmployeeFromPMWorkspace();

        recordAuditLog({
            actor: req.user,
            actionType: 'CONTRIBUTOR_REMOVED',
            actionLabel: 'Removed',
            actionCategory: 'deleted',
            targetType: 'Contributor',
            targetId: employee.id,
            targetName: employee.full_name,
            summary: buildAuditEventSummary({
                actionType: 'CONTRIBUTOR_REMOVED',
                actor: req.user,
                fallbackActorName: 'PM',
                memberName: employee.full_name,
            }),
            details: {
                contributor_id: employee.id,
                contributor_name: employee.full_name,
            },
            managerId,
        });

        res.json({ message: `Employee "${employee.full_name}" has been removed successfully.` });
    } catch (err) {
        console.error('Delete employee error:', err);
        res.status(500).json({ error: err.message });
    }
};

// Send a warning to an employee (PM only)
export const sendWarning = (req, res) => {
    try {
        const { message, project_id } = req.body;
        const employeeId = parseInt(req.params.id, 10);

        if (!message || !project_id) {
            return res.status(400).json({ error: 'Message and project_id are required' });
        }

        const stmt = db.prepare(`
            INSERT INTO employee_warnings (user_id, project_id, message)
            VALUES (?, ?, ?)
        `);
        stmt.run(employeeId, project_id, message);

        const targetEmp = db.prepare('SELECT full_name FROM users WHERE id = ?').get(employeeId);
        const targetProj = db.prepare('SELECT title, manager_id FROM projects WHERE id = ?').get(project_id);
        recordAuditLog({
            actor: req.user,
            actionType: 'WARNING_SENT',
            actionLabel: 'Warned',
            actionCategory: 'created',
            targetType: 'Contributor',
            targetId: employeeId,
            targetName: targetEmp?.full_name || `Contributor #${employeeId}`,
            summary: buildAuditEventSummary({
                actionType: 'WARNING_SENT',
                actor: req.user,
                fallbackActorName: 'PM',
                memberName: targetEmp?.full_name || `Contributor #${employeeId}`,
                projectTitle: targetProj?.title || `Project #${project_id}`,
            }),
            details: {
                contributor_id: employeeId,
                project_id,
                project_title: targetProj?.title || null,
                message,
            },
            managerId: targetProj?.manager_id || req.user.id,
        });

        res.status(201).json({ message: 'Warning sent successfully' });
    } catch (err) {
        console.error('Send warning error:', err);
        res.status(500).json({ error: err.message });
    }
};

// Get warnings for the authenticated employee
export const getMyWarnings = (req, res) => {
    try {
        const userId = req.user.id;

        const warnings = db.prepare(`
            SELECT w.id, w.message, w.created_at, p.title as project_title
            FROM employee_warnings w
            JOIN projects p ON w.project_id = p.id
            WHERE w.user_id = ? AND w.created_at >= datetime('now', '-14 days')
            ORDER BY w.created_at DESC
        `).all(userId);

        res.json({ warnings });
    } catch (err) {
        console.error('Get warnings error:', err);
        res.status(500).json({ error: err.message });
    }
};
