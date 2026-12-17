import bcrypt from 'bcryptjs';
import db from '../db/database.js';
import { recordAuditLog, buildAuditEventSummary } from '../utils/auditLogger.js';
import { sendSuperuserCredentialsEmail } from '../utils/mailer.js';

const EMAIL_FORMAT_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * List all tenant organizations registered on PulsePM with aggregate seat & project metrics.
 */
export const getOrganizations = (req, res) => {
  try {
    const organizations = db.prepare(`
      SELECT
        o.id,
        o.name,
        o.primary_domains,
        o.data_residency,
        o.company_size,
        o.status,
        o.created_by,
        o.created_at,
        (SELECT COUNT(*) FROM superusers s WHERE s.organization_id = o.id) AS superuser_count,
        (SELECT COUNT(*) FROM users u WHERE u.organization_id = o.id AND u.user_type = 'pm') AS pm_count,
        (SELECT COUNT(*) FROM users u WHERE u.organization_id = o.id AND u.user_type = 'employee') AS contributor_count,
        (SELECT COUNT(*) FROM projects p WHERE p.organization_id = o.id) AS project_count,
        (
          SELECT GROUP_CONCAT(s.full_name, ', ')
          FROM superusers s
          WHERE s.organization_id = o.id
        ) AS superuser_names
      FROM organization o
      ORDER BY o.created_at DESC, o.id DESC
    `).all();

    const summary = {
      total_organizations: organizations.length,
      active_organizations: organizations.filter(o => String(o.status || 'active').toLowerCase() === 'active').length,
      total_superusers: organizations.reduce((acc, o) => acc + Number(o.superuser_count || 0), 0),
      total_pms: organizations.reduce((acc, o) => acc + Number(o.pm_count || 0), 0),
      total_contributors: organizations.reduce((acc, o) => acc + Number(o.contributor_count || 0), 0),
      total_projects: organizations.reduce((acc, o) => acc + Number(o.project_count || 0), 0),
    };

    res.json({ organizations, summary });
  } catch (err) {
    console.error('Get organizations error:', err);
    res.status(500).json({ error: err.message });
  }
};

/**
 * Retrieve complete details for one organization, including all linked superusers and usage metrics.
 */
export const getOrganizationDetails = (req, res) => {
  try {
    const orgId = parseInt(req.params.id, 10);
    if (!Number.isInteger(orgId) || orgId <= 0) {
      return res.status(400).json({ error: 'Invalid organization ID' });
    }

    const organization = db.prepare(`
      SELECT
        o.*,
        (SELECT COUNT(*) FROM superusers s WHERE s.organization_id = o.id) AS superuser_count,
        (SELECT COUNT(*) FROM users u WHERE u.organization_id = o.id AND u.user_type = 'pm') AS pm_count,
        (SELECT COUNT(*) FROM users u WHERE u.organization_id = o.id AND u.user_type = 'employee') AS contributor_count,
        (SELECT COUNT(*) FROM projects p WHERE p.organization_id = o.id) AS project_count
      FROM organization o
      WHERE o.id = ?
    `).get(orgId);

    if (!organization) {
      return res.status(404).json({ error: 'Organization not found' });
    }

    const superusers = db.prepare(`
      SELECT
        s.id,
        s.organization_id,
        s.user_id,
        s.full_name,
        s.gmail_id,
        s.contact,
        s.designation,
        s.workspace_email,
        s.created_at,
        COALESCE(u.status, 'active') AS status,
        COALESCE(u.is_first_login, 0) AS is_first_login,
        u.avatar_url
      FROM superusers s
      LEFT JOIN users u ON s.user_id = u.id
      WHERE s.organization_id = ?
      ORDER BY s.created_at ASC, s.id ASC
    `).all(orgId);

    res.json({ organization, superusers });
  } catch (err) {
    console.error('Get organization details error:', err);
    res.status(500).json({ error: err.message });
  }
};

/**
 * Atomically create a new Organization workspace and provision 1+ linked Superuser accounts,
 * then mail workspace login credentials + temporary passwords to each Superuser's GmailId.
 */
export const createOrganizationWorkspace = async (req, res) => {
  try {
    const {
      name,
      primary_domains,
      data_residency,
      company_size,
      superusers,
      login_url,
    } = req.body;

    const cleanOrgName = String(name || '').trim();
    const cleanDomains = String(primary_domains || '').trim();
    const cleanResidency = String(data_residency || '').trim();
    const cleanSize = String(company_size || '').trim();

    if (!cleanOrgName) {
      return res.status(400).json({ error: 'Name of the Organization is required' });
    }
    if (!cleanDomains) {
      return res.status(400).json({ error: 'Primary Domain(s) is required' });
    }
    if (!cleanResidency) {
      return res.status(400).json({ error: 'Data Residency / Region Preference is required' });
    }
    if (!cleanSize) {
      return res.status(400).json({ error: 'Company Size is required' });
    }

    if (!Array.isArray(superusers) || superusers.length === 0) {
      return res.status(400).json({ error: 'At least one Superuser entry is required' });
    }

    const existingOrg = db.prepare('SELECT id FROM organization WHERE LOWER(TRIM(name)) = LOWER(?)').get(cleanOrgName);
    if (existingOrg) {
      return res.status(409).json({ error: `An organization named "${cleanOrgName}" already exists` });
    }

    // Validate all superusers upfront before writing anything to SQLite
    const seenWorkspaceEmails = new Set();
    const sanitizedSuperusers = [];

    for (let i = 0; i < superusers.length; i++) {
      const entry = superusers[i] || {};
      const rowNum = i + 1;
      const fullName = String(entry.full_name || '').trim();
      const gmailId = String(entry.gmail_id || '').trim().toLowerCase();
      const contact = String(entry.contact || '').trim();
      const designation = String(entry.designation || '').trim();
      const workspaceEmail = String(entry.workspace_email || '').trim().toLowerCase();
      const temporaryPassword = String(entry.temporary_password || '').trim();

      if (!fullName || !gmailId || !contact || !designation || !workspaceEmail || !temporaryPassword) {
        return res.status(400).json({
          error: `Superuser #${rowNum}: Name, GmailId, Contact, Designation, Workspace Email ID, and Temporary Password are all required`,
        });
      }
      if (!EMAIL_FORMAT_REGEX.test(gmailId)) {
        return res.status(400).json({
          error: `Superuser #${rowNum}: "${gmailId}" is not a valid GmailId address`,
        });
      }
      if (!EMAIL_FORMAT_REGEX.test(workspaceEmail)) {
        return res.status(400).json({
          error: `Superuser #${rowNum}: "${workspaceEmail}" is not a valid Workspace Email ID`,
        });
      }
      if (temporaryPassword.length < 6) {
        return res.status(400).json({
          error: `Superuser #${rowNum}: Temporary Password must be at least 6 characters long`,
        });
      }
      if (seenWorkspaceEmails.has(workspaceEmail)) {
        return res.status(400).json({
          error: `Duplicate Workspace Email ID "${workspaceEmail}" found in submission`,
        });
      }
      seenWorkspaceEmails.add(workspaceEmail);

      const existingUser = db.prepare('SELECT id FROM users WHERE LOWER(TRIM(email)) = ?').get(workspaceEmail);
      if (existingUser) {
        return res.status(409).json({
          error: `Superuser #${rowNum}: Workspace Email ID "${workspaceEmail}" already exists`,
        });
      }
      const existingSu = db.prepare('SELECT id FROM superusers WHERE LOWER(TRIM(workspace_email)) = ?').get(workspaceEmail);
      if (existingSu) {
        return res.status(409).json({
          error: `Superuser #${rowNum}: Workspace Email ID "${workspaceEmail}" is already assigned`,
        });
      }

      sanitizedSuperusers.push({
        full_name: fullName,
        gmail_id: gmailId,
        contact,
        designation,
        workspace_email: workspaceEmail,
        temporary_password: temporaryPassword,
      });
    }

    let createdOrgId = null;
    const createdSuperuserRecords = [];

    const createWorkspaceTx = db.transaction(() => {
      const orgInsert = db.prepare(`
        INSERT INTO organization (name, primary_domains, data_residency, company_size, status, created_by)
        VALUES (?, ?, ?, ?, 'active', ?)
      `).run(cleanOrgName, cleanDomains, cleanResidency, cleanSize, req.user.id);

      createdOrgId = orgInsert.lastInsertRowid;

      const insertUser = db.prepare(`
        INSERT INTO users (
          email, gmail_id, password_hash, full_name, role_title, employment_type,
          user_type, status, is_first_login, avatar_url, organization_id
        )
        VALUES (?, ?, ?, ?, ?, 'Full Time Contributor', 'superuser', 'active', 1, ?, ?)
      `);

      const insertProfile = db.prepare(`
        INSERT INTO user_profiles (user_id, full_name, role_title, experience, about, resume_name, resume_data, skills, avatar_url)
        VALUES (?, ?, ?, '', '', NULL, NULL, '[]', ?)
      `);

      const insertSuperuser = db.prepare(`
        INSERT INTO superusers (organization_id, user_id, full_name, gmail_id, contact, designation, workspace_email)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);

      sanitizedSuperusers.forEach((su) => {
        const passwordHash = bcrypt.hashSync(su.temporary_password, 10);
        const avatar = `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(su.full_name)}`;
        const userResult = insertUser.run(
          su.workspace_email,
          su.gmail_id,
          passwordHash,
          su.full_name,
          su.designation,
          avatar,
          createdOrgId
        );
        const newUserId = userResult.lastInsertRowid;

        insertProfile.run(newUserId, su.full_name, su.designation, avatar);

        const suResult = insertSuperuser.run(
          createdOrgId,
          newUserId,
          su.full_name,
          su.gmail_id,
          su.contact,
          su.designation,
          su.workspace_email
        );

        createdSuperuserRecords.push({
          id: suResult.lastInsertRowid,
          user_id: newUserId,
          organization_id: createdOrgId,
          full_name: su.full_name,
          gmail_id: su.gmail_id,
          contact: su.contact,
          designation: su.designation,
          workspace_email: su.workspace_email,
          temporary_password: su.temporary_password,
        });
      });
    });

    createWorkspaceTx();

    const resolvedLoginUrl = String(
      login_url ||
      process.env.APP_LOGIN_URL ||
      process.env.FRONTEND_URL ||
      req.headers.origin ||
      'http://72.61.250.112:10050'
    ).trim().replace(/\/+$/, '');

    // Dispatch credential emails in parallel without rolling back database state
    const mailResults = await Promise.all(
      createdSuperuserRecords.map(async (su) => {
        const mailResult = await sendSuperuserCredentialsEmail({
          to: su.gmail_id,
          fullName: su.full_name,
          organizationName: cleanOrgName,
          workEmail: su.workspace_email,
          temporaryPassword: su.temporary_password,
          loginUrl: resolvedLoginUrl,
        });
        return {
          full_name: su.full_name,
          gmail_id: su.gmail_id,
          workspace_email: su.workspace_email,
          ...mailResult,
        };
      })
    );

    const createdOrganization = db.prepare(`
      SELECT
        o.*,
        (SELECT COUNT(*) FROM superusers s WHERE s.organization_id = o.id) AS superuser_count,
        0 AS pm_count,
        0 AS contributor_count,
        0 AS project_count
      FROM organization o
      WHERE o.id = ?
    `).get(createdOrgId);

    const safeSuperusers = createdSuperuserRecords.map(({ temporary_password, ...rest }) => ({
      ...rest,
      status: 'active',
      is_first_login: 1,
    }));

    recordAuditLog({
      actor: req.user,
      actionType: 'ORGANIZATION_CREATED',
      actionLabel: 'Created',
      actionCategory: 'created',
      targetType: 'Organization',
      targetId: createdOrganization.id,
      targetName: createdOrganization.name,
      summary: buildAuditEventSummary({
        actionType: 'ORGANIZATION_CREATED',
        actor: req.user,
        fallbackActorName: 'Admin',
        targetName: createdOrganization.name,
      }),
      details: {
        organization_id: createdOrganization.id,
        primary_domains: createdOrganization.primary_domains,
        data_residency: createdOrganization.data_residency,
        company_size: createdOrganization.company_size,
        superuser_count: safeSuperusers.length,
      },
      organizationId: createdOrganization.id,
    });

    safeSuperusers.forEach((su) => {
      recordAuditLog({
        actor: req.user,
        actionType: 'SUPERUSER_CREATED',
        actionLabel: 'Created',
        actionCategory: 'created',
        targetType: 'Superuser',
        targetId: su.user_id,
        targetName: su.full_name,
        summary: buildAuditEventSummary({
          actionType: 'SUPERUSER_CREATED',
          actor: req.user,
          fallbackActorName: 'Admin',
          targetName: su.full_name,
          projectTitle: createdOrganization.name,
        }),
        details: {
          organization_id: createdOrganization.id,
          workspace_email: su.workspace_email,
          gmail_id: su.gmail_id,
          designation: su.designation,
        },
        organizationId: createdOrganization.id,
      });
    });

    res.status(201).json({
      message: `Organization workspace "${createdOrganization.name}" created with ${safeSuperusers.length} Superuser(s).`,
      organization: createdOrganization,
      superusers: safeSuperusers,
      mail_results: mailResults,
    });
  } catch (err) {
    console.error('Create organization workspace error:', err);
    res.status(500).json({ error: err.message });
  }
};

/**
 * Update an organization workspace's profile details and active/inactive status.
 */
export const updateOrganization = (req, res) => {
  try {
    const orgId = parseInt(req.params.id, 10);
    if (!Number.isInteger(orgId) || orgId <= 0) {
      return res.status(400).json({ error: 'Invalid organization ID' });
    }

    const existing = db.prepare('SELECT * FROM organization WHERE id = ?').get(orgId);
    if (!existing) {
      return res.status(404).json({ error: 'Organization not found' });
    }

    const { name, primary_domains, data_residency, company_size, status } = req.body;
    const updates = [];
    const params = [];

    if (name !== undefined) {
      const cleanName = String(name || '').trim();
      if (!cleanName) {
        return res.status(400).json({ error: 'Name of the Organization cannot be empty' });
      }
      const duplicate = db
        .prepare('SELECT id FROM organization WHERE LOWER(TRIM(name)) = LOWER(?) AND id != ?')
        .get(cleanName, orgId);
      if (duplicate) {
        return res.status(409).json({ error: `An organization named "${cleanName}" already exists` });
      }
      updates.push('name = ?');
      params.push(cleanName);
    }

    if (primary_domains !== undefined) {
      const cleanDomains = String(primary_domains || '').trim();
      if (!cleanDomains) {
        return res.status(400).json({ error: 'Primary Domain(s) cannot be empty' });
      }
      updates.push('primary_domains = ?');
      params.push(cleanDomains);
    }

    if (data_residency !== undefined) {
      const cleanResidency = String(data_residency || '').trim();
      if (!cleanResidency) {
        return res.status(400).json({ error: 'Data Residency / Region Preference cannot be empty' });
      }
      updates.push('data_residency = ?');
      params.push(cleanResidency);
    }

    if (company_size !== undefined) {
      const cleanSize = String(company_size || '').trim();
      if (!cleanSize) {
        return res.status(400).json({ error: 'Company Size cannot be empty' });
      }
      updates.push('company_size = ?');
      params.push(cleanSize);
    }

    if (status !== undefined) {
      const normalizedStatus = String(status).trim().toLowerCase() === 'inactive' ? 'inactive' : 'active';
      updates.push('status = ?');
      params.push(normalizedStatus);
    }

    if (updates.length > 0) {
      params.push(orgId);
      db.prepare(`UPDATE organization SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    }

    const updatedOrg = db.prepare(`
      SELECT
        o.*,
        (SELECT COUNT(*) FROM superusers s WHERE s.organization_id = o.id) AS superuser_count,
        (SELECT COUNT(*) FROM users u WHERE u.organization_id = o.id AND u.user_type = 'pm') AS pm_count,
        (SELECT COUNT(*) FROM users u WHERE u.organization_id = o.id AND u.user_type = 'employee') AS contributor_count,
        (SELECT COUNT(*) FROM projects p WHERE p.organization_id = o.id) AS project_count
      FROM organization o
      WHERE o.id = ?
    `).get(orgId);

    const superusers = db.prepare(`
      SELECT
        s.id,
        s.organization_id,
        s.user_id,
        s.full_name,
        s.gmail_id,
        s.contact,
        s.designation,
        s.workspace_email,
        s.created_at,
        COALESCE(u.status, 'active') AS status,
        COALESCE(u.is_first_login, 0) AS is_first_login,
        u.avatar_url
      FROM superusers s
      LEFT JOIN users u ON s.user_id = u.id
      WHERE s.organization_id = ?
      ORDER BY s.created_at ASC, s.id ASC
    `).all(orgId);

    const changes = [];
    if (updatedOrg.name !== existing.name) {
      changes.push({ field: 'Name', oldValue: existing.name, newValue: updatedOrg.name });
    }
    if (updatedOrg.primary_domains !== existing.primary_domains) {
      changes.push({ field: 'Primary Domain(s)', oldValue: existing.primary_domains, newValue: updatedOrg.primary_domains });
    }
    if (updatedOrg.data_residency !== existing.data_residency) {
      changes.push({ field: 'Data Residency', oldValue: existing.data_residency, newValue: updatedOrg.data_residency });
    }
    if (updatedOrg.company_size !== existing.company_size) {
      changes.push({ field: 'Company Size', oldValue: existing.company_size, newValue: updatedOrg.company_size });
    }
    if (updatedOrg.status !== existing.status) {
      changes.push({ field: 'Status', oldValue: existing.status, newValue: updatedOrg.status });
    }

    if (changes.length > 0) {
      recordAuditLog({
        actor: req.user,
        actionType: 'ORGANIZATION_UPDATED',
        actionLabel: 'Updated',
        actionCategory: 'updated',
        targetType: 'Organization',
        targetId: updatedOrg.id,
        targetName: updatedOrg.name,
        summary: buildAuditEventSummary({
          actionType: 'ORGANIZATION_UPDATED',
          actor: req.user,
          fallbackActorName: 'Admin',
          targetName: updatedOrg.name,
          changes,
        }),
        details: { organization_id: updatedOrg.id, changes },
        organizationId: updatedOrg.id,
      });
    }

    res.json({
      message: `Organization workspace "${updatedOrg.name}" updated successfully.`,
      organization: updatedOrg,
      superusers,
    });
  } catch (err) {
    console.error('Update organization error:', err);
    res.status(500).json({ error: err.message });
  }
};
