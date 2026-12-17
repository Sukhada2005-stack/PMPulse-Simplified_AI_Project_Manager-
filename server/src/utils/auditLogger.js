import db from '../db/database.js';

export function formatActorRole(userType) {
  const norm = String(userType || '').trim().toLowerCase();
  if (norm === 'admin') return 'Admin';
  if (norm === 'superuser') return 'Superuser';
  if (norm === 'pm') return 'PM';
  return 'Contributor';
}

const AUDIT_FIELD_LABELS = {
  status: 'status',
  'full name': 'full name',
  name: 'full name',
  email: 'work email',
  'role title': 'designation',
  role: 'role',
  designation: 'designation',
  'job type': 'job type',
  salary: 'salary',
  'home town': 'hometown',
  hometown: 'hometown',
  dob: 'date of birth',
  gmailid: 'personal Gmail ID',
  'personal gmailid': 'personal Gmail ID',
  'user role': 'system role',
  'reporting manager': 'reporting manager',
  title: 'title',
  priority: 'priority',
  category: 'category',
  assignee: 'assignee',
  'due date': 'due date',
  'start date': 'start date',
  'end date': 'end date',
};

const EMPTY_VALUE_TOKENS = new Set(['', 'null', 'not set', '—', '-']);

function formatAuditActorLabel(actor, fallbackName = 'System') {
  const name = String(actor?.full_name || actor?.email || fallbackName).trim();
  const role = formatActorRole(actor?.user_type);
  return `${name} (${role})`;
}

function formatAuditFieldName(field) {
  const raw = String(field || '').trim();
  if (!raw) return 'field';
  return AUDIT_FIELD_LABELS[raw.toLowerCase()] || raw.toLowerCase();
}

function formatAuditFieldValue(field, value) {
  if (value === null || value === undefined) return '"not set"';
  const raw = String(value).trim();
  const lower = raw.toLowerCase();
  if (EMPTY_VALUE_TOKENS.has(lower)) return '"not set"';

  if (String(field || '').trim().toLowerCase() === 'status') {
    if (lower === 'active') return '"Active"';
    if (lower === 'inactive') return '"Inactive"';
  }

  return `"${raw}"`;
}

function formatPossessiveName(name) {
  const trimmed = String(name || 'User').trim();
  return /[sS]$/.test(trimmed) ? `${trimmed}'` : `${trimmed}'s`;
}

function joinEnglishClauses(clauses) {
  if (clauses.length === 0) return '';
  if (clauses.length === 1) return clauses[0];
  if (clauses.length === 2) return `${clauses[0]} and ${clauses[1]}`;
  return `${clauses.slice(0, -1).join(', ')}, and ${clauses[clauses.length - 1]}`;
}

function buildFieldChangeSummary(resolvedActor, entityLabel, targetName, changes) {
  if (!Array.isArray(changes) || changes.length === 0) {
    return `${resolvedActor} updated ${entityLabel} ${targetName}.`;
  }
  if (changes.length === 1) {
    const chg = changes[0];
    const fieldName = formatAuditFieldName(chg.field);
    const oldVal = formatAuditFieldValue(chg.field, chg.oldValue);
    const newVal = formatAuditFieldValue(chg.field, chg.newValue);
    const verb = fieldName === 'status' ? 'changed' : 'updated';
    return `${resolvedActor} ${verb} ${entityLabel} ${formatPossessiveName(targetName)} ${fieldName} from ${oldVal} to ${newVal}.`;
  }
  const clauses = changes.map((chg) => {
    const fieldName = formatAuditFieldName(chg.field);
    const oldVal = formatAuditFieldValue(chg.field, chg.oldValue);
    const newVal = formatAuditFieldValue(chg.field, chg.newValue);
    return `${fieldName} from ${oldVal} to ${newVal}`;
  });
  return `${resolvedActor} updated ${entityLabel} ${targetName} by changing ${joinEnglishClauses(clauses)}.`;
}

/**
 * Build a complete, grammatically proper English sentence describing any audit log action.
 */
export function buildAuditEventSummary({
  actionType,
  actor,
  fallbackActorName = 'System',
  targetName,
  projectTitle,
  memberName,
  taskTitle,
  docName,
  extraText,
  changes,
}) {
  const resolvedActor = formatAuditActorLabel(actor, fallbackActorName);
  const pmName = String(targetName || 'Project Manager').trim();
  const resolvedProject = String(projectTitle || targetName || 'Untitled Project').trim();
  const resolvedMember = String(memberName || targetName || 'Member').trim();
  const resolvedTask = String(taskTitle || targetName || 'Untitled Task').trim();
  const resolvedDoc = String(docName || targetName || 'Document').trim();

  switch (actionType) {
    case 'ORGANIZATION_CREATED':
      return `${resolvedActor} created organization workspace "${targetName}".`;
    case 'ORGANIZATION_UPDATED':
      return buildFieldChangeSummary(resolvedActor, 'organization', targetName, changes);
    case 'SUPERUSER_CREATED':
      return `${resolvedActor} provisioned Superuser ${pmName} for organization "${resolvedProject}".`;
    case 'PM_CREATED':
      return `${resolvedActor} created a new Project Manager profile for ${pmName}.`;
    case 'PM_REMOVED':
      return `${resolvedActor} permanently removed Project Manager ${pmName} from the organization.`;
    case 'PM_UPDATED':
      return buildFieldChangeSummary(resolvedActor, 'Project Manager', pmName, changes);
    case 'WORKFORCE_CREATED':
      return `${resolvedActor} added ${resolvedMember} to the Organization Workforce directory.`;
    case 'WORKFORCE_UPDATED':
      return buildFieldChangeSummary(resolvedActor, 'workforce member', resolvedMember, changes);
    case 'WORKFORCE_REMOVED':
      return `${resolvedActor} permanently removed ${resolvedMember} from the organization workforce.`;
    case 'CONTRIBUTOR_ONBOARDED':
      return `${resolvedActor} onboarded new contributor ${resolvedMember} into their Workforce Directory.`;
    case 'CONTRIBUTOR_ASSIGNED':
      return `${resolvedActor} added contributor ${resolvedMember} from Organization Workforce to their Workforce Directory.`;
    case 'CONTRIBUTOR_UPDATED':
      return buildFieldChangeSummary(resolvedActor, 'contributor', resolvedMember, changes);
    case 'CONTRIBUTOR_REMOVED':
      return `${resolvedActor} removed contributor ${resolvedMember} from their Workforce Directory.`;
    case 'WARNING_SENT':
      return `${resolvedActor} issued a warning to ${resolvedMember} regarding the project "${resolvedProject}".`;
    case 'PROJECT_CREATED':
      return `${resolvedActor} created a new project "${resolvedProject}".`;
    case 'PROJECT_UPDATED': {
      if (!Array.isArray(changes) || changes.length === 0) {
        return `${resolvedActor} updated the project "${resolvedProject}".`;
      }
      const clauses = changes.map((chg) => {
        const fieldName = formatAuditFieldName(chg.field);
        const oldVal = formatAuditFieldValue(chg.field, chg.oldValue);
        const newVal = formatAuditFieldValue(chg.field, chg.newValue);
        return `${fieldName} from ${oldVal} to ${newVal}`;
      });
      return `${resolvedActor} updated the project "${resolvedProject}" by changing ${joinEnglishClauses(clauses)}.`;
    }
    case 'PROJECT_DELETED':
      return `${resolvedActor} permanently deleted the project "${resolvedProject}".`;
    case 'MEMBER_ADDED':
      return `${resolvedActor} added ${resolvedMember} to the project "${resolvedProject}".`;
    case 'MEMBER_REMOVED':
      return `${resolvedActor} removed ${resolvedMember} from the project "${resolvedProject}".`;
    case 'TASK_CREATED':
      return `${resolvedActor} created the task "${resolvedTask}" in the project "${resolvedProject}".`;
    case 'TASK_UPDATED': {
      if (!Array.isArray(changes) || changes.length === 0) {
        return `${resolvedActor} updated the task "${resolvedTask}" in the project "${resolvedProject}".`;
      }
      const clauses = changes.map((chg) => {
        const fieldName = formatAuditFieldName(chg.field);
        const oldVal = formatAuditFieldValue(chg.field, chg.oldValue);
        const newVal = formatAuditFieldValue(chg.field, chg.newValue);
        return `${fieldName} from ${oldVal} to ${newVal}`;
      });
      return `${resolvedActor} updated the task "${resolvedTask}" in the project "${resolvedProject}" by changing ${joinEnglishClauses(clauses)}.`;
    }
    case 'TASK_DELETED':
      return `${resolvedActor} deleted the task "${resolvedTask}" from the project "${resolvedProject}".`;
    case 'TASKS_IMPORTED':
      return `${resolvedActor} imported ${extraText || 'tasks'} into the project "${resolvedProject}".`;
    case 'DOCUMENT_UPLOADED':
      return `${resolvedActor} uploaded the document "${resolvedDoc}" to the project "${resolvedProject}".`;
    case 'DOCUMENT_DELETED':
      return `${resolvedActor} deleted the document "${resolvedDoc}" from the project "${resolvedProject}".`;
    case 'DAILY_LOG_SUBMITTED':
      return `${resolvedActor} logged daily progress on "${resolvedTask}" in the project "${resolvedProject}".`;
    case 'BLOCKER_REPORTED':
      return `${resolvedActor} reported a blocker on "${resolvedTask}" in the project "${resolvedProject}".`;
    case 'PROFILE_UPDATED':
      return `${resolvedActor} updated their personal profile details.`;
    case 'PASSWORD_CHANGED':
      return `${resolvedActor} updated their account password.`;
    default:
      return `${resolvedActor} updated ${pmName}.`;
  }
}

/**
 * Append an immutable entry into audit_logs.
 * Readable actor/target names are stored as snapshots so records remain intact even after deletions.
 */
export function recordAuditLog({
  actor,
  actionType,
  actionLabel,
  actionCategory,
  targetType,
  targetId = null,
  targetName,
  summary,
  details = null,
  managerId = null,
  organizationId = null,
}) {
  try {
    const actorId = actor?.id ?? null;
    const actorName = String(actor?.full_name || actor?.email || 'System').trim();
    const actorRole = formatActorRole(actor?.user_type);
    const detailsJson = details ? JSON.stringify(details) : null;
    const resolvedManagerId = managerId != null ? Number(managerId) : null;
    let resolvedOrganizationId = organizationId != null
      ? Number(organizationId)
      : (actor?.organization_id != null ? Number(actor.organization_id) : null);

    if (resolvedOrganizationId == null && resolvedManagerId != null) {
      const mgrRow = db.prepare('SELECT organization_id FROM users WHERE id = ?').get(resolvedManagerId);
      if (mgrRow?.organization_id != null) {
        resolvedOrganizationId = Number(mgrRow.organization_id);
      }
    }

    db.prepare(`
      INSERT INTO audit_logs (
        actor_id,
        actor_name,
        actor_role,
        action_type,
        action_label,
        action_category,
        target_type,
        target_id,
        target_name,
        summary,
        details,
        manager_id,
        organization_id
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      actorId,
      actorName,
      actorRole,
      String(actionType),
      String(actionLabel),
      String(actionCategory),
      String(targetType),
      targetId != null ? Number(targetId) : null,
      String(targetName || 'Unknown').trim(),
      String(summary).trim(),
      detailsJson,
      resolvedManagerId,
      resolvedOrganizationId
    );
  } catch (err) {
    console.error('Failed to record audit log entry:', err);
  }
}
