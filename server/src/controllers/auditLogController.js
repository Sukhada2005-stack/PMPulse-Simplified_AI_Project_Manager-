import db from '../db/database.js';

/**
 * Read-only Audit Log query endpoint (Superuser only).
 * Supports search, date filtering, actor filtering, action category/label filtering, and pagination.
 * No edit or delete endpoints exist — audit_logs are strictly append-only.
 */
export const getAuditLogs = (req, res) => {
  try {
    const {
      search = '',
      date = '',
      dateFrom = '',
      dateTo = '',
      actor = '',
      action = '',
      limit = '25',
      offset = '0',
      exportAll = 'false',
      tzOffsetMinutes,
    } = req.query;

    const isExportAll = String(exportAll).toLowerCase() === 'true';
    const parsedLimit = isExportAll ? 5000 : Math.min(Math.max(parseInt(limit, 10) || 25, 1), 100);
    const parsedOffset = isExportAll ? 0 : Math.max(parseInt(offset, 10) || 0, 0);

    // Convert SQLite UTC created_at to caller's local calendar date for accurate date filtering
    let tzModifier = 'localtime';
    if (tzOffsetMinutes !== undefined && tzOffsetMinutes !== '') {
      const tzNum = Number(tzOffsetMinutes);
      if (Number.isFinite(tzNum) && Math.abs(tzNum) <= 840) {
        const shiftMins = Math.trunc(-tzNum);
        tzModifier = `${shiftMins >= 0 ? '+' : ''}${shiftMins} minutes`;
      }
    }

    const conditions = [];
    const params = [];

    const cleanSearch = String(search || '').trim();
    if (cleanSearch) {
      const likeTerm = `%${cleanSearch}%`;
      conditions.push(`(
        LOWER(actor_name) LIKE LOWER(?) OR
        LOWER(actor_role) LIKE LOWER(?) OR
        LOWER(action_label) LIKE LOWER(?) OR
        LOWER(target_type) LIKE LOWER(?) OR
        LOWER(target_name) LIKE LOWER(?) OR
        LOWER(summary) LIKE LOWER(?) OR
        LOWER(COALESCE(details, '')) LIKE LOWER(?)
      )`);
      params.push(likeTerm, likeTerm, likeTerm, likeTerm, likeTerm, likeTerm, likeTerm);
    }

    const cleanActor = String(actor || '').trim();
    if (cleanActor && cleanActor.toLowerCase() !== 'all') {
      conditions.push('actor_name = ?');
      params.push(cleanActor);
    }

    const cleanAction = String(action || '').trim().toLowerCase();
    if (cleanAction && cleanAction !== 'all') {
      if (['created', 'updated', 'deleted'].includes(cleanAction)) {
        conditions.push('action_category = ?');
        params.push(cleanAction);
      } else {
        conditions.push('LOWER(action_label) = ?');
        params.push(cleanAction);
      }
    }

    const cleanDate = String(date || '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      conditions.push(`DATE(datetime(created_at, ?)) = ?`);
      params.push(tzModifier, cleanDate);
    } else {
      const cleanFrom = String(dateFrom || '').trim();
      const cleanTo = String(dateTo || '').trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(cleanFrom)) {
        conditions.push(`DATE(datetime(created_at, ?)) >= ?`);
        params.push(tzModifier, cleanFrom);
      }
      if (/^\d{4}-\d{2}-\d{2}$/.test(cleanTo)) {
        conditions.push(`DATE(datetime(created_at, ?)) <= ?`);
        params.push(tzModifier, cleanTo);
      }
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const totalRow = db.prepare(`SELECT COUNT(*) as total FROM audit_logs ${whereClause}`).get(...params);
    const total = totalRow?.total || 0;

    const rows = db.prepare(`
      SELECT
        id,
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
        created_at
      FROM audit_logs
      ${whereClause}
      ORDER BY created_at DESC, id DESC
      LIMIT ? OFFSET ?
    `).all(...params, parsedLimit, parsedOffset);

    const parsedLogs = rows.map(r => {
      let parsedDetails = null;
      if (r.details) {
        try {
          parsedDetails = JSON.parse(r.details);
        } catch {
          parsedDetails = { raw: r.details };
        }
      }
      return {
        ...r,
        details: parsedDetails,
      };
    });

    const actors = db.prepare(`
      SELECT DISTINCT actor_name
      FROM audit_logs
      ORDER BY actor_name ASC
    `).all().map(a => a.actor_name);

    res.json({
      logs: parsedLogs,
      total,
      hasMore: parsedOffset + parsedLogs.length < total,
      actors,
    });
  } catch (err) {
    console.error('Get audit logs error:', err);
    res.status(500).json({ error: err.message });
  }
};
