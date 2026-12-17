import express from 'express';
import { login, getMe, listAllUsers, checkRole, changePassword, setPermanentPassword } from '../controllers/authController.js';
import { createEmployee, getEmployees, getOrganizationContributorPool, assignContributorToPM, updateEmployee, getEmployeeProjects, getEmployeeAnalytics, deleteEmployee, sendWarning, getMyWarnings } from '../controllers/employeeController.js';
import { createProject, getProjects, getProjectById, createTask, getMyTasks, addProjectMember, updateProject, deleteProject, removeProjectMember, getProjectTasks, getAllProjectsTasks, createWorkspaceTask, updateWorkspaceTask, syncWorkspaceTasks, updateProjectSprint, getProjectSprintArchives, archiveProjectSprint, importProjectTasks, deleteProjectTasks, deleteWorkspaceTask, getProjectDocs, createProjectDoc, deleteProjectDoc } from '../controllers/projectController.js';
import { submitDailyLog, getMyDailyLogs, getProjectMatrix, getFleetMatrix, getActiveBlockers, parseVoiceStandup } from '../controllers/dailyLogController.js';
import { generateSummary } from '../controllers/aiController.js';
import { getProjectMessages, getProjectUnreadCount, sendProjectMessage, markProjectMessagesSeen } from '../controllers/chatController.js';
import { createPM, getPMs, deletePM, updatePM, getPMProjects, getPMWorkforce, getOrganizationWorkforce, createOrganizationEmployee, updateOrganizationEmployee, deleteOrganizationEmployee } from '../controllers/superuserController.js';
import { getOrganizations, getOrganizationDetails, createOrganizationWorkspace, updateOrganization } from '../controllers/adminController.js';
import { getUtilityTracker } from '../controllers/utilityController.js';
import { getAuditLogs } from '../controllers/auditLogController.js';
import { handleEmployeeCopilot, handlePMCopilot, handleSuperuserCopilot } from '../controllers/copilotController.js';
import { generateExecutiveReport } from '../controllers/reportController.js';
import { getMyProfile, updateMyProfile, downloadMyResume, getUserProfileById } from '../controllers/profileController.js';
import { authenticateToken, requirePM, requireSuperuser, requireAdmin } from '../middleware/auth.js';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import path from 'path';

const ALLOWED_SPREADSHEET_EXTS = new Set(['.xlsx', '.xls', '.csv']);
const ALLOWED_SPREADSHEET_MIMES = new Set([
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel',
    'text/csv',
    'application/csv',
    'application/octet-stream',
]);

const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 10 * 1024 * 1024, // 10 MB max
        files: 1,
    },
    fileFilter: (req, file, cb) => {
        const ext = path.extname(String(file?.originalname || '')).toLowerCase();
        const mime = String(file?.mimetype || '').toLowerCase();
        if (!ALLOWED_SPREADSHEET_EXTS.has(ext) || !ALLOWED_SPREADSHEET_MIMES.has(mime)) {
            return cb(new Error('Only Excel (.xlsx, .xls) or CSV (.csv) files are allowed'));
        }
        cb(null, true);
    },
});

const handleSpreadsheetUpload = (req, res, next) => {
    upload.single('file')(req, res, (err) => {
        if (!err) return next();
        const statusCode = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
        return res.status(statusCode).json({ error: err.message || 'Invalid file upload' });
    });
};

const authRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many authentication attempts. Please try again in 15 minutes.' },
});

const aiRateLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many AI requests. Please wait a minute before trying again.' },
});

const router = express.Router();

// --- Authentication & User Switcher ---
router.post('/auth/check-role', authRateLimiter, checkRole);
router.post('/auth/login', authRateLimiter, login);
router.post('/auth/set-permanent-password', authRateLimiter, setPermanentPassword);
router.post('/auth/change-password', authenticateToken, changePassword);
router.get('/auth/me', authenticateToken, getMe);
router.get('/auth/users', authenticateToken, listAllUsers);

// --- Personal Profile ---
router.get('/profile/me', authenticateToken, getMyProfile);
router.put('/profile/me', authenticateToken, updateMyProfile);
router.get('/profile/resume/download', authenticateToken, downloadMyResume);
router.get('/profile/:userId', authenticateToken, getUserProfileById);

// --- Employee Management & 360° Analytics ---
router.post('/employees', authenticateToken, requirePM, createEmployee);
router.get('/employees', authenticateToken, getEmployees);
router.get('/employees/pool', authenticateToken, requirePM, getOrganizationContributorPool);
router.post('/employees/assign', authenticateToken, requirePM, assignContributorToPM);
router.put('/employees/:id', authenticateToken, requirePM, updateEmployee);
router.get('/employees/my/warnings', authenticateToken, getMyWarnings);
router.post('/employees/:id/warnings', authenticateToken, requirePM, sendWarning);
router.get('/employees/:id/projects', authenticateToken, requirePM, getEmployeeProjects);
router.get('/employees/:id/analytics', authenticateToken, requirePM, aiRateLimiter, getEmployeeAnalytics);
router.post('/employees/:id/analytics', authenticateToken, requirePM, aiRateLimiter, getEmployeeAnalytics);
router.delete('/employees/:id', authenticateToken, requirePM, deleteEmployee);

// --- Platform Admin Operations ---
router.get('/admin/organizations', authenticateToken, requireAdmin, getOrganizations);
router.get('/admin/organizations/:id', authenticateToken, requireAdmin, getOrganizationDetails);
router.post('/admin/organizations', authenticateToken, requireAdmin, createOrganizationWorkspace);
router.put('/admin/organizations/:id', authenticateToken, requireAdmin, updateOrganization);
router.patch('/admin/organizations/:id', authenticateToken, requireAdmin, updateOrganization);
router.get('/utility-tracker', authenticateToken, requireAdmin, getUtilityTracker);

// --- Superuser Operations ---
router.post('/pms', authenticateToken, requireSuperuser, createPM);
router.get('/pms', authenticateToken, requireSuperuser, getPMs);
router.get('/pms/:id/projects', authenticateToken, requireSuperuser, getPMProjects);
router.get('/pms/:id/workforce', authenticateToken, requireSuperuser, getPMWorkforce);
router.put('/pms/:id', authenticateToken, requireSuperuser, updatePM);
router.patch('/pms/:id', authenticateToken, requireSuperuser, updatePM);
router.delete('/pms/:id', authenticateToken, requireSuperuser, deletePM);
router.get('/organization-workforce', authenticateToken, requireSuperuser, getOrganizationWorkforce);
router.post('/organization-workforce', authenticateToken, requireSuperuser, createOrganizationEmployee);
router.put('/organization-workforce/:id', authenticateToken, requireSuperuser, updateOrganizationEmployee);
router.delete('/organization-workforce/:id', authenticateToken, requireSuperuser, deleteOrganizationEmployee);
router.get('/audit-logs', authenticateToken, getAuditLogs);

// --- Project Operations ---
router.post('/projects', authenticateToken, requirePM, createProject);
router.get('/projects', authenticateToken, getProjects);
router.get('/projects/all/tasks', authenticateToken, getAllProjectsTasks);
router.get('/projects/:id', authenticateToken, getProjectById);
router.put('/projects/:id', authenticateToken, requirePM, updateProject);
router.put('/projects/:id/sprint', authenticateToken, requirePM, updateProjectSprint);
router.get('/projects/:id/sprint-archives', authenticateToken, getProjectSprintArchives);
router.post('/projects/:id/sprint-archives', authenticateToken, requirePM, archiveProjectSprint);
router.delete('/projects/:id', authenticateToken, requirePM, deleteProject);

// --- Task Operations & Employee Feed ---
router.get('/workspaces/:id/tasks', authenticateToken, getProjectTasks);
router.post('/workspaces/:id/tasks', authenticateToken, createWorkspaceTask);
router.put('/workspaces/:id/tasks/:taskId', authenticateToken, updateWorkspaceTask);
router.post('/workspaces/:id/tasks/sync', authenticateToken, syncWorkspaceTasks);
router.post('/workspaces/:id/tasks/import', authenticateToken, requirePM, handleSpreadsheetUpload, importProjectTasks);
router.delete('/workspaces/:id/tasks/:taskId', authenticateToken, requirePM, deleteWorkspaceTask);
router.delete('/workspaces/:id/tasks', authenticateToken, requirePM, deleteProjectTasks);

// --- Document Operations ---
router.get('/workspaces/:id/docs', authenticateToken, getProjectDocs);
router.post('/workspaces/:id/docs', authenticateToken, createProjectDoc);
router.delete('/workspaces/:id/docs/:docId', authenticateToken, deleteProjectDoc);

router.post('/projects/:id/tasks', authenticateToken, requirePM, createTask);
router.get('/tasks/my', authenticateToken, getMyTasks);
router.post('/projects/:id/members', authenticateToken, requirePM, addProjectMember);
router.delete('/projects/:id/members/:userId', authenticateToken, requirePM, removeProjectMember);
// --- Project Team Chat & Meeting Scheduler ---
router.get('/projects/:id/messages/unread-count', authenticateToken, getProjectUnreadCount);
router.get('/projects/:id/messages', authenticateToken, getProjectMessages);
router.post('/projects/:id/messages', authenticateToken, sendProjectMessage);
router.post('/projects/:id/messages/seen', authenticateToken, markProjectMessagesSeen);

// --- Daily Submissions & Interactive Calendar Matrix ---
router.post('/tasks/:id/daily-log', authenticateToken, submitDailyLog);
router.post('/daily-logs/parse-voice', authenticateToken, aiRateLimiter, parseVoiceStandup);
router.get('/daily-logs/my', authenticateToken, getMyDailyLogs);
router.get('/daily-logs/active-blockers', authenticateToken, getActiveBlockers);
router.get('/projects/:id/matrix', authenticateToken, requirePM, getProjectMatrix);
router.get('/matrix/fleet', authenticateToken, requirePM, getFleetMatrix);

// --- Multi-Dimensional AI Summary Engine & Executive Sprint Report ---
router.post('/ai/summarize', authenticateToken, requirePM, aiRateLimiter, generateSummary);
router.post('/projects/:id/executive-sprint-report', authenticateToken, requirePM, aiRateLimiter, generateExecutiveReport);

// --- Role-Scoped Conversational AI Copilots ---
router.post('/copilot/employee', authenticateToken, aiRateLimiter, handleEmployeeCopilot);
router.post('/copilot/pm', authenticateToken, requirePM, aiRateLimiter, handlePMCopilot);
router.post('/copilot/superuser', authenticateToken, requireSuperuser, aiRateLimiter, handleSuperuserCopilot);

export default router;
