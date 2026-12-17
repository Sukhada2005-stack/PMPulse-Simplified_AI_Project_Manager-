import db from '../db/database.js';
import * as xlsx from 'xlsx';
import { recordAuditLog, buildAuditEventSummary } from '../utils/auditLogger.js';

const normalizeTaskTitle = (str) => {
    if (!str) return '';
    return String(str)
        .trim()
        .replace(/[\u2010-\u2015]/g, '-')
        .replace(/[\u2018\u2019]/g, "'")
        .replace(/[\u201C\u201D]/g, '"')
        .replace(/\s+/g, ' ')
        .toLowerCase();
};

const VALID_SPRINT_SCOPES = new Set(['active', 'backlog', 'overall']);
const sanitizeSprintScope = (val, fallback = 'overall') => {
    const normalized = String(val || '').trim().toLowerCase();
    return VALID_SPRINT_SCOPES.has(normalized) ? normalized : fallback;
};

export const parseSprintConfig = (raw) => {
    if (!raw) return null;
    if (typeof raw === 'object') return raw;
    try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
        return null;
    }
};

// Create project (PM only)
export const createProject = (req, res) => {
    try {
        const { title, description, start_date, end_date, member_ids, priority, category } = req.body;
        if (!title) {
            return res.status(400).json({ error: 'Project title is required' });
        }

        const validPriorities = ['Critical', 'High', 'Medium', 'Low'];
        const projectPriority = validPriorities.includes(priority) ? priority : 'Medium';
        const projectCategory = category ? String(category).trim() : 'General';

        const insertProject = db.prepare(`
            INSERT INTO projects (title, description, start_date, end_date, manager_id, organization_id, status, priority, category)
            VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)
        `);

        const result = insertProject.run(title, description || '', start_date || null, end_date || null, req.user.id, req.user?.organization_id ?? null, projectPriority, projectCategory);
        const projectId = result.lastInsertRowid;

        if (Array.isArray(member_ids) && member_ids.length > 0) {
            const insertMember = db.prepare(`
                INSERT OR IGNORE INTO project_members (project_id, user_id) VALUES (?, ?)
            `);
            member_ids.forEach(uid => {
                insertMember.run(projectId, uid);
            });
        }

        const project = db.prepare('SELECT * FROM projects WHERE id = ? AND manager_id = ?').get(projectId, req.user.id);
        recordAuditLog({
            actor: req.user,
            actionType: 'PROJECT_CREATED',
            actionLabel: 'Created',
            actionCategory: 'created',
            targetType: 'Project',
            targetId: project.id,
            targetName: project.title,
            summary: buildAuditEventSummary({
                actionType: 'PROJECT_CREATED',
                actor: req.user,
                fallbackActorName: 'PM',
                projectTitle: project.title,
            }),
            details: {
                project_id: project.id,
                category: project.category,
                priority: project.priority,
                status: project.status,
                member_count: Array.isArray(member_ids) ? member_ids.length : 0,
            },
            managerId: req.user.id,
        });
        res.status(201).json({ message: 'Project created successfully', project });
    } catch (err) {
        console.error('Create project error:', err);
        res.status(500).json({ error: err.message });
    }
};

// List projects accessible to current user
export const getProjects = (req, res) => {
    try {
        let projects;
        if (req.user.user_type === 'pm') {
            projects = db.prepare(`
                SELECT 
                    p.*,
                    m.full_name as manager_name,
                    (SELECT COUNT(*) FROM project_members pm WHERE pm.project_id = p.id) as member_count,
                    (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id) as task_count,
                    (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.status = 'in_progress') as active_task_count
                FROM projects p
                LEFT JOIN users m ON p.manager_id = m.id
                WHERE p.manager_id = ?
                ORDER BY p.created_at DESC
            `).all(req.user.id);
        } else {
            projects = db.prepare(`
                SELECT 
                    p.*,
                    m.full_name as manager_name,
                    (SELECT COUNT(*) FROM project_members pm2 WHERE pm2.project_id = p.id) as member_count,
                    (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id) as task_count,
                    (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.status = 'in_progress') as active_task_count
                FROM projects p
                LEFT JOIN users m ON p.manager_id = m.id
                JOIN project_members pm ON p.id = pm.project_id
                WHERE pm.user_id = ?
                ORDER BY p.created_at DESC
            `).all(req.user.id);
        }

        // Fetch assigned members avatars for each project
        const enhancedProjects = projects.map(p => {
            const members = db.prepare(`
                SELECT u.id, u.full_name, u.role_title, u.avatar_url, u.email
                FROM project_members pm
                JOIN users u ON pm.user_id = u.id
                WHERE pm.project_id = ?
            `).all(p.id);
            return {
                ...p,
                sprintConfig: parseSprintConfig(p.sprint_config),
                members
            };
        });

        res.json({ projects: enhancedProjects });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

// Get single project with tasks and members
export const getProjectById = (req, res) => {
    try {
        const projectId = req.params.id;
        const project = db.prepare(`
            SELECT p.*, m.full_name as manager_name
            FROM projects p
            LEFT JOIN users m ON p.manager_id = m.id
            WHERE p.id = ?
        `).get(projectId);
        if (!project) {
            return res.status(404).json({ error: 'Project not found' });
        }

        const members = db.prepare(`
            SELECT u.id, u.full_name, u.role_title, u.avatar_url, u.email
            FROM project_members pm
            JOIN users u ON pm.user_id = u.id
            WHERE pm.project_id = ?
        `).all(projectId);

        const tasks = db.prepare(`
            SELECT t.*,
                (SELECT COUNT(*) FROM daily_logs dl WHERE dl.task_id = t.id AND dl.has_worked = 1) as green_logs_count,
                (SELECT COUNT(*) FROM daily_logs dl WHERE dl.task_id = t.id AND dl.has_worked = 0) as blocker_logs_count
            FROM tasks t
            WHERE t.project_id = ?
            ORDER BY t.start_date ASC
        `).all(projectId);

        const tasksWithAssignees = tasks.map(task => {
            const assignees = db.prepare(`
                SELECT u.id, u.full_name, u.role_title, u.avatar_url, u.email
                FROM task_assignees ta
                JOIN users u ON ta.user_id = u.id
                WHERE ta.task_id = ?
            `).all(task.id);
            return {
                ...task,
                assignees
            };
        });

        res.json({
            project: {
                ...project,
                sprintConfig: parseSprintConfig(project.sprint_config),
                members,
                tasks: tasksWithAssignees
            }
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

// Create task in a project (PM only)
export const createTask = (req, res) => {
    try {
        const projectId = req.params.id;
        const { title, description, start_date, end_date, assignee_ids } = req.body;

        if (!title || !start_date || !end_date) {
            return res.status(400).json({ error: 'Task title, start date, and end date are required' });
        }

        const project = db.prepare('SELECT id FROM projects WHERE id = ? AND manager_id = ?').get(projectId, req.user.id);
        if (!project) {
            return res.status(404).json({ error: 'Target project does not exist' });
        }

        const insertTask = db.prepare(`
            INSERT INTO tasks (project_id, manager_id, title, description, start_date, end_date, status)
            VALUES (?, ?, ?, ?, ?, 'in_progress')
        `);

        const result = insertTask.run(projectId, req.user.id, title, description || '', start_date, end_date);
        const taskId = result.lastInsertRowid;

        if (Array.isArray(assignee_ids) && assignee_ids.length > 0) {
            const insertAssignee = db.prepare(`
                INSERT OR IGNORE INTO task_assignees (task_id, user_id) VALUES (?, ?)
            `);
            const insertMember = db.prepare(`
                INSERT OR IGNORE INTO project_members (project_id, user_id) VALUES (?, ?)
            `);
            assignee_ids.forEach(uid => {
                insertAssignee.run(taskId, uid);
                insertMember.run(projectId, uid); // ensure member is part of project team
            });
        }

        const createdTask = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
        const parentProj = db.prepare('SELECT title, manager_id FROM projects WHERE id = ?').get(projectId);
        recordAuditLog({
            actor: req.user,
            actionType: 'TASK_CREATED',
            actionLabel: 'Created',
            actionCategory: 'created',
            targetType: 'Task',
            targetId: createdTask.id,
            targetName: `${createdTask.title} • ${parentProj?.title || `Project #${projectId}`}`,
            summary: buildAuditEventSummary({
                actionType: 'TASK_CREATED',
                actor: req.user,
                fallbackActorName: 'PM',
                taskTitle: createdTask.title,
                projectTitle: parentProj?.title || `Project #${projectId}`,
            }),
            details: {
                task_id: createdTask.id,
                project_id: Number(projectId),
                project_title: parentProj?.title || null,
            },
            managerId: parentProj?.manager_id || req.user.id,
        });
        res.status(201).json({ message: 'Task provisioned successfully', task: createdTask });
    } catch (err) {
        console.error('Create task error:', err);
        res.status(500).json({ error: err.message });
    }
};

// Get tasks assigned to current user (with active countdown tags)
export const getMyTasks = (req, res) => {
    try {
        const userId = req.user.id;
        const todayStr = new Date().toISOString().split('T')[0];

        const query = `
            SELECT DISTINCT
                t.*,
                p.title as project_title,
                p.status as project_status,
                (SELECT COUNT(*) FROM daily_logs dl WHERE dl.task_id = t.id AND dl.user_id = ?) as total_logged_by_me,
                (SELECT dl.has_worked FROM daily_logs dl WHERE dl.task_id = t.id AND dl.user_id = ? AND dl.log_date = ?) as today_submission_status,
                (SELECT dl.work_text FROM daily_logs dl WHERE dl.task_id = t.id AND dl.user_id = ? AND dl.log_date = ?) as today_work_text,
                (SELECT dl.no_work_reason FROM daily_logs dl WHERE dl.task_id = t.id AND dl.user_id = ? AND dl.log_date = ?) as today_no_work_reason
            FROM task_assignees ta
            JOIN tasks t ON ta.task_id = t.id
            JOIN projects p ON t.project_id = p.id
            WHERE ta.user_id = ?
            ORDER BY t.end_date ASC
        `;
        const params = [userId, userId, todayStr, userId, todayStr, userId, todayStr, userId];

        const tasks = db.prepare(query).all(...params);

        // Compute active window & countdown tags
        const enhancedTasks = tasks.map(task => {
            const today = new Date();
            const start = new Date(task.start_date);
            const end = new Date(task.end_date);
            
            const diffTime = end.getTime() - today.getTime();
            const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

            let countdownTag = '';
            let isWithinActiveWindow = true; // allow friendly logging in demo

            if (diffDays < 0) {
                countdownTag = `Ended ${Math.abs(diffDays)}d ago`;
            } else if (diffDays === 0) {
                countdownTag = 'Due Today';
            } else {
                countdownTag = `Due in ${diffDays} day${diffDays === 1 ? '' : 's'}`;
            }

            return {
                ...task,
                countdown_tag: countdownTag,
                days_remaining: diffDays,
                has_submitted_today: task.today_submission_status !== null && task.today_submission_status !== undefined,
                is_within_active_window: isWithinActiveWindow
            };
        });

        res.json({ tasks: enhancedTasks, today: todayStr });
    } catch (err) {
        console.error('getMyTasks error:', err);
        res.status(500).json({ error: err.message });
    }
};

// Add a member to a project (PM only)
export const addProjectMember = (req, res) => {
    try {
        const projectId = parseInt(req.params.id, 10);
        const { user_id } = req.body;

        if (!user_id) {
            return res.status(400).json({ error: 'user_id is required' });
        }

        const project = db.prepare('SELECT id, title FROM projects WHERE id = ? AND manager_id = ?').get(projectId, req.user.id);
        if (!project) {
            return res.status(404).json({ error: 'Project not found' });
        }

        const employee = db.prepare(`SELECT id, full_name, email, role_title FROM users WHERE id = ? AND user_type = 'employee'`).get(user_id);
        if (!employee) {
            return res.status(404).json({ error: 'Employee not found' });
        }

        // Check if already a member
        const existing = db.prepare('SELECT id FROM project_members WHERE project_id = ? AND user_id = ?').get(projectId, user_id);
        if (existing) {
            return res.status(409).json({ error: `${employee.full_name} is already a member of this project` });
        }

        db.prepare('INSERT INTO project_members (project_id, user_id) VALUES (?, ?)').run(projectId, user_id);

        recordAuditLog({
            actor: req.user,
            actionType: 'MEMBER_ADDED',
            actionLabel: 'Added',
            actionCategory: 'created',
            targetType: 'Project',
            targetId: project.id,
            targetName: `${employee.full_name} • ${project.title}`,
            summary: buildAuditEventSummary({
                actionType: 'MEMBER_ADDED',
                actor: req.user,
                fallbackActorName: 'PM',
                memberName: employee.full_name,
                projectTitle: project.title,
            }),
            details: {
                project_id: project.id,
                project_title: project.title,
                member_id: employee.id,
                member_name: employee.full_name,
                member_email: employee.email,
                member_role: employee.role_title,
            },
            managerId: req.user.id,
        });

        res.status(201).json({ message: `${employee.full_name} has been added to "${project.title}" successfully.` });
    } catch (err) {
        console.error('addProjectMember error:', err);
        res.status(500).json({ error: err.message });
    }
};

// Update project details (PM only)
export const updateProject = (req, res) => {
    try {
        const projectId = parseInt(req.params.id, 10);
        const { title, description, start_date, end_date, status, priority, category, member_ids } = req.body;

        const project = db.prepare('SELECT * FROM projects WHERE id = ? AND manager_id = ?').get(projectId, req.user.id);
        if (!project) {
            return res.status(404).json({ error: 'Project not found' });
        }

        const updates = [];
        const params = [];
        if (title !== undefined) {
            if (!String(title).trim()) {
                return res.status(400).json({ error: 'Project title cannot be empty' });
            }
            updates.push('title = ?');
            params.push(String(title).trim());
        }
        if (description !== undefined) {
            updates.push('description = ?');
            params.push(description || '');
        }
        if (start_date !== undefined) {
            updates.push('start_date = ?');
            params.push(start_date || null);
        }
        if (end_date !== undefined) {
            updates.push('end_date = ?');
            params.push(end_date || null);
        }
        if (status !== undefined) {
            updates.push('status = ?');
            params.push(String(status).toLowerCase().trim());
        }
        if (priority !== undefined) {
            const validPriorities = ['Critical', 'High', 'Medium', 'Low'];
            const projectPriority = validPriorities.includes(priority) ? priority : 'Medium';
            updates.push('priority = ?');
            params.push(projectPriority);
        }
        if (category !== undefined) {
            updates.push('category = ?');
            params.push(String(category).trim());
        }

        if (updates.length > 0) {
            params.push(projectId);
            db.prepare(`UPDATE projects SET ${updates.join(', ')} WHERE id = ?`).run(...params);
        }

        if (Array.isArray(member_ids)) {
            const beforeMembers = db.prepare(`
                SELECT pm.user_id, u.full_name, u.email, u.role_title
                FROM project_members pm
                JOIN users u ON pm.user_id = u.id
                WHERE pm.project_id = ?
            `).all(projectId);
            const beforeIds = new Set(beforeMembers.map(m => Number(m.user_id)));
            const normalizedNextIds = Array.from(new Set(member_ids.map(uid => Number(uid)).filter(uid => Number.isFinite(uid))));
            const nextIdsSet = new Set(normalizedNextIds);

            db.prepare('DELETE FROM project_members WHERE project_id = ?').run(projectId);
            const insertMember = db.prepare('INSERT OR IGNORE INTO project_members (project_id, user_id) VALUES (?, ?)');
            normalizedNextIds.forEach(uid => {
                insertMember.run(projectId, uid);
            });

            const projectInfo = db.prepare('SELECT id, title FROM projects WHERE id = ?').get(projectId);
            const projectTitle = projectInfo?.title || `Project #${projectId}`;

            normalizedNextIds.forEach(uid => {
                if (!beforeIds.has(uid)) {
                    const addedUser = db.prepare('SELECT id, full_name, email, role_title FROM users WHERE id = ?').get(uid);
                    if (addedUser) {
                        recordAuditLog({
                            actor: req.user,
                            actionType: 'MEMBER_ADDED',
                            actionLabel: 'Added',
                            actionCategory: 'created',
                            targetType: 'Project',
                            targetId: projectId,
                            targetName: `${addedUser.full_name} • ${projectTitle}`,
                            summary: buildAuditEventSummary({
                                actionType: 'MEMBER_ADDED',
                                actor: req.user,
                                fallbackActorName: 'PM',
                                memberName: addedUser.full_name,
                                projectTitle,
                            }),
                            details: {
                                project_id: projectId,
                                project_title: projectTitle,
                                member_id: addedUser.id,
                                member_name: addedUser.full_name,
                                member_email: addedUser.email,
                                member_role: addedUser.role_title,
                            },
                            managerId: req.user.id,
                        });
                    }
                }
            });

            beforeMembers.forEach(removedUser => {
                if (!nextIdsSet.has(Number(removedUser.user_id))) {
                    recordAuditLog({
                        actor: req.user,
                        actionType: 'MEMBER_REMOVED',
                        actionLabel: 'Removed',
                        actionCategory: 'deleted',
                        targetType: 'Project',
                        targetId: projectId,
                        targetName: `${removedUser.full_name} • ${projectTitle}`,
                        summary: buildAuditEventSummary({
                            actionType: 'MEMBER_REMOVED',
                            actor: req.user,
                            fallbackActorName: 'PM',
                            memberName: removedUser.full_name,
                            projectTitle,
                        }),
                        details: {
                            project_id: projectId,
                            project_title: projectTitle,
                            member_id: removedUser.user_id,
                            member_name: removedUser.full_name,
                            member_email: removedUser.email,
                            member_role: removedUser.role_title,
                        },
                        managerId: req.user.id,
                    });
                }
            });
        }

        const updatedProject = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
        const projectChanges = [];
        if (updatedProject.title !== project.title) {
            projectChanges.push({ field: 'Title', oldValue: project.title, newValue: updatedProject.title });
        }
        if ((updatedProject.status || '') !== (project.status || '')) {
            projectChanges.push({ field: 'Status', oldValue: project.status, newValue: updatedProject.status });
        }
        if ((updatedProject.priority || '') !== (project.priority || '')) {
            projectChanges.push({ field: 'Priority', oldValue: project.priority, newValue: updatedProject.priority });
        }
        if ((updatedProject.category || '') !== (project.category || '')) {
            projectChanges.push({ field: 'Category', oldValue: project.category, newValue: updatedProject.category });
        }
        if ((updatedProject.start_date || '') !== (project.start_date || '')) {
            projectChanges.push({ field: 'Start Date', oldValue: project.start_date || 'Not set', newValue: updatedProject.start_date || 'Not set' });
        }
        if ((updatedProject.end_date || '') !== (project.end_date || '')) {
            projectChanges.push({ field: 'End Date', oldValue: project.end_date || 'Not set', newValue: updatedProject.end_date || 'Not set' });
        }
        if (projectChanges.length > 0) {
            recordAuditLog({
                actor: req.user,
                actionType: 'PROJECT_UPDATED',
                actionLabel: 'Updated',
                actionCategory: 'updated',
                targetType: 'Project',
                targetId: updatedProject.id,
                targetName: updatedProject.title,
                summary: buildAuditEventSummary({
                    actionType: 'PROJECT_UPDATED',
                    actor: req.user,
                    fallbackActorName: 'PM',
                    projectTitle: updatedProject.title,
                    changes: projectChanges,
                }),
                details: {
                    project_id: updatedProject.id,
                    changes: projectChanges,
                },
                managerId: req.user.id,
            });
        }
        res.json({ message: 'Project updated successfully', project: updatedProject });
    } catch (err) {
        console.error('updateProject error:', err);
        res.status(500).json({ error: err.message });
    }
};

// Delete a project (PM only)
export const deleteProject = (req, res) => {
    try {
        const projectId = parseInt(req.params.id, 10);

        const project = db.prepare('SELECT id, title, description, category, priority, status, start_date, end_date FROM projects WHERE id = ? AND manager_id = ?').get(projectId, req.user.id);
        if (!project) {
            return res.status(404).json({ error: 'Project not found' });
        }

        const taskCountRow = db.prepare('SELECT COUNT(*) as cnt FROM tasks WHERE project_id = ?').get(projectId);
        const memberCountRow = db.prepare('SELECT COUNT(*) as cnt FROM project_members WHERE project_id = ?').get(projectId);

        // Delete associated records first (due to lack of ON DELETE CASCADE in SQLite setup)
        db.prepare('DELETE FROM daily_logs WHERE task_id IN (SELECT id FROM tasks WHERE project_id = ?)').run(projectId);
        db.prepare('DELETE FROM task_assignees WHERE task_id IN (SELECT id FROM tasks WHERE project_id = ?)').run(projectId);
        db.prepare('DELETE FROM tasks WHERE project_id = ?').run(projectId);
        db.prepare('DELETE FROM project_members WHERE project_id = ?').run(projectId);
        db.prepare('DELETE FROM project_messages WHERE project_id = ?').run(projectId);

        // Finally delete the project
        db.prepare('DELETE FROM projects WHERE id = ?').run(projectId);

        recordAuditLog({
            actor: req.user,
            actionType: 'PROJECT_DELETED',
            actionLabel: 'Deleted',
            actionCategory: 'deleted',
            targetType: 'Project',
            targetId: project.id,
            targetName: project.title,
            summary: buildAuditEventSummary({
                actionType: 'PROJECT_DELETED',
                actor: req.user,
                fallbackActorName: 'PM',
                projectTitle: project.title,
            }),
            details: {
                project_id: project.id,
                title: project.title,
                category: project.category,
                priority: project.priority,
                status: project.status,
                start_date: project.start_date,
                end_date: project.end_date,
                tasks_removed: taskCountRow?.cnt || 0,
                members_unlinked: memberCountRow?.cnt || 0,
            },
            managerId: req.user.id,
        });

        res.json({ message: 'Project deleted successfully' });
    } catch (err) {
        console.error('deleteProject error:', err);
        res.status(500).json({ error: err.message });
    }
};

// Remove a member from a project (PM only)
export const removeProjectMember = (req, res) => {
    try {
        const projectId = parseInt(req.params.id, 10);
        const userId = parseInt(req.params.userId, 10);

        const project = db.prepare('SELECT id, title FROM projects WHERE id = ? AND manager_id = ?').get(projectId, req.user.id);
        if (!project) {
            return res.status(404).json({ error: 'Project not found' });
        }

        const existingMembership = db.prepare('SELECT id FROM project_members WHERE project_id = ? AND user_id = ?').get(projectId, userId);
        const memberUser = db.prepare('SELECT id, full_name, email, role_title FROM users WHERE id = ?').get(userId);

        // Use a transaction to clean up all related records for this user in this project
        const removeMemberTransaction = db.transaction(() => {
            // Unassign from all tasks in this project
            db.prepare('DELETE FROM task_assignees WHERE user_id = ? AND task_id IN (SELECT id FROM tasks WHERE project_id = ?)').run(userId, projectId);
            // Remove from project members
            db.prepare('DELETE FROM project_members WHERE project_id = ? AND user_id = ?').run(projectId, userId);
        });

        removeMemberTransaction();

        if (existingMembership) {
            const memberName = memberUser?.full_name || `Member #${userId}`;
            recordAuditLog({
                actor: req.user,
                actionType: 'MEMBER_REMOVED',
                actionLabel: 'Removed',
                actionCategory: 'deleted',
                targetType: 'Project',
                targetId: project.id,
                targetName: `${memberName} • ${project.title}`,
                summary: buildAuditEventSummary({
                    actionType: 'MEMBER_REMOVED',
                    actor: req.user,
                    fallbackActorName: 'PM',
                    memberName,
                    projectTitle: project.title,
                }),
                details: {
                    project_id: project.id,
                    project_title: project.title,
                    member_id: userId,
                    member_name: memberName,
                    member_email: memberUser?.email || null,
                    member_role: memberUser?.role_title || null,
                },
                managerId: req.user.id,
            });
        }

        res.json({ message: 'Member removed from project successfully' });
    } catch (err) {
        console.error('removeProjectMember error:', err);
        res.status(500).json({ error: err.message });
    }
};

// Get all tasks for a specific project
export const getProjectTasks = (req, res) => {
    try {
        const projectId = parseInt(req.params.id, 10);
        
        // Verify project exists
        const project = db.prepare('SELECT id, sprint_config FROM projects WHERE id = ?').get(projectId);
        if (!project) {
            return res.status(404).json({ error: 'Project not found' });
        }
        
        const tasks = db.prepare(`
            SELECT t.*, u.full_name as assignee
            FROM tasks t
            LEFT JOIN task_assignees ta ON t.id = ta.task_id
            LEFT JOIN users u ON ta.user_id = u.id
            WHERE t.project_id = ?
        `).all(projectId);

        // Alias keys to match what frontend map expects
        const mappedTasks = tasks.map(t => ({
            ...t,
            'title': t.title,
            'task': t.title,
            'taskName': t.title,
            'Issue / Task / Enhancement': t.title,
            'Added ': t.description,
            'Status': t.status || 'To Do',
            'status': t.status || 'To Do',
            'Responsible': t.assignee || 'Unassigned',
            'assignee': t.assignee || 'Unassigned',
            'Completed': (t.due_date && t.due_date !== '—') ? t.due_date : '—',
            'dueDate': (t.due_date && t.due_date !== '—') ? t.due_date : '',
            'due_date': (t.due_date && t.due_date !== '—') ? t.due_date : '',
            'Priority': t.priority || 'Medium',
            'priority': t.priority || 'Medium',
            'Type': t.type || 'Task',
            'type': t.type || 'Task',
            'key': t.task_key || `VVM-${t.id}`,
            'task_key': t.task_key || `VVM-${t.id}`,
            'sprint_scope': t.sprint_scope || 'overall'
        }));

        res.json({ tasks: mappedTasks, sprintConfig: parseSprintConfig(project.sprint_config) });
    } catch (err) {
        console.error('getProjectTasks error:', err);
        res.status(500).json({ error: err.message });
    }
};

// Get all tasks across all projects accessible to current user (PM's projects or Contributor's assigned projects)
export const getAllProjectsTasks = (req, res) => {
    try {
        const userId = req.user.id;
        const isContributor = req.user.user_type !== 'pm' && req.user.user_type !== 'superuser';
        const tasks = isContributor
            ? db.prepare(`
                SELECT t.*, u.full_name as assignee, p.title as project_title, p.status as project_status
                FROM tasks t
                JOIN projects p ON t.project_id = p.id
                JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = ?
                LEFT JOIN task_assignees ta ON t.id = ta.task_id
                LEFT JOIN users u ON ta.user_id = u.id
                WHERE (p.status IS NULL OR p.status != 'archived')
                ORDER BY t.created_at DESC
            `).all(userId)
            : db.prepare(`
                SELECT t.*, u.full_name as assignee, p.title as project_title, p.status as project_status
                FROM tasks t
                JOIN projects p ON t.project_id = p.id
                LEFT JOIN task_assignees ta ON t.id = ta.task_id
                LEFT JOIN users u ON ta.user_id = u.id
                WHERE p.manager_id = ? AND (p.status IS NULL OR p.status != 'archived')
                ORDER BY t.created_at DESC
            `).all(userId);

        // Deduplicate tasks that have multiple assignees
        const taskMap = new Map();
        for (const t of tasks) {
            if (!taskMap.has(t.id)) {
                taskMap.set(t.id, {
                    ...t,
                    assignees: t.assignee ? [t.assignee] : [],
                    'Issue / Task / Enhancement': t.title,
                    'Added ': t.description
                });
            } else {
                const existing = taskMap.get(t.id);
                if (t.assignee && !existing.assignees.includes(t.assignee)) {
                    existing.assignees.push(t.assignee);
                }
            }
        }

        const mappedTasks = Array.from(taskMap.values()).map(t => ({
            ...t,
            assignee: t.assignees.join(', ') || t.assignee || 'Unassigned'
        }));

        res.json({ tasks: mappedTasks });
    } catch (err) {
        console.error('getAllProjectsTasks error:', err);
        res.status(500).json({ error: err.message });
    }
};

// Create a workspace task
export const createWorkspaceTask = (req, res) => {
    try {
        const projectId = parseInt(req.params.id, 10);
        const { title, description, status, priority, type, assignee, dueDate, due_date, key, task_key } = req.body;

        const taskTitle = title || req.body['Issue / Task / Enhancement'] || req.body.task || 'Untitled Task';
        const taskAdded = req.body['Added '] || description || new Date().toLocaleDateString('en-GB');
        const taskStatus = status || req.body['Status'] || 'in_progress';
        const taskPriority = priority || req.body['Priority'] || 'Medium';
        const taskType = type || req.body['Type'] || 'Task';
        const rawDue = dueDate || due_date || req.body['Completed'] || null;
        const taskDueDate = (rawDue && rawDue !== '—') ? rawDue : null;
        const startDate = new Date().toISOString().split('T')[0];
        const endDate = taskDueDate || new Date(Date.now() + 86400000 * 7).toISOString().split('T')[0];
        const taskKey = key || task_key || null;
        const sprintScope = sanitizeSprintScope(req.body.sprint_scope ?? req.body.sprintScope, 'overall');

        // Verify project exists
        const project = db.prepare('SELECT id, title, manager_id FROM projects WHERE id = ?').get(projectId);
        if (!project) {
            return res.status(404).json({ error: 'Project not found' });
        }

        const managerId = project.manager_id || req.user.id;

        const insertTask = db.prepare(`
            INSERT INTO tasks (project_id, manager_id, title, description, start_date, end_date, status, priority, type, due_date, task_key, sprint_scope)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);

        const result = insertTask.run(projectId, managerId, taskTitle, taskAdded, startDate, endDate, taskStatus, taskPriority, taskType, taskDueDate, taskKey, sprintScope);
        const taskId = result.lastInsertRowid;

        // Automatically associate task with assignee if provided
        let targetUser = null;
        const directUserId = req.body.assignee_id || req.body.user_id;
        if (directUserId && !isNaN(Number(directUserId))) {
            targetUser = db.prepare('SELECT id FROM users WHERE id = ?').get(Number(directUserId));
        }

        const assigneeName = assignee || req.body['Responsible'];
        if (!targetUser && assigneeName && assigneeName !== 'Unassigned' && assigneeName !== 'unassigned') {
            const cleanName = String(assigneeName).replace(/\s*\(pm\)$/i, '').trim();
            targetUser = db.prepare(`
                SELECT u.id FROM users u
                LEFT JOIN project_members pm ON pm.user_id = u.id AND pm.project_id = ?
                WHERE (TRIM(u.full_name) = ? COLLATE NOCASE OR u.email = ? COLLATE NOCASE OR CAST(u.id AS TEXT) = ?)
                ORDER BY CASE WHEN pm.project_id IS NOT NULL THEN 0 ELSE 1 END, u.id ASC
            `).get(projectId, cleanName, cleanName, cleanName);
        }

        if (targetUser) {
            db.prepare(`
                INSERT OR IGNORE INTO task_assignees (task_id, user_id) VALUES (?, ?)
            `).run(taskId, targetUser.id);
            
            db.prepare(`
                INSERT OR IGNORE INTO project_members (project_id, user_id) VALUES (?, ?)
            `).run(projectId, targetUser.id);
        }

        const createdTask = db.prepare(`
            SELECT t.*, u.full_name as assignee
            FROM tasks t
            LEFT JOIN task_assignees ta ON t.id = ta.task_id
            LEFT JOIN users u ON ta.user_id = u.id
            WHERE t.id = ?
        `).get(taskId);

        const mappedTask = {
            ...createdTask,
            'Issue / Task / Enhancement': createdTask.title,
            'Added ': createdTask.description,
            'Status': createdTask.status || 'To Do',
            'status': createdTask.status || 'To Do',
            'Responsible': createdTask.assignee || 'Unassigned',
            'assignee': createdTask.assignee || 'Unassigned',
            'Completed': createdTask.due_date || createdTask.end_date || '—',
            'dueDate': createdTask.due_date || createdTask.end_date || '',
            'due_date': createdTask.due_date || createdTask.end_date || '',
            'Priority': createdTask.priority || 'Medium',
            'priority': createdTask.priority || 'Medium',
            'Type': createdTask.type || 'Task',
            'type': createdTask.type || 'Task',
            'key': createdTask.task_key || `VVM-${createdTask.id}`,
            'task_key': createdTask.task_key || `VVM-${createdTask.id}`
        };

        recordAuditLog({
            actor: req.user,
            actionType: 'TASK_CREATED',
            actionLabel: 'Created',
            actionCategory: 'created',
            targetType: 'Task',
            targetId: createdTask.id,
            targetName: `${createdTask.title} • ${project.title}`,
            summary: buildAuditEventSummary({
                actionType: 'TASK_CREATED',
                actor: req.user,
                fallbackActorName: 'User',
                taskTitle: createdTask.title,
                projectTitle: project.title,
            }),
            details: {
                task_id: createdTask.id,
                project_id: projectId,
                project_title: project.title,
                status: createdTask.status,
                priority: createdTask.priority,
                assignee: createdTask.assignee || 'Unassigned',
            },
            managerId: project.manager_id || req.user.id,
        });

        res.status(201).json({ message: 'Task created successfully', task: mappedTask });
    } catch (err) {
        console.error('createWorkspaceTask error:', err);
        res.status(500).json({ error: err.message });
    }
};

// Update a workspace task (assignee, status, dates, priority, type, etc.)
export const updateWorkspaceTask = (req, res) => {
    try {
        const projectId = parseInt(req.params.id, 10);
        const taskIdParam = req.params.taskId;
        const { assignee, status, dueDate, due_date, title, description, priority, type, key, task_key } = req.body;

        // Find task by ID or by title (whitespace-tolerant) or by key
        let task = null;
        if (taskIdParam && !isNaN(Number(taskIdParam))) {
            task = db.prepare('SELECT * FROM tasks WHERE id = ? AND project_id = ?').get(taskIdParam, projectId);
        }
        if (!task && (key || task_key)) {
            task = db.prepare('SELECT * FROM tasks WHERE project_id = ? AND task_key = ?').get(projectId, key || task_key);
        }
        if (!task) {
            const rawTitle = (title || req.body['Issue / Task / Enhancement'] || req.body.task || '').trim();
            if (rawTitle) {
                task = db.prepare('SELECT * FROM tasks WHERE project_id = ? AND TRIM(title) = ?').get(projectId, rawTitle);
                if (!task) {
                    const normalized = normalizeTaskTitle(rawTitle);
                    const allProjectTasks = db.prepare('SELECT * FROM tasks WHERE project_id = ?').all(projectId);
                    task = allProjectTasks.find(pt => normalizeTaskTitle(pt.title) === normalized);
                }
            }
        }

        const previousTaskSnapshot = task ? {
            title: task.title,
            status: task.status || 'To Do',
            priority: task.priority || 'Medium',
            due_date: task.due_date || '',
            assignee: db.prepare(`
                SELECT u.full_name FROM task_assignees ta JOIN users u ON ta.user_id = u.id WHERE ta.task_id = ? LIMIT 1
            `).get(task.id)?.full_name || 'Unassigned',
        } : null;

        if (!task) {
            // Create if it doesn't exist yet in the database
            const taskTitle = title || req.body['Issue / Task / Enhancement'] || req.body.task || 'Untitled Task';
            const taskDesc = description || req.body['Added '] || '';
            const startDate = new Date().toISOString().split('T')[0];
            const rawDue = dueDate || due_date || req.body['Completed'] || null;
            const taskDueDate = (rawDue && rawDue !== '—') ? rawDue : null;
            const endDate = taskDueDate || new Date(Date.now() + 86400000 * 7).toISOString().split('T')[0];
            const taskStatus = status || req.body['Status'] || 'in_progress';
            const taskPriority = priority || req.body['Priority'] || 'Medium';
            const taskType = type || req.body['Type'] || 'Task';
            const taskKey = key || task_key || null;
            const sprintScope = sanitizeSprintScope(req.body.sprint_scope ?? req.body.sprintScope, 'overall');

            const project = db.prepare('SELECT id, manager_id FROM projects WHERE id = ?').get(projectId);
            const managerId = project?.manager_id || req.user.id;

            const insert = db.prepare(`
                INSERT INTO tasks (project_id, manager_id, title, description, start_date, end_date, status, priority, type, due_date, task_key, sprint_scope)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(projectId, managerId, taskTitle, taskDesc, startDate, endDate, taskStatus, taskPriority, taskType, taskDueDate, taskKey, sprintScope);

            task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(insert.lastInsertRowid);
        } else {
            // Update fields if provided
            const updates = [];
            const values = [];

            if (title || req.body['Issue / Task / Enhancement']) {
                updates.push('title = ?');
                values.push(title || req.body['Issue / Task / Enhancement']);
            }
            if (description !== undefined || req.body['Added '] !== undefined) {
                updates.push('description = ?');
                values.push(description !== undefined ? description : req.body['Added ']);
            }
            if (status || req.body['Status']) {
                updates.push('status = ?');
                values.push(status || req.body['Status']);
            }
            if (dueDate !== undefined || due_date !== undefined || req.body['Completed'] !== undefined) {
                const rawTargetDue = dueDate !== undefined ? dueDate : (due_date !== undefined ? due_date : req.body['Completed']);
                const targetDue = (rawTargetDue && rawTargetDue !== '—') ? rawTargetDue : null;
                updates.push('due_date = ?');
                values.push(targetDue);
                if (targetDue) {
                    updates.push('end_date = ?');
                    values.push(targetDue);
                }
            }
            if (priority || req.body['Priority']) {
                updates.push('priority = ?');
                values.push(priority || req.body['Priority']);
            }
            if (type || req.body['Type']) {
                updates.push('type = ?');
                values.push(type || req.body['Type']);
            }
            if (key || task_key) {
                updates.push('task_key = ?');
                values.push(key || task_key);
            }
            if (req.body.sprint_scope !== undefined || req.body.sprintScope !== undefined) {
                updates.push('sprint_scope = ?');
                values.push(sanitizeSprintScope(req.body.sprint_scope ?? req.body.sprintScope, 'overall'));
            }

            // Synchronize start_date to allocation date / today if allocated and start_date is not valid
            const targetAssignee = assignee !== undefined ? assignee : req.body['Responsible'];
            if (targetAssignee && targetAssignee !== 'Unassigned' && targetAssignee !== 'unassigned') {
                const todayStr = new Date().toISOString().split('T')[0];
                let effectiveStart = task.start_date;
                if (!effectiveStart || effectiveStart > todayStr) {
                    effectiveStart = todayStr;
                }
                updates.push('start_date = ?');
                values.push(effectiveStart);
            }

            if (updates.length > 0) {
                values.push(task.id);
                db.prepare(`UPDATE tasks SET ${updates.join(', ')} WHERE id = ?`).run(...values);
            }
        }

        // Handle assignee
        const assigneeName = assignee !== undefined ? assignee : req.body['Responsible'];
        const directUserId = req.body.assignee_id !== undefined ? req.body.assignee_id : req.body.user_id;

        if (directUserId !== undefined || assigneeName !== undefined) {
            let targetUser = null;
            if (directUserId && !isNaN(Number(directUserId))) {
                targetUser = db.prepare('SELECT id FROM users WHERE id = ?').get(Number(directUserId));
            }

            if (!targetUser && assigneeName && assigneeName !== 'Unassigned' && assigneeName !== 'unassigned') {
                const cleanName = String(assigneeName).replace(/\s*\(pm\)$/i, '').trim();
                targetUser = db.prepare(`
                    SELECT u.id FROM users u
                    LEFT JOIN project_members pm ON pm.user_id = u.id AND pm.project_id = ?
                    WHERE (TRIM(u.full_name) = ? COLLATE NOCASE OR u.email = ? COLLATE NOCASE OR CAST(u.id AS TEXT) = ?)
                    ORDER BY CASE WHEN pm.project_id IS NOT NULL THEN 0 ELSE 1 END, u.id ASC
                `).get(projectId, cleanName, cleanName, cleanName);
            }

            if (targetUser) {
                db.prepare('DELETE FROM task_assignees WHERE task_id = ?').run(task.id);
                db.prepare('INSERT OR IGNORE INTO task_assignees (task_id, user_id) VALUES (?, ?)').run(task.id, targetUser.id);
                db.prepare('INSERT OR IGNORE INTO project_members (project_id, user_id) VALUES (?, ?)').run(projectId, targetUser.id);
            } else if (assigneeName === '' || assigneeName === 'Unassigned' || assigneeName === 'unassigned' || directUserId === null) {
                db.prepare('DELETE FROM task_assignees WHERE task_id = ?').run(task.id);
            }
        }

        const updatedTask = db.prepare(`
            SELECT t.*, u.full_name as assignee
            FROM tasks t
            LEFT JOIN task_assignees ta ON t.id = ta.task_id
            LEFT JOIN users u ON ta.user_id = u.id
            WHERE t.id = ?
        `).get(task.id);

        const mappedTask = {
            ...updatedTask,
            'Issue / Task / Enhancement': updatedTask.title,
            'Added ': updatedTask.description,
            'Status': updatedTask.status || 'To Do',
            'status': updatedTask.status || 'To Do',
            'Responsible': updatedTask.assignee || 'Unassigned',
            'assignee': updatedTask.assignee || 'Unassigned',
            'Completed': updatedTask.due_date || updatedTask.end_date || '—',
            'dueDate': updatedTask.due_date || updatedTask.end_date || '',
            'due_date': updatedTask.due_date || updatedTask.end_date || '',
            'Priority': updatedTask.priority || 'Medium',
            'priority': updatedTask.priority || 'Medium',
            'Type': updatedTask.type || 'Task',
            'type': updatedTask.type || 'Task',
            'key': updatedTask.task_key || `VVM-${updatedTask.id}`,
            'task_key': updatedTask.task_key || `VVM-${updatedTask.id}`
        };

        const projMeta = db.prepare('SELECT title, manager_id FROM projects WHERE id = ?').get(projectId);
        const projTitle = projMeta?.title || `Project #${projectId}`;
        const resolvedManagerId = projMeta?.manager_id || updatedTask.manager_id || req.user.id;

        if (!previousTaskSnapshot) {
            recordAuditLog({
                actor: req.user,
                actionType: 'TASK_CREATED',
                actionLabel: 'Created',
                actionCategory: 'created',
                targetType: 'Task',
                targetId: updatedTask.id,
                targetName: `${updatedTask.title} • ${projTitle}`,
                summary: buildAuditEventSummary({
                    actionType: 'TASK_CREATED',
                    actor: req.user,
                    fallbackActorName: 'User',
                    taskTitle: updatedTask.title,
                    projectTitle: projTitle,
                }),
                details: {
                    task_id: updatedTask.id,
                    project_id: projectId,
                    project_title: projTitle,
                    status: updatedTask.status || 'To Do',
                    priority: updatedTask.priority || 'Medium',
                    assignee: updatedTask.assignee || 'Unassigned',
                },
                managerId: resolvedManagerId,
            });
        } else {
            const taskChanges = [];
            if ((updatedTask.title || '') !== (previousTaskSnapshot.title || '')) {
                taskChanges.push({ field: 'Title', oldValue: previousTaskSnapshot.title, newValue: updatedTask.title });
            }
            if ((updatedTask.status || 'To Do') !== (previousTaskSnapshot.status || 'To Do')) {
                taskChanges.push({ field: 'Status', oldValue: previousTaskSnapshot.status, newValue: updatedTask.status || 'To Do' });
            }
            if ((updatedTask.priority || 'Medium') !== (previousTaskSnapshot.priority || 'Medium')) {
                taskChanges.push({ field: 'Priority', oldValue: previousTaskSnapshot.priority, newValue: updatedTask.priority || 'Medium' });
            }
            if ((updatedTask.due_date || '') !== (previousTaskSnapshot.due_date || '')) {
                taskChanges.push({ field: 'Due Date', oldValue: previousTaskSnapshot.due_date || 'Not set', newValue: updatedTask.due_date || 'Not set' });
            }
            if ((updatedTask.assignee || 'Unassigned') !== (previousTaskSnapshot.assignee || 'Unassigned')) {
                taskChanges.push({ field: 'Assignee', oldValue: previousTaskSnapshot.assignee, newValue: updatedTask.assignee || 'Unassigned' });
            }
            if (taskChanges.length > 0) {
                recordAuditLog({
                    actor: req.user,
                    actionType: 'TASK_UPDATED',
                    actionLabel: 'Updated',
                    actionCategory: 'updated',
                    targetType: 'Task',
                    targetId: updatedTask.id,
                    targetName: `${updatedTask.title} • ${projTitle}`,
                    summary: buildAuditEventSummary({
                        actionType: 'TASK_UPDATED',
                        actor: req.user,
                        fallbackActorName: 'User',
                        taskTitle: updatedTask.title,
                        projectTitle: projTitle,
                        changes: taskChanges,
                    }),
                    details: {
                        task_id: updatedTask.id,
                        project_id: projectId,
                        project_title: projTitle,
                        changes: taskChanges,
                    },
                    managerId: resolvedManagerId,
                });
            }
        }

        res.json({ message: 'Task updated successfully', task: mappedTask });
    } catch (err) {
        console.error('updateWorkspaceTask error:', err);
        res.status(500).json({ error: err.message });
    }
};

// Batch sync tasks from PMDashboard to SQLite
export const syncWorkspaceTasks = (req, res) => {
    try {
        const projectId = parseInt(req.params.id, 10);
        const { tasks } = req.body;

        if (!Array.isArray(tasks)) {
            return res.status(400).json({ error: 'Expected tasks array' });
        }

        const project = db.prepare('SELECT id, manager_id FROM projects WHERE id = ?').get(projectId);
        if (!project) {
            return res.status(404).json({ error: 'Project not found' });
        }

        const managerId = project.manager_id || req.user.id;

        // Process each task in transaction
        const syncTx = db.transaction((taskList) => {
            const synced = [];
            for (const t of taskList) {
                const title = t.title || t['Issue / Task / Enhancement'] || t.task || t.taskName || t.description;
                if (!title) continue;

                const assigneeName = t.assignee || t['Responsible'];
                const rawDue = t.dueDate || t.due_date || t['Completed'] || null;
                const status = t.status || t['Status'] || 'in_progress';
                const description = t.description || t['Added '] || '';
                const priority = t.priority || t['Priority'] || 'Medium';
                const type = t.type || t['Type'] || 'Task';
                const key = t.key || t.task_key || null;
                const incomingScope = t.sprint_scope ?? t.sprintScope;
                const hasIncomingScope = incomingScope !== undefined && incomingScope !== null;
                const sprintScope = sanitizeSprintScope(incomingScope, 'overall');
                const startDate = new Date().toISOString().split('T')[0];

                let dbTask = null;
                if (t.id && !isNaN(Number(t.id)) && Number(t.id) < 1000000000) {
                    dbTask = db.prepare('SELECT id, start_date, end_date, due_date FROM tasks WHERE id = ? AND project_id = ?').get(t.id, projectId);
                }
                if (!dbTask && key) {
                    dbTask = db.prepare('SELECT id, start_date, end_date, due_date FROM tasks WHERE project_id = ? AND task_key = ?').get(projectId, key);
                }
                if (!dbTask) {
                    const rawTitle = title.trim();
                    dbTask = db.prepare('SELECT id, start_date, end_date, due_date FROM tasks WHERE project_id = ? AND TRIM(title) = ?').get(projectId, rawTitle);
                    if (!dbTask) {
                        const normalized = normalizeTaskTitle(rawTitle);
                        const allProjectTasks = db.prepare('SELECT id, title, start_date, end_date, due_date FROM tasks WHERE project_id = ?').all(projectId);
                        dbTask = allProjectTasks.find(pt => normalizeTaskTitle(pt.title) === normalized);
                    }
                }

                let taskId;
                const todayStr = new Date().toISOString().split('T')[0];
                const isAllocated = assigneeName && assigneeName !== 'Unassigned' && assigneeName !== 'unassigned';

                if (dbTask) {
                    taskId = dbTask.id;
                    let effectiveStart = dbTask.start_date;
                    if (isAllocated && (!effectiveStart || effectiveStart > todayStr)) {
                        effectiveStart = todayStr;
                    } else if (!effectiveStart) {
                        effectiveStart = todayStr;
                    }

                    const targetDue = (rawDue && rawDue !== '—') ? rawDue : null;
                    let effectiveEnd = targetDue || dbTask.end_date;
                    if (!effectiveEnd || effectiveEnd < effectiveStart) {
                        effectiveEnd = effectiveStart;
                    }

                    db.prepare(`
                        UPDATE tasks 
                        SET start_date = ?, end_date = ?, status = ?, priority = ?, type = ?, due_date = ?, task_key = COALESCE(?, task_key), sprint_scope = CASE WHEN ? = 1 THEN ? ELSE sprint_scope END
                        WHERE id = ?
                    `).run(effectiveStart, effectiveEnd, status, priority, type, targetDue, key, hasIncomingScope ? 1 : 0, sprintScope, taskId);
                } else {
                    const effectiveStart = todayStr;
                    const targetDue = (rawDue && rawDue !== '—') ? rawDue : null;
                    const effectiveEnd = (targetDue && targetDue >= effectiveStart) ? targetDue : effectiveStart;
                    const ins = db.prepare(`
                        INSERT INTO tasks (project_id, manager_id, title, description, start_date, end_date, status, priority, type, due_date, task_key, sprint_scope)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    `).run(projectId, managerId, title, description, effectiveStart, effectiveEnd, status, priority, type, targetDue, key, sprintScope);
                    taskId = ins.lastInsertRowid;
                }

                let targetUser = null;
                const directUserId = t.assignee_id || t.user_id;
                if (directUserId && !isNaN(Number(directUserId))) {
                    targetUser = db.prepare('SELECT id FROM users WHERE id = ?').get(Number(directUserId));
                }

                if (!targetUser && assigneeName && assigneeName !== 'Unassigned' && assigneeName !== 'unassigned') {
                    const cleanName = String(assigneeName).replace(/\s*\(pm\)$/i, '').trim();
                    targetUser = db.prepare(`
                        SELECT u.id FROM users u
                        LEFT JOIN project_members pm ON pm.user_id = u.id AND pm.project_id = ?
                        WHERE (TRIM(u.full_name) = ? COLLATE NOCASE OR u.email = ? COLLATE NOCASE OR CAST(u.id AS TEXT) = ?)
                        ORDER BY CASE WHEN pm.project_id IS NOT NULL THEN 0 ELSE 1 END, u.id ASC
                    `).get(projectId, cleanName, cleanName, cleanName);
                }

                if (targetUser) {
                    db.prepare('DELETE FROM task_assignees WHERE task_id = ?').run(taskId);
                    db.prepare('INSERT OR IGNORE INTO task_assignees (task_id, user_id) VALUES (?, ?)').run(taskId, targetUser.id);
                    db.prepare('INSERT OR IGNORE INTO project_members (project_id, user_id) VALUES (?, ?)').run(projectId, targetUser.id);
                } else {
                    db.prepare('DELETE FROM task_assignees WHERE task_id = ?').run(taskId);
                }

                synced.push({
                    originalId: t.id,
                    id: taskId,
                    key: key || `VVM-${taskId}`
                });
            }
            return synced;
        });

        const syncedResults = syncTx(tasks);

        res.json({ message: 'Tasks synchronized successfully', synced: syncedResults });
    } catch (err) {
        console.error('syncWorkspaceTasks error:', err);
        res.status(500).json({ error: err.message });
    }
};

// Persist project active sprint configuration & task sprint scopes cleanly across users/sessions
export const updateProjectSprint = (req, res) => {
    try {
        const projectId = parseInt(req.params.id, 10);
        const {
            sprintConfig,
            activeTasks,
            backlogTasks,
            archiveAllActiveToBacklog = false,
            resetExistingActiveToOverall = false,
        } = req.body || {};

        const project = db.prepare('SELECT id, manager_id, sprint_config FROM projects WHERE id = ?').get(projectId);
        if (!project) {
            return res.status(404).json({ error: 'Project not found' });
        }
        if (project.manager_id && req.user.id !== project.manager_id) {
            return res.status(403).json({ error: 'Only the project manager of this workspace can update active sprint settings' });
        }

        const findMatchingTaskIds = (entries = []) => {
            if (!Array.isArray(entries) || entries.length === 0) return [];
            const projectTasks = db.prepare('SELECT id, task_key, title FROM tasks WHERE project_id = ?').all(projectId);
            const idSet = new Set();
            const byId = new Map();
            const byKey = new Map();
            const byTitle = new Map();

            projectTasks.forEach((pt) => {
                byId.set(String(pt.id), pt.id);
                if (pt.task_key) byKey.set(String(pt.task_key).trim().toLowerCase(), pt.id);
                const norm = normalizeTaskTitle(pt.title);
                if (norm) byTitle.set(norm, pt.id);
            });

            entries.forEach((entry) => {
                if (!entry) return;
                const tid = entry.serverId ?? entry.id;
                if (tid != null && byId.has(String(tid))) {
                    idSet.add(byId.get(String(tid)));
                    return;
                }
                const k = entry.key || entry.task_key;
                if (k && byKey.has(String(k).trim().toLowerCase())) {
                    idSet.add(byKey.get(String(k).trim().toLowerCase()));
                    return;
                }
                const norm = normalizeTaskTitle(entry.title || entry['Issue / Task / Enhancement'] || entry.description || entry.task || '');
                if (norm && byTitle.has(norm)) {
                    idSet.add(byTitle.get(norm));
                }
            });
            return Array.from(idSet);
        };

        const runTx = db.transaction(() => {
            if (sprintConfig !== undefined) {
                const serialized = sprintConfig === null ? null : JSON.stringify(sprintConfig);
                db.prepare('UPDATE projects SET sprint_config = ? WHERE id = ?').run(serialized, projectId);
            }

            if (archiveAllActiveToBacklog) {
                db.prepare("UPDATE tasks SET sprint_scope = 'backlog' WHERE project_id = ? AND sprint_scope = 'active'").run(projectId);
            } else if (resetExistingActiveToOverall) {
                db.prepare("UPDATE tasks SET sprint_scope = 'overall' WHERE project_id = ? AND sprint_scope = 'active'").run(projectId);
            }

            const activeIds = findMatchingTaskIds(activeTasks);
            if (activeIds.length > 0) {
                const stmt = db.prepare("UPDATE tasks SET sprint_scope = 'active' WHERE id = ? AND project_id = ?");
                activeIds.forEach((tid) => stmt.run(tid, projectId));
            }

            const backlogIds = findMatchingTaskIds(backlogTasks);
            if (backlogIds.length > 0) {
                const stmt = db.prepare("UPDATE tasks SET sprint_scope = 'backlog' WHERE id = ? AND project_id = ?");
                backlogIds.forEach((tid) => stmt.run(tid, projectId));
            }
        });

        runTx();

        const updatedProject = db.prepare('SELECT sprint_config FROM projects WHERE id = ?').get(projectId);
        res.json({
            message: 'Active sprint updated successfully',
            sprintConfig: parseSprintConfig(updatedProject?.sprint_config),
        });
    } catch (err) {
        console.error('updateProjectSprint error:', err);
        res.status(500).json({ error: err.message });
    }
};

const ARCHIVE_DONE_STATUSES = new Set(['done', 'completed', 'complete', 'closed', 'finished']);

const parseArchiveCalendarDay = (val) => {
    if (val == null || val === '' || val === '—' || val === '-') return null;
    if (typeof val === 'number' && Number.isFinite(val)) {
        const d = new Date(val);
        return isNaN(d.getTime()) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    }
    const raw = String(val).trim();
    const isoMatch = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/);
    if (isoMatch) {
        return new Date(parseInt(isoMatch[1], 10), parseInt(isoMatch[2], 10) - 1, parseInt(isoMatch[3], 10)).getTime();
    }
    const months = { jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3, may: 4, jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7, sep: 8, sept: 8, september: 8, oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11 };
    const textMatch = raw.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
    if (textMatch) {
        const mIdx = months[textMatch[2].toLowerCase()];
        if (mIdx !== undefined) {
            return new Date(parseInt(textMatch[3], 10), mIdx, parseInt(textMatch[1], 10)).getTime();
        }
    }
    const parsed = new Date(raw);
    return isNaN(parsed.getTime()) ? null : new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()).getTime();
};

const formatSprintArchiveRow = (row) => {
    if (!row) return null;
    let tasksSnapshot = [];
    try {
        const parsed = JSON.parse(row.tasks_snapshot_json || '[]');
        if (Array.isArray(parsed)) tasksSnapshot = parsed;
    } catch {
        tasksSnapshot = [];
    }
    return {
        id: row.id,
        project_id: row.project_id,
        sprint_number: row.sprint_number,
        sprint_name: row.sprint_name,
        start_date: row.start_date,
        end_date: row.end_date,
        start_date_iso: row.start_date_iso,
        end_date_iso: row.end_date_iso,
        completed_at: row.completed_at,
        duration_days: row.duration_days,
        planned_tasks: row.planned_tasks,
        completed_tasks: row.completed_tasks,
        rollover_tasks: row.rollover_tasks,
        completion_pct: row.completion_pct,
        completion_mode: row.completion_mode,
        completed_by_id: row.completed_by_id,
        completed_by_name: row.completed_by_name,
        created_at: row.created_at,
        tasksSnapshot,
    };
};

const computeVelocityAggregate = (archives = []) => {
    const totalSprints = archives.length;
    if (totalSprints === 0) {
        return {
            totalSprints: 0,
            avgCompletionPct: 0,
            totalPlanned: 0,
            totalCompleted: 0,
            totalRollover: 0,
            avgRollover: 0,
        };
    }
    let totalPlanned = 0;
    let totalCompleted = 0;
    let totalRollover = 0;
    let pctSum = 0;
    archives.forEach((a) => {
        totalPlanned += Number(a.planned_tasks || 0);
        totalCompleted += Number(a.completed_tasks || 0);
        totalRollover += Number(a.rollover_tasks || 0);
        pctSum += Number(a.completion_pct || 0);
    });
    return {
        totalSprints,
        avgCompletionPct: Math.round((pctSum / totalSprints) * 10) / 10,
        totalPlanned,
        totalCompleted,
        totalRollover,
        avgRollover: Math.round((totalRollover / totalSprints) * 10) / 10,
    };
};

const dedupeArchiveSnapshotTasks = (rawTasks = []) => {
    const merged = [];
    const seen = new Map();

    (Array.isArray(rawTasks) ? rawTasks : []).forEach((t) => {
        if (!t) return;
        const statusRaw = String(t.status || t['Status'] || 'To Do').trim();
        const isDone = ARCHIVE_DONE_STATUSES.has(statusRaw.toLowerCase());
        const title = String(
            t.title || t['Issue / Task / Enhancement'] || t.taskName || t.task || t.description || 'Untitled Task'
        ).trim();
        const key = String(t.key || t.task_key || (t.id ? `VVM-${t.id}` : '')).trim();
        const dueRaw = t.dueDate || t.due_date || t['Completed'] || t.end_date || '';
        const dueDate = dueRaw && dueRaw !== '—' && dueRaw !== '-' ? String(dueRaw) : '';

        const snapshot = {
            id: t.serverId ?? t.id ?? null,
            key: key || 'TASK',
            title,
            type: String(t.type || t['Type'] || 'Task'),
            priority: String(t.priority || t['Priority'] || 'Medium'),
            assignee: String(t.assignee || t['Responsible'] || 'Unassigned'),
            dueDate,
            statusAtClose: statusRaw || 'To Do',
            outcome: isDone ? 'shipped' : 'rolled_over',
        };

        const idents = [];
        if (snapshot.id != null && snapshot.id !== '') idents.push(`id:${String(snapshot.id)}`);
        if (key) idents.push(`key:${key.toLowerCase()}`);
        const normTitle = normalizeTaskTitle(title);
        if (normTitle) idents.push(`title:${normTitle}`);

        let existingIdx = -1;
        for (const ident of idents) {
            if (seen.has(ident)) {
                existingIdx = seen.get(ident);
                break;
            }
        }

        if (existingIdx >= 0) {
            const prev = merged[existingIdx];
            if (snapshot.outcome === 'shipped' && prev.outcome !== 'shipped') {
                merged[existingIdx] = snapshot;
            }
            idents.forEach((ident) => seen.set(ident, existingIdx));
        } else {
            const idx = merged.length;
            merged.push(snapshot);
            idents.forEach((ident) => seen.set(ident, idx));
        }
    });

    return merged;
};

// Retrieve immutable sprint history & velocity archive for a project
export const getProjectSprintArchives = (req, res) => {
    try {
        if (String(req.user?.organization_status || 'active').toLowerCase() === 'inactive') {
            return res.status(403).json({
                error: 'Access Denied by Admin',
                code: 'ORG_INACTIVE',
            });
        }

        const projectId = parseInt(req.params.id, 10);
        const project = db.prepare('SELECT id, title, manager_id FROM projects WHERE id = ?').get(projectId);
        if (!project) {
            return res.status(404).json({ error: 'Project not found' });
        }

        const rows = db.prepare(`
            SELECT * FROM sprint_archives
            WHERE project_id = ?
            ORDER BY sprint_number DESC, id DESC
        `).all(projectId);

        const archives = rows.map(formatSprintArchiveRow).filter(Boolean);
        res.json({
            archives,
            summary: computeVelocityAggregate(archives),
        });
    } catch (err) {
        console.error('getProjectSprintArchives error:', err);
        res.status(500).json({ error: err.message });
    }
};

// Persist an immutable sprint archive snapshot when completing an active sprint (PM only)
export const archiveProjectSprint = (req, res) => {
    try {
        const projectId = parseInt(req.params.id, 10);
        const {
            sprintConfig: payloadSprintConfig,
            activeTasks: payloadActiveTasks,
            backlogTasks: payloadBacklogTasks,
            completionMode = 'manual',
        } = req.body || {};

        const project = db.prepare('SELECT id, title, manager_id, sprint_config FROM projects WHERE id = ?').get(projectId);
        if (!project) {
            return res.status(404).json({ error: 'Project not found' });
        }
        if (project.manager_id && req.user.id !== project.manager_id) {
            return res.status(403).json({ error: 'Only the project manager of this workspace can archive completed sprints' });
        }

        const existingDbConfig = parseSprintConfig(project.sprint_config);
        const mergedConfig = payloadSprintConfig || existingDbConfig || {};

        if (existingDbConfig?.isCompleted) {
            const latestRow = db.prepare(`
                SELECT * FROM sprint_archives
                WHERE project_id = ?
                ORDER BY sprint_number DESC, id DESC
                LIMIT 1
            `).get(projectId);
            return res.json({
                message: 'Sprint already completed and archived',
                alreadyArchived: true,
                archive: formatSprintArchiveRow(latestRow),
                sprintConfig: existingDbConfig,
            });
        }

        const dbActiveTasks = db.prepare(`
            SELECT t.*, u.full_name as assignee
            FROM tasks t
            LEFT JOIN task_assignees ta ON t.id = ta.task_id
            LEFT JOIN users u ON ta.user_id = u.id
            WHERE t.project_id = ? AND t.sprint_scope = 'active'
        `).all(projectId);

        const sourceTasks = Array.isArray(payloadActiveTasks) && payloadActiveTasks.length > 0
            ? [...payloadActiveTasks, ...dbActiveTasks]
            : dbActiveTasks;

        const snapshot = dedupeArchiveSnapshotTasks(sourceTasks);
        const plannedCount = snapshot.length;
        const completedCount = snapshot.filter((t) => t.outcome === 'shipped').length;
        const rolloverCount = plannedCount - completedCount;
        const completionPct = plannedCount > 0 ? Math.round((completedCount / plannedCount) * 1000) / 10 : 0;

        const completedAt = mergedConfig.completedAt || new Date().toISOString();
        const startLabel = mergedConfig.start || (mergedConfig.startDateISO ? new Date(mergedConfig.startDateISO).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Not Specified');
        const endLabel = mergedConfig.end || (mergedConfig.endDateISO ? new Date(mergedConfig.endDateISO).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }));

        const startDay = parseArchiveCalendarDay(mergedConfig.startDateISO ?? mergedConfig.startTimestamp ?? mergedConfig.start);
        const endDay = parseArchiveCalendarDay(mergedConfig.endDateISO ?? mergedConfig.endTimestamp ?? mergedConfig.end);
        const durationDays = startDay != null && endDay != null && endDay >= startDay
            ? Math.max(1, Math.round((endDay - startDay) / 86_400_000))
            : (mergedConfig.weeks ? Number(mergedConfig.weeks) * 7 : 0);

        const safeMode = completionMode === 'auto_expired' ? 'auto_expired' : 'manual';

        const createdArchive = db.transaction(() => {
            const maxRow = db.prepare('SELECT COALESCE(MAX(sprint_number), 0) as max_num FROM sprint_archives WHERE project_id = ?').get(projectId);
            const nextSprintNumber = Number(maxRow?.max_num || 0) + 1;
            const sprintName = `Sprint ${nextSprintNumber}`;

            const ins = db.prepare(`
                INSERT INTO sprint_archives (
                    project_id, sprint_number, sprint_name, start_date, end_date,
                    start_date_iso, end_date_iso, completed_at, duration_days,
                    planned_tasks, completed_tasks, rollover_tasks, completion_pct,
                    completion_mode, completed_by_id, completed_by_name, tasks_snapshot_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(
                projectId,
                nextSprintNumber,
                sprintName,
                startLabel,
                endLabel,
                mergedConfig.startDateISO || null,
                mergedConfig.endDateISO || null,
                completedAt,
                durationDays,
                plannedCount,
                completedCount,
                rolloverCount,
                completionPct,
                safeMode,
                req.user.id,
                req.user.full_name || req.user.name || 'Project Manager',
                JSON.stringify(snapshot)
            );

            const finalizedConfig = {
                ...mergedConfig,
                start: startLabel,
                end: endLabel,
                isCompleted: true,
                completedAt,
                lastSprintNumber: nextSprintNumber,
            };
            db.prepare('UPDATE projects SET sprint_config = ? WHERE id = ?').run(JSON.stringify(finalizedConfig), projectId);

            // Move incomplete active tasks to backlog; mark shipped active tasks as overall/completed
            const activeRows = db.prepare("SELECT id, status FROM tasks WHERE project_id = ? AND sprint_scope = 'active'").all(projectId);
            const moveBacklogStmt = db.prepare("UPDATE tasks SET sprint_scope = 'backlog' WHERE id = ?");
            const moveOverallStmt = db.prepare("UPDATE tasks SET sprint_scope = 'overall' WHERE id = ?");
            activeRows.forEach((row) => {
                if (ARCHIVE_DONE_STATUSES.has(String(row.status || '').trim().toLowerCase())) {
                    moveOverallStmt.run(row.id);
                } else {
                    moveBacklogStmt.run(row.id);
                }
            });

            if (Array.isArray(payloadBacklogTasks) && payloadBacklogTasks.length > 0) {
                const projectTasks = db.prepare('SELECT id, task_key, title FROM tasks WHERE project_id = ?').all(projectId);
                const byId = new Map(projectTasks.map((pt) => [String(pt.id), pt.id]));
                const byKey = new Map(projectTasks.filter((pt) => pt.task_key).map((pt) => [String(pt.task_key).trim().toLowerCase(), pt.id]));
                const byTitle = new Map(projectTasks.map((pt) => [normalizeTaskTitle(pt.title), pt.id]));
                const backlogStmt = db.prepare("UPDATE tasks SET sprint_scope = 'backlog' WHERE id = ? AND project_id = ?");

                payloadBacklogTasks.forEach((bt) => {
                    if (!bt) return;
                    const tid = bt.serverId ?? bt.id;
                    const key = bt.key || bt.task_key;
                    const titleNorm = normalizeTaskTitle(bt.title || bt['Issue / Task / Enhancement'] || bt.description || bt.task || '');
                    const resolvedId =
                        (tid != null && byId.get(String(tid))) ||
                        (key && byKey.get(String(key).trim().toLowerCase())) ||
                        (titleNorm && byTitle.get(titleNorm));
                    if (resolvedId) {
                        backlogStmt.run(resolvedId, projectId);
                    }
                });
            }

            const insertedRow = db.prepare('SELECT * FROM sprint_archives WHERE id = ?').get(ins.lastInsertRowid);
            return { archive: formatSprintArchiveRow(insertedRow), finalizedConfig };
        })();

        recordAuditLog({
            actor: req.user,
            actionType: 'SPRINT_ARCHIVED',
            actionLabel: 'Archived Sprint',
            actionCategory: 'created',
            targetType: 'Sprint Archive',
            targetId: createdArchive.archive?.id,
            targetName: `${createdArchive.archive?.sprint_name} • ${project.title}`,
            summary: `${req.user.full_name || 'Project Manager'} completed ${createdArchive.archive?.sprint_name} for ${project.title} (${completedCount}/${plannedCount} shipped, ${rolloverCount} rolled over)`,
            details: {
                project_id: projectId,
                sprint_number: createdArchive.archive?.sprint_number,
                planned_tasks: plannedCount,
                completed_tasks: completedCount,
                rollover_tasks: rolloverCount,
                completion_pct: completionPct,
                completion_mode: safeMode,
            },
            managerId: project.manager_id || req.user.id,
        });

        res.status(201).json({
            message: `${createdArchive.archive?.sprint_name || 'Sprint'} archived successfully`,
            archive: createdArchive.archive,
            sprintConfig: createdArchive.finalizedConfig,
        });
    } catch (err) {
        console.error('archiveProjectSprint error:', err);
        res.status(500).json({ error: err.message });
    }
};

// Delete a single workspace task
export const deleteWorkspaceTask = (req, res) => {
    try {
        const projectId = parseInt(req.params.id, 10);
        const taskId = parseInt(req.params.taskId, 10);

        const project = db.prepare('SELECT id, title FROM projects WHERE id = ? AND manager_id = ?').get(projectId, req.user.id);
        if (!project) {
            return res.status(404).json({ error: 'Project not found' });
        }

        const task = db.prepare('SELECT id, title FROM tasks WHERE id = ? AND project_id = ?').get(taskId, projectId);
        if (!task) {
            return res.status(404).json({ error: 'Task not found' });
        }

        db.transaction(() => {
            db.prepare('DELETE FROM daily_logs WHERE task_id = ?').run(taskId);
            db.prepare('DELETE FROM task_assignees WHERE task_id = ?').run(taskId);
            db.prepare('DELETE FROM tasks WHERE id = ? AND project_id = ?').run(taskId, projectId);
        })();

        recordAuditLog({
            actor: req.user,
            actionType: 'TASK_DELETED',
            actionLabel: 'Deleted',
            actionCategory: 'deleted',
            targetType: 'Task',
            targetId: task.id,
            targetName: `${task.title} • ${project.title}`,
            summary: buildAuditEventSummary({
                actionType: 'TASK_DELETED',
                actor: req.user,
                fallbackActorName: 'PM',
                taskTitle: task.title,
                projectTitle: project.title,
            }),
            details: {
                task_id: task.id,
                task_title: task.title,
                project_id: projectId,
                project_title: project.title,
            },
            managerId: req.user.id,
        });

        res.json({ message: 'Task deleted successfully', taskId });
    } catch (err) {
        console.error('deleteWorkspaceTask error:', err);
        res.status(500).json({ error: err.message });
    }
};

// Import tasks from XLSX
export const importProjectTasks = (req, res) => {
    try {
        const projectId = parseInt(req.params.id, 10);
        const file = req.file;

        if (!file) {
            return res.status(400).json({ error: 'No file uploaded' });
        }

        const project = db.prepare('SELECT id, title FROM projects WHERE id = ? AND manager_id = ?').get(projectId, req.user.id);
        if (!project) {
            return res.status(404).json({ error: 'Project not found' });
        }

        const workbook = xlsx.read(file.buffer, { type: 'buffer' });
        if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
            return res.status(400).json({ error: 'The uploaded Excel file contains no worksheets.' });
        }

        // Smart Sheet Selection: Prefer 'ToDoTasks' (case-insensitive) if present, else default to the first sheet
        let targetSheetName = workbook.SheetNames.find(
            name => name.trim().toLowerCase() === 'todotasks'
        );
        if (!targetSheetName) {
            targetSheetName = workbook.SheetNames[0];
        }

        const sheet = workbook.Sheets[targetSheetName];
        if (!sheet) {
            return res.status(400).json({ error: "Failed to read the worksheet from the uploaded file." });
        }

        // Extract header row to perform strict column verification
        const headerRow = xlsx.utils.sheet_to_json(sheet, { header: 1 })[0] || [];
        const cleanHeader = (val) => String(val || '').trim().toLowerCase().replace(/\s+/g, ' ');
        const fileHeaders = headerRow.map(cleanHeader).filter(Boolean);

        // Required columns definitions (with aliases for backward compatibility)
        const REQUIRED_COLUMNS = [
            { canonical: 'Task Name', aliases: ['task name', 'task_name', 'taskname', 'issue / task / enhancement', 'issue/task/enhancement', 'title', 'task'] },
            { canonical: 'Status', aliases: ['status'] },
            { canonical: 'Assignee', aliases: ['assignee', 'responsible', 'assigned to', 'assigned_to'] },
            { canonical: 'Due Date', aliases: ['due date', 'duedate', 'due_date', 'completed'] },
            { canonical: 'Priority', aliases: ['priority'] },
            { canonical: 'Added On', aliases: ['added on', 'added_on', 'addedon', 'added', 'added '] }
        ];

        const missingColumns = [];
        for (const col of REQUIRED_COLUMNS) {
            const isPresent = fileHeaders.some(h => col.aliases.includes(h));
            if (!isPresent) {
                missingColumns.push(col.canonical);
            }
        }

        if (missingColumns.length > 0) {
            return res.status(400).json({
                error: `Files to be imported here, must be assembled in the tabular format with columns "Task Name", "Status", "Assignee", "Due Date", "Priority", "Added On" for the ease of importing. Missing column(s): ${missingColumns.join(', ')}. Note: It is not necessary that the columns must be filled with data, just the file to be imported must have the columns specified.`,
                missingColumns,
                requiredColumns: REQUIRED_COLUMNS.map(c => c.canonical),
                note: "It is not necessary that the columns must be filled with data, just the file to be imported must have the columns specified."
            });
        }

        const rows = xlsx.utils.sheet_to_json(sheet);
        if (rows.length === 0) {
            return res.status(400).json({ error: "The uploaded worksheet contains no task data rows." });
        }

        const insertTask = db.prepare(`
            INSERT INTO tasks (project_id, manager_id, title, description, start_date, end_date, status, priority, due_date)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);

        // Transaction for bulk insert
        const insertMany = db.transaction((tasksToInsert) => {
            for (const task of tasksToInsert) {
                // Find fields matching canonicals/aliases in task object
                const getField = (aliases, fallback = '') => {
                    for (const key of Object.keys(task)) {
                        const cleanKey = cleanHeader(key);
                        if (aliases.includes(cleanKey)) {
                            const val = task[key];
                            if (val !== undefined && val !== null && String(val).trim() !== '') {
                                return String(val).trim();
                            }
                        }
                    }
                    return fallback;
                };

                const title = getField(REQUIRED_COLUMNS[0].aliases, 'Untitled Task');
                const rawStatus = getField(REQUIRED_COLUMNS[1].aliases, 'To Do');
                const rawAssignee = getField(REQUIRED_COLUMNS[2].aliases, 'Unassigned');
                const rawDue = getField(REQUIRED_COLUMNS[3].aliases, null);
                const rawPriority = getField(REQUIRED_COLUMNS[4].aliases, 'Medium');
                const addedOn = getField(REQUIRED_COLUMNS[5].aliases, '');

                const startDate = new Date().toISOString().split('T')[0];
                const taskDueDate = (rawDue && rawDue !== '—') ? rawDue : null;
                const endDate = taskDueDate || new Date(Date.now() + 86400000 * 7).toISOString().split('T')[0];
                const status = rawStatus || 'in_progress';
                const priority = rawPriority || 'Medium';

                const result = insertTask.run(projectId, req.user.id, title, addedOn, startDate, endDate, status, priority, taskDueDate);
                const newTaskId = result.lastInsertRowid;

                // Handle Assignee association if user matches
                if (rawAssignee && rawAssignee !== 'Unassigned' && rawAssignee !== 'unassigned') {
                    const cleanName = String(rawAssignee).replace(/\s*\(pm\)$/i, '').trim();
                    const targetUser = db.prepare(`
                        SELECT u.id FROM users u
                        LEFT JOIN project_members pm ON pm.user_id = u.id AND pm.project_id = ?
                        WHERE (TRIM(u.full_name) = ? COLLATE NOCASE OR u.email = ? COLLATE NOCASE OR CAST(u.id AS TEXT) = ?)
                        ORDER BY CASE WHEN pm.project_id IS NOT NULL THEN 0 ELSE 1 END, u.id ASC
                    `).get(projectId, cleanName, cleanName, cleanName);

                    if (targetUser) {
                        db.prepare('INSERT OR IGNORE INTO task_assignees (task_id, user_id) VALUES (?, ?)').run(newTaskId, targetUser.id);
                        db.prepare('INSERT OR IGNORE INTO project_members (project_id, user_id) VALUES (?, ?)').run(projectId, targetUser.id);
                    }
                }
            }
        });

        insertMany(rows);

        const tasks = db.prepare(`
            SELECT t.*, u.full_name as assignee
            FROM tasks t
            LEFT JOIN task_assignees ta ON t.id = ta.task_id
            LEFT JOIN users u ON ta.user_id = u.id
            WHERE t.project_id = ?
        `).all(projectId);

        const mappedTasks = tasks.map(t => ({
            ...t,
            'Issue / Task / Enhancement': t.title,
            'Added ': t.description,
            'Status': t.status || 'To Do',
            'status': t.status || 'To Do',
            'Responsible': t.assignee || 'Unassigned',
            'assignee': t.assignee || 'Unassigned',
            'Completed': (t.due_date && t.due_date !== '—') ? t.due_date : '—',
            'dueDate': (t.due_date && t.due_date !== '—') ? t.due_date : '',
            'due_date': (t.due_date && t.due_date !== '—') ? t.due_date : '',
            'Priority': t.priority || 'Medium',
            'priority': t.priority || 'Medium',
            'Type': t.type || 'Task',
            'type': t.type || 'Task',
            'key': t.task_key || `VVM-${t.id}`,
            'task_key': t.task_key || `VVM-${t.id}`
        }));

        recordAuditLog({
            actor: req.user,
            actionType: 'TASKS_IMPORTED',
            actionLabel: 'Imported',
            actionCategory: 'created',
            targetType: 'Project',
            targetId: projectId,
            targetName: project.title,
            summary: buildAuditEventSummary({
                actionType: 'TASKS_IMPORTED',
                actor: req.user,
                fallbackActorName: 'PM',
                projectTitle: project.title,
                extraText: `${rows.length} task${rows.length === 1 ? '' : 's'}`,
            }),
            details: {
                project_id: projectId,
                project_title: project.title,
                imported_count: rows.length,
                file_name: file.originalname || null,
            },
            managerId: req.user.id,
        });

        res.json({ message: 'Tasks imported successfully', tasks: mappedTasks });
    } catch (err) {
        console.error('importProjectTasks error:', err);
        res.status(500).json({ error: err.message });
    }
};

// Delete all imported tasks for a specific project
export const deleteProjectTasks = (req, res) => {
    try {
        const projectId = parseInt(req.params.id, 10);
        
        // Verify project belongs to PM
        const project = db.prepare('SELECT id, title FROM projects WHERE id = ? AND manager_id = ?').get(projectId, req.user.id);
        if (!project) {
            return res.status(404).json({ error: 'Project not found' });
        }
        const taskCountRow = db.prepare('SELECT COUNT(*) as cnt FROM tasks WHERE project_id = ?').get(projectId);
        
        // Use a transaction to safely clean up all tasks and related entries
        const deleteTasksTransaction = db.transaction(() => {
            // Delete daily_logs associated with these tasks
            db.prepare('DELETE FROM daily_logs WHERE task_id IN (SELECT id FROM tasks WHERE project_id = ?)').run(projectId);
            // Delete task_assignees associated with these tasks
            db.prepare('DELETE FROM task_assignees WHERE task_id IN (SELECT id FROM tasks WHERE project_id = ?)').run(projectId);
            // Finally delete the tasks themselves
            db.prepare('DELETE FROM tasks WHERE project_id = ?').run(projectId);
        });

        deleteTasksTransaction();

        recordAuditLog({
            actor: req.user,
            actionType: 'TASK_DELETED',
            actionLabel: 'Cleared Tasks',
            actionCategory: 'deleted',
            targetType: 'Project',
            targetId: projectId,
            targetName: project.title,
            summary: buildAuditEventSummary({
                actionType: 'TASK_DELETED',
                actor: req.user,
                fallbackActorName: 'PM',
                taskTitle: `All ${taskCountRow?.cnt || 0} project tasks`,
                projectTitle: project.title,
            }),
            details: {
                project_id: projectId,
                project_title: project.title,
                tasks_removed: taskCountRow?.cnt || 0,
            },
            managerId: req.user.id,
        });

        res.json({ message: 'All imported tasks have been removed successfully' });
    } catch (err) {
        console.error('deleteProjectTasks error:', err);
        res.status(500).json({ error: err.message });
    }
};

// Document Operations for Projects
export const getProjectDocs = (req, res) => {
    try {
        const projectId = parseInt(req.params.id, 10);
        const docs = db.prepare(`
            SELECT id, project_id, name, extension, size, upload_date as uploadDate, data_url as dataUrl, created_at
            FROM project_documents
            WHERE project_id = ?
            ORDER BY created_at DESC
        `).all(projectId);

        res.json({ docs: docs || [] });
    } catch (err) {
        console.error('getProjectDocs error:', err);
        res.status(500).json({ error: err.message });
    }
};

export const createProjectDoc = (req, res) => {
    try {
        const projectId = parseInt(req.params.id, 10);
        const userId = req.user ? req.user.id : null;
        const { id, name, extension, size, uploadDate, dataUrl } = req.body;

        if (!name) {
            return res.status(400).json({ error: 'Document name is required' });
        }

        const ext = extension || name.split('.').pop().toLowerCase();
        const dateStr = uploadDate || new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

        let newDocId;
        if (Number.isInteger(Number(id)) && Number(id) > 0) {
            const stmt = db.prepare(`
                INSERT OR REPLACE INTO project_documents (id, project_id, user_id, name, extension, size, upload_date, data_url)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `);
            stmt.run(Number(id), projectId, userId, name, ext, size || '', dateStr, dataUrl || '');
            newDocId = Number(id);
        } else {
            const stmt = db.prepare(`
                INSERT INTO project_documents (project_id, user_id, name, extension, size, upload_date, data_url)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            `);
            const info = stmt.run(projectId, userId, name, ext, size || '', dateStr, dataUrl || '');
            newDocId = info.lastInsertRowid;
        }

        const parentProj = db.prepare('SELECT title, manager_id FROM projects WHERE id = ?').get(projectId);
        recordAuditLog({
            actor: req.user,
            actionType: 'DOCUMENT_UPLOADED',
            actionLabel: 'Uploaded',
            actionCategory: 'created',
            targetType: 'Document',
            targetId: newDocId,
            targetName: `${name} • ${parentProj?.title || `Project #${projectId}`}`,
            summary: buildAuditEventSummary({
                actionType: 'DOCUMENT_UPLOADED',
                actor: req.user,
                fallbackActorName: 'User',
                docName: name,
                projectTitle: parentProj?.title || `Project #${projectId}`,
            }),
            details: {
                doc_id: newDocId,
                doc_name: name,
                extension: ext,
                project_id: projectId,
                project_title: parentProj?.title || null,
            },
            managerId: parentProj?.manager_id || null,
        });

        res.json({
            success: true,
            doc: {
                id: newDocId,
                projectId,
                userId,
                name,
                extension: ext,
                size: size || '',
                uploadDate: dateStr,
                dataUrl: dataUrl || ''
            }
        });
    } catch (err) {
        console.error('createProjectDoc error:', err);
        res.status(500).json({ error: err.message });
    }
};

export const deleteProjectDoc = (req, res) => {
    try {
        const projectId = parseInt(req.params.id, 10);
        const docId = parseInt(req.params.docId, 10);

        const docRow = db.prepare('SELECT id, name FROM project_documents WHERE id = ? AND project_id = ?').get(docId, projectId);
        const parentProj = db.prepare('SELECT title, manager_id FROM projects WHERE id = ?').get(projectId);

        const stmt = db.prepare(`
            DELETE FROM project_documents
            WHERE id = ? AND project_id = ?
        `);
        stmt.run(docId, projectId);

        if (docRow) {
            recordAuditLog({
                actor: req.user,
                actionType: 'DOCUMENT_DELETED',
                actionLabel: 'Deleted',
                actionCategory: 'deleted',
                targetType: 'Document',
                targetId: docId,
                targetName: `${docRow.name} • ${parentProj?.title || `Project #${projectId}`}`,
                summary: buildAuditEventSummary({
                    actionType: 'DOCUMENT_DELETED',
                    actor: req.user,
                    fallbackActorName: 'User',
                    docName: docRow.name,
                    projectTitle: parentProj?.title || `Project #${projectId}`,
                }),
                details: {
                    doc_id: docId,
                    doc_name: docRow.name,
                    project_id: projectId,
                    project_title: parentProj?.title || null,
                },
                managerId: parentProj?.manager_id || null,
            });
        }

        res.json({ success: true, message: 'Document deleted successfully' });
    } catch (err) {
        console.error('deleteProjectDoc error:', err);
        res.status(500).json({ error: err.message });
    }
};
