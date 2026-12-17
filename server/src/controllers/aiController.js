import db from '../db/database.js';
import { callGeminiAPI } from './copilotController.js';

// Multi-Dimensional AI Summary Engine
export const generateSummary = async (req, res) => {
    try {
        const {
            dimension = 'project_based', // 'single_employee', 'multi_employee', 'task_based', 'project_based', 'fleet_level'
            employee_ids = [],
            project_ids = [],
            task_ids = [],
            date_from = '2026-09-01',
            date_to = '2026-09-30',
            status_filter = 'all', // 'all', 'green_only', 'worked_only', 'blockers_only'
            user_prompt = ''
        } = req.body;

        // 1. Build dynamic SQL query to gather the exact corpus of daily logs and context
        let query = `
            SELECT 
                dl.id as log_id,
                dl.log_date,
                dl.work_text,
                dl.has_worked,
                dl.no_work_reason,
                dl.created_at as log_timestamp,
                u.id as user_id,
                u.full_name as employee_name,
                u.role_title as employee_role,
                u.avatar_url as employee_avatar,
                t.id as task_id,
                t.title as task_title,
                t.description as task_desc,
                t.start_date as task_start,
                t.end_date as task_end,
                t.status as task_status,
                p.id as project_id,
                p.title as project_title,
                p.status as project_status,
                p.manager_id as project_manager_id
            FROM daily_logs dl
            JOIN users u ON dl.user_id = u.id
            JOIN tasks t ON dl.task_id = t.id
            JOIN projects p ON t.project_id = p.id
            WHERE dl.log_date >= ? AND dl.log_date <= ?
        `;

        const params = [date_from, date_to];

        // Scope strictly to authenticated Project Manager to ensure tenant isolation
        if (req.user?.user_type === 'pm') {
            query += ` AND p.manager_id = ?`;
            params.push(req.user.id);
        }

        if (Array.isArray(employee_ids) && employee_ids.length > 0) {
            const placeholders = employee_ids.map(() => '?').join(',');
            query += ` AND dl.user_id IN (${placeholders})`;
            params.push(...employee_ids);
        }

        if (Array.isArray(project_ids) && project_ids.length > 0) {
            const placeholders = project_ids.map(() => '?').join(',');
            query += ` AND p.id IN (${placeholders})`;
            params.push(...project_ids);
        }

        if (Array.isArray(task_ids) && task_ids.length > 0) {
            const placeholders = task_ids.map(() => '?').join(',');
            query += ` AND t.id IN (${placeholders})`;
            params.push(...task_ids);
        }

        if (status_filter === 'green_only' || status_filter === 'worked_only') {
            query += ` AND dl.has_worked = 1`;
        } else if (status_filter === 'blockers_only') {
            query += ` AND dl.has_worked = 0`;
        }

        query += ` ORDER BY dl.log_date ASC, dl.created_at ASC`;

        const rawLogs = db.prepare(query).all(...params);

        // Calculate quantitative metrics from live database records
        const totalLogs = rawLogs.length;
        const greenLogs = rawLogs.filter(l => l.has_worked === 1);
        const blockerLogs = rawLogs.filter(l => l.has_worked === 0);
        const consistencyRate = totalLogs > 0 ? Math.round((greenLogs.length / totalLogs) * 100) : 100;

        const uniqueEmployees = Array.from(new Set(rawLogs.map(l => l.employee_name)));
        const uniqueProjects = Array.from(new Set(rawLogs.map(l => l.project_title)));
        const uniqueTasks = Array.from(new Set(rawLogs.map(l => l.task_title)));

        // Handle empty corpus gracefully
        if (totalLogs === 0) {
            let emptyTitle = 'Executive Report: the selected criteria';
            let emptyExecutiveSummary = `No daily work logs or blocker reports were recorded for the selected criteria between ${date_from} and ${date_to}. Ensure team members submit their daily updates in the Employee Dashboard for active sprint deliverables.`;
            let emptyDimensionName = getDimensionName(dimension);

            if (dimension === 'single_employee') {
                emptyDimensionName = 'Single Employee Summary (Individual Drilldown)';
                const targetEmpId = employee_ids[0];
                const emp = targetEmpId ? db.prepare('SELECT full_name, role_title FROM users WHERE id = ?').get(targetEmpId) : null;
                const empName = emp ? `${emp.full_name.trim()} (${emp.role_title})` : 'Selected Contributor';
                
                let prjClause = '';
                if (project_ids.length > 0) {
                    const prj = db.prepare('SELECT title FROM projects WHERE id = ?').get(project_ids[0]);
                    if (prj) prjClause = ` on project "${prj.title}"`;
                }

                // Check if this contributor has any logs at all in the database to provide helpful context
                const anyLog = targetEmpId 
                    ? db.prepare('SELECT log_date FROM daily_logs WHERE user_id = ? ORDER BY log_date DESC LIMIT 1').get(targetEmpId)
                    : null;
                
                const latestHint = anyLog 
                    ? ` (Latest logged update on record was on ${anyLog.log_date}. Select "All-Time" or adjust the date range to review it).`
                    : '';

                emptyTitle = `Executive Contributor Profile: ${empName}`;
                emptyExecutiveSummary = `No daily work logs or blocker reports were recorded for ${empName}${prjClause} between ${date_from} and ${date_to}.${latestHint}`;
            } else if (dimension === 'fleet_level') {
                emptyTitle = 'Fleet-Wide Executive Digest: All Managed Projects';
                emptyExecutiveSummary = `No daily work logs or blocker reports were recorded across all managed projects between ${date_from} and ${date_to}. Ensure team members submit their daily updates in the Employee Dashboard for active sprint deliverables.`;
            } else if (dimension === 'multi_employee') {
                emptyTitle = 'Team Output & Velocity Cohort Analysis';
                emptyExecutiveSummary = `No daily work logs or blocker reports were recorded for the selected team members between ${date_from} and ${date_to}. Ensure team members submit their daily updates in the Employee Dashboard.`;
            } else if (dimension === 'task_based') {
                emptyTitle = 'Milestone Deep-Dive Report';
                emptyExecutiveSummary = `No daily work logs or blocker reports were recorded for the selected tasks between ${date_from} and ${date_to}.`;
            } else {
                // project_based
                let prjTitle = 'the selected project';
                if (project_ids.length > 0) {
                    const prj = db.prepare('SELECT title FROM projects WHERE id = ?').get(project_ids[0]);
                    if (prj) prjTitle = `project "${prj.title}"`;
                }
                emptyTitle = `Executive Health & Status Report: ${prjTitle}`;
                emptyExecutiveSummary = `No daily work logs or blocker reports were recorded for ${prjTitle} between ${date_from} and ${date_to}. Ensure team members submit their daily updates in the Employee Dashboard for active sprint deliverables.`;
            }

            const emptyResult = {
                dimension: emptyDimensionName,
                title: emptyTitle,
                timeframe: `${date_from} to ${date_to}`,
                metrics: {
                    total_active_projects: 0,
                    total_tracked_tasks: 0,
                    total_contributors: 0,
                    consistency_score: 'N/A (0 logs)',
                    blocker_ratio: '0%'
                },
                executive_summary: emptyExecutiveSummary,
                key_accomplishments: ['No progress submissions recorded in this date window.'],
                critical_impediments: ['No active blockers reported in this date window.'],
                delivery_forecast: 'Awaiting team submissions to establish milestone velocity and trajectory.'
            };

            if (dimension === 'fleet_level') {
                const pmProjects = db.prepare(`
                    SELECT p.id, p.title, p.status, p.category, p.priority,
                           COUNT(t.id) as total_tasks,
                           SUM(CASE WHEN t.status IN ('completed', 'done', 'Done') THEN 1 ELSE 0 END) as completed_tasks,
                           SUM(CASE WHEN t.status IN ('in_progress', 'In Progress', 'in_review') THEN 1 ELSE 0 END) as active_tasks
                    FROM projects p
                    LEFT JOIN tasks t ON p.id = t.project_id
                    WHERE p.manager_id = ?
                    GROUP BY p.id
                    ORDER BY p.title ASC
                `).all(req.user.id);

                emptyResult.fleet_project_progress = pmProjects.map(p => ({
                    project_id: p.id,
                    title: p.title,
                    status: p.status,
                    category: p.category || 'General',
                    priority: p.priority || 'Medium',
                    total_tasks: p.total_tasks,
                    completed_tasks: p.completed_tasks,
                    active_tasks: p.active_tasks,
                    progress_percentage: p.total_tasks > 0 ? Math.round((p.completed_tasks / p.total_tasks) * 100) : 0,
                    active_contributors_count: 0,
                    active_contributors: [],
                    blocker_count: 0,
                    health: 'Healthy'
                }));

                const allocationsRows = db.prepare(`
                    SELECT pm.user_id, u.full_name, u.role_title, u.avatar_url, pm.project_id, p.title as project_title
                    FROM project_members pm
                    JOIN users u ON pm.user_id = u.id
                    JOIN projects p ON pm.project_id = p.id
                    WHERE p.manager_id = ?
                `).all(req.user.id);

                const userAllocatedProjects = {};
                allocationsRows.forEach(row => {
                    if (!userAllocatedProjects[row.user_id]) {
                        userAllocatedProjects[row.user_id] = {
                            name: row.full_name,
                            role: row.role_title,
                            avatar_url: row.avatar_url,
                            projects: []
                        };
                    }
                    userAllocatedProjects[row.user_id].projects.push({
                        id: row.project_id,
                        title: row.project_title
                    });
                });

                emptyResult.fleet_employee_engagement = Object.keys(userAllocatedProjects).map(userId => {
                    const u = userAllocatedProjects[userId];
                    return {
                        user_id: Number(userId),
                        employee_name: u.name,
                        employee_role: u.role,
                        avatar_url: u.avatar_url || null,
                        total_logs: 0,
                        allocated_projects_count: u.projects.length,
                        allocated_projects: u.projects.map(p => p.title),
                        active_projects_breakdown: [],
                        focus_status: 'idle',
                        focus_label: `No logs in timeframe (Allocated to ${u.projects.length} projects)`,
                        focus_badge_color: 'neutral'
                    };
                });

                emptyResult.fleet_ai_insights = {
                    workforce_insight: 'No daily logs recorded in the selected window. Workforce allocations remain pending activity submissions.',
                    delivery_insight: 'Project completion percentages are grounded in current milestone statuses. Active daily log updates will track delivery velocity.'
                };
            }

            return res.json({
                success: true,
                summary: emptyResult,
                corpus_stats: {
                    total_logs_analyzed: 0,
                    green_logs: 0,
                    blocker_logs: 0,
                    unique_contributors: 0,
                    unique_projects: 0,
                    unique_tasks: 0,
                    filters_applied: {
                        dimension,
                        date_from,
                        date_to,
                        status_filter,
                        employee_count: employee_ids.length,
                        project_count: project_ids.length,
                        task_count: task_ids.length
                    }
                }
            });
        }

        // 2. Synthesize dynamically based on requested Dimension
        let synthesisResult = {};

        switch (dimension) {
            case 'single_employee': {
                const targetEmp = rawLogs[0]?.employee_name || 'Selected Contributor';
                const targetRole = rawLogs[0]?.employee_role || 'Contributor';
                const blockers = blockerLogs.map(l => `[${l.log_date}] (${l.task_title}): ${l.no_work_reason}`);

                const completedTasks = Array.from(new Set(
                    rawLogs.filter(l => ['completed', 'done', 'Done'].includes(l.task_status)).map(l => l.task_title)
                ));

                const descriptiveAchievements = [];
                if (completedTasks.length > 0) {
                    descriptiveAchievements.push(`Completed deliverables: ${completedTasks.join(', ')}.`);
                }
                if (greenLogs.length > 0) {
                    descriptiveAchievements.push(`Maintained consistent cadence with ${greenLogs.length} daily progress log(s) across active sprint deliverables.`);
                    const recentWork = Array.from(new Set(greenLogs.map(l => `[${l.log_date}]: ${l.work_text}`))).slice(-4);
                    if (recentWork.length > 0) {
                        recentWork.forEach(w => descriptiveAchievements.push(w));
                    }
                }

                synthesisResult = {
                    dimension: 'Single Employee Summary (Individual Drilldown)',
                    title: `Executive Contributor Profile: ${targetEmp} (${targetRole})`,
                    timeframe: `${date_from} to ${date_to}`,
                    metrics: {
                        active_days_logged: greenLogs.length,
                        blocker_days: blockerLogs.length,
                        consistency_score: `${consistencyRate}%`,
                        compliance_rating: consistencyRate >= 85 ? 'High (Exemplary)' : consistencyRate >= 65 ? 'Moderate (Nominal)' : 'Attention Needed'
                    },
                    executive_summary: `This executive synthesis highlights the contributions of ${targetEmp} (${targetRole}) from ${date_from} to ${date_to}. Across ${totalLogs} logged day(s), they achieved an on-time consistency score of ${consistencyRate}% with ${greenLogs.length} successful progress update(s) and ${blockerLogs.length} reported blocker(s). Technical focus was dedicated to: ${uniqueTasks.slice(0, 3).join(', ') || 'assigned tasks'}.`,
                    key_achievements: descriptiveAchievements.length > 0 ? descriptiveAchievements : ['No positive work logs recorded in this period.'],
                    logged_blockers: blockers.length > 0 ? blockers : ['Zero blockers recorded.'],
                    technical_trajectory: blockerLogs.length > 0 
                        ? `Encountered ${blockerLogs.length} impediment(s) requiring coordination. Proactively flagged blockers for PM review.`
                        : `Clear trajectory with sustained daily submissions and zero blockers.`,
                    actionable_recommendations: blockerLogs.length > 0
                        ? `PM Action: Review reported blocker(s): ${blockerLogs.map(b => b.no_work_reason).slice(0, 2).join('; ')}.`
                        : `Contributor is operating smoothly on schedule.`
                };
                break;
            }

            case 'multi_employee': {
                const employeeBreakdown = {};
                uniqueEmployees.forEach(name => {
                    const empLogs = rawLogs.filter(l => l.employee_name === name);
                    const empGreen = empLogs.filter(l => l.has_worked === 1);
                    const empBlockers = empLogs.filter(l => l.has_worked === 0);
                    const empRole = empLogs[0]?.employee_role || 'Contributor';
                    employeeBreakdown[name] = {
                        role: empRole,
                        total_submissions: empLogs.length,
                        green_count: empGreen.length,
                        blocker_count: empBlockers.length,
                        score: empLogs.length > 0 ? Math.round((empGreen.length / empLogs.length) * 100) : 100,
                        latest_update: empGreen[empGreen.length - 1]?.work_text || 'No progress updates',
                        recent_blocker: empBlockers[0]?.no_work_reason || null
                    };
                });

                const teamAccomplishments = greenLogs.slice(-6).map(g => `• [${g.employee_name}]: ${g.work_text}`);
                const teamBlockers = blockerLogs.map(b => `• ${b.employee_name} (${b.employee_role}): ${b.no_work_reason}`);

                synthesisResult = {
                    dimension: 'Multiple Employees Comparative Summary (Team Cohort)',
                    title: `Team Output & Velocity Cohort Analysis (${uniqueEmployees.length} Contributors)`,
                    timeframe: `${date_from} to ${date_to}`,
                    metrics: {
                        total_team_submissions: totalLogs,
                        aggregate_consistency: `${consistencyRate}%`,
                        total_blockers: blockerLogs.length,
                        active_contributors: uniqueEmployees.length
                    },
                    cohort_breakdown: employeeBreakdown,
                    executive_summary: `Cohort analysis across ${uniqueEmployees.length} contributor(s) shows ${totalLogs} total submission(s) with an aggregate ${consistencyRate}% consistency rate. ${greenLogs.length} active progress report(s) and ${blockerLogs.length} impediment(s) were logged from ${date_from} to ${date_to}.`,
                    cross_functional_dependencies: teamAccomplishments.length > 0 
                        ? teamAccomplishments 
                        : ['No positive submissions recorded in this period.'],
                    shared_impediments: teamBlockers.length > 0
                        ? teamBlockers
                        : ['Zero shared impediments identified across team members.'],
                    workload_balance_insight: `Workforce participation includes ${uniqueEmployees.join(', ')}. Logging distribution reflects active engagement across assigned sprint deliverables.`
                };
                break;
            }

            case 'task_based': {
                const targetTask = uniqueTasks[0] || 'Selected Deliverable';
                const taskLogs = rawLogs.filter(l => l.task_title === targetTask);
                const taskGreen = taskLogs.filter(l => l.has_worked === 1);
                const taskBlockers = taskLogs.filter(l => l.has_worked === 0);
                const taskStatus = taskLogs[0]?.task_status || 'In Progress';

                let calculatedProgress = 'In Progress';
                if (['completed', 'done', 'Done'].includes(taskStatus)) {
                    calculatedProgress = '100% (Completed)';
                } else if (taskStatus.toLowerCase() === 'in_review') {
                    calculatedProgress = '80% (In Review)';
                } else {
                    const dynamicPct = Math.min(25 + taskGreen.length * 15, 85);
                    calculatedProgress = `${dynamicPct}% (${taskStatus})`;
                }

                synthesisResult = {
                    dimension: 'Task-Based Summary (Granular Milestone Tracking)',
                    title: `Milestone Deep-Dive: ${targetTask}`,
                    timeframe: `${date_from} to ${date_to}`,
                    metrics: {
                        milestone_progress: calculatedProgress,
                        assignees_involved: Array.from(new Set(taskLogs.map(l => l.employee_name))).join(', ') || 'Assigned Personnel',
                        logged_updates_count: taskLogs.length,
                        risk_level: taskBlockers.length > 0 ? 'Elevated (Blocker Logged)' : 'Nominal (On Schedule)'
                    },
                    executive_summary: `Milestone "${targetTask}" recorded ${taskLogs.length} update(s) from assignees (${Array.from(new Set(taskLogs.map(l => l.employee_name))).join(', ') || 'Team'}). Current status is "${taskStatus}" with ${taskGreen.length} progress update(s) and ${taskBlockers.length} active blocker(s).`,
                    solved_subtasks: taskGreen.map(g => `[${g.employee_name}]: ${g.work_text}`).slice(-4),
                    unresolved_bugs_and_blockers: taskBlockers.length > 0
                        ? taskBlockers.map(b => `[${b.employee_name}]: ${b.no_work_reason}`)
                        : ['No active blockers on this milestone.'],
                    delivery_forecast: taskBlockers.length > 0
                        ? 'Requires blocker resolution before staging sign-off.'
                        : 'Tracking positively towards verification and completion.'
                };
                break;
            }

            case 'project_based': {
                const targetProject = uniqueProjects[0] || 'Managed Project';
                const projectAccomplishments = greenLogs.slice(-6).map(g => `• [${g.log_date}] ${g.employee_name}: ${g.work_text}`);
                const projectBlockers = blockerLogs.map(b => `• [${b.log_date}] ${b.employee_name} (${b.task_title}): ${b.no_work_reason}`);

                const healthStatus = blockerLogs.length === 0 
                    ? 'Green (Healthy)' 
                    : (blockerLogs.length <= 2 ? 'Amber (Attention Needed)' : 'Red (Critical Blockers)');

                synthesisResult = {
                    dimension: 'Project-Based Summary (Project Health & Status Report)',
                    title: `Executive Health & Status Report: ${targetProject}`,
                    timeframe: `${date_from} to ${date_to}`,
                    metrics: {
                        project_health: healthStatus,
                        active_milestones: uniqueTasks.length,
                        team_size: uniqueEmployees.length,
                        sprint_consistency: `${consistencyRate}%`,
                        overall_consistency: `${consistencyRate}%`
                    },
                    executive_summary: `Project "${targetProject}" recorded ${totalLogs} daily update(s) (${greenLogs.length} progress logs, ${blockerLogs.length} blocker(s)) across ${uniqueEmployees.length} team member(s) between ${date_from} and ${date_to}. Team consistency stands at ${consistencyRate}% across ${uniqueTasks.length} active deliverable(s).`,
                    milestone_review: uniqueTasks.map(t => {
                        const tLogs = rawLogs.filter(l => l.task_title === t);
                        const tGreen = tLogs.filter(l => l.has_worked === 1);
                        const tStatus = tLogs[0]?.task_status || 'In Progress';
                        return `• ${t}: ${tGreen.length} progress update(s), status: ${tStatus}`;
                    }),
                    cumulative_blocker_analysis: projectBlockers.length > 0
                        ? projectBlockers
                        : ['• Zero unresolved blockers across project timeline.'],
                    key_accomplishments: projectAccomplishments.length > 0
                        ? projectAccomplishments
                        : ['No progress updates logged in this date range.'],
                    critical_impediments: projectBlockers.length > 0
                        ? projectBlockers
                        : ['Zero active blockers reported in this date range.'],
                    delivery_forecast: blockerLogs.length > 0
                        ? `${blockerLogs.length} blocker(s) logged; PM resolution required to maintain projected delivery.`
                        : 'On track for scheduled milestone deliverables and sprint goals.'
                };
                break;
            }

            case 'fleet_level':
            default: {
                const fleetAccomplishments = greenLogs.slice(-6).map(g => `• [${g.project_title}] ${g.employee_name}: ${g.work_text}`);
                const fleetBlockers = blockerLogs.map(b => `• [${b.project_title}] ${b.employee_name}: ${b.no_work_reason}`);

                // 1. Calculate Progress in % for each project under this Project Manager
                const pmProjects = db.prepare(`
                    SELECT p.id, p.title, p.status, p.category, p.priority,
                           COUNT(t.id) as total_tasks,
                           SUM(CASE WHEN t.status IN ('completed', 'done', 'Done') THEN 1 ELSE 0 END) as completed_tasks,
                           SUM(CASE WHEN t.status IN ('in_progress', 'In Progress', 'in_review') THEN 1 ELSE 0 END) as active_tasks
                    FROM projects p
                    LEFT JOIN tasks t ON p.id = t.project_id
                    WHERE p.manager_id = ?
                    GROUP BY p.id
                    ORDER BY p.title ASC
                `).all(req.user.id);

                const fleetProjectProgress = pmProjects.map(p => {
                    const projLogs = rawLogs.filter(l => l.project_id === p.id);
                    const projBlockers = projLogs.filter(l => l.has_worked === 0);
                    const activeContributors = Array.from(new Set(projLogs.map(l => l.employee_name)));
                    const pct = p.total_tasks > 0 ? Math.round((p.completed_tasks / p.total_tasks) * 100) : 0;

                    return {
                        project_id: p.id,
                        title: p.title,
                        status: p.status,
                        category: p.category || 'General',
                        priority: p.priority || 'Medium',
                        total_tasks: p.total_tasks,
                        completed_tasks: p.completed_tasks,
                        active_tasks: p.active_tasks,
                        progress_percentage: pct,
                        active_contributors_count: activeContributors.length,
                        active_contributors: activeContributors,
                        blocker_count: projBlockers.length,
                        health: projBlockers.length === 0 ? 'Healthy' : (projBlockers.length <= 2 ? 'Attention Needed' : 'At Risk')
                    };
                });

                // 2. Calculate Cross-Project Engagement & Allocation for team members
                const allocationsRows = db.prepare(`
                    SELECT pm.user_id, u.full_name, u.role_title, u.avatar_url, pm.project_id, p.title as project_title
                    FROM project_members pm
                    JOIN users u ON pm.user_id = u.id
                    JOIN projects p ON pm.project_id = p.id
                    WHERE p.manager_id = ?
                `).all(req.user.id);

                const userAllocatedProjects = {};
                allocationsRows.forEach(row => {
                    if (!userAllocatedProjects[row.user_id]) {
                        userAllocatedProjects[row.user_id] = {
                            name: row.full_name,
                            role: row.role_title,
                            avatar_url: row.avatar_url,
                            projects: []
                        };
                    }
                    userAllocatedProjects[row.user_id].projects.push({
                        id: row.project_id,
                        title: row.project_title
                    });
                });

                const allContributorIds = Array.from(new Set([
                    ...rawLogs.map(l => l.user_id),
                    ...Object.keys(userAllocatedProjects).map(Number)
                ]));

                const fleetEmployeeEngagement = allContributorIds.map(userId => {
                    const empLogs = rawLogs.filter(l => l.user_id === userId);
                    const totalEmpLogs = empLogs.length;
                    const name = empLogs[0]?.employee_name || userAllocatedProjects[userId]?.name || 'Contributor';
                    const role = empLogs[0]?.employee_role || userAllocatedProjects[userId]?.role || 'Team Member';
                    const allocated = userAllocatedProjects[userId]?.projects || [];

                    const projCountMap = {};
                    empLogs.forEach(l => {
                        if (!projCountMap[l.project_title]) {
                            projCountMap[l.project_title] = {
                                project_id: l.project_id,
                                project_title: l.project_title,
                                count: 0,
                                green_count: 0,
                                blocker_count: 0
                            };
                        }
                        projCountMap[l.project_title].count++;
                        if (l.has_worked === 1) projCountMap[l.project_title].green_count++;
                        if (l.has_worked === 0) projCountMap[l.project_title].blocker_count++;
                    });

                    const activeBreakdown = Object.values(projCountMap).map(p => ({
                        ...p,
                        percentage: totalEmpLogs > 0 ? Math.round((p.count / totalEmpLogs) * 100) : 0
                    })).sort((a, b) => b.count - a.count);

                    let focusStatus = 'idle';
                    let focusLabel = 'No logs in timeframe';
                    let focusBadgeColor = 'neutral';

                    if (totalEmpLogs > 0) {
                        if (activeBreakdown.length === 1) {
                            focusStatus = 'single_project';
                            const allocatedCount = allocated.length;
                            focusLabel = allocatedCount > 1
                                ? `100% Focused on "${activeBreakdown[0].project_title}" (Allocated to ${allocatedCount} projects)`
                                : `100% Focused on "${activeBreakdown[0].project_title}"`;
                            focusBadgeColor = 'amber';
                        } else {
                            const topPct = activeBreakdown[0].percentage;
                            if (topPct <= 60) {
                                focusStatus = 'balanced';
                                focusLabel = `Balanced across ${activeBreakdown.length} projects`;
                                focusBadgeColor = 'emerald';
                            } else {
                                focusStatus = 'skewed';
                                focusLabel = `Skewed: ${topPct}% in "${activeBreakdown[0].project_title}"`;
                                focusBadgeColor = 'purple';
                            }
                        }
                    }

                    return {
                        user_id: userId,
                        employee_name: name,
                        employee_role: role,
                        avatar_url: empLogs[0]?.employee_avatar || userAllocatedProjects[userId]?.avatar_url || null,
                        total_logs: totalEmpLogs,
                        allocated_projects_count: allocated.length,
                        allocated_projects: allocated.map(a => a.title),
                        active_projects_breakdown: activeBreakdown,
                        focus_status: focusStatus,
                        focus_label: focusLabel,
                        focus_badge_color: focusBadgeColor
                    };
                }).filter(e => e.total_logs > 0 || e.allocated_projects_count > 0);

                synthesisResult = {
                    dimension: 'Overall / Fleet-Level Summary (Company-Wide Overview)',
                    title: 'Fleet-Wide Executive Digest & Macro Productivity Report',
                    timeframe: `${date_from} to ${date_to}`,
                    metrics: {
                        total_active_projects: uniqueProjects.length,
                        total_tracked_tasks: uniqueTasks.length,
                        total_contributors: uniqueEmployees.length,
                        fleet_consistency_index: `${consistencyRate}%`,
                        blocker_ratio: `${((blockerLogs.length / Math.max(totalLogs, 1)) * 100).toFixed(1)}%`
                    },
                    executive_summary: `Fleet-wide review covers ${uniqueProjects.length} managed project(s) and ${totalLogs} daily update(s) recorded across ${uniqueEmployees.length} personnel from ${date_from} to ${date_to}. The fleet maintained a ${consistencyRate}% consistency rate with ${greenLogs.length} active progress updates and ${blockerLogs.length} reported blockers.`,
                    macro_productivity_trends: [
                        `${greenLogs.length} daily progress submission(s) logged across ${uniqueProjects.length} project initiative(s).`,
                        `${uniqueEmployees.length} active team contributor(s) actively reporting status.`,
                        blockerLogs.length > 0 
                            ? `${blockerLogs.length} blocker(s) recorded across deliverables: ${Array.from(new Set(blockerLogs.map(b => b.task_title))).slice(0, 2).join(', ')}.`
                            : 'Zero active blockers reported across the fleet.'
                    ],
                    high_performing_initiatives: uniqueProjects.map(p => {
                        const pLogs = rawLogs.filter(l => l.project_title === p);
                        const pGreen = pLogs.filter(l => l.has_worked === 1);
                        return `• ${p} (${pGreen.length} progress update(s), ${Math.round((pGreen.length / Math.max(pLogs.length, 1)) * 100)}% consistency)`;
                    }),
                    organizational_bottlenecks: fleetBlockers.length > 0
                        ? fleetBlockers
                        : ['Zero organizational bottlenecks reported.'],
                    key_accomplishments: fleetAccomplishments.length > 0 
                        ? fleetAccomplishments 
                        : ['No progress updates logged in this date range.'],
                    critical_impediments: fleetBlockers.length > 0 
                        ? fleetBlockers 
                        : ['Zero active blockers reported across the fleet.'],
                    weekly_executive_digest: blockerLogs.length > 0
                        ? `PM Action Recommended: Triage ${blockerLogs.length} logged blocker(s) across active projects to maintain team velocity.`
                        : `All initiatives running with nominal cadence. Daily log compliance is steady across teams.`,
                    fleet_project_progress: fleetProjectProgress,
                    fleet_employee_engagement: fleetEmployeeEngagement,
                    fleet_ai_insights: {
                        workforce_insight: fleetEmployeeEngagement.length > 0 && fleetEmployeeEngagement[0]?.active_projects_breakdown?.length > 0
                            ? `Workforce engagement is heavily concentrated on "${fleetEmployeeEngagement[0].active_projects_breakdown[0].project_title}", with key contributors dedicated to single-project delivery while secondary projects experience allocation constraints.`
                            : 'Workforce allocation is evenly distributed across tracked deliverables.',
                        delivery_insight: fleetProjectProgress.length > 0
                            ? `Portfolio delivery progress is led by "${fleetProjectProgress.find(p => p.progress_percentage > 0)?.title || fleetProjectProgress[0].title}" (${fleetProjectProgress.find(p => p.progress_percentage > 0)?.progress_percentage || 0}% complete), while secondary initiatives require active velocity progression.`
                            : 'All initiatives are tracking against baseline milestone targets.'
                    }
                };
                break;
            }
        }

        // 3. Optional Gemini AI Executive Narrative Enhancement (if API key is available)
        if (process.env.GEMINI_API_KEY && totalLogs > 0) {
            try {
                const aiContext = {
                    dimension,
                    timeframe: `${date_from} to ${date_to}`,
                    projects: uniqueProjects,
                    tasks: uniqueTasks,
                    contributors: uniqueEmployees,
                    metrics: synthesisResult.metrics,
                    recent_accomplishments: greenLogs.slice(-5).map(g => ({ contributor: g.employee_name, task: g.task_title, log: g.work_text })),
                    active_blockers: blockerLogs.slice(-5).map(b => ({ contributor: b.employee_name, task: b.task_title, blocker: b.no_work_reason })),
                    fleet_project_progress: (synthesisResult.fleet_project_progress || []).map(p => ({ title: p.title, progress_pct: `${p.progress_percentage}%`, tasks: `${p.completed_tasks}/${p.total_tasks}`, health: p.health })),
                    fleet_employee_engagement: (synthesisResult.fleet_employee_engagement || []).map(e => ({ name: e.employee_name, total_logs: e.total_logs, focus: e.focus_label, breakdown: e.active_projects_breakdown.map(b => `${b.project_title}: ${b.percentage}%`) }))
                };

                const isFleet = dimension === 'fleet_level';
                const prompt = isFleet
                    ? `You are PulsePM's Executive PM AI Assistant. Based strictly on the provided real daily logs, project completion metrics, and workforce cross-project engagement data, generate a deep executive portfolio synthesis. Return valid JSON only with keys:
"executive_summary": (1 paragraph, max 4 sentences synthesizing overall fleet health, delivery velocity, and workforce balance),
"workforce_insight": (1-2 sentences on employee focus and allocation balance, identifying if key contributors are balanced or single-project focused, and any friction points),
"delivery_insight": (1-2 sentences on project completion percentages and delivery velocity across the portfolio).
Return ONLY JSON without markdown backticks.`
                    : `You are PulsePM's Executive PM AI Assistant. Based strictly on the provided real daily logs, project completion metrics, and workforce cross-project engagement data, write a concise, professional, high-level executive summary narrative (1 paragraph, max 4 sentences). Explicitly highlight project completion rates and workforce cross-project allocation balance (identifying if key contributors are balanced across multiple projects or single-project focused). Do NOT invent features or modules not present in the grounding data. Return ONLY the narrative text.`;

                const aiNarrative = await Promise.race([
                    callGeminiAPI(prompt, aiContext, "Generate executive synthesis narrative", [], {
                        tracking: {
                            organizationId: req.user?.organization_id ?? null,
                            userId: req.user?.id ?? null,
                            userType: req.user?.user_type || 'pm',
                            feature: 'ai_summary_hub',
                        }
                    }),
                    new Promise((_, reject) => setTimeout(() => reject(new Error('AI generation timeout')), 12000))
                ]);

                if (aiNarrative && typeof aiNarrative === 'string' && !aiNarrative.startsWith('⚠️') && !aiNarrative.startsWith('Error')) {
                    if (isFleet) {
                        try {
                            const cleaned = aiNarrative.replace(/```json/gi, '').replace(/```/g, '').trim();
                            const parsed = JSON.parse(cleaned);
                            if (parsed.executive_summary) synthesisResult.executive_summary = parsed.executive_summary.trim();
                            if (parsed.workforce_insight || parsed.delivery_insight) {
                                synthesisResult.fleet_ai_insights = {
                                    workforce_insight: parsed.workforce_insight ? parsed.workforce_insight.trim() : synthesisResult.fleet_ai_insights.workforce_insight,
                                    delivery_insight: parsed.delivery_insight ? parsed.delivery_insight.trim() : synthesisResult.fleet_ai_insights.delivery_insight
                                };
                            }
                        } catch (parseErr) {
                            synthesisResult.executive_summary = aiNarrative.trim();
                        }
                    } else {
                        synthesisResult.executive_summary = aiNarrative.trim();
                    }
                }
            } catch (aiErr) {
                // Non-blocking: fallback seamlessly to the deterministic synthesis
                console.log('Gemini summary enhancement skipped/fallback:', aiErr.message);
            }
        }

        res.json({
            success: true,
            summary: synthesisResult,
            corpus_stats: {
                total_logs_analyzed: totalLogs,
                green_logs: greenLogs.length,
                blocker_logs: blockerLogs.length,
                unique_contributors: uniqueEmployees.length,
                unique_projects: uniqueProjects.length,
                unique_tasks: uniqueTasks.length,
                filters_applied: {
                    dimension,
                    date_from,
                    date_to,
                    status_filter,
                    employee_count: employee_ids.length,
                    project_count: project_ids.length,
                    task_count: task_ids.length
                }
            }
        });
    } catch (err) {
        console.error('generateSummary error:', err);
        res.status(500).json({ error: err.message });
    }
};

function getDimensionName(dimId) {
    switch (dimId) {
        case 'single_employee': return 'Single Employee Drilldown';
        case 'multi_employee': return 'Team Cohort Analysis';
        case 'task_based': return 'Task & Milestone Tracking';
        case 'project_based': return 'Project Health & Status';
        case 'fleet_level': return 'Fleet-Level Macro Overview';
        default: return 'Executive Summary';
    }
}

