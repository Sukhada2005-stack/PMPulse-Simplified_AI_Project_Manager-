import db from '../db/database.js';

export function formatActorRole(userType) {
  const norm = String(userType || '').trim().toLowerCase();
  if (norm === 'superuser') return 'Superuser';
  if (norm === 'pm') return 'PM';
  return 'Contributor';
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
}) {
  try {
    const actorId = actor?.id ?? null;
    const actorName = String(actor?.full_name || actor?.email || 'System').trim();
    const actorRole = formatActorRole(actor?.user_type);
    const detailsJson = details ? JSON.stringify(details) : null;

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
        details
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
      detailsJson
    );
  } catch (err) {
    console.error('Failed to record audit log entry:', err);
  }
}
