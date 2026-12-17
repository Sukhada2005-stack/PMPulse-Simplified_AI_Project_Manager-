import Database from 'better-sqlite3';
import bcrypt from 'bcryptjs';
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
  if (!auditCols.includes('organization_id')) {
    db.exec('ALTER TABLE audit_logs ADD COLUMN organization_id INTEGER');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_audit_logs_manager_id ON audit_logs(manager_id)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_audit_logs_organization_id ON audit_logs(organization_id)');
} catch (e) {
  console.error('Migration notice (audit_logs table):', e.message);
}

// Migration: Multi-Tenant Organization & Superusers architecture + 'admin' role support
try {
  db.exec(`
    CREATE TABLE IF NOT EXISTS organization (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      primary_domains TEXT NOT NULL,
      data_residency TEXT NOT NULL,
      company_size TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      created_by INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS superusers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      organization_id INTEGER NOT NULL,
      user_id INTEGER UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      gmail_id TEXT NOT NULL,
      contact TEXT NOT NULL,
      designation TEXT NOT NULL,
      workspace_email TEXT UNIQUE NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (organization_id) REFERENCES organization(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_superusers_org ON superusers(organization_id);
  `);

  // Check if users table allows 'admin' in CHECK constraint and includes organization_id
  const usersSqlRow = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'").get();
  const usersTableCols = db.pragma('table_info(users)').map(c => c.name);
  const needsUsersRebuild =
    !usersSqlRow?.sql?.includes("'admin'") ||
    !usersTableCols.includes('organization_id');

  if (needsUsersRebuild) {
    db.pragma('foreign_keys = OFF');
    const rebuildUsersTx = db.transaction(() => {
      db.exec(`
        CREATE TABLE users_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          email TEXT UNIQUE NOT NULL,
          gmail_id TEXT,
          password_hash TEXT NOT NULL,
          full_name TEXT NOT NULL,
          dob DATE,
          hometown TEXT,
          role_title TEXT NOT NULL,
          employment_type TEXT DEFAULT 'Full Time Contributor',
          salary REAL,
          user_type TEXT CHECK(user_type IN ('admin', 'superuser', 'pm', 'employee')) NOT NULL DEFAULT 'employee',
          status TEXT NOT NULL DEFAULT 'active',
          is_first_login INTEGER NOT NULL DEFAULT 0,
          avatar_url TEXT,
          manager_id INTEGER,
          organization_id INTEGER,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (manager_id) REFERENCES users(id) ON DELETE CASCADE,
          FOREIGN KEY (organization_id) REFERENCES organization(id) ON DELETE CASCADE
        )
      `);

      const hasOrgCol = usersTableCols.includes('organization_id');
      db.exec(`
        INSERT INTO users_new (
          id, email, gmail_id, password_hash, full_name, dob, hometown, role_title,
          employment_type, salary, user_type, status, is_first_login, avatar_url,
          manager_id, organization_id, created_at
        )
        SELECT
          id, email, gmail_id, password_hash, full_name, dob, hometown, role_title,
          COALESCE(employment_type, 'Full Time Contributor'), salary, user_type,
          COALESCE(status, 'active'), COALESCE(is_first_login, 0), avatar_url,
          manager_id, ${hasOrgCol ? 'organization_id' : 'NULL'}, created_at
        FROM users
      `);

      db.exec('DROP TABLE users');
      db.exec('ALTER TABLE users_new RENAME TO users');
      db.exec('CREATE INDEX IF NOT EXISTS idx_users_organization ON users(organization_id)');
    });
    rebuildUsersTx();
    db.pragma('foreign_keys = ON');
  } else {
    db.exec('CREATE INDEX IF NOT EXISTS idx_users_organization ON users(organization_id)');
  }

  // Ensure projects.organization_id exists
  const projectCols = db.pragma('table_info(projects)').map(c => c.name);
  if (!projectCols.includes('organization_id')) {
    db.exec('ALTER TABLE projects ADD COLUMN organization_id INTEGER');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_projects_organization ON projects(organization_id)');

  // Backfill pre-existing single-tenant data safely into a default organization so live data stays intact
  const orgCount = db.prepare('SELECT COUNT(*) as c FROM organization').get()?.c || 0;
  const legacyUserCount = db.prepare("SELECT COUNT(*) as c FROM users WHERE user_type != 'admin' AND organization_id IS NULL").get()?.c || 0;
  if (orgCount === 0 && legacyUserCount > 0) {
    const defaultOrg = db.prepare(`
      INSERT INTO organization (name, primary_domains, data_residency, company_size, status)
      VALUES (?, ?, ?, ?, ?)
    `).run('Acube AI Workspace', '@pulsepm.internal', 'India / Mumbai (ap-south-1)', '51-200 employees', 'active');
    const defaultOrgId = defaultOrg.lastInsertRowid;

    db.prepare("UPDATE users SET organization_id = ? WHERE user_type != 'admin' AND organization_id IS NULL").run(defaultOrgId);
    db.prepare("UPDATE projects SET organization_id = ? WHERE organization_id IS NULL").run(defaultOrgId);
    db.prepare("UPDATE audit_logs SET organization_id = ? WHERE organization_id IS NULL").run(defaultOrgId);
  }

  // Ensure any existing superuser rows with an organization_id are linked inside superusers table
  const existingSuperusers = db.prepare(`
    SELECT u.id, u.full_name, u.gmail_id, u.email, u.role_title, u.organization_id
    FROM users u
    LEFT JOIN superusers s ON s.user_id = u.id
    WHERE u.user_type = 'superuser' AND u.organization_id IS NOT NULL AND s.id IS NULL
  `).all();
  if (existingSuperusers.length > 0) {
    const insertSuRecord = db.prepare(`
      INSERT OR IGNORE INTO superusers (organization_id, user_id, full_name, gmail_id, contact, designation, workspace_email)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    existingSuperusers.forEach((su) => {
      insertSuRecord.run(
        su.organization_id,
        su.id,
        su.full_name,
        su.gmail_id || su.email,
        'Not Provided',
        su.role_title || 'System Superuser',
        su.email
      );
    });
  }

  // Ensure Platform Admin account (adminUser@pulsepm.internal) exists without forced first-login password reset
  const adminEmail = 'adminUser@pulsepm.internal';
  const adminPassHash = bcrypt.hashSync(process.env.ADMIN_PASSWORD || 'PMPulseAdmin', 10);
  const existingAdminUser = db.prepare("SELECT id FROM users WHERE LOWER(TRIM(email)) = LOWER(?)").get(adminEmail);

  if (!existingAdminUser) {
    const legacyAdminRow = db.prepare("SELECT id FROM users WHERE LOWER(TRIM(email)) = 'platform.admin@pulsepm.internal' AND user_type = 'admin'").get();
    if (legacyAdminRow) {
      db.prepare(`
        UPDATE users
        SET email = ?, gmail_id = ?, password_hash = ?, is_first_login = 0, status = 'active'
        WHERE id = ?
      `).run(adminEmail, adminEmail, adminPassHash, legacyAdminRow.id);
    } else {
      db.prepare(`
        INSERT INTO users (email, gmail_id, password_hash, full_name, role_title, user_type, status, is_first_login, organization_id)
        VALUES (?, ?, ?, ?, ?, 'admin', 'active', 0, NULL)
      `).run(
        adminEmail,
        adminEmail,
        adminPassHash,
        'Platform Administrator',
        'Platform Admin'
      );
    }
  } else {
    db.prepare(`
      UPDATE users
      SET is_first_login = 0
      WHERE id = ? AND is_first_login != 0
    `).run(existingAdminUser.id);
  }
} catch (e) {
  db.pragma('foreign_keys = ON');
  console.error('Migration notice (organization/superusers multi-tenancy):', e.message);
}

// Migration: Ensure sprint_archives table exists for immutable sprint velocity history
try {
  db.exec(`
    CREATE TABLE IF NOT EXISTS sprint_archives (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL,
      sprint_number INTEGER NOT NULL,
      sprint_name TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      start_date_iso TEXT,
      end_date_iso TEXT,
      completed_at TEXT NOT NULL,
      duration_days INTEGER NOT NULL DEFAULT 0,
      planned_tasks INTEGER NOT NULL DEFAULT 0,
      completed_tasks INTEGER NOT NULL DEFAULT 0,
      rollover_tasks INTEGER NOT NULL DEFAULT 0,
      completion_pct REAL NOT NULL DEFAULT 0,
      completion_mode TEXT NOT NULL DEFAULT 'manual',
      completed_by_id INTEGER,
      completed_by_name TEXT,
      tasks_snapshot_json TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_sprint_archives_project ON sprint_archives(project_id, sprint_number DESC);
  `);
} catch (e) {
  console.error('Migration notice (sprint_archives table):', e.message);
}

// Migration: Ensure ai_usage_logs table exists for organization-wise AI metering
try {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ai_usage_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      organization_id INTEGER,
      user_id INTEGER,
      user_type TEXT,
      feature TEXT NOT NULL,
      model_name TEXT,
      api_key_fingerprint TEXT,
      api_key_masked TEXT,
      prompt_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      total_tokens INTEGER NOT NULL DEFAULT 0,
      latency_ms INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'success',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (organization_id) REFERENCES organization(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ai_usage_org_date ON ai_usage_logs(organization_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_ai_usage_feature ON ai_usage_logs(feature, organization_id);
  `);
} catch (e) {
  console.error('Migration notice (ai_usage_logs table):', e.message);
}

export default db;
