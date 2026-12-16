import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const dbPath = path.resolve(__dirname, '../../data.db');
const db = new Database(dbPath);

// Enable foreign keys and WAL mode for high concurrency
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

const schemaPath = path.resolve(__dirname, 'schema.sql');
const schema = fs.readFileSync(schemaPath, 'utf8');
db.exec(schema);

// Migration: Ensure projects table has priority column
try {
  const pragma = db.pragma('table_info(projects)');
  const hasPriority = pragma.some(col => col.name === 'priority');
  if (!hasPriority) {
    db.exec("ALTER TABLE projects ADD COLUMN priority TEXT DEFAULT 'Medium'");
  }
} catch (e) {
  console.error('Migration notice (projects.priority):', e.message);
}

// Migration: Ensure projects table has category and sprint_config columns
try {
  const pragma = db.pragma('table_info(projects)');
  const hasCategory = pragma.some(col => col.name === 'category');
  if (!hasCategory) {
    db.exec("ALTER TABLE projects ADD COLUMN category TEXT DEFAULT 'General'");
  }
  const hasSprintConfig = pragma.some(col => col.name === 'sprint_config');
  if (!hasSprintConfig) {
    db.exec("ALTER TABLE projects ADD COLUMN sprint_config TEXT");
  }
} catch (e) {
  console.error('Migration notice (projects.category/sprint_config):', e.message);
}

// Migration: Ensure tasks table has priority, type, due_date, task_key, sprint_scope columns
try {
  const taskCols = db.pragma('table_info(tasks)').map(col => col.name);
  if (!taskCols.includes('priority')) {
    db.exec("ALTER TABLE tasks ADD COLUMN priority TEXT DEFAULT 'Medium'");
  }
  if (!taskCols.includes('type')) {
    db.exec("ALTER TABLE tasks ADD COLUMN type TEXT DEFAULT 'Task'");
  }
  if (!taskCols.includes('due_date')) {
    db.exec("ALTER TABLE tasks ADD COLUMN due_date DATE");
  }
  if (!taskCols.includes('task_key')) {
    db.exec("ALTER TABLE tasks ADD COLUMN task_key TEXT");
  }
  if (!taskCols.includes('sprint_scope')) {
    db.exec("ALTER TABLE tasks ADD COLUMN sprint_scope TEXT DEFAULT 'overall'");
  }
} catch (e) {
  console.error('Migration notice (tasks columns):', e.message);
}

// Migration: Ensure users table has employment_type, dob, hometown, salary, gmail_id columns
try {
  const userCols = db.pragma('table_info(users)').map(col => col.name);
  if (!userCols.includes('employment_type')) {
    db.exec("ALTER TABLE users ADD COLUMN employment_type TEXT DEFAULT 'Full Time Contributor'");
  }
  if (!userCols.includes('dob')) {
    db.exec("ALTER TABLE users ADD COLUMN dob DATE");
  }
  if (!userCols.includes('hometown')) {
    db.exec("ALTER TABLE users ADD COLUMN hometown TEXT");
  }
  if (!userCols.includes('salary')) {
    db.exec("ALTER TABLE users ADD COLUMN salary REAL");
  }
  if (!userCols.includes('gmail_id')) {
    db.exec("ALTER TABLE users ADD COLUMN gmail_id TEXT");
  }
} catch (e) {
  console.error('Migration notice (users HR columns):', e.message);
}

// Migration: Ensure user_profiles table exists
try {
  db.exec(`
    CREATE TABLE IF NOT EXISTS user_profiles (
      user_id INTEGER PRIMARY KEY,
      full_name TEXT,
      role_title TEXT,
      experience TEXT,
      about TEXT,
      resume_name TEXT,
      resume_data TEXT,
      resume_type TEXT,
      resume_size TEXT,
      skills TEXT,
      avatar_url TEXT,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `);

  // Migrate missing columns if table already existed
  const tableCols = db.prepare("PRAGMA table_info(user_profiles)").all();
  if (!tableCols.some(c => c.name === 'resume_data')) {
    db.exec("ALTER TABLE user_profiles ADD COLUMN resume_data TEXT");
  }
  if (!tableCols.some(c => c.name === 'resume_type')) {
    db.exec("ALTER TABLE user_profiles ADD COLUMN resume_type TEXT");
  }
  if (!tableCols.some(c => c.name === 'resume_size')) {
    db.exec("ALTER TABLE user_profiles ADD COLUMN resume_size TEXT");
  }
} catch (e) {
  console.error('Migration notice (user_profiles table):', e.message);
}

// Migration: Ensure pm_workforce table exists and is backfilled from users.manager_id
try {
  db.exec(`
    CREATE TABLE IF NOT EXISTS pm_workforce (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      manager_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      added_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(manager_id, user_id),
      FOREIGN KEY (manager_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_pm_workforce_manager ON pm_workforce(manager_id);
    CREATE INDEX IF NOT EXISTS idx_pm_workforce_user ON pm_workforce(user_id);
  `);

  db.exec(`
    INSERT OR IGNORE INTO pm_workforce (manager_id, user_id)
    SELECT manager_id, id
    FROM users
    WHERE user_type = 'employee' AND manager_id IS NOT NULL
  `);
} catch (e) {
  console.error('Migration notice (pm_workforce table):', e.message);
}

// Migration: Ensure immutable audit_logs table exists with canonical schema
try {
  const existingCols = db.pragma('table_info(audit_logs)');
  const needsRebuild =
    existingCols.length > 0 &&
    (
      !existingCols.some(c => c.name === 'action_category') ||
      !existingCols.some(c => c.name === 'summary') ||
      existingCols.some(c => c.name === 'action' && c.notnull === 1)
    );

  if (needsRebuild) {
    const migrateAuditTx = db.transaction(() => {
      db.exec('ALTER TABLE audit_logs RENAME TO audit_logs_legacy');
      db.exec(`
        CREATE TABLE audit_logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          actor_id INTEGER,
          actor_name TEXT NOT NULL,
          actor_role TEXT NOT NULL,
          action_type TEXT NOT NULL,
          action_label TEXT NOT NULL,
          action_category TEXT CHECK(action_category IN ('created', 'updated', 'deleted')) NOT NULL,
          target_type TEXT NOT NULL,
          target_id INTEGER,
          target_name TEXT NOT NULL,
          summary TEXT NOT NULL,
          details TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
      `);

      const legacyRows = db.prepare(`
        SELECT * FROM audit_logs_legacy
        WHERE COALESCE(action, '') != 'test.action'
          AND COALESCE(user_agent, '') != 'TestAgent/1.0'
      `).all();

      const insertMigrated = db.prepare(`
        INSERT INTO audit_logs (
          actor_id, actor_name, actor_role, action_type, action_label,
          action_category, target_type, target_id, target_name, summary, details, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      legacyRows.forEach(r => {
        const rawAction = String(r.action || '').toLowerCase();
        const category = rawAction.includes('delete') || rawAction.includes('remove')
          ? 'deleted'
          : rawAction.includes('update') || rawAction.includes('edit')
            ? 'updated'
            : 'created';
        const label = category === 'deleted' ? 'Removed' : category === 'updated' ? 'Updated' : 'Created';
        const target = r.entity_label || `${r.entity_type || 'Entity'} #${r.entity_id || ''}`;
        const actorRole = String(r.actor_role || '').toLowerCase() === 'superuser'
          ? 'Superuser'
          : String(r.actor_role || '').toLowerCase() === 'pm'
            ? 'PM'
            : 'Contributor';

        insertMigrated.run(
          r.actor_id ?? null,
          r.actor_name || 'System',
          actorRole,
          String(r.action || 'EVENT').toUpperCase().replace(/\./g, '_'),
          label,
          category,
          r.entity_type || 'System',
          r.entity_id ?? null,
          target,
          `${r.actor_name || 'System'} (${actorRole}) ${label.toLowerCase()} ${target}`,
          r.changes_json || null,
          r.created_at
        );
      });

      db.exec('DROP TABLE audit_logs_legacy');
    });
    migrateAuditTx();
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_id INTEGER,
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action_type TEXT NOT NULL,
      action_label TEXT NOT NULL,
      action_category TEXT CHECK(action_category IN ('created', 'updated', 'deleted')) NOT NULL,
      target_type TEXT NOT NULL,
      target_id INTEGER,
      target_name TEXT NOT NULL,
      summary TEXT NOT NULL,
      details TEXT,
      manager_id INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs(actor_name);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_action_category ON audit_logs(action_category);
  `);

  const auditCols = db.pragma('table_info(audit_logs)').map(c => c.name);
  if (!auditCols.includes('manager_id')) {
    db.exec('ALTER TABLE audit_logs ADD COLUMN manager_id INTEGER');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_audit_logs_manager_id ON audit_logs(manager_id)');
} catch (e) {
  console.error('Migration notice (audit_logs table):', e.message);
}

export default db;
