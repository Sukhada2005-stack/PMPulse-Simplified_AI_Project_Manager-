import nodemailer from 'nodemailer';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function loadFallbackRootEnv() {
    if (process.env.SMTP_URL || process.env.SMTP_USER || process.env.GMAIL_USER || process.env.MAIL_USER) {
        return;
    }
    const rootEnvPath = path.resolve(__dirname, '../../../.env');
    if (fs.existsSync(rootEnvPath)) {
        dotenv.config({ path: rootEnvPath, override: false });
    }
}

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function buildTransportConfig() {
    loadFallbackRootEnv();

    const smtpUrl = process.env.SMTP_URL?.trim();
    if (smtpUrl) {
        return { url: smtpUrl, from: process.env.SMTP_FROM || process.env.MAIL_FROM };
    }

    const user = (
        process.env.SMTP_USER ||
        process.env.GMAIL_USER ||
        process.env.MAIL_USER ||
        ''
    ).trim();
    const pass = (
        process.env.SMTP_PASS ||
        process.env.GMAIL_APP_PASSWORD ||
        process.env.GMAIL_PASS ||
        process.env.MAIL_PASS ||
        ''
    ).trim();

    if (!user || !pass) {
        return null;
    }

    const host = (process.env.SMTP_HOST || '').trim();
    const port = Number(process.env.SMTP_PORT || 587);
    const explicitSecure = process.env.SMTP_SECURE;
    const secure = explicitSecure !== undefined
        ? String(explicitSecure).toLowerCase() === 'true'
        : port === 465;

    const from = (
        process.env.SMTP_FROM ||
        process.env.MAIL_FROM ||
        `"PMPulse Administration Team" <${user}>`
    ).trim();

    if (!host) {
        return {
            options: {
                service: 'gmail',
                auth: { user, pass },
            },
            from,
        };
    }

    return {
        options: {
            host,
            port: Number.isFinite(port) && port > 0 ? port : 587,
            secure,
            auth: { user, pass },
        },
        from,
    };
}

/**
 * Build subject, plain-text, and HTML body for workspace onboarding credentials emails.
 */
function buildCredentialsEmail({ fullName, workEmail, temporaryPassword, loginUrl, subject, introLine }) {
    const text = [
        `Dear ${fullName},`,
        '',
        introLine,
        '',
        `1. Workplace Email ID: ${workEmail}`,
        `2. Temporary Password: ${temporaryPassword}`,
        '',
        `Login URL: ${loginUrl}`,
        '',
        'Security Note: Upon logging in with your temporary password for the first time, the system will automatically prompt you to create a new permanent password. Once updated, please sign in again using your new credentials to complete setup.',
        '',
        'Best regards,',
        'PMPulse Administration Team',
    ].join('\n');

    const safeLoginUrl = escapeHtml(loginUrl);
    const html = `
<div style="font-family: Arial, Helvetica, sans-serif; color: #1e293b; line-height: 1.6; max-width: 620px;">
  <p>Dear ${escapeHtml(fullName)},</p>
  <p>${escapeHtml(introLine)}</p>
  <ol style="padding-left: 20px;">
    <li><strong>Workplace Email ID:</strong> ${escapeHtml(workEmail)}</li>
    <li><strong>Temporary Password:</strong> <code>${escapeHtml(temporaryPassword)}</code></li>
  </ol>
  <p><strong>Login URL:</strong> <a href="${safeLoginUrl}">${safeLoginUrl}</a></p>
  <p><strong>Security Note:</strong> Upon logging in with your temporary password for the first time, the system will automatically prompt you to create a new permanent password. Once updated, please sign in again using your new credentials to complete setup.</p>
  <p>Best regards,<br />PMPulse Administration Team</p>
</div>
`.trim();

    return { subject, text, html };
}

export function buildPMCredentialsEmail({ fullName, workEmail, temporaryPassword, loginUrl }) {
    return buildCredentialsEmail({
        fullName,
        workEmail,
        temporaryPassword,
        loginUrl,
        subject: 'Action Required: Your PMPulse Project Manager Account Credentials',
        introLine: 'Your Project Manager account has been created on PMPulse. To access your Project Manager dashboard, please log in immediately using the initial credentials provided below:',
    });
}

export function buildContributorCredentialsEmail({ fullName, workEmail, temporaryPassword, loginUrl }) {
    return buildCredentialsEmail({
        fullName,
        workEmail,
        temporaryPassword,
        loginUrl,
        subject: "Action Required: Your PMPulse Contributor's Workspace Account Credentials",
        introLine: "Your Contributor's account has been created on PMPulse. To access your Contributor's dashboard, please log in immediately using the initial credentials provided below:",
    });
}

export function buildSuperuserCredentialsEmail({ fullName, organizationName, workEmail, temporaryPassword, loginUrl }) {
    const orgSuffix = organizationName ? ` for ${organizationName}` : '';
    return buildCredentialsEmail({
        fullName,
        workEmail,
        temporaryPassword,
        loginUrl,
        subject: 'Action Required: Your PMPulse Organization Superuser Account Credentials',
        introLine: `Your Superuser account${orgSuffix} has been created on PMPulse. To access your organization's Superuser dashboard, please log in immediately using the initial credentials provided below:`,
    });
}

async function sendCredentialsEmail({ to, roleLabel, emailContent }) {
    const recipient = String(to || '').trim();
    if (!recipient) {
        return { sent: false, recipient: null, reason: 'No personal GmailId provided.' };
    }

    const transportConfig = buildTransportConfig();
    if (!transportConfig) {
        const reason = 'SMTP credentials are not configured on the server (set SMTP_USER/SMTP_PASS or GMAIL_USER/GMAIL_APP_PASSWORD in server/.env).';
        console.warn(`[Mailer] Skipping ${roleLabel} credentials email to ${recipient}: ${reason}`);
        return { sent: false, skipped: true, recipient, reason };
    }

    try {
        const transporter = transportConfig.url
            ? nodemailer.createTransport(transportConfig.url)
            : nodemailer.createTransport(transportConfig.options);

        const info = await transporter.sendMail({
            from: transportConfig.from || process.env.SMTP_USER || process.env.GMAIL_USER,
            to: recipient,
            subject: emailContent.subject,
            text: emailContent.text,
            html: emailContent.html,
        });

        console.log(`[Mailer] ${roleLabel} credentials email sent to ${recipient} (messageId=${info.messageId})`);
        return {
            sent: true,
            recipient,
            messageId: info.messageId,
        };
    } catch (err) {
        console.error(`[Mailer] Failed to send ${roleLabel} credentials email to ${recipient}:`, err);
        return {
            sent: false,
            recipient,
            reason: err?.message || 'Failed to deliver email via SMTP.',
        };
    }
}

/**
 * Send initial credentials email to a newly provisioned Project Manager's personal GmailId.
 * Returns { sent: boolean, recipient, messageId?, reason? } without throwing so DB creation stays intact.
 */
export async function sendPMCredentialsEmail({ to, fullName, workEmail, temporaryPassword, loginUrl }) {
    return sendCredentialsEmail({
        to,
        roleLabel: 'PM',
        emailContent: buildPMCredentialsEmail({ fullName, workEmail, temporaryPassword, loginUrl }),
    });
}

/**
 * Send initial credentials email to a newly provisioned Contributor's personal GmailId.
 * Returns { sent: boolean, recipient, messageId?, reason? } without throwing so DB creation stays intact.
 */
export async function sendContributorCredentialsEmail({ to, fullName, workEmail, temporaryPassword, loginUrl }) {
    return sendCredentialsEmail({
        to,
        roleLabel: 'Contributor',
        emailContent: buildContributorCredentialsEmail({ fullName, workEmail, temporaryPassword, loginUrl }),
    });
}

/**
 * Send initial credentials email to a newly provisioned Organization Superuser's personal GmailId.
 * Returns { sent: boolean, recipient, messageId?, reason? } without throwing so DB creation stays intact.
 */
export async function sendSuperuserCredentialsEmail({ to, fullName, organizationName, workEmail, temporaryPassword, loginUrl }) {
    return sendCredentialsEmail({
        to,
        roleLabel: 'Superuser',
        emailContent: buildSuperuserCredentialsEmail({ fullName, organizationName, workEmail, temporaryPassword, loginUrl }),
    });
}
